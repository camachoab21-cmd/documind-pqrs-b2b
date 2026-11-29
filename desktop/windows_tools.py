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


def app_paths():
    root = windows_dir()
    # ProgramFiles puede estar redirigido. Las rutas son seleccionadas localmente,
    # nunca por documentos, solicitudes JSON o respuestas de modelos.
    import winreg
    with winreg.OpenKey(winreg.HKEY_LOCAL_MACHINE, r"SOFTWARE\Microsoft\Windows\CurrentVersion") as key:
        program_files = Path(winreg.QueryValueEx(key, "ProgramFilesDir")[0])
    program_files_x86 = Path(os.environ.get("ProgramFiles(x86)") or program_files)
    vscode_candidates = [
        program_files / "Microsoft VS Code" / "Code.exe",
        program_files_x86 / "Microsoft VS Code" / "Code.exe",
        Path(os.environ.get("LOCALAPPDATA", "")) / "Programs" / "Microsoft VS Code" / "Code.exe",
    ]
    edge_candidates = [
        program_files_x86 / "Microsoft" / "Edge" / "Application" / "msedge.exe",
        program_files / "Microsoft" / "Edge" / "Application" / "msedge.exe",
    ]
    return {"calculator": root / "System32" / "calc.exe",
            "notepad": root / "System32" / "notepad.exe",
            "explorer": root / "explorer.exe",
            "vscode": next((path for path in vscode_candidates if path.is_file()), vscode_candidates[0]),
            "edge": next((path for path in edge_candidates if path.is_file()), edge_candidates[0])}, program_files


def windows():
    user, kernel = dll("user32"), dll("kernel32")
    process_open = fn(kernel, "OpenProcess", w.HANDLE, w.DWORD, w.BOOL, w.DWORD)
    process_path = fn(kernel, "QueryFullProcessImageNameW", w.BOOL, w.HANDLE, w.DWORD,
                      w.LPWSTR, ctypes.POINTER(w.DWORD))
    close = fn(kernel, "CloseHandle", w.BOOL, w.HANDLE)
    callback = ctypes.WINFUNCTYPE(w.BOOL, w.HWND, w.LPARAM)
    process_id = fn(user, "GetWindowThreadProcessId", w.DWORD, w.HWND, ctypes.POINTER(w.DWORD))
    visible = fn(user, "IsWindowVisible", w.BOOL, w.HWND)
    paths, program_files = app_paths()
    known = {path: app for app, path in paths.items()}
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
        executable = parts[-1].lower()
        if package.startswith("microsoft.windowscalculator_") and executable in {"calculatorapp.exe", "calculator.exe"}:
            return "calculator"
        if package.startswith("microsoft.windowsnotepad_") and executable == "notepad.exe":
            return "notepad"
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
    paths, _ = app_paths()
    exe = paths[app]
    if not exe.is_file():
        raise ValueError("La aplicación no está instalada en la ruta permitida.")
    # Ningún argumento procede de la solicitud. Para Edge se usa una carpeta
    # exclusiva seleccionada por la CLI; nunca se abre un perfil del usuario.
    if app == "edge":
        import tempfile
        profile = tempfile.mkdtemp(prefix="jarvis-edge-")
        args = ["--inprivate", "--no-first-run", "--disable-extensions",
                "--user-data-dir=" + profile, "about:blank"]
    else:
        args = {"vscode":["--new-window", "--disable-extensions"]}.get(app, [])
    before = windows()
    process = subprocess.Popen([str(exe), *args], cwd=str(windows_dir()), shell=False,
                               stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    for _ in range(20):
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
