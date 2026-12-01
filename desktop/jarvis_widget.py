"""Widget flotante nativo de Windows para JARVIS.

Vive en su propio proceso: minimizar o cerrar la página web de DocuMind no
termina la sesión del asistente. La escucha solo se activa después de una
acción explícita en el widget y se anuncia con un indicador visible.
"""
from __future__ import annotations

import json
import os
from pathlib import Path
import re
import threading
import time
import urllib.error
import urllib.request
import webbrowser

import tkinter as tk
from tkinter import messagebox

ROOT = Path(__file__).resolve().parent
CONFIG_PATH = Path(os.environ.get("LOCALAPPDATA", "")) / "DocumindJarvis" / "config.json"
USER_TOKEN_PATH = CONFIG_PATH.parent / "user_token"


def load_config():
    try:
        return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {}


CONFIG = load_config()
BACKEND_URL = str(CONFIG.get("backendUrl") or "http://127.0.0.1:5000").rstrip("/")
FRONTEND_URL = str(CONFIG.get("frontendUrl") or "http://127.0.0.1:5173").rstrip("/")
AGENT_PORT = int(os.environ.get("JARVIS_DESKTOP_PORT", "8765"))
AGENT_URL = f"http://127.0.0.1:{AGENT_PORT}"


def agent_token():
    env = os.environ.get("JARVIS_DESKTOP_TOKEN", "").strip()
    if env:
        return env
    try:
        return (ROOT / ".agent_token").read_text(encoding="utf-8").strip()
    except OSError:
        return ""


def http_json(url, method="GET", body=None, headers=None, timeout=12):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    request = urllib.request.Request(url, data=data, method=method)
    request.add_header("Content-Type", "application/json")
    for key, value in (headers or {}).items():
        request.add_header(key, value)
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return response.status, json.loads(response.read().decode("utf-8") or "{}")


def protect(value: str) -> bytes:
    try:
        import win32crypt
        return win32crypt.CryptProtectData(value.encode("utf-8"), "JARVIS user token", None, None, None, 0)[1]
    except Exception:
        return value.encode("utf-8")


def unprotect(data: bytes) -> str:
    try:
        import win32crypt
        return win32crypt.CryptUnprotectData(data, None, None, None, 0)[1].decode("utf-8")
    except Exception:
        return data.decode("utf-8", "ignore")


def stored_token():
    try:
        return unprotect(USER_TOKEN_PATH.read_bytes()).strip()
    except OSError:
        return ""


def save_token(token: str):
    USER_TOKEN_PATH.parent.mkdir(parents=True, exist_ok=True)
    USER_TOKEN_PATH.write_bytes(protect(token))


class Widget(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title("JARVIS · DocuMind")
        self.attributes("-topmost", True)
        self.geometry("320x300+40+40")
        self.resizable(False, False)
        self.configure(bg="#050914")
        self.user_token = stored_token()
        self.confirmation_id = None
        self.pending_text = None
        self.pending_plan = None
        self.muted = False
        self.listening = False
        self.compact = False
        self.wake_mode = False
        self.recognizer = None
        self.voice = None
        self._build()
        self.after(150, self.refresh_status)
        self.protocol("WM_DELETE_WINDOW", self.leave)

    def _build(self):
        self.canvas = tk.Canvas(self, width=64, height=64, bg="#050914", highlightthickness=0)
        self.canvas.pack(pady=(8, 2))
        self.orb = [
            self.canvas.create_oval(8, 8, 56, 56, fill="#0f172a", outline=""),
            self.canvas.create_oval(16, 16, 48, 48, fill="#1e293b", outline=""),
            self.canvas.create_oval(24, 24, 40, 40, fill="#5ee6a8", outline=""),
        ]
        tk.Label(self, text="JARVIS · DOCUMIND", bg="#050914", fg="#e2e8f0",
                 font=("Segoe UI", 10, "bold")).pack()
        self.status = tk.Label(self, text="Conectando…", bg="#050914", fg="#5ee6a8",
                               font=("Segoe UI", 9), wraplength=290)
        self.status.pack(pady=2)
        self.hint = tk.Label(self, text="", bg="#050914", fg="#fbbf24",
                             font=("Segoe UI", 8), wraplength=290)
        self.hint.pack()
        row = tk.Frame(self, bg="#050914")
        row.pack(pady=4)
        tk.Button(row, text="Mic", width=6, command=self.toggle_mic).pack(side="left", padx=2)
        tk.Button(row, text="JARVIS", width=7, command=self.toggle_wake).pack(side="left", padx=2)
        tk.Button(row, text="Silenciar", width=8, command=self.toggle_mute).pack(side="left", padx=2)
        row2 = tk.Frame(self, bg="#050914")
        row2.pack(pady=2)
        self.entry = tk.Entry(row2, width=24, bg="#0b1224", fg="#e2e8f0", insertbackground="#e2e8f0")
        self.entry.pack(side="left", padx=2)
        self.entry.bind("<Return>", lambda _event: self.send_text())
        tk.Button(row2, text="Enviar", width=6, command=self.send_text).pack(side="left", padx=2)
        row3 = tk.Frame(self, bg="#050914")
        row3.pack(pady=2)
        tk.Button(row3, text="Detener", width=8, command=self.stop).pack(side="left", padx=2)
        tk.Button(row3, text="Minimizar", width=9, command=self.toggle_compact).pack(side="left", padx=2)
        tk.Button(row3, text="Abrir web", width=9, command=self.open_web).pack(side="left", padx=2)
        self.confirm_row = tk.Frame(self, bg="#050914")
        self.confirm_row.pack(pady=2)
        tk.Button(self.confirm_row, text="Confirmar", width=10, command=self.confirm).pack(side="left", padx=2)
        tk.Button(self.confirm_row, text="Rechazar", width=9, command=self.reject).pack(side="left", padx=2)
        self.confirm_row.pack_forget()
        tk.Button(self, text="Salir del widget", command=self.leave, bg="#1e293b", fg="#e2e8f0").pack(pady=(2, 6))

    def set_status(self, text, color="#5ee6a8", hint=""):
        self.status.configure(text=text, fg=color)
        self.hint.configure(text=hint)
        self.orb[-1].configure(fill=color)

    def refresh_status(self):
        token = agent_token()
        if not token:
            self.set_status("Agente sin vincular", "#fbbf24")
        else:
            try:
                headers = {"X-Jarvis-Token": token, "Host": f"127.0.0.1:{AGENT_PORT}"}
                _code, data = http_json(AGENT_URL + "/health", headers=headers, timeout=3)
                tools = len(data.get("tools") or [])
                self.set_status(f"Activo · {tools} herramientas" + (" · ESCUCHANDO" if self.listening else ""),
                                "#fb7185" if self.listening else "#5ee6a8")
            except Exception:
                self.set_status("Agente local no disponible", "#fb7185")
        self.after(3000, self.refresh_status)

    def open_web(self):
        if FRONTEND_URL.startswith(("http://", "https://")):
            webbrowser.open(FRONTEND_URL + "/jarvis")

    def toggle_compact(self):
        self.compact = not self.compact
        if self.compact:
            self.geometry("120x120+40+40")
        else:
            self.geometry("320x300+40+40")

    def toggle_mute(self):
        self.muted = not self.muted
        self.set_status(("Silenciado · " if self.muted else "") + self.status.cget("text"))

    def leave(self):
        self.stop_listening()
        self.destroy()

    def ensure_login(self):
        if self.user_token:
            return True
        dialog = tk.Toplevel(self)
        dialog.title("Conectar usuario de DocuMind")
        dialog.attributes("-topmost", True)
        dialog.configure(bg="#050914")
        tk.Label(dialog, text="Correo", bg="#050914", fg="#e2e8f0").pack(padx=12, pady=4)
        email = tk.Entry(dialog, width=34)
        email.pack(padx=12)
        tk.Label(dialog, text="Contraseña", bg="#050914", fg="#e2e8f0").pack(padx=12, pady=4)
        password = tk.Entry(dialog, width=34, show="*")
        password.pack(padx=12)

        def connect():
            try:
                _code, data = http_json(BACKEND_URL + "/api/auth/login", "POST",
                                        {"email": email.get().strip(), "password": password.get()})
                token = data.get("token")
                if not token:
                    raise ValueError("El servidor no devolvió un token.")
                save_token(token)
                self.user_token = token
                dialog.destroy()
            except Exception as error:
                messagebox.showerror("JARVIS", f"No se pudo conectar: {error}", parent=dialog)

        tk.Button(dialog, text="Conectar", command=connect).pack(pady=12)
        return False

    def speak(self, text):
        if self.muted or not text:
            return
        try:
            if self.voice is None:
                import win32com.client
                self.voice = win32com.client.Dispatch("SAPI.SpVoice")
            self.voice.Speak(str(text)[:1200], 2)
        except Exception as error:
            self.set_status("Síntesis de voz no disponible", "#fb7185", str(error)[:120])

    def cancel_speech(self):
        if self.voice is not None:
            try:
                self.voice.Speak("", 2)
            except Exception:
                pass

    def send_text(self):
        text = self.entry.get().strip()
        self.entry.delete(0, "end")
        if text:
            self.execute(text)

    def execute(self, text, spoken=False):
        if not self.ensure_login():
            return
        self.cancel_speech()
        headers = {"Authorization": "Bearer " + self.user_token}
        body = {"text": text, "provider": "auto", "cloudConsent": False}
        if self.confirmation_id:
            body["confirmationId"] = self.confirmation_id
        try:
            status, data = http_json(BACKEND_URL + "/api/jarvis/run", "POST", body, headers, timeout=180)
            self.confirmation_id = None
            self.pending_text = None
            self.confirm_row.pack_forget()
            answer = str(data.get("answer") or data.get("mensaje") or "").strip()
            self.set_status("Respuesta lista", "#5ee6a8")
            if answer:
                self.show_answer(answer)
                if spoken:
                    self.speak(answer)
        except urllib.error.HTTPError as error:
            if error.code == 202:
                payload = json.loads(error.read().decode("utf-8") or "{}")
                confirmation = payload.get("confirmation") or {}
                self.confirmation_id = confirmation.get("id") or payload.get("confirmationId") or payload.get("confirmacionId")
                self.pending_plan = payload.get("steps") or payload.get("pasos")
                self.pending_text = text
                self.confirm_row.pack()
                self.set_status("Confirmación requerida", "#fbbf24", str((confirmation.get("summary") or payload.get("mensaje") or ""))[:180])
                if spoken and payload.get("mensaje"):
                    self.speak(str(payload["mensaje"]))
            else:
                self.set_status(f"Error {error.code}", "#fb7185")
        except Exception as error:
            self.set_status("No se pudo ejecutar", "#fb7185", str(error)[:160])

    def show_answer(self, answer):
        if not hasattr(self, "answer_box"):
            self.answer_box = tk.Text(self, height=4, width=38, bg="#0b1224", fg="#e2e8f0", wrap="word")
            self.answer_box.pack(padx=8, pady=2, fill="both")
        self.answer_box.delete("1.0", "end")
        self.answer_box.insert("1.0", answer[:1500])

    def confirm(self):
        if self.confirmation_id:
            self.execute(self.pending_text or "Confirmar la operación pendiente.")

    def reject(self):
        self.confirmation_id = None
        self.pending_text = None
        self.confirm_row.pack_forget()
        self.set_status("Operación rechazada")

    def stop(self):
        self.cancel_speech()
        self.stop_listening()
        if self.user_token:
            try:
                http_json(BACKEND_URL + "/api/jarvis/cancel", "POST", {},
                          {"Authorization": "Bearer " + self.user_token}, timeout=5)
            except Exception:
                pass
        self.set_status("Operaciones detenidas", "#fb7185")

    # --- Voz: reconocimiento SAPI local, solo mientras la sesión está autorizada ---
    def toggle_mic(self):
        if self.listening:
            self.stop_listening()
        else:
            self.wake_mode = False
            self.start_listening()

    def toggle_wake(self):
        self.wake_mode = not self.wake_mode
        if self.listening:
            self.stop_listening()
        self.start_listening()

    def start_listening(self):
        if self.listening:
            return
        if not self.ensure_login():
            return
        self.listening = True
        self.set_status("Escuchando · pulsa Detener", "#fb7185",
                        "Palabra JARVIS activa" if self.wake_mode else "Di tu instrucción en voz alta")
        threading.Thread(target=self._listen_loop, daemon=True).start()

    def stop_listening(self):
        self.listening = False
        if self.recognizer is not None:
            try:
                self.recognizer.DictationSetState(0)
            except Exception:
                pass
            self.recognizer = None
        self.set_status("Escucha desactivada", "#5ee6a8")

    def _listen_loop(self):
        import pythoncom
        import win32com.client
        pythoncom.CoInitialize()
        widget = self

        class Events:
            def OnRecognition(self, *args):
                try:
                    phrase = args[-1].PhraseInfo.GetText().strip()
                except Exception:
                    return
                if not phrase or not widget.listening:
                    return
                if widget.wake_mode:
                    match = re.match(r"^jarvis\b[\s,:;.!-]*(.*)$", phrase, re.I)
                    if not match:
                        return
                    phrase = match.group(1).strip()
                    if not phrase:
                        return
                widget.after(0, lambda: widget._on_spoken(phrase))

        try:
            recognizer_base = win32com.client.Dispatch("SAPI.SpSharedRecognizer").CreateRecoContext()
            context = win32com.client.DispatchWithEvents(recognizer_base, Events)
            grammar = context.CreateGrammar()
            grammar.DictationLoad("")
            grammar.DictationSetState(1)
            self.recognizer = grammar
            while self.listening:
                pythoncom.PumpWaitingMessages()
                time.sleep(0.03)
        except Exception as error:
            self.after(0, lambda: self.set_status("Micrófono no disponible", "#fb7185", str(error)[:140]))
        finally:
            self.listening = False
            pythoncom.CoUninitialize()

    def _on_spoken(self, phrase):
        self.set_status("Instrucción reconocida", "#fbbf24", phrase[:160])
        self.execute(phrase, spoken=True)


if __name__ == "__main__":
    Widget().mainloop()
