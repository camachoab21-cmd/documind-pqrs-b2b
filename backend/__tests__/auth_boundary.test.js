import { jest } from '@jest/globals';
import bcrypt from 'bcryptjs';
import db from '../config/db.js';
import { login, _resetLoginLimiter } from '../controllers/auth.controller.js';

function response() {
  return { status: jest.fn().mockReturnThis(), json: jest.fn().mockReturnThis() };
}

describe('auth boundary', () => {
  let query;
  beforeEach(() => { _resetLoginLimiter(); query = jest.spyOn(db, 'query'); });
  afterEach(() => query.mockRestore());

  test('a known alternative password cannot bypass a different bcrypt hash', async () => {
    query.mockResolvedValue([{ id: 1, email: 'person@example.test', rol: 'ADMIN', password_hash: await bcrypt.hash('correct-secret', 4) }]);
    const res = response();
    await login({ body: { email: 'person@example.test', password: 'admin' }, ip: 'test' }, res);
    expect(res.status).toHaveBeenCalledWith(401);
    expect(res.json.mock.calls[0][0].token).toBeUndefined();
  });

  test('a database failure never grants a demo token', async () => {
    query.mockRejectedValue(new Error('database unavailable'));
    const res = response();
    await login({ body: { email: 'admin@documind.com', password: 'admin' }, ip: 'test' }, res);
    expect(res.status.mock.calls[0][0]).toBeGreaterThanOrEqual(500);
    expect(res.json.mock.calls[0][0].token).toBeUndefined();
  });

  test('the password matching the stored hash still grants a session', async () => {
    query.mockResolvedValue([{ id: 1, nombre: 'Test', email: 'person@example.test', rol: 'AGENTE', departamento: 'Legal', password_hash: await bcrypt.hash('correct-secret', 4) }]);
    const res = response();
    await login({ body: { email: 'person@example.test', password: 'correct-secret' }, ip: 'test' }, res);
    expect(res.status).toHaveBeenCalledWith(200);
    expect(res.json.mock.calls[0][0]).toMatchObject({ ok: true, usuario: { rol: 'AGENTE', departamento: 'Legal' } });
    expect(res.json.mock.calls[0][0].token).toEqual(expect.any(String));
  });
});
