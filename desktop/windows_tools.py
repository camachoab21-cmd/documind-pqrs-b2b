"""Consultas de Windows de solo lectura y operaciones sobre aplicaciones permitidas."""
import ctypes
from ctypes import wintypes as w
import os
from pathlib import Path
import shutil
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


def launch(app):
    catalog, _ = app_catalog()
    spec = catalog.get(app)
    if not spec:
        raise PermissionError("Aplicación no autorizada.")
    if not app_installed(spec):
        raise ValueError("La aplicación no está instalada en la ruta permitida.")
    # Ningún argumento procede de la solicitud. Los navegadores usan sesiones
    # aisladas; nunca se abre un perfil personal del usuario.
    args = list(spec["args"])
    if app in {"edge", "chrome"}:
        import tempfile
        args.append("--user-data-dir=" + tempfile.mkdtemp(prefix="jarvis-browser-"))
    if spec["kind"] == "uwp":
        command = [str(windows_dir() / "explorer.exe"), "shell:AppsFolder\\" + spec["target"]]
    else:
        command = [spec["target"], *args]
    before = windows()
    process = subprocess.Popen(command, cwd=str(windows_dir()), shell=False,
                               stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(25):
        for handle, (name, pid) in windows().items():
            if name == app and before.get(handle) != (name, pid):
                return {"app": app, "estado": "ventana nueva visible", "pid": pid}, (handle, name, pid)
        time.sleep(0.1)
    return {"app": app, "estado": "inicio solicitado, ventana nueva sin verificar",
            "pid_lanzador": process.pid}, None


def interact(entry, operation):
    handle, app, pid = entry
    if windows().get(handle) != (app, pid):
        raise ValueError("La ventana de esta sesión ya no existe.")
    user = dll("user32")
    if operation == "app.focus":
        fn(user, "SetForegroundWindow", w.BOOL, w.HWND)(handle)
        if fn(user, "GetForegroundWindow", w.HWND)() != handle:
            raise PermissionError("Windows no concedió el cambio de foco.")
    else:
        if app != "calculator":
            raise PermissionError("Solo se cierra Calculadora, que no edita documentos.")
        if not fn(user, "PostMessageW", w.BOOL, w.HWND, w.UINT, w.WPARAM, w.LPARAM)(handle, 0x10, 0, 0):
            raise PermissionError("Windows rechazó el cierre.")
        for _ in range(10):
            if windows().get(handle) != (app, pid):
                break
            time.sleep(0.1)
        else:
            raise OSError("El cierre no se pudo verificar.")
    return {"app": app, "estado": "en primer plano" if operation == "app.focus" else "cerrada"}
