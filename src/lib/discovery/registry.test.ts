import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeEach, describe, expect, it } from 'vitest';

const dir = path.join(os.tmpdir(), `opp-hub-registry-${process.pid}-${Date.now()}`);
process.env.DISCOVERY_DATA_DIR = dir;
delete process.env.DISCOVERY_STORE;
delete process.env.SUPABASE_SERVICE_ROLE_KEY;

let registry: typeof import('./registry');
let store: typeof import('./store');

const validInput = (overrides: Record<string, unknown> = {}) => ({
  name: 'Олимпиады Казахстана',
  url: 'https://olympiads.example.org/feed/',
  kind: 'rss' as const,
  language: 'ru' as const,
  ...overrides,
});

beforeEach(async () => {
  registry = await import('./registry');
  store = await import('./store');
  await fs.rm(dir, { recursive: true, force: true });
});

afterAll(async () => {
  await fs.rm(dir, { recursive: true, force: true });
});

describe('validateSourceInput', () => {
  it('нормализует корректный источник и ограничивает лимиты', () => {
    const result = registry.validateSourceInput(validInput({ maxItems: 500, minLinkText: 1, note: '  заметка  ' }) as never);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.source).toMatchObject({
      name: 'Олимпиады Казахстана',
      kind: 'rss',
      language: 'ru',
      maxItems: 50,
      minLinkText: 10,
      enabled: true,
      note: 'заметка',
    });
    expect(result.source.id).toMatch(/^[a-z0-9-]+$/);
  });

  it('отклоняет пустое имя, неверную ссылку, логин/пароль и неизвестный тип/язык', () => {
    expect(registry.validateSourceInput(validInput({ name: '' }) as never).ok).toBe(false);
    expect(registry.validateSourceInput(validInput({ url: 'ftp://example.org/feed' }) as never).ok).toBe(false);
    expect(registry.validateSourceInput(validInput({ url: 'https://user:pass@example.org/feed' }) as never).ok).toBe(false);
    expect(registry.validateSourceInput(validInput({ kind: 'ftp' }) as never).ok).toBe(false);
    expect(registry.validateSourceInput(validInput({ language: 'de' }) as never).ok).toBe(false);
  });

  it('сохраняет apiConfig только для api-источников', () => {
    const api = registry.validateSourceInput(
      validInput({ kind: 'api', apiConfig: { adapter: 'generic', listPath: 'items' } }) as never
    );
    expect(api.ok && api.source.apiConfig?.listPath).toBe('items');
    const rss = registry.validateSourceInput(validInput({ apiConfig: { adapter: 'generic', listPath: 'items' } }) as never);
    expect(rss.ok && rss.source.apiConfig).toBeUndefined();
  });
});

describe('реестр источников', () => {
  it('включает встроенные источники и позволяет добавить пользовательский', async () => {
    const before = await registry.getAllSources();
    expect(before.length).toBeGreaterThan(0);
    expect(before.every((s) => s.builtin === true)).toBe(true);

    const saved = await registry.saveSource(validInput() as never);
    expect('source' in saved).toBe(true);
    if (!('source' in saved)) return;
    expect(saved.source.builtin).toBe(false);

    const after = await registry.getAllSources();
    expect(after.some((s) => s.id === saved.source.id)).toBe(true);
    // Файл sources.json реально записан в динамический dataDir()
    await expect(fs.readFile(path.join(store.dataDir(), 'sources.json'), 'utf8')).resolves.toContain(saved.source.id);
  });

  it('обновляет существующий пользовательский источник, не плодя дубликаты id', async () => {
    const created = await registry.saveSource(validInput() as never);
    if (!('source' in created)) throw new Error(created.error);
    const updated = await registry.saveSource({ ...validInput({ name: 'Обновлённое имя' }), id: created.source.id } as never);
    expect('source' in updated).toBe(true);
    if (!('source' in updated)) return;
    expect(updated.source.id).toBe(created.source.id);
    expect(updated.source.name).toBe('Обновлённое имя');
    const all = await registry.getAllSources();
    expect(all.filter((s) => s.name === 'Обновлённое имя')).toHaveLength(1);
  });

  it('встроенный источник можно отключить, но нельзя удалить', async () => {
    const builtin = (await registry.getAllSources())[0];
    const disabled = await registry.saveSource({
      id: builtin.id,
      name: builtin.name,
      url: builtin.url,
      kind: builtin.kind,
      language: builtin.language,
      enabled: false,
    } as never);
    expect('source' in disabled && disabled.source.enabled).toBe(false);
    const reloaded = (await registry.getAllSources()).find((s) => s.id === builtin.id);
    expect(reloaded?.enabled).toBe(false);
    expect(reloaded?.builtin).toBe(true);

    const removed = await registry.deleteSource(builtin.id);
    expect('error' in removed).toBe(true);
    // возвращаем как было
    await registry.saveSource({
      id: builtin.id,
      name: builtin.name,
      url: builtin.url,
      kind: builtin.kind,
      language: builtin.language,
      enabled: true,
    } as never);
  });

  it('удаляет пользовательский источник', async () => {
    const created = await registry.saveSource(validInput() as never);
    if (!('source' in created)) throw new Error(created.error);
    const removed = await registry.deleteSource(created.source.id);
    expect(removed).toEqual({ ok: true });
    expect((await registry.getAllSources()).some((s) => s.id === created.source.id)).toBe(false);
    expect('error' in (await registry.deleteSource('missing-id'))).toBe(true);
  });
});
