import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  AppWindow,
  Bot,
  BrainCircuit,
  Camera,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Cpu,
  Database,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  Globe,
  History,
  Loader2,
  Mic,
  MicOff,
  Monitor,
  Pause,
  Play,
  Plus,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Square,
  Terminal,
  Trash2,
  User,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { jarvis, messageFor } from '../services/jarvis';
import useJarvisVoice from '../components/useJarvisVoice';
import { HudCore, PipelineTimeline, RadioBadge, TelemetryStrip } from '../components/JarvisHud';
import JarvisAgentPanel from '../components/JarvisAgentPanel';
import { useAuth } from '../context/AuthContext';

const DEFAULT_PREFS = {
  language: 'es-CO',
  voice: '',
  rate: 1,
  volume: 1,
  wakeWord: false,
  autoSpeak: true,
  provider: 'auto',
  mode: 'supervised',
  compact: false,
};

const PROVIDER_LABEL = {
  auto: 'Automático (local primero)',
  local: 'Solo herramientas locales',
  ollama: 'Ollama local',
  gemini: 'Gemini (nube)',
};

const MODE_LABEL = {
  assistant: 'Asistente (solo lectura)',
  supervised: 'Supervisado (predeterminado)',
  automation: 'Automatización autorizada',
};

const STATUS_STYLE = {
  completed: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-300',
  failed: 'bg-rose-500/10 text-rose-600 dark:text-rose-300',
  pending: 'bg-amber-500/10 text-amber-600 dark:text-amber-300',
  partial: 'bg-amber-500/10 text-amber-600 dark:text-amber-300',
};

function Markdown({ text }) {
  if (!text) return null;
  return (
    <div className="space-y-2 text-sm leading-relaxed text-[var(--color-text)]">
      <ReactMarkdown
        remarkPlugins={[remarkGfm]}
        components={{
          h1: ({ children }) => <h1 className="text-base font-bold">{children}</h1>,
          h2: ({ children }) => <h2 className="text-[15px] font-bold">{children}</h2>,
          h3: ({ children }) => <h3 className="text-sm font-bold">{children}</h3>,
          p: ({ children }) => <p className="leading-relaxed">{children}</p>,
          ul: ({ children }) => <ul className="list-disc space-y-1 pl-5">{children}</ul>,
          ol: ({ children }) => <ol className="list-decimal space-y-1 pl-5">{children}</ol>,
          blockquote: ({ children }) => (
            <blockquote className="border-l-2 border-[var(--color-accent)] pl-3 text-xs italic text-[var(--color-text-muted)]">
              {children}
            </blockquote>
          ),
          code: ({ inline, children }) => (
            <code className={inline
              ? 'rounded bg-[var(--color-bg-main)] px-1 py-0.5 font-mono text-[12px]'
              : 'block overflow-x-auto rounded-lg bg-[var(--color-bg-main)] p-3 font-mono text-xs'}>
              {children}
            </code>
          ),
          table: ({ children }) => (
            <div className="overflow-x-auto rounded-lg border border-[var(--color-border)]">
              <table className="w-full text-left text-xs">{children}</table>
            </div>
          ),
          th: ({ children }) => <th className="bg-[var(--color-bg-main)] px-2 py-1.5 font-semibold">{children}</th>,
          td: ({ children }) => <td className="border-t border-[var(--color-border)] px-2 py-1.5">{children}</td>,
          a: ({ href, children }) => {
            const safe = typeof href === 'string' && (href.startsWith('http://') || href.startsWith('https://') || href.startsWith('/'));
            return safe ? (
              <a href={href} target="_blank" rel="noopener noreferrer" className="text-[var(--color-accent)] underline">
                {children}
              </a>
            ) : <span>{children}</span>;
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}

function Core({ stage, audioActive }) {
  const label = {
    idle: 'En espera',
    listening: 'Escuchando',
    wake: 'Esperando «JARVIS»',
    processing: 'Procesando',
    planning: 'Planificando',
    executing: 'Ejecutando',
    speaking: 'Respondiendo',
    error: 'Error',
  }[stage] || 'En espera';
  return (
    <div className="flex items-center gap-4">
      <div
        className={`relative grid h-16 w-16 shrink-0 place-items-center rounded-full border border-[var(--color-accent-ring)] bg-[var(--color-accent-soft)] ${audioActive ? 'scale-105' : ''} motion-reduce:transform-none`}
        aria-hidden="true"
      >
        <span className={`absolute inset-1 rounded-full border border-[var(--color-accent)]/30 ${stage === 'idle' ? '' : 'animate-ping motion-reduce:animate-none'}`} />
        <BrainCircuit className="h-7 w-7 text-[var(--color-accent)]" strokeWidth={1.6} />
      </div>
      <div>
        <p className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-[var(--color-text-subtle)]">
          <span className={`h-2 w-2 rounded-full ${stage === 'error' ? 'bg-rose-500' : 'bg-emerald-500'}`} />
          JARVIS Core
        </p>
        <p className="mt-1 text-lg font-semibold text-[var(--color-text)]">{label}</p>
        <p className="text-xs text-[var(--color-text-muted)]">Operaciones autorizadas sobre DocuMind y tu computador.</p>
      </div>
    </div>
  );
}

function StatusPill({ ok, label, detail }) {
  return (
    <div className="flex items-start gap-2 rounded-xl border border-[var(--color-border)] bg-[var(--color-surface)] p-2.5">
      {ok ? <Wifi className="mt-0.5 h-4 w-4 text-emerald-500" /> : <WifiOff className="mt-0.5 h-4 w-4 text-rose-500" />}
      <div className="min-w-0">
        <p className="text-xs font-semibold text-[var(--color-text)]">{label}</p>
        <p className="truncate text-[11px] text-[var(--color-text-muted)]" title={detail}>{detail}</p>
      </div>
    </div>
  );
}

function StepList({ steps = [] }) {
  if (!steps.length) return null;
  return (
    <ol className="mt-3 space-y-1.5">
      {steps.map((step, index) => (
        <li key={`${step.id}-${index}`} className="flex items-start gap-2 text-xs">
          <span className={`mt-0.5 rounded-full px-1.5 py-0.5 font-semibold ${STATUS_STYLE[step.status] || STATUS_STYLE.pending}`}>
            {step.status === 'completed' ? <Check className="h-3 w-3" /> : step.status === 'failed' ? <X className="h-3 w-3" /> : <Clock className="h-3 w-3" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="font-semibold text-[var(--color-text)]">{step.name || step.id}</span>
            {step.durationMs != null ? <span className="ml-1 text-[var(--color-text-subtle)]">{step.durationMs} ms</span> : null}
            {step.error ? <span className="block text-rose-500">{step.error}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

export default function Jarvis() {
  const navigate = useNavigate();
  const { user } = useAuth();
  const [prefs, setPrefs] = useState(DEFAULT_PREFS);
  const [status, setStatus] = useState(null);
  const [statusError, setStatusError] = useState('');
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmation, setConfirmation] = useState(null);
  const [pendingText, setPendingText] = useState('');
  const [cloudConsent, setCloudConsent] = useState(false);
  const [tab, setTab] = useState('chat');
  const [history, setHistory] = useState([]);
  const [routines, setRoutines] = useState([]);
  const [routineDraft, setRoutineDraft] = useState({ name: 'Revisión PQRS', kind: 'pqrs.pending', minutes: 60, enabled: false });
  const [toolOutput, setToolOutput] = useState(null);
  const [toolConfirmation, setToolConfirmation] = useState(null);
  const [toolBusy, setToolBusy] = useState(false);
  const [toolForm, setToolForm] = useState({ query: '', directory: '', path: '', content: '', url: '', text: '' });
  const [telemetry, setTelemetry] = useState(null);
  const [error, setError] = useState('');
  const [focus, setFocus] = useState(false);
  const scrollRef = useRef(null);

  const appendVoice = useCallback((text) => {
    setInput((current) => (current ? current + ' ' + text : text));
  }, []);
  const voice = useJarvisVoice({
    prefs,
    append: appendVoice,
    onError: (message) => setError(message),
    onCommand: (text) => execute(text),
  });

  const refreshStatus = useCallback(async () => {
    try {
      const data = await jarvis.status();
      setStatus(data);
      setPrefs((current) => ({ ...current, ...(data.preferences || {}) }));
      setStatusError('');
    } catch (err) {
      setStatusError(messageFor(err));
    }
  }, []);

  const refreshTelemetry = useCallback(async () => {
    if (!status?.desktop?.available) {
      setTelemetry(null);
      return;
    }
    try {
      const data = await jarvis.runTool('desktop.system.status', {});
      setTelemetry(data.data || null);
    } catch {
      setTelemetry(null);
    }
  }, [status?.desktop?.available]);

  useEffect(() => {
    refreshStatus();
    const timer = window.setInterval(refreshStatus, 30000);
    return () => window.clearInterval(timer);
  }, [refreshStatus]);

  useEffect(() => {
    refreshTelemetry();
    const timer = window.setInterval(refreshTelemetry, 60000);
    return () => window.clearInterval(timer);
  }, [refreshTelemetry]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, busy]);

  useEffect(() => {
    if (voice.stage === 'listening') return;
    if (busy) voice.stop();
  }, [busy]); // eslint-disable-line react-hooks/exhaustive-deps

  const desktop = status?.desktop;
  const providers = status?.providers;
  const emergency = status?.emergency?.active;
  const liveSteps = useMemo(() => {
    const last = [...messages].reverse().find((item) => item.role === 'assistant' && item.steps?.length);
    return last?.steps || [];
  }, [messages]);

  const addMessage = (message) => setMessages((current) => [...current, { id: crypto.randomUUID?.() || String(Date.now() + Math.random()), at: new Date().toISOString(), ...message }]);

  async function execute(text, { confirmationId = null, silentUser = false } = {}) {
    if (!text.trim() || busy) return;
    setBusy(true);
    setError('');
    setConfirmation(null);
    if (!silentUser) addMessage({ role: 'user', content: text.trim() });
    try {
      const data = await jarvis.run({
        text: text.trim(),
        provider: prefs.provider,
        cloudConsent,
        confirmationId: confirmationId || undefined,
      });
      if (data.status === 'awaiting_confirmation') {
        setConfirmation(data.confirmation);
        setPendingText(text.trim());
        addMessage({
          role: 'assistant',
          kind: 'confirmation',
          content: `La acción **${data.confirmation.summary}** requiere tu aprobación. Revisa el alcance y confirma o rechaza.`,
          steps: data.steps,
        });
      } else {
        addMessage({
          role: 'assistant',
          content: data.answer,
          steps: data.steps,
          sources: data.sources,
          actions: data.actions,
          meta: { provider: data.provider, model: data.model, durationMs: data.durationMs, status: data.status },
        });
        if (prefs.autoSpeak && data.answer) voice.speak(data.answer.slice(0, 1200));
        const target = data.actions?.find((action) => action.type === 'navigate')?.path;
        if (target) window.setTimeout(() => navigate(target), 250);
      }
      refreshStatus();
      refreshTelemetry();
    } catch (err) {
      const message = messageFor(err);
      setError(message);
      addMessage({ role: 'assistant', kind: 'error', content: message });
    } finally {
      setBusy(false);
    }
  }

  async function confirmPending() {
    if (!confirmation || !pendingText) return;
    const id = confirmation.id;
    setConfirmation(null);
    await execute(pendingText, { confirmationId: id, silentUser: true });
  }

  function rejectPending() {
    setConfirmation(null);
    setPendingText('');
    addMessage({ role: 'assistant', kind: 'notice', content: 'Acción rechazada. No se ejecutó ninguna operación.' });
  }

  async function emergencyStop() {
    try {
      await jarvis.emergencyStop();
      addMessage({ role: 'assistant', kind: 'notice', content: 'Parada de emergencia activada. Se cancelaron las operaciones compatibles.' });
      refreshStatus();
    } catch (err) {
      setError(messageFor(err));
    }
  }

  async function resume() {
    try {
      await jarvis.resume();
      addMessage({ role: 'assistant', kind: 'notice', content: 'Parada de emergencia restablecida.' });
      refreshStatus();
    } catch (err) {
      setError(messageFor(err));
    }
  }

  async function cancel() {
    try {
      const result = await jarvis.cancel();
      addMessage({ role: 'assistant', kind: 'notice', content: result.cancelled ? 'Cancelación solicitada para la tarea activa.' : result.detail });
    } catch (err) {
      setError(messageFor(err));
    }
  }

  async function loadHistory() {
    try {
      const data = await jarvis.history();
      setHistory(data.turns || []);
    } catch (err) {
      setError(messageFor(err));
    }
  }

  async function loadRoutines() {
    try {
      const data = await jarvis.routines();
      setRoutines(data.routines || []);
    } catch (err) {
      setError(messageFor(err));
    }
  }

  useEffect(() => {
    if (tab === 'history') loadHistory();
    if (tab === 'routines') loadRoutines();
  }, [tab]); // eslint-disable-line react-hooks/exhaustive-deps

  async function savePrefs(next = prefs) {
    try {
      const data = await jarvis.savePreferences(next);
      setPrefs((current) => ({ ...current, ...data.preferences }));
      addMessage({ role: 'assistant', kind: 'notice', content: 'Preferencias guardadas.' });
      refreshStatus();
    } catch (err) {
      setError(messageFor(err));
    }
  }

  async function clearPrefs() {
    try {
      const data = await jarvis.clearPreferences();
      setPrefs({ ...DEFAULT_PREFS, ...(data.preferences || {}) });
      addMessage({ role: 'assistant', kind: 'notice', content: 'Preferencias restablecidas.' });
    } catch (err) {
      setError(messageFor(err));
    }
  }

  async function runTool(tool, args, confirmationId = null) {
    setToolBusy(true);
    setError('');
    try {
      const data = await jarvis.runTool(tool, { args, confirmationId });
      if (data.status === 'awaiting_confirmation') {
        setToolConfirmation({ ...data.confirmation, tool, args });
        setToolOutput({ tool, text: 'La herramienta requiere confirmación antes de ejecutarse.' });
      } else {
        setToolConfirmation(null);
        setToolOutput({ tool, text: data.summary, data: data.data });
      }
      refreshStatus();
    } catch (err) {
      setToolOutput({ tool, text: messageFor(err), error: true });
    } finally {
      setToolBusy(false);
    }
  }

  async function createRoutine(event) {
    event.preventDefault();
    try {
      await jarvis.createRoutine({ ...routineDraft, confirmed: routineDraft.enabled });
      setRoutineDraft({ name: 'Revisión PQRS', kind: 'pqrs.pending', minutes: 60, enabled: false });
      loadRoutines();
    } catch (err) {
      setError(messageFor(err));
    }
  }

  async function toggleRoutine(routine) {
    try {
      await jarvis.editRoutine(routine.id, {
        name: routine.name,
        kind: routine.kind,
        minutes: routine.minutes,
        enabled: !routine.enabled,
        confirmed: true,
      });
      loadRoutines();
    } catch (err) {
      setError(messageFor(err));
    }
  }

  async function deleteRoutine(routine) {
    if (!window.confirm(`¿Eliminar la rutina "${routine.name}"?`)) return;
    try {
      await jarvis.deleteRoutine(routine.id);
      loadRoutines();
    } catch (err) {
      setError(messageFor(err));
    }
  }

  async function executeRoutine(routine) {
    try {
      const data = await jarvis.runRoutine(routine.id);
      setToolOutput({ tool: 'routine', text: `Rutina ejecutada: ${JSON.stringify(data.run?.result ?? data.run)}` });
      loadRoutines();
    } catch (err) {
      setError(messageFor(err));
    }
  }

  const composerDisabled = busy || emergency;
  const suggestions = useMemo(() => [
    '¿Qué puedes hacer?',
    'Abre la cámara',
    'Consulta las PQRS críticas próximas a vencer',
    'Dime cuánta RAM está usando mi computador',
    'Busca información actualizada en Internet sobre PQRS',
  ], []);

  return (
    <div className={`mx-auto grid w-full max-w-[1500px] gap-4 p-3 sm:p-5 ${prefs.compact ? 'text-[13px]' : ''}`}>
      <HudCore stage={error ? 'error' : voice.stage} audioActive={voice.audioActive} level={voice.level} busy={busy} steps={liveSteps} error={!!error} />

      {focus ? null : <TelemetryStrip telemetry={telemetry} available={!!desktop?.available} detail={desktop?.detail} />}

      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] p-3 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <RadioBadge label={`PostgreSQL ${status?.database?.available ? 'OK' : 'OFF'}`} />
          <RadioBadge label={`Ollama ${providers?.ollama?.available ? providers.ollama.model : 'OFF'}`} />
          <RadioBadge label={`Gemini ${providers?.gemini?.configured ? 'LISTO' : 'SIN CLAVE'}`} />
          <RadioBadge label={`Agente ${desktop?.available ? 'CONECTADO' : 'OFF'}`} />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => setFocus((value) => !value)} aria-pressed={focus}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--color-border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--color-bg-main)]">
            {focus ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />} {focus ? 'Salir de foco' : 'Modo foco'}
          </button>
          <button type="button" onClick={() => voice.listen(false)} disabled={!voice.canListen || busy}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--color-border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--color-bg-main)] disabled:opacity-40"
            aria-pressed={voice.stage === 'listening'}>
            {voice.stage === 'listening' ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
            {voice.stage === 'listening' ? 'Detener dictado' : 'Dictar'}
          </button>
          <button type="button" onClick={() => (voice.stage === 'wake' ? voice.stop() : voice.listen(true))} disabled={!voice.canWake || busy}
            className="inline-flex items-center gap-2 rounded-xl border border-[var(--color-border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--color-bg-main)] disabled:opacity-40"
            aria-pressed={voice.stage === 'wake'}>
            <Activity className="h-4 w-4" /> Palabra JARVIS
          </button>
          <button type="button" onClick={() => voice.stop()} className="inline-flex items-center gap-2 rounded-xl border border-[var(--color-border)] px-3 py-2 text-xs font-semibold hover:bg-[var(--color-bg-main)]">
            <VolumeX className="h-4 w-4" /> Silenciar
          </button>
          {busy ? (
            <button type="button" onClick={cancel} className="inline-flex items-center gap-2 rounded-xl bg-amber-500 px-3 py-2 text-xs font-semibold text-white">
              <Pause className="h-4 w-4" /> Cancelar
            </button>
          ) : null}
          {/* Control crítico separado de las acciones de voz por una regla y un anillo. */}
          <span className="flex items-center border-l border-[var(--color-border)] pl-3">
            {emergency ? (
              <button type="button" onClick={resume} className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-semibold text-white ring-2 ring-emerald-300/30">
                <Play className="h-4 w-4" /> Restablecer
              </button>
            ) : (
              <button type="button" onClick={emergencyStop} title="Cancela las operaciones compatibles y bloquea nuevas ejecuciones."
                className="inline-flex items-center gap-2 rounded-xl bg-rose-700 px-3 py-2 text-xs font-semibold text-white ring-2 ring-rose-300/30">
                <Square className="h-4 w-4" /> Parada de emergencia
              </button>
            )}
          </span>
        </div>
      </header>

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4" aria-label="Estado de JARVIS">
        <StatusPill ok={status?.database?.available} label="PostgreSQL" detail={status?.database?.detail || statusError || 'Consultando…'} />
        <StatusPill ok={providers?.ollama?.available} label="Ollama local" detail={providers?.ollama?.available ? providers.ollama.model : 'Sin modelo local disponible'} />
        <StatusPill ok={providers?.gemini?.configured} label="Gemini" detail={providers?.gemini?.configured ? 'Credencial configurada' : 'Sin credencial configurada'} />
        <StatusPill ok={desktop?.available} label="Agente Windows" detail={desktop?.available ? 'Conectado en loopback' : desktop?.detail || 'No vinculado'} />
      </section>

      {error ? (
        <div role="alert" className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 p-3 text-sm text-rose-600 dark:text-rose-300">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> <span>{error}</span>
          <button type="button" className="ml-auto" onClick={() => setError('')} aria-label="Cerrar error"><X className="h-4 w-4" /></button>
        </div>
      ) : null}

      <div className="grid min-h-0 gap-4 xl:grid-cols-[minmax(0,1fr)_380px]">
        <section className="flex min-h-[560px] flex-col overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-sm" aria-label="Conversación JARVIS">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--color-border)] px-4 py-3">
            <div>
              <h1 className="flex items-center gap-2 text-sm font-bold"><Bot className="h-4 w-4 text-[var(--color-accent)]" /> JARVIS · Operaciones</h1>
              <p className="text-[11px] text-[var(--color-text-muted)]">
                Modo {MODE_LABEL[prefs.mode]} · {PROVIDER_LABEL[prefs.provider]} · {user?.nombre || user?.email || 'Sesión autenticada'}
              </p>
            </div>
            <button type="button" onClick={() => { setMessages([]); setConfirmation(null); setPendingText(''); }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--color-border)] px-2.5 py-1.5 text-xs font-semibold hover:bg-[var(--color-bg-main)]">
              <Plus className="h-3.5 w-3.5" /> Nueva conversación
            </button>
          </div>

          <div ref={scrollRef} className="min-h-0 flex-1 space-y-4 overflow-y-auto px-3 py-4 sm:px-5" aria-live="polite">
            {messages.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[var(--color-border)] p-5">
                <p className="text-sm font-semibold">JARVIS está listo para operar con permisos explícitos.</p>
                <p className="mt-1 text-xs text-[var(--color-text-muted)]">
                  Las consultas de solo lectura se ejecutan directamente. Las acciones externas o de escritura piden confirmación. Si un proveedor o el agente local no está disponible, se muestra el estado real.
                </p>
                <div className="mt-3 flex flex-wrap gap-2">
                  {suggestions.map((item) => (
                    <button key={item} type="button" onClick={() => execute(item)} className="rounded-full border border-[var(--color-border)] px-3 py-1.5 text-left text-xs hover:border-[var(--color-accent)] hover:text-[var(--color-accent)]">
                      {item}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {messages.map((message) => (
              <article key={message.id} className={`flex gap-3 ${message.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                {message.role === 'assistant' ? (
                  <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--color-accent-soft)]"><Bot className="h-4 w-4 text-[var(--color-accent)]" /></div>
                ) : null}
                <div className={`max-w-[85%] rounded-2xl border p-3.5 shadow-sm ${message.role === 'user' ? 'rounded-tr-none border-transparent bg-[var(--color-accent)] text-white' : 'rounded-tl-none border-[var(--color-border)] bg-[var(--color-bg-main)]'}`}>
                  {message.kind === 'error' ? (
                    <p className="flex items-center gap-2 text-sm text-rose-600 dark:text-rose-300"><AlertTriangle className="h-4 w-4" /> {message.content}</p>
                  ) : message.kind === 'notice' ? (
                    <p className="flex items-center gap-2 text-sm"><ShieldCheck className="h-4 w-4 text-[var(--color-accent)]" /> {message.content}</p>
                  ) : (
                    <Markdown text={message.content} />
                  )}
                  {message.steps?.length ? <StepList steps={message.steps} /> : null}
                  {message.sources?.length ? (
                    <div className="mt-3 border-t border-[var(--color-border)] pt-2">
                      <p className="text-[10px] font-bold uppercase tracking-wide text-[var(--color-text-subtle)]">Fuentes</p>
                      <ul className="mt-1 space-y-1">
                        {message.sources.slice(0, 8).map((source, index) => (
                          <li key={`${source.url || source.title}-${index}`} className="text-xs">
                            {source.url ? (
                              <a href={source.url} target="_blank" rel="noopener noreferrer" className="text-[var(--color-accent)] underline">{source.title || source.url}</a>
                            ) : (
                              <span>{source.title || source.documentId || 'Fuente'}</span>
                            )}
                            {source.excerpt ? <span className="block text-[11px] text-[var(--color-text-muted)]">{String(source.excerpt).slice(0, 180)}</span> : null}
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  {message.actions?.length ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {message.actions.filter((action) => action.type === 'navigate').map((action) => (
                        <button key={action.path} type="button" onClick={() => navigate(action.path)} className="inline-flex items-center gap-1 rounded-lg bg-[var(--color-accent)] px-3 py-1.5 text-xs font-semibold text-white">
                          Abrir {action.path} <ChevronRight className="h-3.5 w-3.5" />
                        </button>
                      ))}
                    </div>
                  ) : null}
                  {message.meta ? (
                    <p className="mt-2 text-[10px] text-[var(--color-text-subtle)]">
                      {message.meta.status} · {message.meta.provider}{message.meta.model ? ' / ' + message.meta.model : ''}{message.meta.durationMs != null ? ' · ' + message.meta.durationMs + ' ms' : ''}
                    </p>
                  ) : null}
                </div>
                {message.role === 'user' ? (
                  <div className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-full bg-[var(--color-surface)]"><User className="h-4 w-4" /></div>
                ) : null}
              </article>
            ))}

            {busy ? (
              <div className="flex items-center gap-2 text-xs text-[var(--color-text-muted)]" role="status">
                <Loader2 className="h-4 w-4 animate-spin text-[var(--color-accent)]" /> Planificando y ejecutando herramientas autorizadas…
              </div>
            ) : null}
          </div>

          {confirmation ? (
            <div className="mx-3 mb-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 sm:mx-5">
              <p className="flex items-center gap-2 text-xs font-bold text-amber-700 dark:text-amber-300"><ShieldCheck className="h-4 w-4" /> Confirmación requerida</p>
              <p className="mt-1 text-xs text-[var(--color-text-muted)]">{confirmation.summary}. La aprobación vence en {new Date(confirmation.expiresAt).toLocaleTimeString()}.</p>
              <div className="mt-2 flex gap-2">
                <button type="button" onClick={confirmPending} className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white">Aprobar y ejecutar</button>
                <button type="button" onClick={rejectPending} className="rounded-lg border border-[var(--color-border)] px-3 py-1.5 text-xs font-semibold">Rechazar</button>
              </div>
            </div>
          ) : null}

          <form onSubmit={(event) => { event.preventDefault(); const text = input; setInput(''); execute(text); }} className="border-t border-[var(--color-border)] p-3 sm:p-4">
            <label htmlFor="jarvis-input" className="sr-only">Instrucción para JARVIS</label>
            <div className="flex items-end gap-2">
              <textarea id="jarvis-input" value={input} onChange={(event) => setInput(event.target.value)} rows={2} maxLength={2000}
                placeholder={emergency ? 'Parada de emergencia activa. Restablécala para continuar.' : 'Escribe una instrucción o dicta con el micrófono…'}
                disabled={composerDisabled}
                onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey) { event.preventDefault(); const text = input; setInput(''); execute(text); } }}
                className="min-h-[52px] flex-1 resize-none rounded-xl border border-[var(--color-border)] bg-[var(--color-bg-main)] px-3 py-2 text-sm outline-none focus:border-[var(--color-accent)] disabled:opacity-50" />
              <button type="submit" disabled={composerDisabled || !input.trim()} className="grid h-[52px] w-[52px] place-items-center rounded-xl bg-[var(--color-accent)] text-white disabled:opacity-40" aria-label="Enviar instrucción">
                {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Send className="h-5 w-5" />}
              </button>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-[11px] text-[var(--color-text-muted)]">
              <label className="inline-flex items-center gap-1.5">
                <input type="checkbox" checked={cloudConsent} onChange={(event) => setCloudConsent(event.target.checked)} />
                Permitir envío a Gemini si se selecciona
              </label>
              <span>Enter envía · Shift+Enter nueva línea</span>
              {voice.stage !== 'idle' ? <span className="inline-flex items-center gap-1 text-[var(--color-accent)]"><Volume2 className="h-3 w-3" /> {voice.stage}</span> : null}
            </div>
          </form>
        </section>

        <aside className={`${focus ? 'hidden ' : ''}flex min-h-0 flex-col overflow-hidden rounded-2xl border border-[var(--color-border)] bg-[var(--color-surface)] shadow-sm`}>
          <div className="flex overflow-x-auto border-b border-[var(--color-border)]" role="tablist" aria-label="Paneles de JARVIS">
            {[
              ['chat', 'Resumen', Activity],
              ['tools', 'Herramientas', Terminal],
              ['routines', 'Rutinas', Clock],
              ['history', 'Historial', History],
              ['agent', 'Mi PC', Monitor],
              ['settings', 'Ajustes', Settings],
            ].map(([id, label, Icon]) => (
              <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
                className={`flex min-w-fit items-center gap-1.5 px-3 py-2.5 text-xs font-semibold ${tab === id ? 'border-b-2 border-[var(--color-accent)] text-[var(--color-accent)]' : 'text-[var(--color-text-muted)]'}`}>
                <Icon className="h-3.5 w-3.5" /> {label}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {tab === 'chat' ? (
              <div className="space-y-3 text-xs">
                <div className="rounded-xl border border-[var(--color-border)] p-3">
                  <div className="flex items-center justify-between">
                    <p className="font-semibold">Ejecución en tiempo real</p>
                    <span className="text-[10px] text-[var(--color-text-subtle)]">{status?.active?.active ? 'ACTIVA' : 'INACTIVA'}</span>
                  </div>
                  <div className="mt-2"><PipelineTimeline steps={liveSteps} busy={busy} /></div>
                </div>
                <div className="rounded-xl border border-[var(--color-border)] p-3">
                  <p className="font-semibold">Aplicaciones autorizadas</p>
                  <p className="mt-1 text-[var(--color-text-muted)]">
                    {desktop?.apps?.length ? desktop.apps.map((app) => app.label || app.key).join(' · ') : 'El agente no informó aplicaciones.'}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {(desktop?.apps || []).filter((app) => app.installed !== false).slice(0, 8).map((app) => (
                      <button key={app.key} type="button" disabled={busy || !desktop?.available} onClick={() => execute(`Abre la ${app.label || app.key}`)}
                        className="rounded-full border border-[var(--color-border)] px-2.5 py-1 text-[11px] font-semibold hover:border-[var(--color-accent)] disabled:opacity-40">
                        Abrir {app.label || app.key}
                      </button>
                    ))}
                    <button type="button" disabled={busy} onClick={() => execute('graba con la cámara')}
                      className="rounded-full border border-rose-500/40 px-2.5 py-1 text-[11px] font-semibold text-rose-500 disabled:opacity-40">
                      Límites de privacidad
                    </button>
                  </div>
                </div>
                <div className="rounded-xl border border-[var(--color-border)] p-3">
                  <p className="font-semibold">Capacidades verificables</p>
                  <ul className="mt-1 space-y-1 text-[var(--color-text-muted)]">
                    <li>· Consulta PQRS, SLA y documentos autorizados.</li>
                    <li>· Búsqueda pública y navegador aislado con confirmación.</li>
                    <li>· Monitorización real de CPU, RAM, disco y batería.</li>
                    <li>· Apertura de apps permitidas sin activar dispositivos sensibles.</li>
                    <li>· Una foto con cámara local solo con confirmación e indicador visible.</li>
                    <li>· Archivos, UI Automation y rutinas con auditoría.</li>
                  </ul>
                  <p className="mt-2 text-[10px] text-[var(--color-text-subtle)]">{status?.tools?.length || 0} herramientas registradas · {status?.pendingConfirmations ?? 0} confirmaciones pendientes.</p>
                </div>
              </div>
            ) : null}

            {tab === 'tools' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-2">
                  <button type="button" disabled={toolBusy} onClick={() => runTool('desktop.system.status', {})} className="rounded-lg border border-[var(--color-border)] p-2 text-left text-xs font-semibold hover:border-[var(--color-accent)]"><Cpu className="mb-1 h-4 w-4 text-[var(--color-accent)]" /> Estado del PC</button>
                  <button type="button" disabled={toolBusy} onClick={() => runTool('desktop.app.open', { app: 'calculator' })} className="rounded-lg border border-[var(--color-border)] p-2 text-left text-xs font-semibold hover:border-[var(--color-accent)]"><AppWindow className="mb-1 h-4 w-4 text-[var(--color-accent)]" /> Abrir Calculadora</button>
                  <button type="button" disabled={toolBusy} onClick={() => runTool('desktop.ui.inspect', { app: 'notepad' })} className="rounded-lg border border-[var(--color-border)] p-2 text-left text-xs font-semibold hover:border-[var(--color-accent)]"><Monitor className="mb-1 h-4 w-4 text-[var(--color-accent)]" /> Inspeccionar Bloc</button>
                  <button type="button" disabled={toolBusy} onClick={() => runTool('desktop.files.search', { query: toolForm.query || 'informe', directory: toolForm.directory || undefined })} className="rounded-lg border border-[var(--color-border)] p-2 text-left text-xs font-semibold hover:border-[var(--color-accent)]"><FolderOpen className="mb-1 h-4 w-4 text-[var(--color-accent)]" /> Buscar archivos</button>
                  <button type="button" disabled={toolBusy} onClick={() => runTool('camera.capture', {})} className="rounded-lg border border-amber-500/40 p-2 text-left text-xs font-semibold text-amber-600 hover:border-[var(--color-accent)] dark:text-amber-300"><Camera className="mb-1 h-4 w-4" /> Tomar foto (confirmar)</button>
                </div>

                <div className="space-y-2 rounded-xl border border-[var(--color-border)] p-3">
                  <p className="text-xs font-semibold">Escribir en Bloc de notas (verificado)</p>
                  <input value={toolForm.text} onChange={(event) => setToolForm({ ...toolForm, text: event.target.value })} placeholder="Texto de prueba" className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-main)] px-2 py-1.5 text-xs" />
                  <button type="button" disabled={toolBusy || !toolForm.text} onClick={() => runTool('desktop.ui.set_text', { app: 'notepad', text: toolForm.text })} className="rounded-lg bg-[var(--color-accent)] px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Escribir y verificar</button>
                </div>

                <div className="space-y-2 rounded-xl border border-[var(--color-border)] p-3">
                  <p className="text-xs font-semibold">Crear archivo autorizado</p>
                  <input value={toolForm.path} onChange={(event) => setToolForm({ ...toolForm, path: event.target.value })} placeholder="C:\Users\tu_usuario\Documents\jarvis-prueba.txt" className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-main)] px-2 py-1.5 text-xs" />
                  <textarea value={toolForm.content} onChange={(event) => setToolForm({ ...toolForm, content: event.target.value })} rows={3} placeholder="Contenido del archivo" className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-main)] px-2 py-1.5 text-xs" />
                  <button type="button" disabled={toolBusy || !toolForm.path} onClick={() => runTool('desktop.files.create', { path: toolForm.path, content: toolForm.content })} className="rounded-lg bg-[var(--color-accent)] px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Crear sin sobrescribir</button>
                </div>

                <div className="space-y-2 rounded-xl border border-[var(--color-border)] p-3">
                  <p className="text-xs font-semibold">Navegador aislado</p>
                  <input value={toolForm.url} onChange={(event) => setToolForm({ ...toolForm, url: event.target.value })} placeholder="https://example.com" className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-main)] px-2 py-1.5 text-xs" />
                  <button type="button" disabled={toolBusy || !toolForm.url} onClick={() => runTool('browser.open', { url: toolForm.url })} className="rounded-lg bg-[var(--color-accent)] px-2.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Abrir y leer</button>
                </div>

                {toolConfirmation ? (
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                    <p className="font-semibold">Confirma: {toolConfirmation.summary}</p>
                    <div className="mt-2 flex gap-2">
                      <button type="button" onClick={() => runTool(toolConfirmation.tool, toolConfirmation.args, toolConfirmation.id)} className="rounded bg-emerald-600 px-2 py-1 font-semibold text-white">Aprobar</button>
                      <button type="button" onClick={() => setToolConfirmation(null)} className="rounded border border-[var(--color-border)] px-2 py-1 font-semibold">Rechazar</button>
                    </div>
                  </div>
                ) : null}

                {toolOutput ? (
                  <div className={`rounded-xl border p-3 text-xs ${toolOutput.error ? 'border-rose-500/30 bg-rose-500/10' : 'border-[var(--color-border)]'}`}>
                    <p className="font-semibold">{toolOutput.tool}</p>
                    <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-words font-sans text-[11px] text-[var(--color-text-muted)]">{toolOutput.text}</pre>
                  </div>
                ) : null}
              </div>
            ) : null}

            {tab === 'routines' ? (
              <div className="space-y-3">
                <form onSubmit={createRoutine} className="space-y-2 rounded-xl border border-[var(--color-border)] p-3">
                  <p className="text-xs font-semibold">Nueva rutina autorizada</p>
                  <input required value={routineDraft.name} onChange={(event) => setRoutineDraft({ ...routineDraft, name: event.target.value })} placeholder="Nombre" className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-main)] px-2 py-1.5 text-xs" />
                  <select value={routineDraft.kind} onChange={(event) => setRoutineDraft({ ...routineDraft, kind: event.target.value })} className="w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-main)] px-2 py-1.5 text-xs">
                    <option value="pqrs.pending">PQRS pendientes</option>
                    <option value="pqrs.sla">PQRS próximas a vencer</option>
                  </select>
                  <label className="flex items-center justify-between text-xs">Cada (minutos)
                    <input type="number" min="15" max="10080" value={routineDraft.minutes} onChange={(event) => setRoutineDraft({ ...routineDraft, minutes: Number(event.target.value) })} className="w-24 rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-main)] px-2 py-1" />
                  </label>
                  <label className="flex items-center gap-2 text-xs"><input type="checkbox" checked={routineDraft.enabled} onChange={(event) => setRoutineDraft({ ...routineDraft, enabled: event.target.checked })} /> Activar al crear (requiere confirmación)</label>
                  <button type="submit" className="w-full rounded-lg bg-[var(--color-accent)] px-2 py-1.5 text-xs font-semibold text-white">Guardar rutina</button>
                </form>
                {routines.length === 0 ? <p className="text-xs text-[var(--color-text-muted)]">No hay rutinas registradas.</p> : null}
                {routines.map((routine) => (
                  <div key={routine.id} className="rounded-xl border border-[var(--color-border)] p-3 text-xs">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold">{routine.name}</p>
                        <p className="text-[var(--color-text-muted)]">{routine.kind} · cada {routine.minutes} min · {routine.enabled ? 'activa' : 'inactiva'}</p>
                        <p className="text-[var(--color-text-subtle)]">Próxima: {routine.next_run_at ? new Date(routine.next_run_at).toLocaleString() : '—'}</p>
                      </div>
                      <span className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${routine.enabled ? 'bg-emerald-500/10 text-emerald-600' : 'bg-slate-500/10 text-slate-500'}`}>{routine.enabled ? 'ON' : 'OFF'}</span>
                    </div>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button type="button" onClick={() => toggleRoutine(routine)} className="rounded border border-[var(--color-border)] px-2 py-1 font-semibold">{routine.enabled ? 'Desactivar' : 'Activar'}</button>
                      <button type="button" onClick={() => executeRoutine(routine)} className="rounded border border-[var(--color-border)] px-2 py-1 font-semibold">Ejecutar</button>
                      <button type="button" onClick={() => deleteRoutine(routine)} className="rounded border border-rose-500/40 px-2 py-1 font-semibold text-rose-600"><Trash2 className="inline h-3 w-3" /> Eliminar</button>
                    </div>
                  </div>
                ))}
              </div>
            ) : null}

            {tab === 'history' ? (
              <div className="space-y-2">
                <button type="button" onClick={loadHistory} className="inline-flex items-center gap-1 rounded-lg border border-[var(--color-border)] px-2 py-1 text-xs font-semibold"><RefreshCw className="h-3 w-3" /> Actualizar</button>
                {history.length === 0 ? <p className="text-xs text-[var(--color-text-muted)]">Sin turnos registrados.</p> : null}
                {history.map((turn) => (
                  <button key={turn.id} type="button" onClick={() => { setMessages([{ id: 'h-' + turn.id, role: 'user', content: turn.prompt }, { id: 'ha-' + turn.id, role: 'assistant', content: turn.answer, steps: turn.steps?.results || [], meta: { provider: turn.provider, status: turn.steps?.status } }]); setTab('chat'); }}
                    className="block w-full rounded-xl border border-[var(--color-border)] p-3 text-left text-xs hover:border-[var(--color-accent)]">
                    <p className="font-semibold">{turn.prompt}</p>
                    <p className="mt-1 line-clamp-2 text-[var(--color-text-muted)]">{turn.answer}</p>
                    <p className="mt-1 text-[10px] text-[var(--color-text-subtle)]">{new Date(turn.created_at).toLocaleString()} · {turn.provider} · {turn.steps?.status}</p>
                  </button>
                ))}
              </div>
            ) : null}

            {tab === 'agent' ? <JarvisAgentPanel /> : null}

            {tab === 'settings' ? (
              <div className="space-y-3 text-xs">
                <label className="block">Modo de autonomía
                  <select value={prefs.mode} onChange={(event) => setPrefs({ ...prefs, mode: event.target.value })} className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-main)] px-2 py-1.5">
                    {Object.entries(MODE_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label className="block">Proveedor de IA
                  <select value={prefs.provider} onChange={(event) => setPrefs({ ...prefs, provider: event.target.value })} className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-main)] px-2 py-1.5">
                    {Object.entries(PROVIDER_LABEL).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                  </select>
                </label>
                <label className="block">Voz local
                  <select value={prefs.voice} onChange={(event) => setPrefs({ ...prefs, voice: event.target.value })} className="mt-1 w-full rounded-lg border border-[var(--color-border)] bg-[var(--color-bg-main)] px-2 py-1.5">
                    <option value="">Automática (español local)</option>
                    {voice.voices.map((item) => <option key={item.voiceURI} value={item.voiceURI}>{item.name} ({item.lang})</option>)}
                  </select>
                </label>
                <label className="block">Velocidad: {Number(prefs.rate).toFixed(1)}
                  <input type="range" min="0.5" max="2" step="0.1" value={prefs.rate} onChange={(event) => setPrefs({ ...prefs, rate: Number(event.target.value) })} className="w-full" />
                </label>
                <label className="block">Volumen: {Math.round(Number(prefs.volume) * 100)}%
                  <input type="range" min="0" max="1" step="0.05" value={prefs.volume} onChange={(event) => setPrefs({ ...prefs, volume: Number(event.target.value) })} className="w-full" />
                </label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={prefs.autoSpeak} onChange={(event) => setPrefs({ ...prefs, autoSpeak: event.target.checked })} /> Leer respuestas en voz alta</label>
                <label className="flex items-center gap-2"><input type="checkbox" checked={prefs.compact} onChange={(event) => setPrefs({ ...prefs, compact: event.target.checked })} /> Modo compacto</label>
                <p className="rounded-lg bg-[var(--color-bg-main)] p-2 text-[11px] text-[var(--color-text-muted)]">
                  El dictado usa la Web Speech API del navegador. La palabra «JARVIS» solo se activa con reconocimiento local compatible; si no está disponible, se informa y el chat escrito sigue operativo.
                </p>
                <div className="flex gap-2">
                  <button type="button" onClick={() => savePrefs()} className="flex-1 rounded-lg bg-[var(--color-accent)] px-2 py-1.5 font-semibold text-white">Guardar</button>
                  <button type="button" onClick={clearPrefs} className="rounded-lg border border-[var(--color-border)] px-2 py-1.5 font-semibold">Restablecer</button>
                </div>
              </div>
            ) : null}
          </div>
        </aside>
      </div>
    </div>
  );
}
