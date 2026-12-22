import crypto from 'node:crypto';
import path from 'node:path';
import {
  DISCOVERY_SOURCES,
  withBuiltinFlag,
  type ApiConfig,
  type DiscoverySource,
  type SourceKind,
  type SourceLanguage,
} from './sources';
import { dataDir, readDataJson, writeDataJson } from './store';
import { isSupabaseStore, serviceClient } from './remote';

/**
 * Реестр источников (встроенные + добавленные админом), их здоровье и история запусков.
 * Файловый режим — `.data/sources.json`, `.data/source-health.json`, `.data/runs.json`.
 * Supabase-режим (DISCOVERY_STORE=supabase) — таблицы `opportunity_sources`, `discovery_runs`.
 */

export interface SourceHealth {
  lastRunAt?: string;
  lastStatus?: 'ok' | 'error' | 'empty';
  lastError?: string;
  itemsFound?: number;
  itemsPublished?: number;
}

interface PersistedSources {
  sources: DiscoverySource[];
}

export interface SourceInput {
  id?: string;
  name: string;
  url: string;
  kind: SourceKind;
  language: SourceLanguage;
  maxItems?: number;
  minLinkText?: number;
  enabled?: boolean;
  note?: string;
  categoryHint?: string;
  apiConfig?: ApiConfig;
}

const SOURCE_KINDS: SourceKind[] = ['rss', 'html', 'wp', 'telegram', 'api'];
const SOURCE_LANGUAGES: SourceLanguage[] = ['ru', 'en', 'kz'];

function sourcesFile(): string {
  return path.join(dataDir(), 'sources.json');
}
function healthFile(): string {
  return path.join(dataDir(), 'source-health.json');
}
function runsFile(): string {
  return path.join(dataDir(), 'runs.json');
}

export function slugifySourceId(name: string): string {
  // id источника допускает только [a-z0-9-], поэтому кириллицу транслитерируем в латиницу.
  const map: Record<string, string> = {
    а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y',
    к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f',
    х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '', э: 'e', ю: 'yu', я: 'ya',
    ә: 'a', ғ: 'g', қ: 'k', ң: 'n', ө: 'o', ұ: 'u', ү: 'u', һ: 'h', і: 'i',
  };
  const base = name
    .toLowerCase()
    .split('')
    .map((ch) => map[ch] ?? ch)
    .join('')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 36)
    .replace(/-+$/g, '');
  const hash = crypto.createHash('sha1').update(name).digest('hex').slice(0, 6);
  return `${base || 'source'}-${hash}`;
}

export function validateSourceInput(input: SourceInput): { ok: true; source: DiscoverySource } | { ok: false; error: string } {
  const name = String(input.name ?? '').trim().slice(0, 120);
  if (name.length < 2) return { ok: false, error: 'Укажите название источника' };
  let url: URL;
  try {
    url = new URL(String(input.url ?? '').trim());
  } catch {
    return { ok: false, error: 'Некорректная ссылка на источник' };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false, error: 'Ссылка должна начинаться с http(s)://' };
  if (url.username || url.password) return { ok: false, error: 'Ссылки с логином/паролем не поддерживаются' };
  if (!SOURCE_KINDS.includes(input.kind)) return { ok: false, error: 'Неизвестный тип источника' };
  if (!SOURCE_LANGUAGES.includes(input.language)) return { ok: false, error: 'Неизвестный язык источника' };

  const maxItems = Math.max(1, Math.min(50, Number(input.maxItems) || 10));
  const minLinkText = input.minLinkText ? Math.max(10, Math.min(120, Number(input.minLinkText))) : 20;
  const id = (input.id ?? '').trim() || slugifySourceId(`${name}-${url.hostname}`);
  if (!/^[a-z0-9][a-z0-9-]{1,60}$/i.test(id)) return { ok: false, error: 'Некорректный идентификатор источника' };

  return {
    ok: true,
    source: {
      id,
      name,
      url: url.toString(),
      kind: input.kind,
      language: input.language,
      maxItems,
      minLinkText,
      enabled: input.enabled !== false,
      note: input.note?.trim().slice(0, 240) || undefined,
      categoryHint: input.categoryHint?.trim().slice(0, 40) || undefined,
      apiConfig: input.kind === 'api' && input.apiConfig ? input.apiConfig : undefined,
    },
  };
}

async function readPersistedSources(): Promise<DiscoverySource[]> {
  if (isSupabaseStore()) {
    const { data, error } = await serviceClient().from('opportunity_sources').select('*');
    if (error) throw new Error(`opportunity_sources: ${error.message}`);
    return (data ?? []).map((row) => ({
      id: row.source_key,
      name: row.name,
      url: row.url,
      kind: row.kind,
      language: row.language,
      maxItems: row.max_items ?? 12,
      minLinkText: row.min_link_text ?? 20,
      enabled: row.enabled !== false,
      note: row.note ?? undefined,
      categoryHint: row.category_hint ?? undefined,
      apiConfig: (row.api_config as ApiConfig | null) ?? undefined,
    }));
  }
  const stored = await readDataJson<PersistedSources>(sourcesFile(), { sources: [] });
  return Array.isArray(stored.sources) ? stored.sources : [];
}

async function writePersistedSources(sources: DiscoverySource[]): Promise<void> {
  if (isSupabaseStore()) {
    const client = serviceClient();
    if (sources.length === 0) return;
    const rows = sources.map((source) => ({
      source_key: source.id,
      name: source.name,
      url: source.url,
      kind: source.kind,
      language: source.language,
      category_hint: source.categoryHint ?? null,
      api_config: source.apiConfig ?? null,
      max_items: source.maxItems,
      min_link_text: source.minLinkText ?? 20,
      enabled: source.enabled,
      builtin: Boolean(DISCOVERY_SOURCES.some((s) => s.id === source.id)),
      note: source.note ?? null,
      updated_at: new Date().toISOString(),
    }));
    const { error } = await client.from('opportunity_sources').upsert(rows, { onConflict: 'source_key' });
    if (error) throw new Error(`opportunity_sources save: ${error.message}`);
    return;
  }
  await writeDataJson(sourcesFile(), { sources });
}

/** Встроенные источники (из кода) + сохранённые переопределения/пользовательские источники. */
export async function getAllSources(): Promise<DiscoverySource[]> {
  let persisted: DiscoverySource[] = [];
  try {
    persisted = await readPersistedSources();
  } catch (error) {
    console.error('[registry] failed to read sources:', error instanceof Error ? error.message : error);
  }
  const byId = new Map<string, DiscoverySource>();
  for (const builtin of DISCOVERY_SOURCES) {
    byId.set(builtin.id, withBuiltinFlag({ ...builtin }, true));
  }
  for (const entry of persisted) {
    const existing = byId.get(entry.id);
    if (existing) {
      byId.set(entry.id, {
        ...existing,
        ...entry,
        id: existing.id,
        builtin: true,
      });
    } else {
      byId.set(entry.id, { ...entry, builtin: false });
    }
  }
  return [...byId.values()];
}

export async function getSourceById(id: string): Promise<DiscoverySource | undefined> {
  return (await getAllSources()).find((source) => source.id === id);
}

/** Создаёт или обновляет источник (встроенный можно менять/отключать, но не удалять). */
export async function saveSource(
  input: SourceInput
): Promise<{ source: DiscoverySource } | { error: string }> {
  const existing = input.id ? (await getAllSources()).find((s) => s.id === input.id) : undefined;
  const checked = validateSourceInput({ ...input, id: input.id ?? existing?.id });
  if (!checked.ok) return { error: checked.error };
  const source = checked.source;

  if (existing?.builtin) {
    // Встроенный источник: сохраняем только настраиваемые поля, не ломая код-определение.
    const merged: DiscoverySource = {
      ...existing,
      name: source.name,
      url: source.url,
      kind: source.kind,
      language: source.language,
      maxItems: source.maxItems,
      minLinkText: source.minLinkText,
      enabled: source.enabled,
      note: source.note,
      categoryHint: source.categoryHint,
      apiConfig: source.apiConfig,
      builtin: true,
    };
    await persistOne(merged);
    return { source: merged };
  }

  // Пользовательский источник: id должен быть уникальным
  let id = source.id;
  const all = await getAllSources();
  if (existing) {
    id = existing.id;
  } else if (all.some((s) => s.id === id)) {
    id = `${id}-${crypto.randomBytes(2).toString('hex')}`;
  }
  const saved: DiscoverySource = { ...source, id, builtin: false };
  await persistOne(saved);
  return { source: saved };
}

async function persistOne(source: DiscoverySource): Promise<void> {
  const all = await getAllSources();
  const next = all.some((s) => s.id === source.id)
    ? all.map((s) => (s.id === source.id ? source : s))
    : [...all, source];
  await writePersistedSources(next);
}

export async function deleteSource(id: string): Promise<{ ok: true } | { error: string }> {
  const all = await getAllSources();
  const source = all.find((s) => s.id === id);
  if (!source) return { error: 'Источник не найден' };
  if (source.builtin) return { error: 'Встроенный источник нельзя удалить — его можно только отключить' };
  const next = all.filter((s) => s.id !== id);
  if (isSupabaseStore()) {
    const { error } = await serviceClient().from('opportunity_sources').delete().eq('source_key', id);
    if (error) return { error: error.message };
  } else {
    await writePersistedSources(next);
  }
  return { ok: true };
}

// ============================================================================
// Здоровье источников
// ============================================================================

export async function getSourceHealth(): Promise<Record<string, SourceHealth>> {
  if (isSupabaseStore()) {
    try {
      const { data, error } = await serviceClient()
        .from('opportunity_sources')
        .select('source_key, last_run_at, last_status, last_error, items_found, items_published');
      if (error) throw error;
      const health: Record<string, SourceHealth> = {};
      for (const row of data ?? []) {
        health[row.source_key] = {
          lastRunAt: row.last_run_at ?? undefined,
          lastStatus: (row.last_status as SourceHealth['lastStatus']) ?? undefined,
          lastError: row.last_error ?? undefined,
          itemsFound: row.items_found ?? undefined,
          itemsPublished: row.items_published ?? undefined,
        };
      }
      return health;
    } catch (error) {
      console.error('[registry] health read failed:', error instanceof Error ? error.message : error);
      return {};
    }
  }
  return readDataJson<Record<string, SourceHealth>>(healthFile(), {});
}

/**
 * Состояние здоровья источников пишется в один файл, поэтому read-modify-write
 * сериализуем: параллельные вызовы из Promise.all не должны терять обновления.
 */
let healthWriteQueue: Promise<void> = Promise.resolve();

export function recordSourceResult(sourceId: string, health: SourceHealth): Promise<void> {
  healthWriteQueue = healthWriteQueue.then(() => recordSourceResultInner(sourceId, health));
  return healthWriteQueue;
}

async function recordSourceResultInner(sourceId: string, health: SourceHealth): Promise<void> {
  try {
    if (isSupabaseStore()) {
      const source = (await getAllSources()).find((s) => s.id === sourceId);
      if (!source) return;
      const { error } = await serviceClient()
        .from('opportunity_sources')
        .upsert(
          {
            source_key: source.id,
            name: source.name,
            url: source.url,
            kind: source.kind,
            language: source.language,
            category_hint: source.categoryHint ?? null,
            api_config: source.apiConfig ?? null,
            max_items: source.maxItems,
            min_link_text: source.minLinkText ?? 20,
            enabled: source.enabled,
            builtin: Boolean(source.builtin),
            note: source.note ?? null,
            last_run_at: health.lastRunAt ?? new Date().toISOString(),
            last_status: health.lastStatus ?? null,
            last_error: health.lastError?.slice(0, 500) ?? null,
            items_found: health.itemsFound ?? 0,
            items_published: health.itemsPublished ?? 0,
            updated_at: new Date().toISOString(),
          },
          { onConflict: 'source_key' }
        );
      if (error) throw error;
      return;
    }
    const all = await readDataJson<Record<string, SourceHealth>>(healthFile(), {});
    all[sourceId] = { ...all[sourceId], ...health, lastError: health.lastError?.slice(0, 500) };
    await writeDataJson(healthFile(), all);
  } catch (error) {
    console.error('[registry] failed to record source health:', error instanceof Error ? error.message : error);
  }
}

// ============================================================================
// История запусков
// ============================================================================

export interface RunRecord {
  id: string;
  startedAt: string;
  finishedAt?: string;
  trigger: 'manual' | 'cron' | 'script';
  sourcesUsed: number;
  collected: number;
  classified: number;
  rejected: number;
  added: number;
  skipped: number;
  expired: number;
  offTarget: number;
  invalid: number;
  errors: string[];
  report: Record<string, unknown>;
}

export type RunReportLike = Omit<RunRecord, 'id' | 'trigger'> & { trigger?: 'manual' | 'cron' | 'script' };

export async function recordRun(report: RunReportLike): Promise<RunRecord> {
  const record: RunRecord = { ...report, id: crypto.randomUUID(), trigger: report.trigger ?? 'manual' };
  try {
    if (isSupabaseStore()) {
      const { error } = await serviceClient().from('discovery_runs').insert({
        started_at: report.startedAt,
        finished_at: report.finishedAt ?? new Date().toISOString(),
        trigger: record.trigger === 'script' ? 'manual' : record.trigger,
        sources_used: report.sourcesUsed,
        collected: report.collected,
        classified: report.classified,
        rejected_by_ai: report.rejected,
        deduplicated: report.skipped,
        added_to_queue: report.added,
        published:
          report.added +
          (typeof report.report?.promoted === 'number' ? report.report.promoted : 0),
        errors: report.errors.slice(0, 20).join('\n').slice(0, 4000) || null,
        report: report.report,
      });
      if (error) throw error;
      return record;
    }
    const runs = await readDataJson<RunRecord[]>(runsFile(), []);
    runs.unshift(record);
    await writeDataJson(runsFile(), runs.slice(0, 50));
  } catch (error) {
    console.error('[registry] failed to record run:', error instanceof Error ? error.message : error);
  }
  return record;
}

export async function listRuns(limit = 20): Promise<RunRecord[]> {
  try {
    if (isSupabaseStore()) {
      const { data, error } = await serviceClient()
        .from('discovery_runs')
        .select('*')
        .order('started_at', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return (data ?? []).map((row) => ({
        id: row.id,
        startedAt: row.started_at,
        finishedAt: row.finished_at ?? undefined,
        trigger: row.trigger === 'cron' ? 'cron' : 'manual',
        sourcesUsed: row.sources_used ?? 0,
        collected: row.collected ?? 0,
        classified: row.classified ?? 0,
        rejected: row.rejected_by_ai ?? 0,
        added: row.added_to_queue ?? 0,
        skipped: row.deduplicated ?? 0,
        expired: 0,
        offTarget: 0,
        invalid: 0,
        errors: row.errors ? String(row.errors).split('\n') : [],
        report: (row.report as Record<string, unknown>) ?? {},
      }));
    }
    const runs = await readDataJson<RunRecord[]>(runsFile(), []);
    return runs.slice(0, limit);
  } catch (error) {
    console.error('[registry] failed to list runs:', error instanceof Error ? error.message : error);
    return [];
  }
}
