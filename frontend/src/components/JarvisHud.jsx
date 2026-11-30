import React from 'react';
import { Activity, AlertTriangle, BrainCircuit, Check, CircleDot, Clock, Cpu, HardDrive, MemoryStick, Radio, ShieldCheck, X } from 'lucide-react';
import '../styles/jarvis-hud.css';

const STAGE_LABEL = {
  idle: 'En espera',
  listening: 'Escuchando',
  wake: 'Palabra JARVIS activa',
  processing: 'Procesando',
  planning: 'Planificando',
  executing: 'Ejecutando',
  speaking: 'Respondiendo',
  error: 'Error',
};

export function HudCore({ stage = 'idle', audioActive = false, busy = false, steps = [], error = false, level = 0 }) {
  const current = error ? 'error' : busy ? 'executing' : stage;
  const active = audioActive || ['listening', 'wake', 'speaking'].includes(current) || busy;
  const completed = steps.filter((item) => item.status === 'completed').length;
  // En reposo no hay operación: mostrar 100 % sugería falsamente que algo terminó.
  const progress = steps.length ? Math.round((completed / steps.length) * 100) : busy ? 12 : 0;
  const sinOperacion = !steps.length && !busy;
  const energia = active ? Math.max(0.12, Math.min(1, Number(level) || 0.16)) : 0.06;
  const estado = error ? 'error' : busy ? 'executing' : current;
  return (
    <div className={`jarvis-hud jarvis-hud--${estado} flex min-h-[224px] flex-col gap-4 p-4 lg:flex-row lg:items-center lg:justify-between lg:p-5`}
      style={{ '--jarvis-level': energia }} data-estado={estado}>
      <div className="flex items-center gap-5">
        <div className={`jarvis-core ${active ? 'active' : ''} ${error ? 'error' : ''} ${current === 'speaking' ? 'speaking' : ''} ${current === 'listening' ? 'listening' : ''}`}
          role="img" aria-label={`Núcleo JARVIS: ${STAGE_LABEL[current] || 'En espera'}`}>
          <span className="jarvis-core-halo" />
          <span className="jarvis-core-ring outer" />
          <span className="jarvis-core-ring middle" />
          <span className="jarvis-core-ring inner" />
          <span className="jarvis-core-dot" />
          <span className="jarvis-core-center"><BrainCircuit className="h-8 w-8" strokeWidth={1.4} /></span>
        </div>
        <div className="min-w-[190px]">
          <p className="jarvis-hud-label flex items-center gap-2">
            <CircleDot className="jarvis-core-status-icon h-3 w-3" aria-hidden="true" /> JARVIS CORE · {estado.toUpperCase()}
          </p>
          <h1 className="jarvis-hud-title mt-1 text-2xl font-semibold tracking-tight">{STAGE_LABEL[current] || 'En espera'}</h1>
          <p className="jarvis-hud-copy mt-1 max-w-sm text-xs leading-relaxed">
            Orquestación de herramientas autorizadas, monitorización local y ejecución verificable.
          </p>
          <div className="jarvis-wave mt-3" aria-hidden="true">
            {Array.from({ length: 22 }, (_, index) => <span key={index} style={{ '--bar': (index % 7) / 6 }} />)}
          </div>
        </div>
      </div>

      <div className="grid w-full gap-3 lg:w-[340px]">
        <div className="jarvis-hud-panel p-3">
          <div className="flex items-center justify-between text-[11px]">
            <span className="jarvis-hud-label">{sinOperacion ? 'Estado de operación' : 'Progreso de operación'}</span>
            <span className="jarvis-hud-value font-semibold">{sinOperacion ? 'En espera' : `${progress}%`}</span>
          </div>
          {steps.length || busy ? (
            <div className={`jarvis-meter mt-2 ${busy && !steps.length ? 'indeterminate' : ''}`}>
              <span style={{ width: `${progress}%` }} />
            </div>
          ) : null}
          <div className="mt-2 flex flex-wrap gap-1.5">
            {steps.length ? steps.slice(0, 6).map((step, index) => (
              <span key={`${step.id}-${index}`} className="jarvis-tool-chip" title={step.status}>
                {step.status === 'completed' ? <Check className="mr-1 inline h-3 w-3" />
                  : step.status === 'failed' ? <X className="mr-1 inline h-3 w-3" />
                    : <Clock className="mr-1 inline h-3 w-3" />}
                {step.name || step.id}
              </span>
            )) : <span className="jarvis-tool-chip">Sin pasos activos</span>}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2 text-center">
          {[
            ['Herramientas', String(steps.length).padStart(2, '0')],
            ['Completadas', String(completed).padStart(2, '0')],
            ['Modo', busy ? 'LIVE' : 'READY'],
          ].map(([label, value]) => (
            <div key={label} className="jarvis-hud-panel px-2 py-2">
              <p className="jarvis-hud-label">{label}</p>
              <p className="jarvis-hud-value mt-0.5 text-sm font-semibold">{value}</p>
            </div>
          ))}
        </div>
      </div>
      <span className="jarvis-scan" aria-hidden="true" />
    </div>
  );
}

function gb(bytes) {
  return typeof bytes === 'number' ? `${(bytes / 1073741824).toFixed(1)} GB` : '—';
}

export function TelemetryStrip({ telemetry, available, detail }) {
  const cards = [
    { label: 'CPU', value: telemetry?.cpu ? String(telemetry.cpu) : '—', icon: Cpu },
    { label: 'RAM libre', value: telemetry ? `${gb(telemetry.ram_disponible_bytes)} / ${gb(telemetry.ram_total_bytes)}` : '—', icon: MemoryStick },
    { label: 'Disco', value: telemetry ? gb(telemetry.disco_sistema_libre_bytes) : '—', icon: HardDrive },
    { label: 'Batería', value: telemetry?.bateria_porcentaje == null ? '—' : `${telemetry.bateria_porcentaje}%`, icon: Activity },
  ];
  const ramPct = telemetry?.ram_total_bytes && telemetry?.ram_disponible_bytes != null
    ? Math.max(0, Math.min(100, Math.round(((telemetry.ram_total_bytes - telemetry.ram_disponible_bytes) / telemetry.ram_total_bytes) * 100)))
    : 0;
  return (
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4" aria-label="Monitorización real del computador">
      {cards.map(({ label, value, icon: Icon }, index) => (
        <div key={label} className="jarvis-hud-panel p-2.5">
          <p className="jarvis-hud-label flex items-center justify-between">
            <span className="flex items-center gap-1"><Icon className="jarvis-core-status-icon h-3 w-3" aria-hidden="true" /> {label}</span>
            <span className={available ? 'jarvis-state-ok' : 'jarvis-state-bad'} aria-label={available ? 'Disponible' : 'No disponible'}>●</span>
          </p>
          <p className="jarvis-hud-value mt-1 break-words text-xs font-semibold leading-tight" title={available ? value : detail || 'Agente no disponible'}>{available ? value : detail || 'Agente no disponible'}</p>
          {index === 1 ? <div className="jarvis-meter mt-2"><span style={{ width: `${ramPct}%` }} /></div> : null}
        </div>
      ))}
    </div>
  );
}

export function PipelineTimeline({ steps = [], busy }) {
  if (!steps.length) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--color-border)] p-3 text-xs text-[var(--color-text-muted)]">
        {busy ? 'Preparando plan de herramientas…' : 'Las operaciones aparecerán aquí con su estado real.'}
      </div>
    );
  }
  return (
    <ol className="space-y-2">
      {steps.map((step, index) => (
        <li key={`${step.id}-${index}`} className="flex items-start gap-2 rounded-lg border border-[var(--color-border)] p-2">
          <span className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${
            step.status === 'completed' ? 'bg-emerald-500/15 text-emerald-500'
              : step.status === 'failed' ? 'bg-rose-500/15 text-rose-500'
                : 'bg-amber-500/15 text-amber-500'}`}>
            {step.status === 'completed' ? <Check className="h-3 w-3" /> : step.status === 'failed' ? <X className="h-3 w-3" /> : index + 1}
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold">{step.name || step.id}</p>
            <p className="text-[10px] text-[var(--color-text-subtle)]">
              {step.status === 'completed' && step.durationMs != null ? `${step.durationMs} ms` : step.status}
              {step.summary ? ` · ${String(step.summary).slice(0, 90)}` : ''}
            </p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export function SecurityBadge({ label, ok }) {
  return (
    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-semibold ${ok ? 'bg-emerald-500/10 text-emerald-500' : 'bg-rose-500/10 text-rose-500'}`}>
      {ok ? <ShieldCheck className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />} {label}
    </span>
  );
}

export function RadioBadge({ label }) {
  return <span className="jarvis-tool-chip inline-flex items-center gap-1"><Radio className="h-3 w-3 text-cyan-300" /> {label}</span>;
}
