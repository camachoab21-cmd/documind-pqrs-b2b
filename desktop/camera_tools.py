"""Captura única de cámara con indicador visible y detención explícita."""
from __future__ import annotations

import os
from pathlib import Path
import tempfile
import threading
import time

import safe_files
import windows_tools

LABEL = "JARVIS: CÁMARA EN USO"


class Indicator:
    """Ventana mínima de aviso; el botón Detener solo solicita la parada."""

    def __init__(self, register):
        self._register = register
        self.stop_requested = threading.Event()
        self.closed = threading.Event()
        self.info = {}
        self.error = None
        self._thread = threading.Thread(
            target=self._run, daemon=True, name="jarvis-camera-indicator")

    def start(self):
        self._thread.start()
        deadline = time.time() + 5
        while time.time() < deadline:
            if self.info:
                return
            if self.error or not self._thread.is_alive():
                break
            time.sleep(0.02)
        raise ValueError("No se pudo mostrar el indicador visible de la cámara; no se capturó nada.")

    def wait_closed(self, timeout=3):
        self.stop_requested.set()
        self.closed.wait(timeout)
        return self.closed.is_set()

    def _run(self):
        root = None
        try:
            import tkinter as tk
            root = tk.Tk()
            root.title("JARVIS")
            root.geometry("340x88+80+80")
            root.resizable(False, False)
            root.attributes("-topmost", True)
            root.configure(bg="black")
            label = tk.Label(root, text=LABEL, fg="white", bg="black",
                             font=("Segoe UI", 13, "bold"))
            label.pack(expand=True, fill="both")
            button = tk.Button(root, text="Detener", command=self.stop_requested.set,
                               bg="#b91c1c", fg="white", font=("Segoe UI", 10, "bold"))
            button.pack(fill="x")
            root.update()

            self.info = {
                "handle": int(root.winfo_id()),
                "pid": os.getpid(),
                "identity": windows_tools.process_identity(os.getpid()),
                "opened": time.time(),
                "estado": "visible",
            }
            self._register(dict(self.info))

            def poll():
                if self.stop_requested.is_set():
                    root.destroy()
                    return
                root.after(100, poll)

            root.after(100, poll)
            root.mainloop()
        except Exception as error:
            self.error = error
        finally:
            if root is not None:
                try:
                    root.destroy()
                except Exception:
                    pass
            self.closed.set()


def _write_unique(session, data):
    """Escribe un JPEG nuevo bajo %TEMP%\\documind-jarvis\\camera sin sobrescribir."""
    directory = Path(tempfile.gettempdir()).resolve() / "documind-jarvis" / "camera"
    directory.mkdir(parents=True, exist_ok=True)
    directory = safe_files.fixed_local_path(directory)
    with safe_files.pinned(directory):
        fd, name = tempfile.mkstemp(prefix=f"{session}_", suffix=".jpg", dir=str(directory))
        path = Path(name)
        try:
            with os.fdopen(fd, "wb") as file:
                file.write(data)
                file.flush()
                os.fsync(file.fileno())
        except BaseException:
            path.unlink(missing_ok=True)
            raise
    return path


def capture_once(session, register_indicator):
    """Toma una imagen del índice 0. Si falla, no crea ni simula archivos."""
    try:
        import cv2
    except ImportError:
        raise ValueError(
            "La captura de cámara requiere opencv-python en el agente; no se simuló ninguna imagen.")

    cap = None
    indicator = None
    try:
        cap = cv2.VideoCapture(0)
        if not cap.isOpened():
            raise ValueError(
                "No hay cámara disponible en el índice 0 o Windows no permite abrirla; "
                "no se simuló ninguna imagen.")

        indicator = Indicator(register_indicator)
        indicator.start()
        if indicator.stop_requested.is_set():
            raise ValueError("Captura detenida antes de leer la cámara; no se guardó ninguna imagen.")

        ok, frame = cap.read()
        if indicator.error:
            raise ValueError("El indicador visible falló; la captura se canceló.")
        if indicator.stop_requested.is_set():
            raise ValueError("Captura detenida por el usuario; no se guardó ninguna imagen.")
        if not ok or frame is None:
            raise ValueError("La cámara no entregó una imagen; no se guardó ningún archivo.")

        encoded, buffer = cv2.imencode(".jpg", frame)
        if not encoded:
            raise ValueError("La imagen capturada no se pudo codificar; no se guardó ningún archivo.")

        path = _write_unique(session, buffer.tobytes())
        return {
            "archivo": str(path),
            "nombre": path.name,
            "bytes": int(len(buffer)),
            "camara": 0,
            "sesion": session,
            "indicador": {
                "estado": "cerrado",
                "handle": indicator.info.get("handle"),
                "pid": indicator.info.get("pid"),
            },
        }
    finally:
        if cap is not None:
            cap.release()
        if indicator is not None:
            indicator.wait_closed()
