import { afterEach, describe, expect, it, vi } from 'vitest';
import { checkAdmin, requireAdmin } from './auth';

/** Крошечный `Request`: роуты принимают именно его. */
const req = (init: { headers?: Record<string, string>; url?: string } = {}) =>
  new Request(init.url ?? 'http://localhost:3000/api/discover', { headers: init.headers });

const env = (overrides: Record<string, string> = {}) =>
  ({ NODE_ENV: 'development', ...overrides }) as unknown as NodeJS.ProcessEnv;

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('checkAdmin', () => {
  it('без ADMIN_TOKEN локально пропускает — панель под рукой', () => {
    expect(checkAdmin(req(), env()).ok).toBe(true);
  });

  it('без ADMIN_TOKEN в production отвечает 503: отказ лучше открытой публикации', async () => {
    const result = checkAdmin(req(), env({ NODE_ENV: 'production' }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(503);
      expect((await result.response.json()).error).toContain('ADMIN_TOKEN');
    }
  });

  it('с ADMIN_TOKEN не пускает без токена', async () => {
    const result = checkAdmin(req(), env({ ADMIN_TOKEN: 's3cret' }));
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.response.status).toBe(401);
      expect((await result.response.json()).error).toContain('Bearer');
    }
  });

  it('принимает Bearer, X-Admin-Token и ?token=', () => {
    const withEnv = env({ ADMIN_TOKEN: 's3cret' });
    expect(checkAdmin(req({ headers: { authorization: 'Bearer s3cret' } }), withEnv).ok).toBe(true);
    expect(checkAdmin(req({ headers: { authorization: 'bearer s3cret' } }), withEnv).ok).toBe(true);
    expect(checkAdmin(req({ headers: { 'x-admin-token': 's3cret' } }), withEnv).ok).toBe(true);
    expect(
      checkAdmin(req({ url: 'http://localhost:3000/api/discover?token=s3cret' }), withEnv).ok
    ).toBe(true);
  });

  it('не пускает чужой или обрезанный токен', () => {
    const withEnv = env({ ADMIN_TOKEN: 's3cret' });
    expect(checkAdmin(req({ headers: { authorization: 'Bearer wrong' } }), withEnv).ok).toBe(false);
    expect(checkAdmin(req({ headers: { authorization: 'Bearer s3cre' } }), withEnv).ok).toBe(false);
    expect(checkAdmin(req({ headers: { 'x-admin-token': 's3cret-2' } }), withEnv).ok).toBe(false);
  });
});

describe('requireAdmin', () => {
  it('возвращает null, когда доступ разрешён', () => {
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('ADMIN_TOKEN', '');
    expect(requireAdmin(req())).toBeNull();
  });

  it('возвращает готовый 401, когда токен задан, а запрос без него', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ADMIN_TOKEN', 's3cret');
    const denied = requireAdmin(req());
    expect(denied?.status).toBe(401);
  });

  it('пропускает правильный токен', () => {
    vi.stubEnv('NODE_ENV', 'production');
    vi.stubEnv('ADMIN_TOKEN', 's3cret');
    expect(requireAdmin(req({ headers: { authorization: 'Bearer s3cret' } }))).toBeNull();
  });
});
