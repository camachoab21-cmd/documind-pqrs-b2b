import axios from 'axios';

// En desarrollo se usa el proxy de Vite (/api). En despliegues donde el
// frontend y el backend están en dominios distintos, VITE_API_BASE_URL apunta
// a la API pública y CORS_ORIGINS debe incluir el dominio del frontend.
const api = axios.create({
  baseURL: (import.meta.env.VITE_API_BASE_URL || '/api').replace(/\/$/, ''),
  headers: {
    'Content-Type': 'application/json',
  },
});

// Interceptor: inyectar JWT automáticamente en todas las peticiones
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('documind_token');
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

// Interceptor: redirigir a login si el token expira (401)
api.interceptors.response.use(
  (response) => response,
  (error) => {
    if (error.response?.status === 401) {
      localStorage.removeItem('documind_token');
      localStorage.removeItem('documind_user');
      window.location.href = '/login';
    }
    return Promise.reject(error);
  }
);

// ─── Auth ────────────────────────────────────────────────────────────────────
export const authAPI = {
  login: (email, password) => api.post('/auth/login', { email, password }),
  me: () => api.get('/auth/me'),
  register: (data) => api.post('/auth/register', data),
};

// ─── Documents ───────────────────────────────────────────────────────────────
export const documentsAPI = {
  upload: (formData) =>
    api.post('/documents/upload', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  list: (params) => api.get('/documents', { params }),
  getById: (id) => api.get(`/documents/${id}`),
  delete: (id) => api.delete(`/documents/${id}`),
};

// ─── Chat RAG ────────────────────────────────────────────────────────────────
export const chatAPI = {
  warmup: () => api.post('/documind/warmup', null, { timeout: 12000 }),
  query: (payload, repositorio_id, thread_id) => {
    const body =
      payload && typeof payload === 'object'
        ? { ...payload }
        : { query: payload, repositorio_id: repositorio_id || undefined, thread_id };
    return api.post('/chat/query', body);
  },
  queryMultimodal: (formData) =>
    api.post('/chat/multimodal', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  getThreads: (repositorio_id) => api.get('/chat/threads', { params: { repositorio_id } }),
  createThread: (titulo, repositorio_id) => api.post('/chat/threads', { titulo, repositorio_id }),
  getMessages: (threadId) => api.get(`/chat/threads/${threadId}/messages`),
  deleteThread: (threadId) => api.delete(`/chat/threads/${threadId}`),
};

// ─── Visión por Computador e IA Multimodal ────────────────────────────────────
export const visionAPI = {
  procesarFormulario: (formData) =>
    api.post('/vision/procesar-formulario', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    }),
  indexarDocumento: (data) =>
    data instanceof FormData
      ? api.post('/vision/indexar-documento', data, {
          headers: { 'Content-Type': 'multipart/form-data' },
        })
      : api.post('/vision/indexar-documento', data),
};

// ─── Automatización Nativa PQRS (Ruta A) ──────────────────────────────────────
export const automationAPI = {
  radicar: (data) => api.post('/pqrs/radicar', data),
  consultar: (params) => api.get('/pqrs/consultar', { params }),
  tracking: (ticketId, token) => api.get(`/pqrs/${ticketId}/tracking`, { params: { token } }),
  actualizar: (ticketId, data) => api.post(`/pqrs/${ticketId}/actualizar`, data),
  calificar: (ticketId, data) => api.post(`/pqrs/${ticketId}/calificar`, data),
  logs: () => api.get('/pqrs/logs'),
};

// ─── Repositories ────────────────────────────────────────────────────────────
export const repositoriesAPI = {
  list: () => api.get('/repositories'),
  create: (data) => api.post('/repositories', data),
  delete: (id) => api.delete(`/repositories/${id}`),
};

// ─── Logs / Dashboard ────────────────────────────────────────────────────────
export const logsAPI = {
  list: (params) => api.get('/logs', { params }),
  dashboard: () => api.get('/logs/dashboard'),
};

// ─── PQRS & Mesa de Ayuda ─────────────────────────────────────────────────────
export const pqrsAPI = {
  list: (params) => api.get('/pqrs', { params }),
  getById: (ticketId) => api.get(`/pqrs/${ticketId}`),
  updateStatus: (ticketId, data) => api.put(`/pqrs/${ticketId}/estado`, data),
  getKpis: () => api.get('/pqrs/kpis'),
};

export default api;
