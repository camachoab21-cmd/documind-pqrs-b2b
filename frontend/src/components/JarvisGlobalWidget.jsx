import React, { useCallback, useEffect, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { Activity, Bot, ChevronRight, CircleDot, Sparkles, X } from 'lucide-react';
import { jarvis } from '../services/jarvis';
import '../styles/jarvis-widget.css';

/**
 * Widget global de JARVIS dentro de DocuMind.
 * Solo se muestra a sesiones autenticadas y fuera de /jarvis para no duplicar
 * la interfaz completa. Toda la información que muestra procede del backend.
 */
export default function JarvisGlobalWidget() {
  const location = useLocation();
  const navigate = useNavigate();
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');

  const refresh = useCallback(async () => {
    try {
      const data = await jarvis.status();
      setStatus(data);
      setError('');
    } catch {
      setError('No se pudo consultar el estado real de JARVIS.');
    }
  }, []);

  useEffect(() => {
    if (!open) return undefined;
    refresh();
    const timer = window.setInterval(refresh, 30000);
    return () => window.clearInterval(timer);
  }, [open, refresh]);

  useEffect(() => {
    const atajo = (event) => {
      if (event.ctrlKey && event.shiftKey && event.key.toLowerCase() === 'j') {
        event.preventDefault();
        navigate('/jarvis');
      }
    };
    window.addEventListener('keydown', atajo);
    return () => window.removeEventListener('keydown', atajo);
  }, [navigate]);

  if (location.pathname.startsWith('/jarvis')) return null;

  const proveedores = status?.providers || {};
  const datos = [
    ['Base de datos', status?.database?.available !== false],
    ['Ollama local', !!proveedores.ollama?.available],
    ['Gemini', !!proveedores.gemini?.configured],
    ['Agente Windows', !!status?.desktop?.available],
  ];

  return (
    <div className={`jarvis-global-widget ${open ? 'is-open' : ''}`} data-estado={error ? 'error' : status?.active?.active ? 'active' : 'idle'}>
      {open ? (
        <section className="jarvis-global-panel" aria-label="JARVIS global">
          <header className="jarvis-global-head">
            <span className="jarvis-global-mark"><Sparkles className="h-4 w-4" aria-hidden="true" /></span>
            <div className="min-w-0 flex-1">
              <p className="jarvis-global-title">JARVIS · DocuMind</p>
              <p className="jarvis-global-sub">Asistente operativo autorizado</p>
            </div>
            <button type="button" onClick={() => setOpen(false)} aria-label="Cerrar widget JARVIS" className="jarvis-global-close"><X className="h-4 w-4" /></button>
          </header>

          <div className="jarvis-global-body">
            {error ? <p className="jarvis-global-error" role="alert">{error}</p> : null}
            <ul className="jarvis-global-status">
              {datos.map(([label, ok]) => (
                <li key={label}>
                  <CircleDot className={ok ? 'jarvis-global-ok' : 'jarvis-global-off'} aria-hidden="true" />
                  <span>{label}</span>
                  <strong>{ok ? 'OK' : 'OFF'}</strong>
                </li>
              ))}
            </ul>
            <p className="jarvis-global-hint">
              Las acciones sensibles se confirman en el servidor. Si no tienes agente Windows, la conversación y las consultas web siguen disponibles.
            </p>
          </div>

          <footer className="jarvis-global-foot">
            <button type="button" onClick={() => { setOpen(false); navigate('/jarvis'); }} className="jarvis-global-open">
              <Bot className="h-4 w-4" aria-hidden="true" /> Abrir JARVIS <ChevronRight className="h-4 w-4" aria-hidden="true" />
            </button>
            <button type="button" onClick={refresh} aria-label="Actualizar estado" className="jarvis-global-refresh"><Activity className="h-4 w-4" /></button>
          </footer>
        </section>
      ) : null}

      <button type="button" className="jarvis-global-orb" onClick={() => setOpen((value) => !value)}
        aria-label={open ? 'Cerrar JARVIS' : 'Abrir JARVIS'} aria-expanded={open}>
        <span className="jarvis-global-ring" />
        <span className="jarvis-global-core"><Bot className="h-5 w-5" strokeWidth={1.7} /></span>
        <span className="jarvis-global-dot" />
      </button>
      {!open ? <span className="jarvis-global-tip" aria-hidden="true">JARVIS · Ctrl+Shift+J</span> : null}
    </div>
  );
}
