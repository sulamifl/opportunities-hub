'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  CalendarClock,
  Check,
  Copy,
  ExternalLink,
  Gauge,
  ListChecks,
  Loader2,
  RefreshCw,
  Sparkles,
  X,
} from 'lucide-react';

/** Где браузер панели держит админ-токен. На сервере его нет — только в localStorage. */
const TOKEN_KEY = 'mentoria-admin-token';

interface Draft {
  id: string;
  title: string;
  description: string;
  category: string;
  format: string;
  gradeMin: number | null;
  gradeMax: number | null;
  deadline: string | null;
  requirements: string[];
  benefits: string[];
  language: string;
  link: string;
  sourceName: string;
  confidence: number;
  status: 'draft' | 'approved' | 'rejected';
  foundAt: string;
}

interface Stats {
  draft: number;
  approved: number;
  rejected: number;
  total: number;
  catalog: number;
  sources: number;
}

interface SourceInfo {
  id: string;
  name: string;
  kind: string;
  language: string;
  enabled: boolean;
  note?: string;
}

type Filter = 'draft' | 'approved' | 'rejected' | 'all';

/** Срок подачи уже прошёл — такие записи отсеиваются ещё при записи в очередь. */
function isPast(deadline: string | null): boolean {
  if (!deadline) return false;
  const date = new Date(`${deadline.slice(0, 10)}T23:59:59Z`);
  if (Number.isNaN(date.getTime())) return false;
  return date.getTime() < Date.now();
}

export default function DiscoveryPanel() {
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [sources, setSources] = useState<SourceInfo[]>([]);
  const [aiConfigured, setAiConfigured] = useState(true);
  const [filter, setFilter] = useState<Filter>('draft');
  const [loading, setLoading] = useState(false);
  const [running, setRunning] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [report, setReport] = useState<string | null>(null);
  const [rejected, setRejected] = useState<{ title: string; reason: string; source: string }[]>([]);
  const [threshold, setThreshold] = useState(0.6);
  const [batchBusy, setBatchBusy] = useState<
    'approve' | 'reject' | 'recalibrate' | 'deadlines' | 'dedupe' | 'purge' | null
  >(null);
  const [token, setToken] = useState('');
  const [tokenNeeded, setTokenNeeded] = useState(false);

  useEffect(() => {
    setToken(window.localStorage.getItem(TOKEN_KEY) ?? '');
  }, []);

  /**
   * Все запросы к админ-API идут через один вход: он подставляет `Authorization: Bearer`
   * и включает запрос токена, если сервер ответил 401/503.
   */
  const api = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (token) headers.set('Authorization', `Bearer ${token}`);

      const response = await fetch(url, { ...init, headers, cache: 'no-store' });
      if (response.status === 401 || response.status === 503) setTokenNeeded(true);
      else if (response.ok) setTokenNeeded(false);
      return response;
    },
    [token]
  );

  const saveToken = (value: string) => {
    const next = value.trim();
    if (next) window.localStorage.setItem(TOKEN_KEY, next);
    else window.localStorage.removeItem(TOKEN_KEY);
    setToken(next);
  };

  const load = useCallback(
    async (nextFilter: Filter) => {
      setLoading(true);
      try {
        const query = nextFilter === 'all' ? '' : `?status=${nextFilter}`;
        const response = await api(`/api/discover${query}`);
        const data = await response.json();
        if (!response.ok) {
          setReport(`Ошибка: ${data.error ?? response.statusText}`);
          return;
        }
        setDrafts(data.drafts ?? []);
        setStats(data.stats ?? null);
        setSources(data.sources ?? []);
        setAiConfigured(Boolean(data.aiConfigured));
      } catch (error) {
        setReport(error instanceof Error ? error.message : 'Не удалось загрузить черновики');
      } finally {
        setLoading(false);
      }
    },
    [api]
  );

  useEffect(() => {
    void load(filter);
  }, [filter, load, token]);

  const runDiscovery = async () => {
    setRunning(true);
    setReport(null);
    setRejected([]);
    try {
      const response = await api('/api/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: 18 }),
      });
      const data = await response.json();

      if (!response.ok) {
        setReport(`Ошибка: ${data.error ?? response.statusText}`);
        return;
      }

      const r = data.report;
      setRejected(Array.isArray(r.rejectedSamples) ? r.rejectedSamples : []);
      setReport(
        `Собрано ${r.collected}, отправлено в модель ${r.classified}, отклонено ${r.rejected}, добавлено ${r.added}, дублей ${r.skipped}` +
          (r.enriched ? ` · дочитано страниц ${r.enriched}, дедлайнов найдено ${r.deadlinesFound}` : '') +
          (r.expired ? ` · просрочено отсеяно ${r.expired}` : '') +
          (r.offTarget ? ` · не для 8–11 классов отсеяно ${r.offTarget}` : '') +
          (r.collectErrors?.length ? ` · ошибки источников: ${r.collectErrors.length}` : '') +
          (r.extractionErrors?.length ? ` · ошибки LLM: ${r.extractionErrors.join('; ')}` : '')
      );
      await load(filter);
    } catch (error) {
      setReport(error instanceof Error ? error.message : 'Обход не удался');
    } finally {
      setRunning(false);
    }
  };

  const runBatch = async (action: 'approve' | 'reject') => {
    setBatchBusy(action);
    setReport(null);
    try {
      const response = await api('/api/discover/batch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, threshold }),
      });
      const data = await response.json();

      if (!response.ok) {
        setReport(`Ошибка: ${data.error ?? response.statusText}`);
        return;
      }

      setReport(
        (action === 'approve'
          ? `Опубликовано ${data.result.changed} записей с уверенностью ≥ ${Math.round(threshold * 100)}%`
          : `Отклонено ${data.result.changed} записей с уверенностью < ${Math.round(threshold * 100)}%`) +
          (data.result.duplicates
            ? ` · не опубликовано дублей уже одобренного ${data.result.duplicates}`
            : '')
      );
      await load(filter);
    } catch (error) {
      setReport(error instanceof Error ? error.message : 'Пакетная модерация не удалась');
    } finally {
      setBatchBusy(null);
    }
  };

  const recalibrate = async () => {
    setBatchBusy('recalibrate');
    setReport(null);
    try {
      const response = await api('/api/discover/recalibrate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'draft' }),
      });
      const data = await response.json();

      if (!response.ok) {
        setReport(`Ошибка: ${data.error ?? response.statusText}`);
        return;
      }

      setReport(
        `Пересчитано ${data.changed} из ${data.total}: средняя уверенность ${data.before.avg} → ${data.after.avg}, ` +
          `записей ≥ 70% — ${data.before.high} → ${data.after.high}` +
          (data.expired ? ` · просрочено отсеяно ${data.expired}` : '') +
          (data.offTarget ? ` · не для 8–11 классов отсеяно ${data.offTarget}` : '')
      );
      await load(filter);
    } catch (error) {
      setReport(error instanceof Error ? error.message : 'Пересчёт не удался');
    } finally {
      setBatchBusy(null);
    }
  };

  const refreshDeadlines = async () => {
    setBatchBusy('deadlines');
    setReport(null);
    try {
      const response = await api('/api/discover/deadlines', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: 24 }),
      });
      const data = await response.json();

      if (!response.ok) {
        setReport(`Ошибка: ${data.error ?? response.statusText}`);
        return;
      }

      const samples = Array.isArray(data.samples) && data.samples.length > 0
        ? ` — например ${data.samples.slice(0, 3).map((s: { title: string; deadline: string }) => `${s.title} (${s.deadline})`).join('; ')}`
        : '';
      const expiredList = Array.isArray(data.expiredSamples) && data.expiredSamples.length > 0
        ? `: ${data.expiredSamples.slice(0, 3).map((s: { title: string; deadline: string }) => `${s.title} (${s.deadline})`).join('; ')}`
        : '';
      setReport(
        `Проверено опубликованных без срока ${data.checked}, срок найден у ${data.found}, записано ${data.updated}` +
          (data.fromCalendar ? ` (из календаря MLH ${data.fromCalendar})` : '') +
          (data.expired ? ` · просроченных найдено ${data.expired}${expiredList}` : '') +
          (data.withdrawn ? ` · снято с публикации просроченных ${data.withdrawn}` : '') +
          (data.parked ? ` · на странице срока нет, отложено ${data.parked}` : '') +
          samples +
          (data.errors?.length ? ` · ошибки страниц: ${data.errors.join('; ')}` : '')
      );
      await load(filter);
    } catch (error) {
      setReport(error instanceof Error ? error.message : 'Поиск дедлайнов не удался');
    } finally {
      setBatchBusy(null);
    }
  };

  const dedupeCatalog = async (apply: boolean) => {
    setBatchBusy('dedupe');
    setReport(null);
    try {
      const response = await api('/api/discover/dedupe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apply }),
      });
      const data = await response.json();

      if (!response.ok) {
        setReport(`Ошибка: ${data.error ?? response.statusText}`);
        return;
      }

      const groups = Array.isArray(data.groups) ? data.groups : [];
      const list = groups
        .slice(0, 3)
        .map((group: { titles: string[] }) => group.titles.slice(0, 2).join(' / '))
        .join('; ');
      setReport(
        `Проверено опубликованных ${data.checked}, кросс-языковых пар ${groups.length}` +
          (data.duplicates
            ? apply
              ? ` · снято с публикации дублей ${data.duplicates}`
              : ` · будет снято ${data.duplicates}`
            : ' — дублей нет') +
          (list ? ` — ${list}` : '')
      );
      if (apply) await load(filter);
    } catch (error) {
      setReport(error instanceof Error ? error.message : 'Дедуп не удался');
    } finally {
      setBatchBusy(null);
    }
  };

  /** Архив отказов нужен на неделю, а не навсегда: чистим всё старше 30 дней. */
  const purgeRejected = async () => {
    setBatchBusy('purge');
    setReport(null);
    try {
      const response = await api('/api/discover/purge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ olderThanDays: 30 }),
      });
      const data = await response.json();

      if (!response.ok) {
        setReport(`Ошибка: ${data.error ?? response.statusText}`);
        return;
      }

      setReport(
        data.result.removed
          ? `Удалено отклонённых старше 30 дней: ${data.result.removed}, осталось записей ${data.result.kept}`
          : `Чистить нечего: все отклонённые свежее 30 дней (всего записей ${data.result.kept})`
      );
      await load(filter);
    } catch (error) {
      setReport(error instanceof Error ? error.message : 'Чистка не удалась');
    } finally {
      setBatchBusy(null);
    }
  };

  const review = async (id: string, action: 'approve' | 'reject') => {
    setBusyId(id);
    try {
      const response = await api(`/api/discover/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      if (response.ok) {
        setDrafts((prev) => prev.filter((d) => d.id !== id));
        await load(filter);
      } else {
        const data = await response.json().catch(() => ({}));
        setReport(`Ошибка: ${data.error ?? response.statusText}`);
      }
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="min-h-screen pt-[88px] sm:pt-[100px] px-4 sm:px-6 pb-16" style={{ background: 'var(--bg)' }}>
      <div className="max-w-[1200px] mx-auto">
        <div className="flex items-end justify-between flex-wrap gap-4 mb-6">
          <div>
            <div className="text-[11px] sm:text-[12px] font-semibold uppercase tracking-[0.15em] mb-1" style={{ color: 'var(--accent)' }}>
              AI Discovery
            </div>
            <h1 className="font-display text-[clamp(1.6rem,5vw,2.6rem)] font-bold" style={{ color: 'var(--fg)' }}>
              Найдено ИИ
            </h1>
            <p className="text-[13px] sm:text-[14px] mt-1" style={{ color: 'var(--muted)' }}>
              Конвейер сам обходит {sources.filter((s) => s.enabled).length} источника, извлекает возможности и складывает их в очередь. Остаётся нажать «Опубликовать».
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              onClick={runDiscovery}
              disabled={running || !aiConfigured}
              className="btn-gold inline-flex items-center gap-2 disabled:opacity-50"
            >
              {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {running ? 'Ищу…' : 'Запустить обход'}
            </button>
            <button
              onClick={refreshDeadlines}
              disabled={batchBusy !== null || !aiConfigured}
              className="glass px-3 py-2 rounded-lg text-[13px] inline-flex items-center gap-2 disabled:opacity-50"
              style={{ color: 'var(--fg-dim)' }}
              title="Дочитать страницы уже опубликованных записей и вытащить срок подачи"
            >
              {batchBusy === 'deadlines' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <CalendarClock className="w-4 h-4" />
              )}
              Дедлайны каталога
            </button>
            <button
              onClick={() => dedupeCatalog(true)}
              disabled={batchBusy !== null}
              className="glass px-3 py-2 rounded-lg text-[13px] inline-flex items-center gap-2 disabled:opacity-50"
              style={{ color: 'var(--fg-dim)' }}
              title="Одна возможность — одна запись: снять с публикации ru/kz копии одного конкурса"
            >
              {batchBusy === 'dedupe' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Copy className="w-4 h-4" />
              )}
              Дубли
            </button>
            <button
              onClick={purgeRejected}
              disabled={batchBusy !== null}
              className="glass px-3 py-2 rounded-lg text-[13px] inline-flex items-center gap-2 disabled:opacity-50"
              style={{ color: 'var(--fg-dim)' }}
              title="Удалить отклонённые записи старше 30 дней: очередь не должна пухнуть мусором"
            >
              {batchBusy === 'purge' ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <ListChecks className="w-4 h-4" />
              )}
              Чистить отказы
            </button>
          </div>
        </div>

        {!aiConfigured && (
          <div className="glass p-3 mb-4 text-[13px]" style={{ color: '#e0a0a0' }}>
            AI не настроен: задайте QWEN_API_KEY или OPENAI_API_KEY в .env.local
          </div>
        )}

        {tokenNeeded && (
          <div
            className="glass p-3 mb-4 text-[13px] flex flex-wrap items-center gap-2"
            style={{ color: 'var(--fg-dim)' }}
          >
            <span>Панель закрыта: нужен админ-токен (ADMIN_TOKEN).</span>
            <input
              type="password"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder="ADMIN_TOKEN"
              className="px-2 py-1 rounded-lg text-[13px]"
              style={{ background: 'var(--surface)', color: 'var(--fg)' }}
            />
            <button
              onClick={() => saveToken(token)}
              className="btn-gold px-3 py-1.5 rounded-lg text-[12px]"
            >
              Сохранить
            </button>
            <span className="text-[12px]" style={{ color: 'var(--muted)' }}>
              Токен остаётся в localStorage этого браузера
            </span>
          </div>
        )}

        {report && (
          <div className="glass p-3 mb-4 text-[13px]" style={{ color: 'var(--fg-dim)' }}>
            {report}
            {rejected.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer text-[12px]" style={{ color: 'var(--muted)' }}>
                  что модель отклонила ({rejected.length})
                </summary>
                <ul className="mt-2 space-y-1 text-[12px]" style={{ color: 'var(--muted)' }}>
                  {rejected.map((item, index) => (
                    <li key={`${item.title}-${index}`}>
                      <span style={{ color: 'var(--fg-dim)' }}>{item.title}</span> — {item.reason}
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        )}

        {stats && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
            {[
              { label: 'В очереди', value: stats.draft },
              { label: 'Опубликовано', value: stats.approved },
              { label: 'Отклонено', value: stats.rejected },
              { label: 'В каталоге', value: stats.catalog },
            ].map((item) => (
              <div key={item.label} className="glass p-3 sm:p-4">
                <p className="text-[20px] sm:text-[24px] font-bold" style={{ color: 'var(--fg)' }}>{item.value}</p>
                <p className="text-[12px]" style={{ color: 'var(--muted)' }}>{item.label}</p>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center gap-2 mb-4 flex-wrap">
          {(['draft', 'approved', 'rejected', 'all'] as const).map((value) => (
            <button
              key={value}
              onClick={() => setFilter(value)}
              className="px-3 py-1.5 rounded-[20px] text-[12px] font-medium transition-all"
              style={{
                background: filter === value ? 'var(--surface)' : 'transparent',
                color: filter === value ? 'var(--accent)' : 'var(--fg-dim)',
              }}
            >
              {value === 'draft' ? 'Очередь' : value === 'approved' ? 'Опубликованные' : value === 'rejected' ? 'Отклонённые' : 'Все'}
            </button>
          ))}
          <button
            onClick={() => load(filter)}
            className="ml-auto inline-flex items-center gap-1.5 text-[12px]"
            style={{ color: 'var(--muted)' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Обновить
          </button>
        </div>

        <div className="glass p-3 sm:p-4 mb-5 flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-2">
            <label className="text-[12px]" style={{ color: 'var(--muted)' }} htmlFor="threshold">
              порог
            </label>
            <input
              id="threshold"
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={threshold}
              onChange={(event) => setThreshold(Number(event.target.value))}
              className="w-[140px] accent-[var(--accent)]"
            />
            <span className="text-[13px] font-semibold tabular-nums" style={{ color: 'var(--fg)' }}>
              {Math.round(threshold * 100)}%
            </span>
          </div>

          <button
            onClick={() => runBatch('approve')}
            disabled={batchBusy !== null || stats?.draft === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-[12px] font-medium disabled:opacity-40"
            style={{ background: 'rgba(99,179,136,0.15)', color: '#63b388' }}
          >
            {batchBusy === 'approve' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ListChecks className="w-3.5 h-3.5" />}
            Опубликовать всё ≥ порога
          </button>

          <button
            onClick={() => runBatch('reject')}
            disabled={batchBusy !== null || stats?.draft === 0}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-[12px] font-medium disabled:opacity-40"
            style={{ background: 'rgba(224,160,160,0.12)', color: '#e0a0a0' }}
          >
            {batchBusy === 'reject' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
            {'Отклонить всё < порога'}
          </button>

          <button
            onClick={recalibrate}
            disabled={batchBusy !== null}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-[12px] font-medium disabled:opacity-40 ml-auto"
            style={{ background: 'var(--surface)', color: 'var(--fg-dim)' }}
          >
            {batchBusy === 'recalibrate' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Gauge className="w-3.5 h-3.5" />}
            Пересчитать уверенность
          </button>
        </div>

        {loading ? (
          <div className="glass p-8 text-center text-[14px]" style={{ color: 'var(--muted)' }}>Загрузка…</div>
        ) : drafts.length === 0 ? (
          <div className="glass p-8 text-center text-[14px]" style={{ color: 'var(--muted)' }}>
            Пусто. Нажмите «Запустить обход» — платформа сама найдёт новые возможности.
          </div>
        ) : (
          <div className="space-y-3">
            {drafts.map((draft) => (
              <div key={draft.id} className="glass p-4 sm:p-5">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full" style={{ background: 'rgba(201,169,110,0.15)', color: 'var(--accent)' }}>
                        {draft.category}
                      </span>
                      <span className="text-[11px]" style={{ color: 'var(--muted)' }}>{draft.format}</span>
                      <span className="text-[11px]" style={{ color: 'var(--muted)' }}>
                        класс {draft.gradeMin ?? '—'}–{draft.gradeMax ?? '—'}
                      </span>
                      {draft.deadline && (
                        <span className="text-[11px]" style={{ color: 'var(--muted)' }}>дедлайн {draft.deadline}</span>
                      )}
                      {isPast(draft.deadline) && (
                        <span
                          className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full"
                          style={{ background: 'rgba(224,160,160,0.15)', color: '#e0a0a0' }}
                        >
                          просрочено
                        </span>
                      )}
                      <span
                        className="text-[11px] font-medium"
                        style={{
                          color:
                            draft.confidence >= 0.6
                              ? '#63b388'
                              : draft.confidence >= 0.4
                                ? 'var(--accent)'
                                : '#e0a0a0',
                        }}
                      >
                        уверенность {Math.round(draft.confidence * 100)}%
                      </span>
                    </div>
                    <h3 className="text-[15px] sm:text-[17px] font-semibold leading-snug" style={{ color: 'var(--fg)' }}>
                      {draft.title}
                    </h3>
                    <p className="text-[13px] mt-1 line-clamp-3" style={{ color: 'var(--fg-dim)' }}>
                      {draft.description}
                    </p>
                    <div className="flex items-center gap-3 mt-2 text-[11px]" style={{ color: 'var(--muted)' }}>
                      <span>{draft.sourceName}</span>
                      <a href={draft.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline">
                        <ExternalLink className="w-3 h-3" />
                        источник
                      </a>
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {draft.status === 'draft' ? (
                      <>
                        <button
                          onClick={() => review(draft.id, 'approve')}
                          disabled={busyId === draft.id}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-[12px] font-medium disabled:opacity-50"
                          style={{ background: 'rgba(99,179,136,0.15)', color: '#63b388' }}
                        >
                          <Check className="w-3.5 h-3.5" />
                          Опубликовать
                        </button>
                        <button
                          onClick={() => review(draft.id, 'reject')}
                          disabled={busyId === draft.id}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-[12px] font-medium disabled:opacity-50"
                          style={{ background: 'rgba(224,160,160,0.12)', color: '#e0a0a0' }}
                        >
                          <X className="w-3.5 h-3.5" />
                          Отклонить
                        </button>
                      </>
                    ) : (
                      <span className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--muted)' }}>{draft.status}</span>
                    )}
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
