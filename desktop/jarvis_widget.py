"""Widget flotante nativo de Windows para JARVIS.

Ventana compacta siempre visible que muestra el estado real del agente local
(loopback 127.0.0.1:8765) y abre DocuMind en el navegador del usuario.
No expone servicios a Internet ni solicita permisos elevados.
"""
from __future__ import annotations

import json
import math
import os
from pathlib import Path
import threading
import tkinter as tk
import urllib.request
import webbrowser

BASE = Path(__file__).resolve().parent
CONFIG = BASE / 'config.json'


def leer_config() -> dict:
    try:
        return json.loads(CONFIG.read_text(encoding='utf-8'))
    except Exception:
        return {}


def token_local() -> str:
    valor = os.environ.get('JARVIS_DESKTOP_TOKEN', '').strip()
    if valor:
        return valor
    try:
        return (BASE / '.agent_token').read_text(encoding='utf-8').strip()
    except Exception:
        return ''


def estado_agente() -> tuple[str, str]:
    puerto = os.environ.get('JARVIS_DESKTOP_PORT', '8765')
    token = token_local()
    if not token:
        return 'sin-token', 'Agente sin vincular'
    request = urllib.request.Request(
        f'http://127.0.0.1:{puerto}/health',
        headers={'X-Jarvis-Token': token, 'Host': f'127.0.0.1:{puerto}'},
    )
    try:
        with urllib.request.urlopen(request, timeout=2) as response:
            datos = json.loads(response.read().decode('utf-8'))
        return 'ok', f"Activo · {datos.get('version', '1.0')} · {len(datos.get('tools', []))} herramientas"
    except Exception:
        return 'off', 'Agente local no disponible'


class Widget(tk.Tk):
    def __init__(self):
        super().__init__()
        self.cfg = leer_config()
        self.estado = ('off', 'Consultando…')
        self.fase = 0.0
        self.reducir = os.environ.get('JARVIS_REDUCE_MOTION', '') == '1'
        self.title('JARVIS')
        self.geometry('248x150')
        self.resizable(False, False)
        self.attributes('-topmost', True)
        self.configure(bg='#050914')
        self._construir()
        self.after(120, self._animar)
        threading.Thread(target=self._consultar, daemon=True).start()
        self.after(3000, self._consultar_async)

    def _construir(self):
        contenedor = tk.Frame(self, bg='#050914')
        contenedor.pack(fill='both', expand=True, padx=10, pady=10)
        self.lienzo = tk.Canvas(contenedor, width=64, height=64, bg='#050914', highlightthickness=0)
        self.lienzo.grid(row=0, column=0, rowspan=2, padx=(2, 10))
        self.lienzo.bind('<Button-1>', lambda _: self.abrir())
        self.orb = self.lienzo.create_oval(10, 10, 54, 54, outline='#67e8f9', width=2)
        self.orb_int = self.lienzo.create_oval(20, 20, 44, 44, outline='#3b82f6', width=1)
        self.orb_nuc = self.lienzo.create_oval(28, 28, 36, 36, fill='#67e8f9', outline='')
        tk.Label(contenedor, text='JARVIS · DOCUMIND', bg='#050914', fg='#c8dcf5',
                 font=('Segoe UI', 9, 'bold')).grid(row=0, column=1, sticky='w')
        self.etiqueta = tk.Label(contenedor, text='Consultando…', bg='#050914', fg='#8fb6dd',
                                 font=('Segoe UI', 8), wraplength=150, justify='left')
        self.etiqueta.grid(row=1, column=1, sticky='w')
        barra = tk.Frame(contenedor, bg='#050914')
        barra.grid(row=2, column=0, columnspan=2, sticky='we', pady=(8, 0))
        tk.Button(barra, text='Abrir', command=self.abrir, bg='#1d4ed8', fg='white',
                  relief='flat', font=('Segoe UI', 8, 'bold'), width=8).pack(side='left', padx=(0, 4))
        tk.Button(barra, text='Salir', command=self.destroy, bg='#17233b', fg='#c8dcf5',
                  relief='flat', font=('Segoe UI', 8), width=7).pack(side='left')

    def abrir(self):
        url = str(self.cfg.get('frontendUrl') or '').rstrip('/')
        if url.startswith(('https://', 'http://')):
            webbrowser.open(url + '/jarvis')

    def _consultar(self):
        self.estado = estado_agente()

    def _consultar_async(self):
        threading.Thread(target=self._consultar, daemon=True).start()
        self.after(3000, self._consultar_async)

    def _animar(self):
        clave, detalle = self.estado
        color = {'ok': '#5ee6a8', 'off': '#fb7185', 'sin-token': '#fbbf24'}.get(clave, '#67e8f9')
        self.etiqueta.configure(text=detalle, fg=color)
        self.lienzo.itemconfigure(self.orb, outline=color)
        if not self.reducir:
            self.fase += 0.09
            pulso = 2.2 * math.sin(self.fase)
            self.lienzo.coords(self.orb, 10 - pulso, 10 - pulso, 54 + pulso, 54 + pulso)
            self.lienzo.coords(self.orb_int, 20 + pulso / 2, 20 + pulso / 2, 44 - pulso / 2, 44 - pulso / 2)
            self.lienzo.itemconfigure(self.orb_nuc, fill=color)
        self.after(90, self._animar)


if __name__ == '__main__':
    Widget().mainloop()
