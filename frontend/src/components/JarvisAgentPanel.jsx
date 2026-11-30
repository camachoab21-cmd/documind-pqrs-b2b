import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Check, Clipboard, Download, Monitor, RefreshCw, ShieldCheck, Trash2 } from 'lucide-react';
import { jarvis, messageFor } from '../services/jarvis';

/** Panel de vinculación del agente Windows de cada usuario. */
export default function JarvisAgentPanel() {
  const [dispositivos, setDispositivos] = useState([]);
  const [estado, setEstado] = useState(null);
  const [codigo, setCodigo] = useState('');
  const [entrada, setEntrada] = useState('');
  const [nombre, setNombre] = useState('Mi computador');
  const [token, setToken] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);

  const cargar = useCallback(async () => {
    try {
      const [lista, estadoActual] = await Promise.all([jarvis.agentDevices(), jarvis.agentStatus()]);
      setDispositivos(lista.dispositivos || []);
      setEstado(estadoActual);
      setError('');
    } catch (err) {
      setError(messageFor(err));
    }
  }, []);

  useEffect(() => { cargar(); }, [cargar]);

  const generarCodigo = async () => {
    setOcupado(true);
    try {
      const datos = await jarvis.agentPairing();
      setCodigo(datos.code || '');
      setEntrada('');
      setMensaje('Código generado. Descarga el instalador y pégalo cuando se solicite.');
      setError('');
    } catch (err) { setError(messageFor(err)); } finally { setOcupado(false); }
  };

  const descargar = async () => {
    try {
      const respuesta = await jarvis.agentInstaller();
      const url = URL.createObjectURL(new Blob([respuesta.data], { type: 'text/plain' }));
      const enlace = document.createElement('a');
      enlace.href = url;
      enlace.download = 'install-jarvis-agent.ps1';
      enlace.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
      setMensaje('Instalador descargado. Ejecútalo con PowerShell en tu computador.');
    } catch (err) { setError(messageFor(err)); }
  };

  const vincular = async (event) => {
    event.preventDefault();
    setOcupado(true);
    try {
      const datos = await jarvis.agentPair({ code: entrada.trim(), name: nombre.trim() || 'Mi computador' });
      setToken(datos.token || '');
      setCodigo('');
      setMensaje('Dispositivo vinculado. Copia el token y pégalo en el instalador; se muestra una sola vez.');
      await cargar();
    } catch (err) { setError(messageFor(err)); } finally { setOcupado(false); }
  };

  const revocar = async (id) => {
    setOcupado(true);
    try {
      await jarvis.agentRevoke(id);
      setToken('');
      setMensaje('Acceso revocado. El agente dejará de aceptar órdenes en cuestión de segundos.');
      await cargar();
    } catch (err) { setError(messageFor(err)); } finally { setOcupado(false); }
  };

  const copiar = async (texto, etiqueta) => {
    try {
      await navigator.clipboard.writeText(texto);
      setMensaje(`${etiqueta} copiado al portapapeles.`);
    } catch { setError('El navegador no permitió copiar al portapapeles.'); }
  };

  const probar = async () => {
    setOcupado(true);
    try {
      const datos = await jarvis.agentCommand({ tool: 'system.status', args: {} });
      setMensaje(`Orden encolada (${datos.id}). El agente responderá cuando esté en línea.`);
    } catch (err) { setError(messageFor(err)); } finally { setOcupado(false); }
  };

  return (
    <div className="space-y-3 text-xs">
      <div className="rounded-xl border border-[var(--color-border)] p-3">
        <p className="flex items-center gap-2 font-semibold"><Monitor className="h-4 w-4 text-[var(--color-accent)]" /> Mi PC · agente Windows</p>
        <p className="mt-1 text-[var(--color-text-muted)]">
          Cada usuario vincula su propio computador. El agente escucha solo en `127.0.0.1` y recibe órdenes por una conexión saliente autenticada; el servicio local nunca se expone a Internet.
        </p>
        <p className="mt-2 flex items-center gap-2" role="status">
          <ShieldCheck className={`h-4 w-4 ${estado?.available ? 'text-emerald-500' : 'text-amber-500'}`} />
          {estado?.available ? `En línea: ${estado.device?.name || 'dispositivo vinculado'}` : 'Sin agente en línea. La conversación y las consultas web siguen funcionando.'}
        </p>
      </div>

      {error ? <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2 text-rose-600 dark:text-rose-300" role="alert">{error}</p> : null}
      {mensaje ? <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 p-2 text-emerald-700 dark:text-emerald-300" role="status">{mensaje}</p> : null}

      <div className="space-y-2 rounded-xl border border-[var(--color-border)] p-3">
        <p className="font-semibold">1 · Descargar e instalar</p>
        <button type="button" onClick={descargar} className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-accent)] px-2.5 py-1.5 font-semibold text-white">
          <Download className="h-3.5 w-3.5" /> Descargar instalador
        </button>
        <p className="text-[var(--color-text-muted)]">
          En Windows: <code>powershell -ExecutionPolicy Bypass -File install-jarvis-agent.ps1</code>. Para actualizar, ejecuta el mismo archivo con <code>-Update</code>. Para desinstalar usa <code>desktop/uninstall_agent.ps1</code>.
        </p>
      </div>

      <div className="space-y-2 rounded-xl border border-[var(--color-border)] p-3">
        <p className="font-semibold">2 · Generar código de vinculación</p>
        <button type="button" disabled={ocupado} onClick={generarCodigo} className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 font-semibold disabled:opacity-40">
          <RefreshCw className="h-3.5 w-3.5" /> Generar código
        </button>
        {codigo ? (
          <div className="flex items-center gap-2 rounded-lg bg-[var(--color-bg-main)] p-2">
            <code className="flex-1 text-base font-bold tracking-[0.2em]">{codigo}</code>
            <button type="button" onClick={() => copiar(codigo, 'Código')} aria-label="Copiar código"><Clipboard className="h-4 w-4" /></button>
          </div>
        ) : null}
        <p className="text-[var(--color-text-muted)]">Válido 10 minutos y de un solo uso.</p>
      </div>

      <form onSubmit={vincular} className="space-y-2 rounded-xl border border-[var(--color-border)] p-3">
        <p className="font-semibold">3 · Vincular dispositivo</p>
        <input value={nombre} onChange={(event) => setNombre(event.target.value)} placeholder="Nombre del computador" aria-label="Nombre del dispositivo"
          className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-main)] px-2 py-1.5" />
        <input value={entrada} onChange={(event) => setEntrada(event.target.value)} placeholder="Código de 8 caracteres" aria-label="Código de vinculación" maxLength={8}
          className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-main)] px-2 py-1.5 font-mono uppercase" />
        <button type="submit" disabled={ocupado || entrada.trim().length !== 8} className="w-full rounded-lg bg-[var(--color-accent)] px-2 py-1.5 font-semibold text-white disabled:opacity-40">
          Vincular mi computador
        </button>
        {token ? (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2">
            <p className="flex items-center gap-1 font-semibold text-amber-700 dark:text-amber-300"><AlertTriangle className="h-3.5 w-3.5" /> Token único del dispositivo</p>
            <code className="mt-1 block break-all font-mono text-[10px]">{token}</code>
            <button type="button" onClick={() => copiar(token, 'Token')} className="mt-1 inline-flex items-center gap-1 rounded border border-[var(--color-border)] px-2 py-1"><Clipboard className="h-3 w-3" /> Copiar token</button>
          </div>
        ) : null}
      </form>

      <div className="space-y-2 rounded-xl border border-[var(--color-border)] p-3">
        <p className="flex items-center justify-between font-semibold">
          Dispositivos vinculados
          <button type="button" disabled={ocupado} onClick={probar} className="rounded border border-[var(--color-border)] px-2 py-1 text-[10px] disabled:opacity-40">Probar estado real</button>
        </p>
        {dispositivos.length === 0 ? <p className="text-[var(--color-text-muted)]">Aún no hay dispositivos vinculados.</p> : null}
        {dispositivos.map((dispositivo) => (
          <div key={dispositivo.id} className="flex items-center gap-2 rounded-lg border border-[var(--color-border)] p-2">
            <div className="min-w-0 flex-1">
              <p className="truncate font-semibold">{dispositivo.name}</p>
              <p className="text-[10px] text-[var(--color-text-muted)]">
                {dispositivo.status} · último acceso {dispositivo.lastSeenAt ? new Date(dispositivo.lastSeenAt).toLocaleString() : 'nunca'}
              </p>
            </div>
            {dispositivo.status === 'active' ? (
              <button type="button" disabled={ocupado} onClick={() => revocar(dispositivo.id)} aria-label={`Revocar ${dispositivo.name}`}
                className="rounded border border-rose-500/40 px-2 py-1 text-rose-600 disabled:opacity-40"><Trash2 className="h-3.5 w-3.5" /></button>
            ) : <Check className="h-4 w-4 text-[var(--color-text-muted)]" />}
          </div>
        ))}
      </div>
    </div>
  );
}
