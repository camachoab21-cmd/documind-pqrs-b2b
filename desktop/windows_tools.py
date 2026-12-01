"""Consultas de Windows de solo lectura y operaciones sobre aplicaciones permitidas."""
import ctypes
from ctypes import wintypes as w
import os
from pathlib import Path
import re
import shutil
import tempfile
import time
import subprocess


def dll(name):
    if os.name != "nt":
        raise ValueError("Esta herramienta requiere Windows.")
    return ctypes.WinDLL(name, use_last_error=True)


def fn(lib, name, returns, *args):
    proc = getattr(lib, name)
    proc.restype, proc.argtypes = returns, list(args)
    return proc


def windows_dir():
    buf = ctypes.create_unicode_buffer(32768)
    count = dll("kernel32").GetWindowsDirectoryW(buf, len(buf))
    if not 0 < count < len(buf):
        raise OSError("No se pudo identificar Windows.")
    return Path(buf.value)


class Memory(ctypes.Structure):
    _fields_ = [("length", w.DWORD), ("load", w.DWORD)] + [
        (name, ctypes.c_ulonglong) for name in
        ("total", "available", "page_total", "page_free", "virtual_total", "virtual_free", "extended")]


class Power(ctypes.Structure):
    _fields_ = [(name, w.BYTE) for name in ("ac", "flags", "percent", "saving")] + [
        ("life", w.DWORD), ("full_life", w.DWORD)]


class Display(ctypes.Structure):
    _fields_ = [("size", w.DWORD), ("name", w.WCHAR * 32), ("description", w.WCHAR * 128),
                ("flags", w.DWORD), ("device_id", w.WCHAR * 128), ("key", w.WCHAR * 128)]


def system_status():
    import winreg
    kernel, user = dll("kernel32"), dll("user32")
    memory, power = Memory(), Power()
    memory.length = ctypes.sizeof(memory)
    got_memory = kernel.GlobalMemoryStatusEx(ctypes.byref(memory))
    got_power = kernel.GetSystemPowerStatus(ctypes.byref(power))
    with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"HARDWARE\DESCRIPTION\System\CentralProcessor\0") as key:
        cpu = winreg.QueryValueEx(key, "ProcessorNameString")[0].strip()
    graphics = set()
    for index in range(32):
        device = Display()
        device.size = ctypes.sizeof(device)
        if not user.EnumDisplayDevicesW(None, index, ctypes.byref(device), 0):
            break
        if device.flags & 1:
            graphics.add(device.description.strip())
    disk = shutil.disk_usage(windows_dir())
    return {"cpu": cpu, "procesadores_logicos": os.cpu_count(), "gpu_activa": sorted(graphics),
            "ram_total_bytes": memory.total if got_memory else None,
            "ram_disponible_bytes": memory.available if got_memory else None,
            "disco_sistema_libre_bytes": disk.free, "disco_sistema_total_bytes": disk.total,
            "bateria_porcentaje": power.percent if got_power and 0 <= power.percent <= 100 else None,
            "red_configurada": bool(user.GetSystemMetrics(63) & 1)}


def service_status():
    # Solo enumera el estado del servicio de hora. Sin privilegios de control.
    adv = dll("advapi32")
    open_manager = fn(adv, "OpenSCManagerW", w.HANDLE, w.LPCWSTR, w.LPCWSTR, w.DWORD)
    open_service = fn(adv, "OpenServiceW", w.HANDLE, w.HANDLE, w.LPCWSTR, w.DWORD)
    close = fn(adv, "CloseServiceHandle", w.BOOL, w.HANDLE)
    manager = open_manager(None, None, 1)
    if not manager:
        raise PermissionError("Windows no permite consultar servicios.")
    try:
        service = open_service(manager, "W32Time", 4)
        if not service:
            raise OSError("El servicio de hora no está disponible.")
        try:
            fields = (w.DWORD * 7)()
            if not fn(adv, "QueryServiceStatus", w.BOOL, w.HANDLE, ctypes.POINTER(w.DWORD))(service, fields):
                raise OSError("Windows no entregó el estado.")
            return {"servicio": "W32Time", "estado": {1:"detenido", 2:"iniciando", 3:"deteniéndose",
                    4:"ejecutando", 5:"reanudando", 6:"pausando", 7:"pausado"}.get(fields[1], "desconocido")}
        finally:
            close(service)
    finally:
        close(manager)


UWP_PACKAGES = {
    "camera": "microsoft.windowscamera_8wekyb3d8bbwe",
    "calculator": "microsoft.windowscalculator_8wekyb3d8bbwe",
    "notepad": "microsoft.windowsnotepad_8wekyb3d8bbwe",
    "settings": "windows.immersivecontrolpanel_cw5n1h2txyewy",
}


def _first_existing(candidates):
    for candidate in candidates:
        if candidate.is_file():
            return candidate
    return candidates[0]


def _extra_apps(program_files):
    """Aplicaciones adicionales autorizadas por el operador, nunca por el modelo."""
    catalog = {}
    raw = os.environ.get("JARVIS_APP_OVERRIDES", "").strip()
    if not raw:
        return catalog
    roots = [program_files, Path(os.environ.get("ProgramFiles(x86)") or program_files), windows_dir()]
    local = os.environ.get("LOCALAPPDATA")
    if local:
        roots.append(Path(local))
    for entry in raw.split(";"):
        if "=" not in entry:
            continue
        key, value = entry.split("=", 1)
        key, value = key.strip().lower(), value.strip().strip('"')
        if not re.fullmatch(r"[a-z0-9_]{2,24}", key) or not value:
            continue
        try:
            path = Path(value).resolve(strict=False)
        except OSError:
            continue
        if not any(path.is_relative_to(root.resolve(strict=False)) for root in roots):
            continue
        if path.suffix.lower() not in {".exe", ".com"}:
            continue
        catalog[key] = {"label": key, "kind": "exe", "target": str(path), "args": []}
    return catalog


def app_catalog():
    root = windows_dir()
    import winreg
    with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion") as key:
        program_files = Path(winreg.QueryValueEx(key, "ProgramFilesDir")[0])
    program_files_x86 = Path(os.environ.get("ProgramFiles(x86)") or program_files)
    catalog = {
        "camera": {"label": "Cámara de Windows", "kind": "uwp",
                   "target": UWP_PACKAGES["camera"] + "!App", "args": []},
        "calculator": {"label": "Calculadora", "kind": "uwp",
                       "target": UWP_PACKAGES["calculator"] + "!App", "args": []},
        # Se usa el ejecutable clásico: expone una ventana Win32 detectable por
        # UI Automation, a diferencia del contenedor ApplicationFrameHost.
        "notepad": {"label": "Bloc de notas", "kind": "exe",
                    "target": str(root / "System32" / "notepad.exe"), "args": []},
        "word": {"label": "Microsoft Word", "kind": "exe",
                 "target": str(_first_existing([
                     program_files / "Microsoft Office" / "root" / "Office16" / "WINWORD.EXE",
                     program_files_x86 / "Microsoft Office" / "root" / "Office16" / "WINWORD.EXE",
                     program_files / "Microsoft Office" / "Office16" / "WINWORD.EXE",
                 ])), "args": []},
        "explorer": {"label": "Explorador de archivos", "kind": "exe",
                     "target": str(root / "explorer.exe"), "args": []},
        "edge": {"label": "Microsoft Edge", "kind": "exe",
                 "target": str(_first_existing([
                     program_files_x86 / "Microsoft" / "Edge" / "Application" / "msedge.exe",
                     program_files / "Microsoft" / "Edge" / "Application" / "msedge.exe",
                 ])), "args": ["--inprivate", "--no-first-run", "--disable-extensions"]},
        "chrome": {"label": "Google Chrome", "kind": "exe",
                   "target": str(_first_existing([
                       program_files / "Google" / "Chrome" / "Application" / "chrome.exe",
                       program_files_x86 / "Google" / "Chrome" / "Application" / "chrome.exe",
                   ])), "args": ["--incognito", "--no-first-run", "--disable-extensions"]},
        "firefox": {"label": "Mozilla Firefox", "kind": "exe",
                    "target": str(_first_existing([
                        program_files / "Mozilla Firefox" / "firefox.exe",
                        program_files_x86 / "Mozilla Firefox" / "firefox.exe",
                    ])), "args": ["--private-window"]},
        "vscode": {"label": "Visual Studio Code", "kind": "exe",
                   "target": str(_first_existing([
                       program_files / "Microsoft VS Code" / "Code.exe",
                       program_files_x86 / "Microsoft VS Code" / "Code.exe",
                       Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Microsoft VS Code" / "Code.exe",
                   ])), "args": ["--new-window", "--disable-extensions"]},
        "settings": {"label": "Configuración de Windows", "kind": "uwp",
                     "target": UWP_PACKAGES["settings"] + "!App", "args": []},
    }
    catalog.update(_extra_apps(program_files))
    return catalog, program_files


def app_paths():
    catalog, program_files = app_catalog()
    paths = {key: Path(value["target"]) for key, value in catalog.items() if value["kind"] == "exe"}
    return paths, program_files


def app_installed(spec):
    if spec["kind"] == "uwp":
        # WindowsApps tiene ACL restringida: el registro de paquetes del usuario
        # es una fuente de verdad legible y no depende de elevación.
        # El nombre de familia incluye el publicador al final; el prefijo estable
        # en el registro es solo el nombre del paquete.
        package = spec["target"].split("!")[0].split("_")[0].lower()
        import winreg
        locations = [
            (winreg.HKEY_CURRENT_USER,
             r"Software\Classes\Local Settings\Software\Microsoft\Windows\CurrentVersion\AppModel\Repository\Packages"),
            (winreg.HKEY_LOCAL_MACHINE,
             r"SOFTWARE\Microsoft\Windows\CurrentVersion\Appx\AppxAllUserStore\Applications"),
        ]
        for root, path in locations:
            try:
                with winreg.OpenKey(root, path) as key:
                    for index in range(winreg.QueryInfoKey(key)[0]):
                        if winreg.EnumKey(key, index).lower().startswith(package + "_"):
                            return True
            except OSError:
                continue
        return False
    return Path(spec["target"]).is_file()


def windows():
    user, kernel = dll("user32"), dll("kernel32")
    process_open = fn(kernel, "OpenProcess", w.HANDLE, w.DWORD, w.BOOL, w.DWORD)
    process_path = fn(kernel, "QueryFullProcessImageNameW", w.BOOL, w.HANDLE, w.DWORD,
                      w.LPWSTR, ctypes.POINTER(w.DWORD))
    close = fn(kernel, "CloseHandle", w.BOOL, w.HANDLE)
    callback = ctypes.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
    process_id = fn(user, "GetWindowThreadProcessId", w.DWORD, w.HWND, ctypes.POINTER(w.DWORD))
    visible = fn(user, "IsWindowVisible", w.BOOL, w.HWND)
    catalog, program_files = app_catalog()
    known = {}
    for app, spec in catalog.items():
        if spec["kind"] == "exe":
            try:
                known[Path(spec["target"]).resolve()] = app
            except OSError:
                continue
    apps_path = program_files / "WindowsApps"
    result = {}

    def path_of(process_id_value):
        process = process_open(0x1000, False, process_id_value)
        if not process:
            return None
        try:
            size, buf = w.DWORD(32768), ctypes.create_unicode_buffer(32768)
            return Path(buf.value) if process_path(process, 0, buf, ctypes.byref(size)) else None
        finally:
            close(process)

    def app_of(path):
        if not path:
            return None
        app = known.get(path)
        if app:
            return app
        parts = path.relative_to(apps_path).parts if path.is_relative_to(apps_path) else ()
        if not parts:
            return None
        package = parts[0].lower()
        for app, uwp_package in UWP_PACKAGES.items():
            if package.startswith(uwp_package.split("_")[0] + "_"):
                return app
        return None

    @callback
    def visit(handle, _):
        if not visible(handle):
            return True
        pid = w.DWORD()
        process_id(handle, ctypes.byref(pid))
        path = path_of(pid.value)
        app = app_of(path)
        # Las aplicaciones UWP muestran la ventana en ApplicationFrameHost.
        # UI Automation permite resolver el proceso real sin confiar en el título.
        if not app and path and path.name.lower() == "applicationframehost.exe":
            try:
                from pywinauto import Desktop
                element = Desktop(backend="uia").window(handle=handle).element_info
                candidates = [int(element.process_id)]
                for child in element.children()[:12]:
                    candidates.append(int(child.process_id))
                    for nested in child.children()[:12]:
                        candidates.append(int(nested.process_id))
                for candidate in candidates:
                    resolved = app_of(path_of(candidate))
                    if resolved:
                        app, pid.value = resolved, candidate
                        break
            except Exception:
                app = None
        if app:
            result[int(handle)] = (app, int(pid.value))
        return True

    if not fn(user, "EnumWindows", w.BOOL, callback, w.LPARAM)(visit, 0):
        raise OSError("No fue posible inspeccionar las ventanas autorizadas.")
    return result


# Operaciones de limpieza. Solo actúan sobre PID registrados por una sesión de
# prueba con identidad verificada; nunca sobre procesos del sistema ni perfiles
# personales. La terminación se limita a apps con proceso por instancia.
TERMINATABLE_APPS = frozenset({"camera", "calculator", "notepad", "edge", "chrome", "firefox"})
CREATE_NO_WINDOW = 0x08000000
PROCESS_QUERY_LIMITED = 0x1000
WM_CLOSE = 0x0010
INDICATOR_TITLE = "JARVIS:"


def process_identity(pid):
    """Identidad de un PID (ruta resuelta y FILETIME de creación), o None."""
    kernel = dll("kernel32")
    open_process = fn(kernel, "OpenProcess", w.HANDLE, w.DWORD, w.BOOL, w.DWORD)
    query_name = fn(kernel, "QueryFullProcessImageNameW", w.BOOL, w.HANDLE, w.DWORD,
                    w.LPWSTR, ctypes.POINTER(w.DWORD))
    filetime_ptr = ctypes.POINTER(w.FILETIME)
    get_times = fn(kernel, "GetProcessTimes", w.BOOL, w.HANDLE, filetime_ptr,
                   filetime_ptr, filetime_ptr, filetime_ptr)
    close = fn(kernel, "CloseHandle", w.BOOL, w.HANDLE)
    handle = open_process(PROCESS_QUERY_LIMITED, False, int(pid))
    if not handle:
        return None
    try:
        buffer = ctypes.create_unicode_buffer(32768)
        size = w.DWORD(len(buffer))
        if not query_name(handle, 0, buffer, ctypes.byref(size)):
            return None
        created = w.FILETIME()
        unused = [w.FILETIME() for _ in range(3)]
        if not get_times(handle, ctypes.byref(created), ctypes.byref(unused[0]),
                         ctypes.byref(unused[1]), ctypes.byref(unused[2])):
            return None
        stamp = (created.dwHighDateTime << 32) | created.dwLowDateTime
        try:
            path = str(Path(buffer.value).resolve())
        except OSError:
            return None
        return {"ruta": path, "creado": int(stamp)}
    finally:
        close(handle)


def epoch_to_filetime(seconds):
    """Convierte epoch Unix (segundos) a FILETIME de Windows para comparar creación."""
    return int(seconds * 10_000_000) + 116444736000000000


def process_created_after(identity, epoch_seconds):
    """True solo si el proceso se creó después del inicio de la sesión de prueba."""
    return bool(identity) and identity.get("creado", 0) >= epoch_to_filetime(epoch_seconds)


def process_matches_app(app, identity):
    """Comprueba que el ejecutable pertenece a una app del catálogo cerrado."""
    catalog, program_files = app_catalog()
    spec = catalog.get(app)
    if not spec or not identity:
        return False
    try:
        path = Path(identity["ruta"]).resolve()
    except OSError:
        return False
    if spec["kind"] == "exe" and path == Path(spec["target"]).resolve():
        return True
    # System32\notepad.exe es un alias que Windows redirige a la app UWP; se
    # aceptan ambas formas para poder verificar el PID real de la ventana.
    package = UWP_PACKAGES.get(app, spec["target"].split("!")[0].split("_")[0].lower())
    apps = (program_files / "WindowsApps").resolve()
    if not path.is_relative_to(apps):
        return False
    parts = path.relative_to(apps).parts
    return bool(parts) and parts[0].lower().startswith(package.split("_")[0] + "_")


def verify_test_process(app, pid, identity, created_after=0):
    """Revalida identidad, antigüedad y app antes de cualquier terminación."""
    current = process_identity(pid)
    if not current or current != identity:
        raise PermissionError("La identidad del proceso registrado ya no coincide.")
    if created_after and not process_created_after(current, created_after):
        raise PermissionError("El proceso es anterior a la sesión de prueba.")
    if not process_matches_app(app, current):
        raise PermissionError("El proceso no pertenece a una aplicación autorizada.")
    return current


def terminate_test_process(app, pid, identity, created_after=0):
    """Termina solo un PID verificado como propiedad de la sesión de prueba."""
    verify_test_process(app, pid, identity, created_after)
    if app not in TERMINATABLE_APPS:
        raise PermissionError("Esta aplicación solo se cierra mediante su ventana.")
    # Un cierre graceful puede dejar el proceso en estado de salida. Se reintenta
    # siempre verificando de nuevo la identidad; nunca se actúa solo por PID.
    for _ in range(3):
        if process_identity(pid) is None:
            return {"app": app, "pid": pid, "estado": "terminado"}
        subprocess.run(["taskkill", "/PID", str(pid), "/T", "/F"],
                       stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL,
                       stderr=subprocess.DEVNULL, creationflags=CREATE_NO_WINDOW, timeout=15)
        time.sleep(0.3)
    if process_identity(pid):
        raise OSError("El proceso de prueba sigue activo tras la terminación.")
    return {"app": app, "pid": pid, "estado": "terminado"}


def release_process(app, pid, identity, created_after=0):
    """Libera un PID propiedad de la sesión aunque su ventana ya no esté visible."""
    if app not in TERMINATABLE_APPS:
        return {"app": app, "pid": pid, "estado": "sin terminación permitida"}
    verify_test_process(app, pid, identity, created_after)
    return terminate_test_process(app, pid, identity, created_after)


def window_alive(entry):
    handle, app, pid = entry
    return windows().get(handle) == (app, pid)


def indicator_alive(handle, pid):
    """Comprueba que el HWND sigue siendo el indicador visible del agente."""
    user = dll("user32")
    is_window = fn(user, "IsWindow", w.BOOL, w.HWND)
    get_pid = fn(user, "GetWindowThreadProcessId", w.DWORD, w.HWND, ctypes.POINTER(w.DWORD))
    get_text = fn(user, "GetWindowTextW", ctypes.c_int, w.HWND, w.LPWSTR, ctypes.c_int)
    if not is_window(int(handle)):
        return False
    current = w.DWORD()
    get_pid(int(handle), ctypes.byref(current))
    if current.value != int(pid):
        return False
    title = ctypes.create_unicode_buffer(256)
    get_text(int(handle), title, len(title))
    return title.value.startswith(INDICATOR_TITLE)


def close_indicator(handle, pid, identity=None):
    """Cierra el indicador sin terminar nunca el proceso del agente."""
    if identity is not None and process_identity(pid) != identity:
        raise PermissionError("El indicador ya no pertenece al proceso del agente.")
    if not indicator_alive(handle, pid):
        return {"estado": "ya cerrada", "handle": handle, "pid": pid}
    if not fn(dll("user32"), "PostMessageW", w.BOOL, w.HWND, w.UINT, w.WPARAM, w.LPARAM)(
            int(handle), WM_CLOSE, 0, 0):
        raise PermissionError("Windows rechazó el cierre del indicador.")
    for _ in range(20):
        if not indicator_alive(handle, pid):
            return {"estado": "cerrada", "handle": handle, "pid": pid}
        time.sleep(0.1)
    raise OSError("El indicador de la cámara no se cerró.")


def close_window(entry, identity=None, created_after=0, terminate=True):
    """Cierra una ventana registrada. Con identidad, verifica y libera su proceso."""
    handle, app, pid = entry
    if windows().get(handle) != (app, pid):
        return {"app": app, "estado": "ventana ya cerrada", "pid": pid, "handle": handle}
    current = verify_test_process(app, pid, identity, created_after) if identity else None
    if not fn(dll("user32"), "PostMessageW", w.BOOL, w.HWND, w.UINT, w.WPARAM, w.LPARAM)(handle, 0x10, 0, 0):
        raise PermissionError("Windows rechazó el cierre de la ventana.")
    closed = False
    for _ in range(20):
        if windows().get(handle) != (app, pid):
            closed = True
            break
        time.sleep(0.1)
    if not closed:
        if terminate and current:
            terminate_test_process(app, pid, identity, created_after)
            closed = True
        else:
            raise OSError("El cierre de la ventana no se pudo verificar.")
    if terminate and current and app in TERMINATABLE_APPS and process_identity(pid):
        terminate_test_process(app, pid, identity, created_after)
    return {"app": app, "estado": "cerrada", "pid": pid, "handle": handle,
            "proceso_activo": process_identity(pid) is not None}


def launch(app, session=None):
    catalog, _ = app_catalog()
    spec = catalog.get(app)
    if not spec:
        raise PermissionError("Aplicación no autorizada.")
    if not app_installed(spec):
        raise ValueError("La aplicación no está instalada en la ruta permitida.")
    # Ningún argumento procede de la solicitud. Los navegadores usan un perfil
    # temporal etiquetado con la sesión; nunca se abre un perfil personal.
    args = list(spec["args"])
    profile_dir = None
    if app in {"edge", "chrome"}:
        prefix = "jarvis-browser-" + (session + "-" if session else "")
        profile_dir = Path(tempfile.mkdtemp(prefix=prefix))
        args.append("--user-data-dir=" + str(profile_dir))
    if spec["kind"] == "uwp":
        command = [str(windows_dir() / "explorer.exe"), "shell:AppsFolder\\" + spec["target"]]
    else:
        command = [spec["target"], *args]
    before = windows()
    process = subprocess.Popen(command, cwd=str(windows_dir()), shell=False,
                               stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    entry = None
    for _ in range(25):
        for handle, (name, pid) in windows().items():
            if name == app and before.get(handle) != (name, pid):
                entry = (handle, name, pid)
                break
        if entry:
            break
        time.sleep(0.1)
    if entry:
        handle, name, pid = entry
        result = {"app": app, "estado": "ventana nueva visible", "pid": pid, "handle": handle}
    else:
        result = {"app": app, "estado": "inicio solicitado, ventana nueva sin verificar",
                  "pid_lanzador": process.pid}
    if session:
        result["sesion"] = session
    if profile_dir:
        result["perfil"] = str(profile_dir)
    return result, entry, profile_dir


def interact(entry, operation):
    handle, app, pid = entry
    if not window_alive(entry):
        raise ValueError("La ventana de esta sesión ya no existe.")
    if operation == "app.focus":
        fn(dll("user32"), "SetForegroundWindow", w.BOOL, w.HWND)(handle)
        if fn(dll("user32"), "GetForegroundWindow", w.HWND)() != handle:
            raise PermissionError("Windows no concedió el cambio de foco.")
        return {"app": app, "estado": "en primer plano"}
    if app not in app_catalog()[0]:
        raise PermissionError("Aplicación no autorizada para cierre.")
    # Sin etiqueta de sesión no hay identidad verificable: solo se solicita el
    # cierre graceful; nunca se terminate un proceso que pueda ser personal.
    return close_window(entry, terminate=False)


def remove_profile_dir(path):
    """Elimina solo un perfil temporal creado por JARVIS bajo TEMP."""
    try:
        candidate = Path(path).resolve()
    except (OSError, TypeError):
        raise PermissionError("Ruta de perfil no válida.")
    if candidate.parent != Path(tempfile.gettempdir()).resolve() or not candidate.name.startswith("jarvis-browser-"):
        raise PermissionError("El perfil no fue creado por JARVIS en TEMP.")
    shutil.rmtree(candidate, ignore_errors=True)
    return {"perfil": str(candidate), "eliminado": not candidate.exists()}


def remove_test_file(path):
    """Elimina solo documentos temporales con nombre generado por las pruebas."""
    candidate = Path(path)
    if not re.fullmatch(r"jarvis-[a-z0-9_-]{1,60}\.(txt|md)", candidate.name, re.I):
        raise PermissionError("El archivo no fue creado por una prueba de JARVIS.")
    candidate.unlink(missing_ok=True)
    return {"archivo": candidate.name, "eliminado": not candidate.exists()}
