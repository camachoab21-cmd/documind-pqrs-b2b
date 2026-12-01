"""Agente local de JARVIS para Windows.

Escucha exclusivamente en loopback, exige un token de vinculación y expone un
conjunto cerrado de herramientas. No acepta comandos, rutas ni aplicaciones
arbitrarias: cada operación se valida contra listas y directorios permitidos.
"""
from __future__ import annotations

import argparse
import ast
import atexit
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import threading
import time
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

import camera_tools
import safe_files
import windows_tools

VERSION = "1.0.0"
HOST = "127.0.0.1"
PORT = int(os.environ.get("JARVIS_DESKTOP_PORT", "8765"))
MAX_BODY = 64 * 1024
ALLOWED_APPS = set(windows_tools.app_catalog()[0])
ALLOWED_ORIGINS = {
    "http://localhost:5173", "http://127.0.0.1:5173",
    "http://localhost:3000", "http://127.0.0.1:3000",
}
# Orígenes adicionales del despliegue publicado (HTTPS no puede llamar loopback
# por contenido mixto; en ese caso se usa el canal saliente --cloud-url).
for _origin in os.environ.get("JARVIS_ALLOWED_ORIGINS", "").split(","):
    if _origin.strip() and _origin.strip().startswith(("http://", "https://")):
        ALLOWED_ORIGINS.add(_origin.strip().rstrip("/"))
TOKEN_FILE = Path(__file__).with_name(".agent_token")
RATE_LOCK = threading.Lock()
RATE_STATE = {"window": 0, "count": 0}

# Etiqueta de sesión de prueba. Solo el agente registra recursos bajo esta
# etiqueta; nunca se infiere del lenguaje natural ni del catálogo de apps.
SESSION_RE = re.compile(r"^jt_[0-9a-f]{8,32}$")
CAMERA_AUTH_ID_RE = re.compile(r"^[0-9a-fA-F-]{36}$")
CAMERA_AUTH_TTL_SECONDS = 120
USED_CAMERA_AUTHORIZATIONS = {}
CAMERA_AUTH_LOCK = threading.Lock()


def _session_ttl():
    try:
        value = int(os.environ.get("JARVIS_SESSION_TTL_SECONDS", "120"))
    except ValueError:
        value = 120
    return min(3600, max(30, value))


SESSION_TTL_SECONDS = _session_ttl()
SESSIONS = {}
SESSIONS_LOCK = threading.RLock()


def load_token() -> str:
    configured = os.environ.get("JARVIS_DESKTOP_TOKEN", "").strip()
    if configured:
        if len(configured) < 24:
            raise SystemExit("JARVIS_DESKTOP_TOKEN debe tener al menos 24 caracteres.")
        return configured
    if TOKEN_FILE.exists():
        value = TOKEN_FILE.read_text(encoding="utf-8").strip()
        if len(value) >= 24:
            return value
    value = secrets.token_urlsafe(32)
    TOKEN_FILE.write_text(value, encoding="utf-8")
    try:
        os.chmod(TOKEN_FILE, 0o600)
    except OSError:
        pass
    return value


TOKEN = load_token()


def allowed_roots() -> list[Path]:
    raw = os.environ.get("JARVIS_ALLOWED_DIRS", "").strip()
    candidates = [item for item in raw.split(";") if item.strip()] if raw else [
        str(Path.home() / "Documents"),
        str(Path.home() / "Desktop"),
    ]
    roots = []
    for candidate in candidates:
        try:
            path = safe_files.fixed_local_path(candidate)
            if path.is_dir():
                roots.append(path.resolve())
        except (ValueError, OSError):
            continue
    if not roots:
        raise RuntimeError("No hay directorios permitidos válidos. Configura JARVIS_ALLOWED_DIRS.")
    return roots


def ensure_allowed(path: Path) -> Path:
    path = safe_files.fixed_local_path(path)
    resolved = path.resolve(strict=False)
    for root in allowed_roots():
        try:
            resolved.relative_to(root)
            return resolved
        except ValueError:
            continue
    raise PermissionError("La ruta está fuera de los directorios autorizados.")


def find_window(app: str):
    entries = windows_tools.windows()
    matches = [(handle, value) for handle, value in entries.items() if value[0] == app]
    if not matches:
        raise ValueError("La aplicación no tiene una ventana visible autorizada.")
    handle, (name, pid) = matches[-1]
    return (handle, name, pid)


def validate_session(value):
    if value is None:
        return None
    if not isinstance(value, str) or not SESSION_RE.fullmatch(value):
        raise ValueError("Etiqueta de sesión de prueba inválida.")
    return value


def _decode_b64url(value):
    return base64.urlsafe_b64decode(value + "=" * (-len(value) % 4))


def _canonical_json(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def verify_camera_authorization(raw, session, args):
    """Valida la autorización de un solo uso emitida por el gateway."""
    if not isinstance(raw, str) or raw.count(".") != 1:
        raise PermissionError("La captura requiere una autorización del gateway.")
    encoded, mac = raw.split(".", 1)
    if not re.fullmatch(r"[A-Za-z0-9_-]+", encoded) or not re.fullmatch(r"[A-Za-z0-9_-]+", mac):
        raise PermissionError("Autorización de cámara inválida.")
    expected = hmac.new(TOKEN.encode("utf-8"), encoded.encode("ascii"), hashlib.sha256).digest()
    if not hmac.compare_digest(_decode_b64url(mac), expected):
        raise PermissionError("Autorización de cámara inválida.")
    try:
        payload = json.loads(_decode_b64url(encoded))
    except (ValueError, UnicodeDecodeError):
        raise PermissionError("Autorización de cámara no válida.")
    if not isinstance(payload, dict) or payload.get("v") != 1 or payload.get("tool") != "camera.capture":
        raise PermissionError("Autorización de cámara no válida.")
    if payload.get("session") != session:
        raise PermissionError("La autorización corresponde a otra sesión.")
    if payload.get("argsHash") != hashlib.sha256(_canonical_json(args).encode("utf-8")).hexdigest():
        raise PermissionError("La autorización no corresponde a estos parámetros.")
    expires = payload.get("exp")
    if not isinstance(expires, (int, float)) or expires <= time.time():
        raise PermissionError("La autorización de cámara expiró.")
    confirmation_id = payload.get("id")
    if not isinstance(confirmation_id, str) or not CAMERA_AUTH_ID_RE.fullmatch(confirmation_id):
        raise PermissionError("Autorización de cámara no válida.")
    with CAMERA_AUTH_LOCK:
        now = time.time()
        for key, value in list(USED_CAMERA_AUTHORIZATIONS.items()):
            if value <= now:
                USED_CAMERA_AUTHORIZATIONS.pop(key, None)
        if confirmation_id in USED_CAMERA_AUTHORIZATIONS:
            raise PermissionError("La autorización de cámara ya fue utilizada.")
        USED_CAMERA_AUTHORIZATIONS[confirmation_id] = min(expires, now + CAMERA_AUTH_TTL_SECONDS)
    return payload


def register_camera_indicator(session, info):
    """Registra el HWND/PID del indicador como recurso de la sesión."""
    if not session:
        raise PermissionError("La captura requiere una sesión etiquetada.")
    record = session_record(session)
    with SESSIONS_LOCK:
        record.setdefault("cameras", []).append(dict(info))


def session_record(tag: str):
    """Crea o renueva el inventario de recursos propiedad de una sesión."""
    now = time.time()
    with SESSIONS_LOCK:
        record = SESSIONS.get(tag)
        if record is None:
            record = {"tag": tag, "created": now, "lastUsed": now, "windows": {},
                      "files": [], "profiles": [], "cameras": [], "metadata": []}
            SESSIONS[tag] = record
        else:
            record["lastUsed"] = now
        return record


def recorded_window(app: str, session: str):
    if not session:
        return None
    with SESSIONS_LOCK:
        record = SESSIONS.get(session)
        items = [dict(item) for item in record["windows"].values() if item["app"] == app] if record else []
    for item in sorted(items, key=lambda value: value["opened"], reverse=True):
        entry = (item["handle"], app, item["pid"])
        if (windows_tools.window_alive(entry) and item["identity"]
                and windows_tools.process_identity(item["pid"]) == item["identity"]):
            return entry, item
    return None


def session_window(app: str, session: str):
    """Ventana de la sesión si sigue siendo válida; si no, la última autorizada."""
    found = recorded_window(app, session)
    return found[0] if found else find_window(app)


def cleanup_session(tag: str):
    """Libera exclusivamente los recursos registrados bajo una etiqueta."""
    with SESSIONS_LOCK:
        record = SESSIONS.pop(tag, None)
    summary = {"sesion": tag, "ventanas": 0, "archivos": 0, "perfiles": 0, "camaras": 0,
               "errores": [], "ventanas_vivas": 0, "procesos_vivos": [], "perfiles_vivos": 0,
               "camaras_vivas": 0}
    if not record:
        return summary
    for handle, item in list(record["windows"].items()):
        try:
            windows_tools.close_window((handle, item["app"], item["pid"]),
                                       identity=item["identity"], created_after=record["created"])
            summary["ventanas"] += 1
            # La ventana puede dejar de enumerarse antes del cierre. Se libera
            # además el PID registrado, con identidad y antigüedad verificadas.
            if item.get("identity") and windows_tools.process_identity(item["pid"]):
                windows_tools.release_process(item["app"], item["pid"], item["identity"],
                                              record["created"])
        except (ValueError, PermissionError, OSError) as error:
            summary["errores"].append(f"ventana {handle}: {type(error).__name__}: {error}")
    for item in list(record.get("cameras", [])):
        try:
            windows_tools.close_indicator(item["handle"], item["pid"], identity=item.get("identity"))
            summary["camaras"] += 1
        except (ValueError, PermissionError, OSError) as error:
            summary["errores"].append(f"camara: {type(error).__name__}: {error}")
    for path in list(record["files"]):
        try:
            ensure_allowed(Path(path))
            windows_tools.remove_test_file(path)
            summary["archivos"] += 1
        except (ValueError, PermissionError, OSError) as error:
            summary["errores"].append(f"archivo: {type(error).__name__}")
    for path in list(record["profiles"]):
        try:
            windows_tools.remove_profile_dir(path)
            summary["perfiles"] += 1
        except (ValueError, PermissionError, OSError) as error:
            summary["errores"].append(f"perfil: {type(error).__name__}")
    for handle, item in record["windows"].items():
        entry = (handle, item["app"], item["pid"])
        if windows_tools.window_alive(entry):
            summary["ventanas_vivas"] += 1
        current = windows_tools.process_identity(item["pid"])
        if current is not None and (item["identity"] is None or current == item["identity"]):
            summary["procesos_vivos"].append(item["pid"])
    for item in record.get("cameras", []):
        if windows_tools.indicator_alive(item["handle"], item["pid"]):
            summary["camaras_vivas"] += 1
    summary["perfiles_vivos"] = sum(1 for path in record["profiles"] if Path(path).exists())
    return summary


def cleanup_all_sessions():
    with SESSIONS_LOCK:
        tags = list(SESSIONS)
    return [cleanup_session(tag) for tag in tags]


def session_sweeper():
    """Respaldo: libera sesiones abandonadas sin limpieza explícita."""
    while True:
        time.sleep(10)
        now = time.time()
        with SESSIONS_LOCK:
            stale = [tag for tag, record in SESSIONS.items()
                     if now - record["lastUsed"] >= SESSION_TTL_SECONDS]
        for tag in stale:
            try:
                cleanup_session(tag)
            except Exception:
                pass


def require_text(args: dict, key: str, limit: int = 200) -> str:
    value = args.get(key)
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise ValueError(f"Parámetro inválido: {key}")
    return value.strip()


def tool_system_status(args, session=None):
    return windows_tools.system_status()


def app_metadata():
    catalog, _ = windows_tools.app_catalog()
    return [{"key": key, "label": spec["label"], "installed": windows_tools.app_installed(spec)}
            for key, spec in catalog.items()]


def tool_app_list(args, session=None):
    grouped = {}
    for handle, (app, pid) in windows_tools.windows().items():
        grouped.setdefault(app, []).append({"handle": handle, "pid": pid})
    with SESSIONS_LOCK:
        tracked = [{"sesion": record["tag"], "ventanas": len(record["windows"]),
                    "archivos": len(record["files"]), "perfiles": len(record["profiles"])}
                   for record in SESSIONS.values()]
    return {"apps": [{"app": app, "ventanas": len(items), "pids": sorted({x['pid'] for x in items})} for app, items in grouped.items()],
            "catalog": app_metadata(), "sesiones": tracked}


def tool_app_open(args, session=None):
    app = require_text(args, "app", 20)
    if app not in ALLOWED_APPS:
        raise PermissionError("Aplicación no autorizada.")
    if session:
        session_record(session)
        found = recorded_window(app, session)
        if found:
            entry, _ = found
            handle, _, pid = entry
            return {"app": app, "estado": "ventana reutilizada", "pid": pid,
                    "handle": handle, "sesion": session}
    result, entry, profile_dir = windows_tools.launch(app, session=session)
    if session:
        record = session_record(session)
        with SESSIONS_LOCK:
            if entry:
                handle, name, pid = entry
                identity = windows_tools.process_identity(pid)
                # Las apps UWP de instancia única pueden mostrar una ventana
                # nueva de un proceso que ya existía. Ese proceso NO es propiedad
                # de la prueba: se observa, pero nunca se cierra ni se registra.
                if windows_tools.process_created_after(identity, record["created"]):
                    record["windows"][handle] = {
                        "app": name, "pid": pid, "handle": handle,
                        "identity": identity, "opened": time.time(),
                    }
                else:
                    result["preexistente"] = True
            if result.get("pid_lanzador"):
                record["metadata"].append({"app": app, "pid_lanzador": result["pid_lanzador"],
                                           "nota": "lanzador UWP; nunca se termina"})
            if profile_dir:
                record["profiles"].append(str(profile_dir))
    return result


def tool_app_focus(args, session=None):
    app = require_text(args, "app", 20)
    if app not in ALLOWED_APPS:
        raise PermissionError("Aplicación no autorizada.")
    return windows_tools.interact(session_window(app, session), "app.focus")


def tool_app_close(args, session=None):
    app = require_text(args, "app", 20)
    if app not in ALLOWED_APPS:
        raise PermissionError("Aplicación no autorizada para cierre.")
    if session:
        found = recorded_window(app, session)
        if not found:
            raise ValueError(f"La ventana de {app} de esta sesión de prueba no tiene ventana activa.")
        entry, item = found
        result = windows_tools.close_window(entry, identity=item["identity"],
                                            created_after=session_record(session)["created"])
        with SESSIONS_LOCK:
            record = SESSIONS.get(session)
            if record:
                record["windows"].pop(entry[0], None)
        return result
    return windows_tools.interact(find_window(app), "app.close")


def tool_files_search(args, session=None):
    query = require_text(args, "query", 120).lower()
    directory = args.get("directory")
    if directory:
        root = ensure_allowed(Path(directory))
    else:
        root = allowed_roots()[0]
    if not root.is_dir():
        raise ValueError("El directorio autorizado no existe.")
    results = []
    visited = 0
    for base, dirs, files in os.walk(root, followlinks=False):
        base_path = Path(base)
        try:
            if base_path.is_symlink() or base_path.is_junction():
                dirs[:] = []
                continue
        except AttributeError:
            if base_path.is_symlink():
                dirs[:] = []
                continue
        dirs[:] = [d for d in dirs if not d.startswith(".") and not (base_path / d).is_symlink()][:40]
        for name in files:
            visited += 1
            if visited > 4000:
                break
            if query in name.lower():
                path = base_path / name
                try:
                    info = path.stat()
                except OSError:
                    continue
                results.append({
                    "nombre": name,
                    "ruta": str(path),
                    "bytes": info.st_size,
                    "modificado": time.strftime("%Y-%m-%dT%H:%M:%S", time.localtime(info.st_mtime)),
                })
                if len(results) >= 50:
                    break
        if len(results) >= 50 or visited > 4000:
            break
    return {"directorio": str(root), "files": results}


def tool_files_read(args, session=None):
    path = ensure_allowed(Path(require_text(args, "path", 500)))
    return {"path": str(path), "content": safe_files.read_text(path)}


def tool_files_create(args, session=None):
    path = ensure_allowed(Path(require_text(args, "path", 500)))
    safe_files.text_name(path.name)
    content = args.get("content")
    if not isinstance(content, str):
        raise ValueError("El contenido debe ser texto.")
    ensure_allowed(path.parent)
    result = safe_files.new_file(path, content)
    if session and re.match(r"^jarvis-[a-z0-9_-]{1,60}\.(txt|md)$", path.name, re.I):
        record = session_record(session)
        with SESSIONS_LOCK:
            if str(path) not in record["files"]:
                record["files"].append(str(path))
    return result


def _com_init():
    """El servidor ya inicializa COM por hilo; evita reinicializarlo."""
    import comtypes
    try:
        comtypes.CoInitialize()
        return True
    except OSError:
        return False


def _uia_window(app: str, session=None):
    from pywinauto import Desktop
    handle, _, _ = session_window(app, session)
    return Desktop(backend="uia").window(handle=handle)


def tool_ui_inspect(args, session=None):
    app = require_text(args, "app", 20)
    if app not in ALLOWED_APPS:
        raise PermissionError("Aplicación no autorizada.")
    import comtypes
    com_owned = _com_init()
    try:
        window = _uia_window(app, session)
        controls = []
        for control in window.descendants()[:120]:
            try:
                info = control.element_info
                name = (info.name or "").strip()
                control_type = info.control_type or "Desconocido"
                if re.search(r"contrase|password|clave", name, re.I):
                    continue
                controls.append({
                    "name": name[:120],
                    "control_type": control_type,
                    "automation_id": (info.automation_id or "")[:120],
                    "enabled": bool(control.is_enabled()),
                })
            except Exception:
                continue
        return {"app": app, "titulo": window.window_text()[:200], "controls": controls}
    finally:
        if com_owned:
            try:
                comtypes.CoUninitialize()
            except Exception:
                pass


def tool_ui_invoke(args, session=None):
    app = require_text(args, "app", 20)
    target = require_text(args, "control", 120)
    if app not in ALLOWED_APPS:
        raise PermissionError("Aplicación no autorizada.")
    import comtypes
    com_owned = _com_init()
    try:
        window = _uia_window(app, session)
        matches = []
        for control in window.descendants():
            try:
                name = (control.element_info.name or "").strip()
                automation = control.element_info.automation_id or ""
                if re.search(r"contrase|password|clave", name, re.I):
                    continue
                if target.lower() in {name.lower(), automation.lower()}:
                    matches.append(control)
            except Exception:
                continue
        if not matches:
            raise ValueError("No se encontró el control solicitado.")
        control = matches[0]
        try:
            control.invoke()
        except Exception:
            control.click_input()
        time.sleep(0.2)
        return {"app": app, "control": target, "estado": "accionado"}
    finally:
        if com_owned:
            try:
                comtypes.CoUninitialize()
            except Exception:
                pass


def _uia_matches(window, target):
    matches = []
    for control in window.descendants():
        try:
            info = control.element_info
            name = (info.name or "").strip()
            automation = info.automation_id or ""
            if re.search(r"contrase|password|clave", name, re.I):
                continue
            if target.lower() in {name.lower(), automation.lower()}:
                matches.append(control)
        except Exception:
            continue
    return matches


def _uia_press(control):
    try:
        control.invoke()
    except Exception:
        control.click_input()
    time.sleep(0.08)


def tool_ui_read(args, session=None):
    app = require_text(args, "app", 20)
    target = args.get("control")
    if target is not None and (not isinstance(target, str) or len(target) > 120):
        raise ValueError("Control inválido.")
    if app not in ALLOWED_APPS:
        raise PermissionError("Aplicación no autorizada.")
    import comtypes
    com_owned = _com_init()
    try:
        window = _uia_window(app, session)
        controls = _uia_matches(window, target) if target else window.descendants()
        textos = []
        for control in controls[:120]:
            try:
                info = control.element_info
                value = ""
                try:
                    value = control.iface_value.CurrentValue or ""
                except Exception:
                    value = control.window_text() or ""
                text = (value or info.name or "").strip()
                if text:
                    textos.append({"control": (info.automation_id or info.name or "")[:120], "texto": text[:500]})
            except Exception:
                continue
        return {"app": app, "titulo": window.window_text()[:200], "textos": textos}
    finally:
        if com_owned:
            try:
                comtypes.CoUninitialize()
            except Exception:
                pass


_CALC_CONTROLS = {
    ".": "decimalSeparatorButton",
    "+": "plusButton",
    "-": "minusButton",
    "*": "multiplyButton",
    "/": "divideButton",
    "(": "openParenthesisButton",
    ")": "closeParenthesisButton",
}


def _safe_arithmetic(expression):
    """Evalúa aritmética simple sin eval ni ejecución de código del texto."""
    node = ast.parse(expression, mode="eval").body
    operations = {ast.Add: lambda a, b: a + b, ast.Sub: lambda a, b: a - b,
                  ast.Mult: lambda a, b: a * b, ast.Div: lambda a, b: a / b}
    unary = {ast.UAdd: lambda a: a, ast.USub: lambda a: -a}

    def visit(item):
        if isinstance(item, ast.Constant) and isinstance(item.value, (int, float)) and not isinstance(item.value, bool):
            return item.value
        if isinstance(item, ast.UnaryOp) and type(item.op) in unary:
            return unary[type(item.op)](visit(item.operand))
        if isinstance(item, ast.BinOp) and type(item.op) in operations:
            return operations[type(item.op)](visit(item.left), visit(item.right))
        raise ValueError("Expresión aritmética no permitida.")

    value = visit(node)
    if isinstance(value, complex) or value != value:
        raise ValueError("Resultado no válido.")
    return value


def tool_ui_calculate(args, session=None):
    """Opera la Calculadora de Windows con UI Automation y verifica la pantalla."""
    expression = require_text(args, "expression", 120).replace(" ", "").replace(",", ".")
    if not re.fullmatch(r"[0-9+\-*/().]+", expression):
        raise ValueError("Solo se permite aritmética básica sin variables ni funciones.")
    expected = _safe_arithmetic(expression)
    import comtypes
    com_owned = _com_init()
    try:
        window = _uia_window("calculator", session)
        pressed = []
        for token in ["clearButton"] + [f"num{c}Button" if c.isdigit() else _CALC_CONTROLS[c] for c in expression] + ["equalButton"]:
            matches = _uia_matches(window, token)
            if not matches:
                raise ValueError(f"La Calculadora no expone el control {token}.")
            _uia_press(matches[0])
            pressed.append(token)
        display = []
        for control in window.descendants():
            try:
                info = control.element_info
                if info.automation_id == "CalculatorResults" or (info.name or "").startswith("La pantalla muestra"):
                    value = (info.name or "").strip()
                    try:
                        value = control.iface_value.CurrentValue or value
                    except Exception:
                        pass
                    display.append(value)
            except Exception:
                continue
        numbers = re.findall(r"-?\d+(?:[.,]\d+)?", " ".join(display))
        if not numbers:
            raise OSError("No se pudo leer el resultado de la Calculadora.")
        shown = float(numbers[-1].replace(",", "."))
        if abs(shown - expected) > 1e-9:
            raise OSError(f"Resultado no verificado: pantalla={shown}, esperado={expected}.")
        return {"app": "calculator", "expression": expression, "esperado": expected,
                "pantalla": numbers[-1], "verificado": True, "pasos": pressed}
    finally:
        if com_owned:
            try:
                comtypes.CoUninitialize()
            except Exception:
                pass


def tool_ui_set_text(args, session=None):
    app = require_text(args, "app", 20)
    text = args.get("text")
    if app not in {"notepad", "word"}:
        raise PermissionError("La escritura semántica solo está habilitada en Bloc de notas y Microsoft Word.")
    if not isinstance(text, str) or len(text) > 2000:
        raise ValueError("Texto inválido.")
    import comtypes
    com_owned = _com_init()
    try:
        window = _uia_window(app, session)
        if app == "word":
            tiene_documento = False
            plantilla = None
            for control in window.descendants():
                try:
                    info = control.element_info
                    if (info.control_type or "").lower() == "document":
                        tiene_documento = True
                    if re.search(r"documento en blanco|blank document", info.name or "", re.I):
                        plantilla = plantilla or control
                except Exception:
                    continue
            if not tiene_documento:
                try:
                    tool_app_focus({"app": app}, session)
                except Exception:
                    pass
                if plantilla is not None:
                    _uia_press(plantilla)
                else:
                    from pywinauto.keyboard import send_keys
                    send_keys("^n")
                time.sleep(4)
                window = _uia_window(app, session)
        edits = []
        for control in window.descendants():
            try:
                info = control.element_info
                if ((info.control_type or "").lower() in {"edit", "document"}
                        and not re.search(r"contrase|password", info.name or "", re.I)
                        and not re.search(r"search|buscar", (info.automation_id or "") + " " + (info.name or ""), re.I)):
                    edits.append(control)
            except Exception:
                continue
        if not edits:
            raise ValueError("No se encontró un campo de texto editable.")
        documentos = [control for control in edits
                      if (control.element_info.control_type or "").lower() == "document"]
        control = (documentos or edits)[0]
        # Las apps modernas exponen Document; otras, Edit con ValuePattern.
        try:
            if hasattr(control, "set_edit_text"):
                control.set_edit_text(text)
            else:
                control.iface_value.SetValue(text)
            time.sleep(0.3)
            current = ""
            try:
                current = control.iface_value.CurrentValue or ""
            except Exception:
                current = control.window_text() or ""
        except Exception:
            current = ""
        if text not in (current or ""):
            # Entrada real de teclado sobre el control enfocado como respaldo.
            from pywinauto.keyboard import send_keys
            control.click_input()
            control.set_focus()
            send_keys(text, with_spaces=True, pause=0.01)
            time.sleep(0.4)
            try:
                current = control.iface_value.CurrentValue or control.window_text() or ""
            except Exception:
                current = control.window_text() or ""
        if text not in (current or ""):
            raise OSError("La escritura no se pudo verificar en el control.")
        return {"app": app, "estado": "texto escrito y verificado", "caracteres": len(text)}
    finally:
        if com_owned:
            try:
                comtypes.CoUninitialize()
            except Exception:
                pass


def tool_session_cleanup(args, session=None):
    if not session:
        raise ValueError("Se requiere la etiqueta de sesión para limpiar recursos.")
    return cleanup_session(session)


def tool_camera_capture(args, session=None, authorization=None):
    if not session:
        raise PermissionError("La captura de cámara solo se permite en una sesión etiquetada.")
    if args:
        raise ValueError("La captura de cámara no acepta parámetros.")
    verify_camera_authorization(authorization, session, {})
    return camera_tools.capture_once(
        session, lambda info: register_camera_indicator(session, info))


# `session.cleanup` solo existe en el agente: no está en TOOL_REGISTRY, no se
# ofrece al modelo y solo se invoca desde el gateway autenticado o el respaldo
# por TTL de este proceso.
TOOLS = {
    "system.status": tool_system_status,
    "app.list": tool_app_list,
    "app.open": tool_app_open,
    "app.focus": tool_app_focus,
    "app.close": tool_app_close,
    "files.search": tool_files_search,
    "files.read": tool_files_read,
    "files.create": tool_files_create,
    "ui.inspect": tool_ui_inspect,
    "ui.invoke": tool_ui_invoke,
    "ui.read": tool_ui_read,
    "ui.calculate": tool_ui_calculate,
    "ui.set_text": tool_ui_set_text,
    "camera.capture": tool_camera_capture,
    "session.cleanup": tool_session_cleanup,
}


class Handler(BaseHTTPRequestHandler):
    server_version = "JarvisDesktop/" + VERSION
    protocol_version = "HTTP/1.1"

    def log_message(self, fmt, *args):
        return

    def _send(self, status: int, payload: dict):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(body)

    def _authorized(self) -> bool:
        host = (self.headers.get("Host") or "").lower()
        if host not in {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}:
            self._send(403, {"ok": False, "error": "Host no autorizado."})
            return False
        origin = self.headers.get("Origin")
        if origin and origin not in ALLOWED_ORIGINS:
            self._send(403, {"ok": False, "error": "Origen no autorizado."})
            return False
        token = self.headers.get("X-Jarvis-Token", "")
        if not hmac.compare_digest(token, TOKEN):
            self._send(401, {"ok": False, "error": "Token de agente inválido."})
            return False
        return True

    def _rate_ok(self) -> bool:
        now = int(time.time())
        with RATE_LOCK:
            if RATE_STATE["window"] != now:
                RATE_STATE["window"] = now
                RATE_STATE["count"] = 0
            RATE_STATE["count"] += 1
            return RATE_STATE["count"] <= 30

    def do_GET(self):
        if not self._authorized():
            return
        if urlparse(self.path).path == "/health":
            visible = sorted(tool for tool in TOOLS if not tool.startswith("session."))
            return self._send(200, {"ok": True, "version": VERSION, "apps": sorted(ALLOWED_APPS),
                                    "appCatalog": app_metadata(), "tools": visible,
                                    "sessionTtlSeconds": SESSION_TTL_SECONDS})
        return self._send(404, {"ok": False, "error": "Ruta no encontrada."})

    def do_POST(self):
        # UI Automation (pywinauto/comtypes) exige COM en modo STA por hilo.
        # Cada petición se atiende en un hilo distinto del servidor.
        com = None
        try:
            import comtypes
            comtypes.CoInitialize()
            com = comtypes
        except Exception:
            com = None
        try:
            return self._execute_request()
        finally:
            if com is not None:
                try:
                    com.CoUninitialize()
                except Exception:
                    pass

    def _execute_request(self):
        if not self._authorized():
            return
        if urlparse(self.path).path != "/execute":
            return self._send(404, {"ok": False, "error": "Ruta no encontrada."})
        if not self._rate_ok():
            return self._send(429, {"ok": False, "error": "Demasiadas solicitudes."})
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY:
            return self._send(400, {"ok": False, "error": "Cuerpo inválido."})
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError):
            return self._send(400, {"ok": False, "error": "JSON inválido."})
        if not isinstance(payload, dict) or not isinstance(payload.get("args", {}), dict):
            return self._send(400, {"ok": False, "error": "Solicitud inválida."})
        tool = payload.get("tool")
        if tool not in TOOLS:
            return self._send(404, {"ok": False, "error": "Herramienta no registrada."})
        try:
            session = validate_session(payload.get("session"))
            if session:
                session_record(session)
            kwargs = {"session": session}
            if tool == "camera.capture":
                kwargs["authorization"] = payload.get("authorization")
            result = TOOLS[tool](payload.get("args") or {}, **kwargs)
            return self._send(200, {"ok": True, "tool": tool, "result": result})
        except PermissionError as error:
            return self._send(403, {"ok": False, "error": str(error)})
        except (ValueError, FileNotFoundError) as error:
            return self._send(400, {"ok": False, "error": str(error)})
        except Exception as error:
            return self._send(500, {"ok": False, "error": f"Error del agente: {type(error).__name__}"})


# Operaciones permitidas cuando la orden proviene del gateway publicado.
# Las acciones sensibles (cámara, escritura de archivos, UI Automation con
# set_text) permanecen disponibles solo en el canal local autenticado.
CLOUD_TOOLS = {
    "system.status", "app.list", "app.open", "app.focus", "files.search", "ui.inspect",
}


def _cloud_request(base: str, path: str, token: str, method: str = "GET", payload=None, timeout: int = 25):
    url = base.rstrip("/") + path
    data = json.dumps(payload).encode("utf-8") if payload is not None else None
    request = urllib.request.Request(url, data=data, method=method, headers={
        "Authorization": "Bearer " + token,
        "Accept": "application/json",
        "Content-Type": "application/json",
        "User-Agent": "DocumindJarvisAgent/1.0",
    })
    with urllib.request.urlopen(request, timeout=timeout) as response:
        body = response.read(2 * 1024 * 1024)
    return json.loads(body.decode("utf-8")) if body else {}


def cloud_worker(api_base: str, token: str, poll_seconds: int = 2):
    """Canal saliente: el agente consulta al gateway; nunca abre puertos."""
    while True:
        try:
            respuesta = _cloud_request(api_base, "/api/jarvis/agent/device/queue", token)
            comando = respuesta.get("comando")
            if not comando:
                time.sleep(max(1, min(30, poll_seconds)))
                continue
            tool = comando.get("tool")
            args = comando.get("args") or {}
            estado = "failed"
            resultado = {"error": "Herramienta no permitida en el canal publicado."}
            if tool in CLOUD_TOOLS and isinstance(args, dict):
                try:
                    resultado = {"result": TOOLS[tool](args)}
                    estado = "completed"
                except Exception as error:  # se reporta sin exponer trazas al modelo
                    resultado = {"error": f"{type(error).__name__}: {error}"}
            try:
                _cloud_request(api_base, f"/api/jarvis/agent/device/queue/{comando['id']}/result",
                               token, "POST", {"status": estado, "result": resultado})
            except Exception:
                pass
        except urllib.error.HTTPError as error:
            if error.code in (401, 403):
                # Token revocado o dispositivo desvinculado: detener el canal.
                print("JARVIS: acceso revocado; el canal saliente se detuvo.")
                return
            time.sleep(5)
        except Exception:
            time.sleep(5)


def main():
    parser = argparse.ArgumentParser(description="Agente local de JARVIS para Windows")
    parser.add_argument("--cloud-url", default=os.environ.get("JARVIS_CLOUD_URL", ""),
                        help="Base pública de la API (ej. https://mi-app.example.com/api).")
    parser.add_argument("--token", default=os.environ.get("JARVIS_AGENT_TOKEN", ""),
                        help="Token de dispositivo entregado al vincular la cuenta.")
    parser.add_argument("--poll-seconds", type=int, default=2)
    args = parser.parse_args()

    roots = allowed_roots()
    atexit.register(cleanup_all_sessions)
    threading.Thread(target=session_sweeper, name="jarvis-session-sweeper", daemon=True).start()
    print(f"JARVIS Desktop Agent {VERSION}")
    print(f"Escuchando en http://{HOST}:{PORT}")
    print(f"Token de vinculación: {TOKEN_FILE}")
    print("Directorios permitidos:")
    for root in roots:
        print(f"  - {root}")
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    try:
        if args.cloud_url and args.token:
            # El servicio local sigue disponible solo en loopback; las órdenes
            # remotas llegan por HTTPS saliente con token de dispositivo.
            threading.Thread(target=server.serve_forever, name="jarvis-local", daemon=True).start()
            print(f"Canal seguro conectado a {args.cloud_url}")
            cloud_worker(args.cloud_url, args.token, args.poll_seconds)
        else:
            server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
