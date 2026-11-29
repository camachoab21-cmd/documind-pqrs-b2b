"""Agente local de JARVIS para Windows.

Escucha exclusivamente en loopback, exige un token de vinculación y expone un
conjunto cerrado de herramientas. No acepta comandos, rutas ni aplicaciones
arbitrarias: cada operación se valida contra listas y directorios permitidos.
"""
from __future__ import annotations

import hmac
import json
import os
from pathlib import Path
import re
import secrets
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse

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
TOKEN_FILE = Path(__file__).with_name(".agent_token")
RATE_LOCK = threading.Lock()
RATE_STATE = {"window": 0, "count": 0}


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


def require_text(args: dict, key: str, limit: int = 200) -> str:
    value = args.get(key)
    if not isinstance(value, str) or not value.strip() or len(value) > limit:
        raise ValueError(f"Parámetro inválido: {key}")
    return value.strip()


def tool_system_status(args):
    return windows_tools.system_status()


def app_metadata():
    catalog, _ = windows_tools.app_catalog()
    return [{"key": key, "label": spec["label"], "installed": windows_tools.app_installed(spec)}
            for key, spec in catalog.items()]


def tool_app_list(args):
    grouped = {}
    for handle, (app, pid) in windows_tools.windows().items():
        grouped.setdefault(app, []).append({"handle": handle, "pid": pid})
    return {"apps": [{"app": app, "ventanas": len(items), "pids": sorted({x['pid'] for x in items})} for app, items in grouped.items()],
            "catalog": app_metadata()}


def tool_app_open(args):
    app = require_text(args, "app", 20)
    if app not in ALLOWED_APPS:
        raise PermissionError("Aplicación no autorizada.")
    result, _ = windows_tools.launch(app)
    return result


def tool_app_focus(args):
    app = require_text(args, "app", 20)
    if app not in ALLOWED_APPS:
        raise PermissionError("Aplicación no autorizada.")
    return windows_tools.interact(find_window(app), "app.focus")


def tool_app_close(args):
    app = require_text(args, "app", 20)
    if app != "calculator":
        raise PermissionError("Solo se permite cerrar Calculadora desde JARVIS.")
    return windows_tools.interact(find_window(app), "app.close")


def tool_files_search(args):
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


def tool_files_read(args):
    path = ensure_allowed(Path(require_text(args, "path", 500)))
    return {"path": str(path), "content": safe_files.read_text(path)}


def tool_files_create(args):
    path = ensure_allowed(Path(require_text(args, "path", 500)))
    safe_files.text_name(path.name)
    content = args.get("content")
    if not isinstance(content, str):
        raise ValueError("El contenido debe ser texto.")
    ensure_allowed(path.parent)
    return safe_files.new_file(path, content)


def _uia_window(app: str):
    from pywinauto import Desktop
    handle, _, _ = find_window(app)
    return Desktop(backend="uia").window(handle=handle)


def tool_ui_inspect(args):
    app = require_text(args, "app", 20)
    if app not in ALLOWED_APPS:
        raise PermissionError("Aplicación no autorizada.")
    import comtypes
    comtypes.CoInitialize()
    try:
        window = _uia_window(app)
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
        try:
            comtypes.CoUninitialize()
        except Exception:
            pass


def tool_ui_invoke(args):
    app = require_text(args, "app", 20)
    target = require_text(args, "control", 120)
    if app not in ALLOWED_APPS:
        raise PermissionError("Aplicación no autorizada.")
    import comtypes
    comtypes.CoInitialize()
    try:
        window = _uia_window(app)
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
        try:
            comtypes.CoUninitialize()
        except Exception:
            pass


def tool_ui_set_text(args):
    app = require_text(args, "app", 20)
    text = args.get("text")
    if app != "notepad":
        raise PermissionError("La escritura semántica solo está habilitada en Bloc de notas.")
    if not isinstance(text, str) or len(text) > 2000:
        raise ValueError("Texto inválido.")
    import comtypes
    comtypes.CoInitialize()
    try:
        window = _uia_window(app)
        edits = []
        for control in window.descendants():
            try:
                info = control.element_info
                if ((info.control_type or "").lower() in {"edit", "document"}
                        and not re.search(r"contrase|password", info.name or "", re.I)):
                    edits.append(control)
            except Exception:
                continue
        if not edits:
            raise ValueError("No se encontró un campo de texto editable.")
        control = edits[0]
        # El Bloc de notas moderno expone un control Document, no Edit.
        if hasattr(control, "set_edit_text"):
            control.set_edit_text(text)
            time.sleep(0.2)
            current = control.window_text()
        else:
            control.iface_value.SetValue(text)
            time.sleep(0.2)
            current = control.iface_value.CurrentValue
        if text not in (current or ""):
            raise OSError("La escritura no se pudo verificar en el control.")
        return {"app": app, "estado": "texto escrito y verificado", "caracteres": len(text)}
    finally:
        try:
            comtypes.CoUninitialize()
        except Exception:
            pass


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
    "ui.set_text": tool_ui_set_text,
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
            return self._send(200, {"ok": True, "version": VERSION, "apps": sorted(ALLOWED_APPS),
                                    "appCatalog": app_metadata(), "tools": sorted(TOOLS)})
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
            result = TOOLS[tool](payload.get("args") or {})
            return self._send(200, {"ok": True, "tool": tool, "result": result})
        except PermissionError as error:
            return self._send(403, {"ok": False, "error": str(error)})
        except (ValueError, FileNotFoundError) as error:
            return self._send(400, {"ok": False, "error": str(error)})
        except Exception as error:
            return self._send(500, {"ok": False, "error": f"Error del agente: {type(error).__name__}"})


def main():
    roots = allowed_roots()
    print(f"JARVIS Desktop Agent {VERSION}")
    print(f"Escuchando en http://{HOST}:{PORT}")
    print(f"Token de vinculación: {TOKEN_FILE}")
    print("Directorios permitidos:")
    for root in roots:
        print(f"  - {root}")
    server = ThreadingHTTPServer((HOST, PORT), Handler)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
