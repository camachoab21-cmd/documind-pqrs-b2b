import { jest } from '@jest/globals';
import db from '../config/db.js';
import { consultarRAG } from '../controllers/chat.controller.js';
import { TOOL_REGISTRY, plan } from '../jarvis/tools.js';
import { ALLOWED_APP_KEYS, capabilityAnswer, isCameraCaptureRequest, toolManifest } from '../jarvis/capabilities.js';
import { validateModelSteps } from '../jarvis/router.js';
import { newSessionTag, sessionTag } from '../jarvis/session.js';
import { JarvisError, inputText, positiveId } from '../jarvis/policy.js';
import {
  executeDirectTool, issueConfirmation, consumeConfirmation, stopUser, resumeUser, runJarvis,
} from '../jarvis/orchestrator.js';
import { fetchPublicText, isPublicIp, readableText } from '../jarvis/web.js';

function response() {
  return {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(payload) { this.body = payload; return this; },
  };
}

describe('JARVIS - planificación determinista y registro de herramientas', () => {
  test('abre únicamente aplicaciones de la lista permitida', () => {
    expect(plan('JARVIS, abre la calculadora')).toEqual([{ id: 'desktop.app.open', args: { app: 'calculator' } }]);
    expect(plan('abre visual studio code')).toEqual([{ id: 'desktop.app.open', args: { app: 'vscode' } }]);
    expect(plan('abre una aplicación desconocida')).not.toContainEqual(expect.objectContaining({ id: 'desktop.app.open' }));
  });

  test('clasifica consultas de recursos, PQRS y documentos sin comandos arbitrarios', () => {
    expect(plan('dime cuánta RAM está usando mi computador').map((step) => step.id)).toContain('desktop.system.status');
    expect(plan('consulta las PQRS críticas próximas a vencer').map((step) => step.id)).toContain('pqrs.list');
    expect(plan('busca documentos de mi departamento').map((step) => step.id)).toContain('docs.search');
  });

  test('solo agrega búsqueda externa cuando se solicita explícitamente', () => {
    expect(plan('consulta PQRS', { publicQuery: false }).map((step) => step.id)).not.toContain('web.search');
    expect(plan('busca en internet', { publicQuery: true }).map((step) => step.id)).toContain('web.search');
  });

  test('valida URL pública antes de navegar y evita rutas internas arbitrarias', () => {
    const steps = plan('abre https://example.com y resume');
    expect(steps).toContainEqual({ id: 'browser.open', args: { url: 'https://example.com' } });
    expect(plan('abre /etc/passwd')).toEqual([{ id: 'chat', args: { text: 'abre /etc/passwd' } }]);
  });

  test('el registro exige confirmación para acciones externas y de escritura', () => {
    expect(TOOL_REGISTRY['web.search'].confirmation).toBe(true);
    expect(TOOL_REGISTRY['desktop.files.create'].confirmation).toBe(true);
    expect(TOOL_REGISTRY['desktop.ui.set_text'].confirmation).toBe(true);
    expect(TOOL_REGISTRY['camera.capture'].confirmation).toBe(true);
    expect(TOOL_REGISTRY['camera.capture'].risk).toBe('sensitive');
    expect(TOOL_REGISTRY['desktop.system.status'].risk).toBe('read');
    expect(toolManifest(TOOL_REGISTRY, { desktopAvailable: false }).some((item) => item.id === 'camera.capture')).toBe(false);
    expect(toolManifest(TOOL_REGISTRY, { desktopAvailable: true }).find((item) => item.id === 'camera.capture')?.available).toBe(true);
  });

  test('interpreta lenguaje natural para abrir apps y distingue dispositivos sensibles', () => {
    expect(plan('abre la cámara')).toEqual([{ id: 'desktop.app.open', args: { app: 'camera' } }]);
    expect(plan('necesito abrir el bloc de notas')).toEqual([{ id: 'desktop.app.open', args: { app: 'notepad' } }]);
    expect(plan('ir al dashboard').map((step) => step.id)).toContain('navigate');
    expect(plan('graba con la cámara').map((step) => step.id)).toEqual(['capabilities.describe']);
    expect(plan('toma una foto')).toEqual([{ id: 'camera.capture', args: {} }]);
    expect(plan('captura una imagen de la cámara')).toEqual([{ id: 'camera.capture', args: {} }]);
    expect(capabilityAnswer('toma una foto')).toMatch(/confirmación explícita/i);
    expect(capabilityAnswer('graba con la cámara')).toMatch(/no puedo activar el sensor/i);
    expect(isCameraCaptureRequest('captura la pantalla')).toBe(false);
    expect(isCameraCaptureRequest('graba con la cámara')).toBe(false);
    expect(capabilityAnswer('¿qué puedes hacer?')).toMatch(/Cámara de Windows/);
  });

  test('rechaza planes propuestos por el modelo con herramientas o apps no registradas', () => {
    const valid = validateModelSteps({ steps: [{ id: 'desktop.app.open', args: { app: 'cámara' } }] }, TOOL_REGISTRY);
    expect(valid).toEqual([{ id: 'desktop.app.open', args: { app: 'camera' } }]);
    expect(validateModelSteps({ steps: [{ id: 'borrar_todo', args: {} }] }, TOOL_REGISTRY)).toBeNull();
    expect(validateModelSteps({ steps: [{ id: 'desktop.ui.set_text', args: { app: 'explorer', text: 'x' } }] }, TOOL_REGISTRY)).toBeNull();
    expect(ALLOWED_APP_KEYS).toContain('camera');
  });
});

describe('JARVIS - validación de entradas y políticas', () => {
  test('rechaza texto vacío, excesivo e identificadores inválidos', () => {
    expect(() => inputText('')).toThrow(JarvisError);
    expect(() => inputText('x'.repeat(2001))).toThrow(JarvisError);
    expect(positiveId('12')).toBe(12);
    expect(() => positiveId('0')).toThrow(JarvisError);
    expect(() => positiveId('1; DROP TABLE usuarios')).toThrow(JarvisError);
  });

  test('bloquea loopback, redes privadas y metadatos en la validación SSRF', async () => {
    expect(isPublicIp('127.0.0.1')).toBe(false);
    expect(isPublicIp('10.0.0.5')).toBe(false);
    expect(isPublicIp('192.168.1.2')).toBe(false);
    expect(isPublicIp('169.254.169.254')).toBe(false);
    expect(isPublicIp('::1')).toBe(false);
    expect(isPublicIp('8.8.8.8')).toBe(true);
    await expect(fetchPublicText('http://127.0.0.1/')).rejects.toThrow('no es público');
    await expect(fetchPublicText('http://169.254.169.254/latest/meta-data')).rejects.toThrow('no es público');
  });

  test('elimina scripts y etiquetas del contenido recuperado', () => {
    expect(readableText('<script>alert(1)</script><p>Hola <b>mundo</b></p>')).toBe('Hola mundo');
  });

  test('la confirmación está vinculada a usuario, herramienta y argumentos', () => {
    const args = { text: 'consulta pública' };
    const confirmation = issueConfirmation(7, 'web.search', args, 'Buscar en Internet');
    expect(() => consumeConfirmation(8, confirmation.id, 'web.search', args)).toThrow('no pertenece');
    expect(() => consumeConfirmation(7, confirmation.id, 'web.search', { text: 'otra consulta' })).toThrow('no corresponde');
    expect(consumeConfirmation(7, confirmation.id, 'web.search', args)).toBe(true);
    expect(() => consumeConfirmation(7, confirmation.id, 'web.search', args)).toThrow('no existe');
  });

  test('la parada de emergencia impide nuevas ejecuciones y se puede restablecer', async () => {
    stopUser(99);
    await expect(runJarvis({ user: { id: 99, rol: 'ADMIN' }, body: { text: 'hola' }, preferences: { mode: 'supervised', provider: 'local' } }))
      .rejects.toMatchObject({ status: 423 });
    expect(resumeUser(99).active).toBe(false);
  });

  test('la etiqueta de sesión es cerrada y no se expone al modelo', () => {
    expect(sessionTag('jt_ab12cd34')).toBe('jt_ab12cd34');
    expect(newSessionTag()).toMatch(/^jt_[0-9a-f]{16}$/);
    expect(sessionTag(undefined)).toBeNull();
    expect(() => sessionTag('jt_ABCDEF12')).toThrow(JarvisError);
    expect(() => sessionTag('../etc/passwd')).toThrow(JarvisError);
    const manifest = toolManifest(TOOL_REGISTRY, { desktopAvailable: true });
    expect(manifest.every((item) => !item.parameters.includes('session'))).toBe(true);
    expect(validateModelSteps({
      steps: [{ id: 'desktop.app.open', args: { app: 'calculator', session: 'jt_ab12cd34' } }],
    }, TOOL_REGISTRY)).toEqual([{ id: 'desktop.app.open', args: { app: 'calculator' } }]);
  });
});

describe('JARVIS - sesiones de prueba con recursos verificables', () => {
  const user = { id: 98, rol: 'ADMIN' };
  const preferences = { mode: 'supervised', provider: 'local' };

  test('rechaza una etiqueta inválida antes de ejecutar cualquier herramienta', async () => {
    await expect(runJarvis({ user, body: { text: 'hola' }, preferences, session: 'mala' }))
      .rejects.toMatchObject({ status: 400 });
    await expect(executeDirectTool({ user, tool: 'desktop.system.status', args: {}, preferences, session: 'mala' }))
      .rejects.toMatchObject({ status: 400 });
  });
});

describe('Aislamiento de conversaciones RAG por thread_id', () => {
  let query;
  beforeEach(() => { query = jest.spyOn(db, 'query'); });
  afterEach(() => query.mockRestore());

  test('rechaza escribir o leer un hilo de otro usuario antes de tocar el modelo', async () => {
    query.mockResolvedValue([{ usuario_id: 1 }]);
    const req = { user: { id: 2, rol: 'AGENTE' }, body: { query: 'hola', thread_id: '9' } };
    const res = response();
    await consultarRAG(req, res);
    expect(res.statusCode).toBe(403);
    expect(res.body.mensaje).toMatch(/permisos/i);
    expect(query).toHaveBeenCalledTimes(1);
    expect(String(query.mock.calls[0][0])).toMatch(/chat_threads/i);
  });

  test('rechaza identificadores de hilo no numéricos', async () => {
    const req = { user: { id: 2, rol: 'AGENTE' }, body: { query: 'hola', thread_id: '../9' } };
    const res = response();
    await consultarRAG(req, res);
    expect(res.statusCode).toBe(400);
    expect(query).not.toHaveBeenCalled();
  });

  test('devuelve 404 cuando el hilo no existe', async () => {
    query.mockResolvedValue([]);
    const req = { user: { id: 2, rol: 'AGENTE' }, body: { query: 'hola', thread_id: '9' } };
    const res = response();
    await consultarRAG(req, res);
    expect(res.statusCode).toBe(404);
  });
});
