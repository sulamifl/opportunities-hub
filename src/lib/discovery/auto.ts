import { listRuns } from './registry';
import { isSupabaseStore } from './remote';
import {
  expirePublishedInCatalog,
  readCatalog,
  readDataJson,
  writeDataJson,
  type CatalogOpportunity,
} from './store';
import { refreshCatalogDeadlines, runDiscovery, type RunReport } from './run';

/** Как часто проверяем, не пора ли обновить каталог. */
const CHECK_INTERVAL_MS = 30 * 60 * 1000;
/** Если каталог пуст или последний запуск старше этого времени — запускаем парсер. */
const MAX_AGE_MS = 6 * 60 * 60 * 1000;
/** После неудачной/пустой попытки не долбим источники чаще, чем раз в 10 минут. */
const RETRY_COOLDOWN_MS = 10 * 60 * 1000;
const STATE_FILE = 'auto-run.json';

let started = false;
let running = false;

export interface AutoDiscoveryResult {
  skipped: boolean;
  reason?: 'disabled' | 'already-running' | 'cooldown' | 'fresh';
  report?: RunReport;
}

function autoRunDisabled(): boolean {
  const value = (process.env.DISCOVERY_AUTO_RUN ?? '').trim().toLowerCase();
  return value === '0' || value === 'false' || value === 'off' || value === 'no';
}

/**
 * Автоматический запуск парсера без действий администратора.
 * Публикация происходит внутри runDiscovery → saveExtracted: найденные возможности
 * сразу попадают в каталог. Возвращает skipped, если каталог ещё свежий.
 */
export async function maybeRunAutoDiscovery(
  options: { force?: boolean; now?: Date } = {}
): Promise<AutoDiscoveryResult> {
  if (!options.force && autoRunDisabled()) return { skipped: true, reason: 'disabled' };
  if (running) return { skipped: true, reason: 'already-running' };

  const now = options.now ?? new Date();

  let state: { lastAttemptAt?: string } = {};
  try {
    state = await readDataJson<{ lastAttemptAt?: string }>(STATE_FILE, {});
  } catch {
    state = {};
  }
  const lastAttempt = state.lastAttemptAt ? new Date(state.lastAttemptAt).getTime() : 0;
  if (!options.force && lastAttempt > 0 && now.getTime() - lastAttempt < RETRY_COOLDOWN_MS) {
    return { skipped: true, reason: 'cooldown' };
  }

  let catalog: CatalogOpportunity[] = [];
  try {
    catalog = await readCatalog();
  } catch {
    catalog = [];
  }
  const runs = await listRuns(1).catch(() => []);
  const lastRunAt = runs[0]?.finishedAt ?? runs[0]?.startedAt;
  const lastRunMs = lastRunAt ? new Date(lastRunAt).getTime() : 0;
  // В Supabase-режиме каталог лежит не в файле, поэтому ориентируемся только на историю запусков.
  const hasContent = isSupabaseStore() || catalog.length > 0;
  const fresh =
    hasContent &&
    lastRunMs > 0 &&
    now.getTime() - lastRunMs < MAX_AGE_MS;
  if (!options.force && fresh) return { skipped: true, reason: 'fresh' };

  running = true;
  try {
    try {
      await writeDataJson(STATE_FILE, { lastAttemptAt: now.toISOString() });
    } catch {
      // В среде только для чтения (serverless) отметка не критична.
    }

    await expirePublishedInCatalog(now).catch(() => undefined);
    const report = await runDiscovery({ limit: 24, trigger: 'cron' });
    await refreshCatalogDeadlines({ limit: 24 }).catch((error) => {
      console.warn(
        '[auto-discovery] deadlines refresh failed:',
        error instanceof Error ? error.message : error
      );
    });
    console.log(
      '[auto-discovery] collected',
      report.collected,
      'published',
      report.added,
      'promoted',
      report.promoted
    );
    return { skipped: false, report };
  } finally {
    running = false;
  }
}

/** Запускает фоновый планировщик один раз на процесс сервера (вызывается из instrumentation.ts). */
export function startAutoDiscoveryScheduler(): void {
  if (started) return;
  if (autoRunDisabled()) return;
  if (process.env.NEXT_PHASE === 'phase-production-build') return;
  if (process.env.VITEST) return;

  started = true;
  const tick = () => {
    void maybeRunAutoDiscovery()
      .then((result) => {
        if (result.skipped && result.reason && result.reason !== 'fresh' && result.reason !== 'cooldown') {
          console.log('[auto-discovery] skipped:', result.reason);
        }
      })
      .catch((error) => {
        console.warn(
          '[auto-discovery] failed:',
          error instanceof Error ? error.message : error
        );
      });
  };

  // Даём серверу спокойно скомпилироваться и ответить на первые запросы,
  // только потом запускаем сбор в фоне (важно для машин с небольшим объёмом памяти).
  const initial = setTimeout(tick, 20000);
  initial.unref?.();
  const interval = setInterval(tick, CHECK_INTERVAL_MS);
  interval.unref?.();
}
