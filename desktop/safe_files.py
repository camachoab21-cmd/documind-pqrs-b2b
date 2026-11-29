"""Archivos de texto con directorios fijados por handle y sin sobrescritura."""
from contextlib import ExitStack, contextmanager
import ctypes
from ctypes import wintypes as w
import json
import os
from pathlib import Path
import re
import secrets
import stat

from windows_tools import dll, fn

MAX_BYTES = 48 * 1024
DANGEROUS = re.compile(r'[^\w .()-]', re.UNICODE)
DEVICES = re.compile(r'^(CON|PRN|AUX|NUL|COM[1-9¹²³]|LPT[1-9¹²³])$', re.I)


def component(name):
    if (not isinstance(name, str) or not 1 <= len(name) <= 100 or DANGEROUS.search(name)
            or name[0] in ". " or name[-1] in ". " or DEVICES.fullmatch(name.split(".")[0].rstrip())):
        raise ValueError("Nombre de archivo o carpeta no permitido.")
    return name


def text_name(name):
    name = component(name)
    if Path(name).suffix.lower() not in {".txt", ".md"}:
        raise ValueError("Solo se admiten documentos .txt y .md.")
    return name


def fixed_local_path(path):
    path = Path(path)
    if not path.is_absolute() or not re.fullmatch(r'[A-Za-z]:', path.drive) or ".." in path.parts:
        raise ValueError("Se requiere una ruta absoluta en un disco fijo local.")
    if any(":" in part or part.endswith((".", " ")) or DEVICES.fullmatch(part.split(".")[0].rstrip())
           for part in path.parts[1:]):
        raise ValueError("Ruta local no válida.")
    if dll("kernel32").GetDriveTypeW(path.anchor) != 3:
        raise ValueError("Seleccione un disco fijo local.")
    return path


def open_handle(path, access, *, directory=False):
    kernel = dll("kernel32")
    create = fn(kernel, "CreateFileW", w.HANDLE, w.LPCWSTR, w.DWORD, w.DWORD, w.LPVOID,
                w.DWORD, w.DWORD, w.HANDLE)
    flags = 0x00200000 | (0x02000000 if directory else 0)  # OPEN_REPARSE_POINT, BACKUP_SEMANTICS
    handle = create(str(path), access, 3 if directory else 1, None, 3, flags, None)
    if handle == ctypes.c_void_p(-1).value:
        raise ctypes.WinError(ctypes.get_last_error())
    close = fn(kernel, "CloseHandle", w.BOOL, w.HANDLE)
    try:
        attrs = (w.DWORD * 2)()  # FILE_ATTRIBUTE_TAG_INFO
        if not fn(kernel, "GetFileInformationByHandleEx", w.BOOL, w.HANDLE, ctypes.c_int,
                  w.LPVOID, w.DWORD)(handle, 9, attrs, ctypes.sizeof(attrs)):
            raise ctypes.WinError(ctypes.get_last_error())
        if bool(attrs[0] & 0x10) != directory or attrs[0] & 0x400:
            raise PermissionError("No se permiten enlaces ni puntos de reanálisis.")
        return handle
    except BaseException:
        close(handle)
        raise


@contextmanager
def pinned(directory):
    directory = fixed_local_path(directory)
    close = fn(dll("kernel32"), "CloseHandle", w.BOOL, w.HANDLE)
    with ExitStack() as stack:
        current = Path(directory.anchor)
        for part in directory.parts[1:]:
            current = current / part
            stack.callback(close, open_handle(current, 0x80, directory=True))
        yield directory


def read_text(path, limit=MAX_BYTES):
    import msvcrt
    with pinned(path.parent):
        handle = open_handle(path, 0x80000000)
        try:
            fd = msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY)
        except BaseException:
            fn(dll("kernel32"), "CloseHandle", w.BOOL, w.HANDLE)(handle)
            raise
        with os.fdopen(fd, "rb") as file:
            info = os.fstat(file.fileno())
            if not stat.S_ISREG(info.st_mode) or info.st_nlink != 1 or info.st_size > limit:
                raise ValueError("Se requiere un archivo normal sin enlaces dentro del límite.")
            data = file.read(limit + 1)
            if len(data) > limit or b"\0" in data:
                raise ValueError("Contenido binario o demasiado extenso.")
            return data.decode("utf-8-sig")


def new_file(path, content):
    data = content.encode("utf-8")
    if len(data) > MAX_BYTES or "\0" in content:
        raise ValueError("El documento debe ser texto UTF-8 de hasta 48 KiB.")
    with pinned(path.parent):
        temp = path.parent / (".jarvis-" + secrets.token_hex(16) + ".tmp")
        with temp.open("xb") as file:
            try:
                file.write(data)
                file.flush()
                os.fsync(file.fileno())
            except BaseException:
                file.close()
                temp.unlink(missing_ok=True)
                raise
        try:
            # En Windows rename es atómico y falla si el destino ya existe.
            temp.rename(path)
        finally:
            temp.unlink(missing_ok=True)
        return {"archivo": path.name, "bytes": len(data)}


def rename_file(source, target):
    import msvcrt
    with pinned(source.parent):
        handle = open_handle(source, 0x10000 | 0x80)  # DELETE para rename, READ_ATTRIBUTES
        try:
            fd = msvcrt.open_osfhandle(handle, os.O_RDONLY | os.O_BINARY)
        except BaseException:
            fn(dll("kernel32"), "CloseHandle", w.BOOL, w.HANDLE)(handle)
            raise
        with os.fdopen(fd, "rb") as file:
            if os.fstat(file.fileno()).st_nlink != 1:
                raise PermissionError("Se rechazó un documento con enlaces.")
            name = str(target)
            size = len(name.encode("utf-16-le"))
            class RenameInfo(ctypes.Structure):
                _fields_ = [("replace", w.BOOL), ("root", w.HANDLE), ("length", w.DWORD),
                            ("name", w.WCHAR * (size // 2 + 1))]
            info = RenameInfo(False, None, size, name)
            if not fn(dll("kernel32"), "SetFileInformationByHandle", w.BOOL, w.HANDLE,
                      ctypes.c_int, w.LPVOID, w.DWORD)(handle, 3, ctypes.byref(info), ctypes.sizeof(info)):
                raise ctypes.WinError(ctypes.get_last_error())
        return {"archivo": target.name}


def existing_folder(root, name):
    return root / component(name) if name else root


def request_file(path):
    path = fixed_local_path(path)
    if path.suffix.lower() != ".json":
        raise ValueError("Seleccione un archivo .json.")
    def unique(pairs):
        obj = {}
        for key, value in pairs:
            if key in obj:
                raise ValueError("Clave JSON repetida.")
            obj[key] = value
        return obj
    return json.loads(read_text(path, 8192), object_pairs_hook=unique)
