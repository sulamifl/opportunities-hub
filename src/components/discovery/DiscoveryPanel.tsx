'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  CalendarClock,
  Check,
  Copy,
  Database,
  ExternalLink,
  Gauge,
  ListChecks,
  Loader2,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { getAccessToken } from '@/lib/api-client';

/** Где браузер панели держит админ-токен. На сервере его нет — только в localStorage. */
const TOKEN_KEY = 'opp-hub-admin-token';

type DraftStatus = 'draft' | 'approved' | 'rejected';
type Filter = DraftStatus | 'all';
type Tab = 'queue' | 'sources' | 'monitoring';

const OPPORTUNITY_TYPES = ['olympiad', 'hackathon', 'scholarship', 'program', 'course', 'contest', 'other'] as const;
const COST_TYPES = ['free', 'paid', 'partial', 'unknown'] as const;
const FORMATS = ['online', 'offline', 'hybrid'] as const;
const SOURCE_KINDS = ['rss', 'html', 'wp', 'telegram', 'api'] as const;
const SOURCE_LANGUAGES = ['ru', 'en', 'kz'] as const;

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
  sourceId?: string;
  sourceName: string;
  confidence: number;
  status: DraftStatus;
  foundAt: string;
  reviewedAt?: string;
  opportunityType?: string;
  organizer?: string | null;
  country?: string | null;
  costType?: string;
  ageMin?: number | null;
  ageMax?: number | null;
  international?: boolean;
  documents?: string[];
  tags?: string[];
  rawExcerpt?: string;
  validationIssues?: string[];
  translationStatus?: 'none' | 'done' | 'failed';
  lastCheckedAt?: string;
}

interface Stats {
  draft: number;
  approved: number;
  rejected: number;
  total: number;
  catalog: number;
  sources: number;
}

interface SourceHealth {
  lastRunAt?: string;
  lastStatus?: 'ok' | 'error' | 'empty';
  lastError?: string;
  itemsFound?: number;
  itemsPublished?: number;
}

interface ApiConfig {
  adapter?: 'devpost' | 'generic';
  listPath?: string;
  titlePath?: string;
  urlPath?: string;
  summaryPath?: string;
  datePath?: string;
}

interface SourceRow {
  id: string;
  name: string;
  url: string;
  kind: string;
  language: string;
  maxItems: number;
  minLinkText?: number;
  enabled: boolean;
  note?: string;
  categoryHint?: string;
  builtin?: boolean;
  apiConfig?: ApiConfig;
  health?: SourceHealth | null;
}

interface RunRecord {
  id: string;
  startedAt: string;
  finishedAt?: string;
  trigger: string;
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
}

interface SourceForm {
  id: string;
  name: string;
  url: string;
  kind: string;
  language: string;
  maxItems: string;
  note: string;
  categoryHint: string;
  enabled: boolean;
  adapter: string;
  listPath: string;
  titlePath: string;
  urlPath: string;
  summaryPath: string;
  datePath: string;
}

interface EditForm {
  title: string;
  description: string;
  category: string;
  opportunityType: string;
  format: string;
  gradeMin: string;
  gradeMax: string;
  ageMin: string;
  ageMax: string;
  deadline: string;
  organizer: string;
  country: string;
  costType: string;
  language: string;
  international: boolean;
  link: string;
  requirements: string;
  benefits: string;
  documents: string;
  tags: string;
}

const EMPTY_SOURCE: SourceForm = {
  id: '',
  name: '',
  url: '',
  kind: 'rss',
  language: 'ru',
  maxItems: '12',
  note: '',
  categoryHint: '',
  enabled: true,
  adapter: 'generic',
  listPath: '',
  titlePath: '',
  urlPath: '',
  summaryPath: '',
  datePath: '',
};

function toEditForm(draft: Draft): EditForm {
  return {
    title: draft.title,
    description: draft.description,
    category: draft.category,
    opportunityType: draft.opportunityType ?? 'other',
    format: draft.format || 'online',
    gradeMin: draft.gradeMin != null ? String(draft.gradeMin) : '',
    gradeMax: draft.gradeMax != null ? String(draft.gradeMax) : '',
    ageMin: draft.ageMin != null ? String(draft.ageMin) : '',
    ageMax: draft.ageMax != null ? String(draft.ageMax) : '',
    deadline: draft.deadline ?? '',
    organizer: draft.organizer ?? '',
    country: draft.country ?? '',
    costType: draft.costType ?? 'unknown',
    language: draft.language || 'ru',
    international: Boolean(draft.international),
    link: draft.link,
    requirements: (draft.requirements ?? []).join('\n'),
    benefits: (draft.benefits ?? []).join('\n'),
    documents: (draft.documents ?? []).join('\n'),
    tags: (draft.tags ?? []).join(', '),
  };
}

function splitLines(value: string): string[] {
  return value.split(/[\n,]+/).map((v) => v.trim()).filter(Boolean).slice(0, 12);
}

function parseOptionalInt(value: string): number | null {
  if (value.trim() === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : null;
}

function buildEditPatch(form: EditForm) {
  const patch: Record<string, unknown> = {
    title: form.title.trim(),
    description: form.description.trim(),
    category: form.category.trim(),
    opportunityType: form.opportunityType,
    format: form.format,
    gradeMin: parseOptionalInt(form.gradeMin),
    gradeMax: parseOptionalInt(form.gradeMax),
    ageMin: parseOptionalInt(form.ageMin),
    ageMax: parseOptionalInt(form.ageMax),
    deadline: form.deadline.trim() || null,
    organizer: form.organizer.trim() || null,
    country: form.country.trim() || null,
    costType: form.costType,
    language: form.language,
    international: form.international,
    link: form.link.trim(),
    requirements: form.requirements.split('\n').map((v) => v.trim()).filter(Boolean),
    benefits: form.benefits.split('\n').map((v) => v.trim()).filter(Boolean),
    documents: form.documents.split('\n').map((v) => v.trim()).filter(Boolean),
    tags: splitLines(form.tags),
  };
  return patch;
}

/** Срок подачи уже прошёл — такие записи отсеиваются ещё при записи в очередь. */
function isPast(deadline: string | null): boolean {
  if (!deadline) return false;
  const date = new Date(`${deadline.slice(0, 10)}T23:59:59Z`);
  if (Number.isNaN(date.getTime())) return false;
  return date.getTime() < Date.now();
}

function formatDate(value: string | undefined): string {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

const inputStyle = {
  background: 'var(--surface)',
  color: 'var(--fg)',
  border: '1px solid var(--border)',
} as const;

const fieldClass = 'w-full px-2.5 py-1.5 rounded-lg text-[12px] outline-none';
const labelClass = 'block text-[11px] font-medium mb-1';

export default function DiscoveryPanel() {
  const [tab, setTab] = useState<Tab>('queue');
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [stats, setStats] = useState<Stats | null>(null);
  const [sources, setSources] = useState<SourceRow[]>([]);
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [aiConfigured, setAiConfigured] = useState(true);
  const [filter, setFilter] = useState<Filter>('approved');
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

  // Редактирование черновика
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editForm, setEditForm] = useState<EditForm | null>(null);

  // Источники
  const [sourceForm, setSourceForm] = useState<SourceForm>(EMPTY_SOURCE);
  const [sourceFormOpen, setSourceFormOpen] = useState(false);
  const [sourceBusy, setSourceBusy] = useState(false);
  const [selectedSourceIds, setSelectedSourceIds] = useState<string[]>([]);

  useEffect(() => {
    setToken(window.localStorage.getItem(TOKEN_KEY) ?? '');
  }, []);

  /**
   * Все запросы к админ-API идут через один вход: он подставляет ADMIN_TOKEN из localStorage
   * или Supabase JWT администратора и включает запрос токена, если сервер ответил 401/403/503.
   */
  const api = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const headers = new Headers(init.headers);
      if (token) {
        headers.set('Authorization', `Bearer ${token}`);
      } else {
        const jwt = await getAccessToken();
        if (jwt) headers.set('Authorization', `Bearer ${jwt}`);
      }

      const response = await fetch(url, { ...init, headers, cache: 'no-store' });
      if (response.status === 401 || response.status === 403 || response.status === 503) setTokenNeeded(true);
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
        const data = await response.json().catch(() => ({}));
        if (!response.ok) {
          setReport(`Ошибка: ${data.error ?? response.statusText}`);
          return;
        }
        setDrafts(data.drafts ?? []);
        setStats(data.stats ?? null);
        setSources(data.sources ?? []);
        setRuns(data.runs ?? []);
        setAiConfigured(Boolean(data.aiConfigured));
      } catch (error) {
        setReport(error instanceof Error ? error.message : 'Не удалось загрузить данные панели');
      } finally {
        setLoading(false);
      }
    },
    [api]
  );

  useEffect(() => {
    void load(filter);
  }, [filter, load, token]);

  const enabledSources = useMemo(() => sources.filter((s) => s.enabled), [sources]);
  const errorSources = useMemo(
    () => sources.filter((s) => s.health?.lastStatus === 'error'),
    [sources]
  );

  const runDiscovery = async (sourceIds?: string[]) => {
    setRunning(true);
    setReport(null);
    setRejected([]);
    try {
      const response = await api('/api/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: 24, ...(sourceIds && sourceIds.length > 0 ? { sourceIds } : {}) }),
      });
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setReport(`Ошибка: ${data.error ?? response.statusText}`);
        return;
      }

      const r = data.report;
      setRejected(Array.isArray(r.rejectedSamples) ? r.rejectedSamples : []);
      setReport(
        `Собрано ${r.collected}, классифицировано ${r.classified}, отклонено ${r.rejected}, опубликовано ${r.added}` +
          (r.promoted ? ` + из очереди ${r.promoted}` : '') +
          `, дублей ${r.skipped}, не прошло валидацию ${r.invalid ?? 0}` +
          (r.enriched ? ` · дочитано страниц ${r.enriched}, дедлайнов найдено ${r.deadlinesFound}` : '') +
          (r.expired ? ` · просрочено отсеяно ${r.expired}` : '') +
          (r.offTarget ? ` · вне аудитории отсеяно ${r.offTarget}` : '') +
          (r.collectErrors?.length
            ? ` · ошибки источников: ${r.collectErrors.map((e: { sourceId: string; error: string }) => `${e.sourceId}: ${e.error}`).slice(0, 3).join('; ')}`
            : '') +
          (r.extractionErrors?.length ? ` · ошибки извлечения: ${r.extractionErrors.slice(0, 2).join('; ')}` : '')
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
      const data = await response.json().catch(() => ({}));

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
      const data = await response.json().catch(() => ({}));

      if (!response.ok) {
        setReport(`Ошибка: ${data.error ?? response.statusText}`);
        return;
      }

      setReport(
        `Пересчитано ${data.changed} из ${data.total}: средняя уверенность ${data.before.avg} → ${data.after.avg}, ` +
          `записей ≥ 70% — ${data.before.high} → ${data.after.high}` +
          (data.expired ? ` · просрочено отсеяно ${data.expired}` : '') +
          (data.offTarget ? ` · вне аудитории отсеяно ${data.offTarget}` : '')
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
      const data = await response.json().catch(() => ({}));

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
      const data = await response.json().catch(() => ({}));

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

  const purgeRejected = async () => {
    setBatchBusy('purge');
    setReport(null);
    try {
      const response = await api('/api/discover/purge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ olderThanDays: 30 }),
      });
      const data = await response.json().catch(() => ({}));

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
        if (editingId === id) {
          setEditingId(null);
          setEditForm(null);
        }
        await load(filter);
      } else {
        const data = await response.json().catch(() => ({}));
        setReport(`Ошибка: ${data.error ?? response.statusText}`);
      }
    } finally {
      setBusyId(null);
    }
  };

  const removeDraft = async (draft: Draft) => {
    if (!window.confirm(`Удалить «${draft.title}» из каталога? Это действие нельзя отменить.`)) return;
    setBusyId(draft.id);
    try {
      const response = await api(`/api/discover/${encodeURIComponent(draft.id)}`, { method: 'DELETE' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setReport(`Ошибка: ${data.error ?? response.statusText}`);
        return;
      }
      if (editingId === draft.id) {
        setEditingId(null);
        setEditForm(null);
      }
      setReport(`Удалено из каталога: «${draft.title}»`);
      await load(filter);
    } catch (error) {
      setReport(error instanceof Error ? error.message : 'Не удалось удалить запись');
    } finally {
      setBusyId(null);
    }
  };

  const startEdit = (draft: Draft) => {
    setEditingId(draft.id);
    setEditForm(toEditForm(draft));
  };

  const saveEdit = async (id: string) => {
    if (!editForm) return;
    setBusyId(id);
    try {
      const response = await api(`/api/discover/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ patch: buildEditPatch(editForm) }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setReport(`Ошибка: ${data.error ?? response.statusText}`);
        return;
      }
      setEditingId(null);
      setEditForm(null);
      setReport('Изменения сохранены');
      await load(filter);
    } catch (error) {
      setReport(error instanceof Error ? error.message : 'Не удалось сохранить изменения');
    } finally {
      setBusyId(null);
    }
  };

  // ============================================================================
  // Источники
  // ============================================================================

  const openNewSource = () => {
    setSourceForm(EMPTY_SOURCE);
    setSourceFormOpen(true);
  };

  const openEditSource = (source: SourceRow) => {
    setSourceForm({
      id: source.id,
      name: source.name,
      url: source.url,
      kind: source.kind,
      language: source.language,
      maxItems: String(source.maxItems ?? 12),
      note: source.note ?? '',
      categoryHint: source.categoryHint ?? '',
      enabled: source.enabled,
      adapter: source.apiConfig?.adapter ?? 'generic',
      listPath: source.apiConfig?.listPath ?? '',
      titlePath: source.apiConfig?.titlePath ?? '',
      urlPath: source.apiConfig?.urlPath ?? '',
      summaryPath: source.apiConfig?.summaryPath ?? '',
      datePath: source.apiConfig?.datePath ?? '',
    });
    setSourceFormOpen(true);
  };

  const saveSourceForm = async (event: React.FormEvent) => {
    event.preventDefault();
    setSourceBusy(true);
    setReport(null);
    try {
      const body: Record<string, unknown> = {
        id: sourceForm.id || undefined,
        name: sourceForm.name.trim(),
        url: sourceForm.url.trim(),
        kind: sourceForm.kind,
        language: sourceForm.language,
        maxItems: Number(sourceForm.maxItems) || 12,
        enabled: sourceForm.enabled,
        note: sourceForm.note.trim() || undefined,
        categoryHint: sourceForm.categoryHint.trim() || undefined,
      };
      if (sourceForm.kind === 'api') {
        body.apiConfig = {
          adapter: sourceForm.adapter === 'devpost' ? 'devpost' : 'generic',
          ...(sourceForm.listPath.trim() ? { listPath: sourceForm.listPath.trim() } : {}),
          ...(sourceForm.titlePath.trim() ? { titlePath: sourceForm.titlePath.trim() } : {}),
          ...(sourceForm.urlPath.trim() ? { urlPath: sourceForm.urlPath.trim() } : {}),
          ...(sourceForm.summaryPath.trim() ? { summaryPath: sourceForm.summaryPath.trim() } : {}),
          ...(sourceForm.datePath.trim() ? { datePath: sourceForm.datePath.trim() } : {}),
        };
      }
      const response = await api('/api/discover/sources', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        setReport(`Ошибка источника: ${data.error ?? response.statusText}`);
        return;
      }
      setSourceFormOpen(false);
      setSourceForm(EMPTY_SOURCE);
      setReport(`Источник «${data.source?.name ?? body.name}» сохранён`);
      await load(filter);
    } catch (error) {
      setReport(error instanceof Error ? error.message : 'Не удалось сохранить источник');
    } finally {
      setSourceBusy(false);
    }
  };

  const toggleSourceEnabled = async (source: SourceRow) => {
    setSourceBusy(true);
    try {
      const response = await api('/api/discover/sources', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: source.id,
          name: source.name,
          url: source.url,
          kind: source.kind,
          language: source.language,
          maxItems: source.maxItems,
          minLinkText: source.minLinkText,
          enabled: !source.enabled,
          note: source.note,
          categoryHint: source.categoryHint,
          apiConfig: source.apiConfig,
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) setReport(`Ошибка: ${data.error ?? response.statusText}`);
      else await load(filter);
    } finally {
      setSourceBusy(false);
    }
  };

  const removeSource = async (source: SourceRow) => {
    if (!window.confirm(`Удалить источник «${source.name}»?`)) return;
    setSourceBusy(true);
    try {
      const response = await api(`/api/discover/sources?id=${encodeURIComponent(source.id)}`, {
        method: 'DELETE',
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) setReport(`Ошибка: ${data.error ?? response.statusText}`);
      else {
        setReport(`Источник «${source.name}» удалён`);
        setSelectedSourceIds((prev) => prev.filter((id) => id !== source.id));
        await load(filter);
      }
    } finally {
      setSourceBusy(false);
    }
  };

  const toggleSelectedSource = (id: string) => {
    setSelectedSourceIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  return (
    <div className="min-h-screen pt-[88px] sm:pt-[100px] px-4 sm:px-6 pb-16" style={{ background: 'var(--bg)' }}>
      <div className="max-w-[1200px] mx-auto">
        <div className="flex items-end justify-between flex-wrap gap-4 mb-6">
          <div>
            <div className="text-[11px] sm:text-[12px] font-semibold uppercase tracking-[0.15em] mb-1" style={{ color: 'var(--accent)' }}>
              Opp Hub Admin
            </div>
            <h1 className="font-display text-[clamp(1.6rem,5vw,2.6rem)] font-bold" style={{ color: 'var(--fg)' }}>
              Сбор и публикация возможностей
            </h1>
            <p className="text-[13px] sm:text-[14px] mt-1" style={{ color: 'var(--muted)' }}>
              Конвейер обходит {enabledSources.length} включённых источников и сам публикует подходящие возможности в каталог — они сразу видны пользователям. Здесь можно удалить лишнее, исправить запись или управлять источниками.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => runDiscovery()}
              disabled={running}
              className="btn-gold inline-flex items-center gap-2 disabled:opacity-50"
            >
              {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
              {running ? 'Ищу…' : 'Запустить обход'}
            </button>
            <button
              type="button"
              onClick={refreshDeadlines}
              disabled={batchBusy !== null}
              className="glass px-3 py-2 rounded-lg text-[13px] inline-flex items-center gap-2 disabled:opacity-50"
              style={{ color: 'var(--fg-dim)' }}
              title="Дочитать страницы уже опубликованных записей и вытащить срок подачи"
            >
              {batchBusy === 'deadlines' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CalendarClock className="w-4 h-4" />}
              Дедлайны каталога
            </button>
            <button
              type="button"
              onClick={() => dedupeCatalog(true)}
              disabled={batchBusy !== null}
              className="glass px-3 py-2 rounded-lg text-[13px] inline-flex items-center gap-2 disabled:opacity-50"
              style={{ color: 'var(--fg-dim)' }}
              title="Одна возможность — одна запись: снять с публикации ru/kz копии одного конкурса"
            >
              {batchBusy === 'dedupe' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Copy className="w-4 h-4" />}
              Дубли
            </button>
            <button
              type="button"
              onClick={purgeRejected}
              disabled={batchBusy !== null}
              className="glass px-3 py-2 rounded-lg text-[13px] inline-flex items-center gap-2 disabled:opacity-50"
              style={{ color: 'var(--fg-dim)' }}
              title="Удалить отклонённые записи старше 30 дней"
            >
              {batchBusy === 'purge' ? <Loader2 className="w-4 h-4 animate-spin" /> : <ListChecks className="w-4 h-4" />}
              Чистить отказы
            </button>
          </div>
        </div>

        {!aiConfigured && (
          <div className="glass p-3 mb-4 text-[13px]" style={{ color: 'var(--warning)' }}>
            LLM не настроен (QWEN_API_KEY / OPENAI_API_KEY). Конвейер работает в детерминированном режиме:
            извлечение по правилам, без перевода. Данные не выдумываются.
          </div>
        )}

        {tokenNeeded && (
          <div
            className="glass p-3 mb-4 text-[13px] flex flex-wrap items-center gap-2"
            style={{ color: 'var(--fg-dim)' }}
          >
            <span>Нужен доступ администратора: ADMIN_TOKEN или аккаунт с profiles.is_admin = true.</span>
            <input
              type="password"
              value={token}
              onChange={(event) => setToken(event.target.value)}
              placeholder="ADMIN_TOKEN"
              className="px-2 py-1 rounded-lg text-[13px]"
              style={inputStyle}
            />
            <button
              type="button"
              onClick={() => saveToken(token)}
              className="btn-gold px-3 py-1.5 rounded-lg text-[12px]"
            >
              Сохранить
            </button>
            <span className="text-[12px]" style={{ color: 'var(--muted)' }}>
              Токен хранится только в localStorage этого браузера
            </span>
          </div>
        )}

        {report && (
          <div className="glass p-3 mb-4 text-[13px]" style={{ color: 'var(--fg-dim)' }}>
            {report}
            {rejected.length > 0 && (
              <details className="mt-2">
                <summary className="cursor-pointer text-[12px]" style={{ color: 'var(--muted)' }}>
                  что отклонил конвейер ({rejected.length})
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
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-3 mb-5">
            {[
              { label: 'Черновики', value: stats.draft },
              { label: 'Опубликовано', value: stats.approved },
              { label: 'Отклонено', value: stats.rejected },
              { label: 'В каталоге', value: stats.catalog },
              { label: 'Источников', value: sources.length },
            ].map((item) => (
              <div key={item.label} className="glass p-3 sm:p-4">
                <p className="text-[20px] sm:text-[24px] font-bold" style={{ color: 'var(--fg)' }}>{item.value}</p>
                <p className="text-[12px]" style={{ color: 'var(--muted)' }}>{item.label}</p>
              </div>
            ))}
          </div>
        )}

        {/* Tabs */}
        <div className="flex items-center gap-2 mb-4 flex-wrap">
          {([
            { id: 'queue' as Tab, label: 'Возможности', icon: ListChecks },
            { id: 'sources' as Tab, label: `Источники (${sources.length})`, icon: Database },
            { id: 'monitoring' as Tab, label: 'Мониторинг', icon: Activity },
          ]).map((item) => {
            const Icon = item.icon;
            const active = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className="px-3.5 py-2 rounded-[20px] text-[13px] font-medium inline-flex items-center gap-1.5 transition-all cursor-pointer"
                style={{
                  background: active ? 'var(--surface)' : 'transparent',
                  color: active ? 'var(--accent)' : 'var(--fg-dim)',
                  border: '1px solid var(--border)',
                }}
              >
                <Icon className="w-3.5 h-3.5" /> {item.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => load(filter)}
            className="ml-auto inline-flex items-center gap-1.5 text-[12px] cursor-pointer"
            style={{ color: 'var(--muted)', background: 'transparent', border: 'none' }}
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Обновить
          </button>
        </div>

        {/* ======================= QUEUE TAB ======================= */}
        {tab === 'queue' && (
          <>
            <div className="flex items-center gap-2 mb-4 flex-wrap">
              {(['draft', 'approved', 'rejected', 'all'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setFilter(value)}
                  className="px-3 py-1.5 rounded-[20px] text-[12px] font-medium transition-all cursor-pointer"
                  style={{
                    background: filter === value ? 'var(--surface)' : 'transparent',
                    color: filter === value ? 'var(--accent)' : 'var(--fg-dim)',
                    border: 'none',
                  }}
                >
                  {value === 'draft' ? 'Черновики' : value === 'approved' ? 'Опубликованные' : value === 'rejected' ? 'Отклонённые' : 'Все'}
                </button>
              ))}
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
                type="button"
                onClick={() => runBatch('approve')}
                disabled={batchBusy !== null || stats?.draft === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-[12px] font-medium disabled:opacity-40 cursor-pointer"
                style={{ background: 'var(--success-soft)', color: 'var(--success)' }}
              >
                {batchBusy === 'approve' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <ListChecks className="w-3.5 h-3.5" />}
                Опубликовать всё ≥ порога
              </button>

              <button
                type="button"
                onClick={() => runBatch('reject')}
                disabled={batchBusy !== null || stats?.draft === 0}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-[12px] font-medium disabled:opacity-40 cursor-pointer"
                style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
              >
                {batchBusy === 'reject' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <X className="w-3.5 h-3.5" />}
                Отклонить всё &lt; порога
              </button>

              <button
                type="button"
                onClick={recalibrate}
                disabled={batchBusy !== null}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-[12px] font-medium disabled:opacity-40 ml-auto cursor-pointer"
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
                Пусто. Нажмите «Запустить обход» или выберите другой фильтр.
              </div>
            ) : (
              <div className="space-y-3">
                {drafts.map((draft) => {
                  const editing = editingId === draft.id;
                  return (
                    <div key={draft.id} className="glass p-4 sm:p-5">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap mb-1">
                            <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full" style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}>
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
                              <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
                                просрочено
                              </span>
                            )}
                            {(draft.validationIssues?.length ?? 0) > 0 && (
                              <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }} title={draft.validationIssues!.join('; ')}>
                                замечания: {draft.validationIssues!.length}
                              </span>
                            )}
                            {draft.translationStatus === 'failed' && (
                              <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full" style={{ background: 'var(--warning-soft)', color: 'var(--warning)' }}>
                                перевод не удался
                              </span>
                            )}
                            {draft.international && (
                              <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded-full" style={{ background: 'var(--info-soft)', color: 'var(--info)' }}>
                                международная
                              </span>
                            )}
                            <span
                              className="text-[11px] font-medium"
                              style={{
                                color:
                                  draft.confidence >= 0.6
                                    ? 'var(--success)'
                                    : draft.confidence >= 0.4
                                      ? 'var(--accent)'
                                      : 'var(--danger)',
                              }}
                            >
                              уверенность {Math.round(draft.confidence * 100)}%
                            </span>
                          </div>
                          {!editing && (
                            <>
                              <h3 className="text-[15px] sm:text-[17px] font-semibold leading-snug" style={{ color: 'var(--fg)' }}>
                                {draft.title}
                              </h3>
                              <p className="text-[13px] mt-1 line-clamp-3" style={{ color: 'var(--fg-dim)' }}>
                                {draft.description}
                              </p>
                              <div className="flex items-center gap-3 mt-2 text-[11px] flex-wrap" style={{ color: 'var(--muted)' }}>
                                <span>{draft.sourceName}</span>
                                {draft.organizer && <span>· {draft.organizer}</span>}
                                {draft.country && <span>· {draft.country}</span>}
                                {draft.lastCheckedAt && <span>· проверено {formatDate(draft.lastCheckedAt)}</span>}
                                <a href={draft.link} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 hover:underline" style={{ color: 'var(--accent)' }}>
                                  <ExternalLink className="w-3 h-3" />
                                  источник
                                </a>
                              </div>
                              {(draft.validationIssues?.length ?? 0) > 0 && (
                                <p className="text-[11px] mt-1" style={{ color: 'var(--warning)' }}>
                                  {draft.validationIssues!.slice(0, 3).join(' · ')}
                                </p>
                              )}
                            </>
                          )}
                        </div>

                        <div className="flex items-center gap-2 shrink-0 flex-wrap">
                          <button
                            type="button"
                            onClick={() => (editing ? (setEditingId(null), setEditForm(null)) : startEdit(draft))}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-[12px] font-medium cursor-pointer"
                            style={{ background: 'var(--surface)', color: 'var(--fg-dim)', border: '1px solid var(--border)' }}
                          >
                            {editing ? <X className="w-3.5 h-3.5" /> : <Pencil className="w-3.5 h-3.5" />}
                            {editing ? 'Отмена' : 'Править'}
                          </button>
                          {draft.status === 'draft' ? (
                            <>
                              <button
                                type="button"
                                onClick={() => review(draft.id, 'approve')}
                                disabled={busyId === draft.id}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-[12px] font-medium disabled:opacity-50 cursor-pointer"
                                style={{ background: 'var(--success-soft)', color: 'var(--success)' }}
                              >
                                <Check className="w-3.5 h-3.5" />
                                Опубликовать
                              </button>
                              <button
                                type="button"
                                onClick={() => review(draft.id, 'reject')}
                                disabled={busyId === draft.id}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-[12px] font-medium disabled:opacity-50 cursor-pointer"
                                style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
                              >
                                <X className="w-3.5 h-3.5" />
                                Отклонить
                              </button>
                            </>
                          ) : (
                            <span className="text-[11px] uppercase tracking-wider" style={{ color: 'var(--muted)' }}>
                              {draft.status === 'approved' ? 'в каталоге' : 'отклонено'}
                            </span>
                          )}
                          <button
                            type="button"
                            onClick={() => removeDraft(draft)}
                            disabled={busyId === draft.id}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] text-[12px] font-medium disabled:opacity-50 cursor-pointer"
                            style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
                            title="Удалить запись из каталога и истории"
                          >
                            {busyId === draft.id ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Trash2 className="w-3.5 h-3.5" />}
                            Удалить
                          </button>
                        </div>
                      </div>

                      {editing && editForm && (
                        <form
                          onSubmit={(event) => { event.preventDefault(); void saveEdit(draft.id); }}
                          className="mt-4 pt-4 grid gap-3 sm:grid-cols-2"
                          style={{ borderTop: '1px solid var(--border)' }}
                        >
                          <div className="sm:col-span-2">
                            <label className={labelClass} style={{ color: 'var(--muted)' }}>Название</label>
                            <input className={fieldClass} style={inputStyle} value={editForm.title} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} required minLength={4} />
                          </div>
                          <div className="sm:col-span-2">
                            <label className={labelClass} style={{ color: 'var(--muted)' }}>Описание</label>
                            <textarea rows={3} className={fieldClass} style={inputStyle} value={editForm.description} onChange={(e) => setEditForm({ ...editForm, description: e.target.value })} />
                          </div>
                          <div>
                            <label className={labelClass} style={{ color: 'var(--muted)' }}>Категория</label>
                            <input className={fieldClass} style={inputStyle} value={editForm.category} onChange={(e) => setEditForm({ ...editForm, category: e.target.value })} />
                          </div>
                          <div>
                            <label className={labelClass} style={{ color: 'var(--muted)' }}>Тип возможности</label>
                            <select className={fieldClass} style={inputStyle} value={editForm.opportunityType} onChange={(e) => setEditForm({ ...editForm, opportunityType: e.target.value })}>
                              {OPPORTUNITY_TYPES.map((value) => <option key={value} value={value}>{value}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className={labelClass} style={{ color: 'var(--muted)' }}>Формат</label>
                            <select className={fieldClass} style={inputStyle} value={editForm.format} onChange={(e) => setEditForm({ ...editForm, format: e.target.value })}>
                              {FORMATS.map((value) => <option key={value} value={value}>{value}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className={labelClass} style={{ color: 'var(--muted)' }}>Стоимость</label>
                            <select className={fieldClass} style={inputStyle} value={editForm.costType} onChange={(e) => setEditForm({ ...editForm, costType: e.target.value })}>
                              {COST_TYPES.map((value) => <option key={value} value={value}>{value}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className={labelClass} style={{ color: 'var(--muted)' }}>Язык</label>
                            <select className={fieldClass} style={inputStyle} value={editForm.language} onChange={(e) => setEditForm({ ...editForm, language: e.target.value })}>
                              {SOURCE_LANGUAGES.map((value) => <option key={value} value={value}>{value}</option>)}
                            </select>
                          </div>
                          <div>
                            <label className={labelClass} style={{ color: 'var(--muted)' }}>Дедлайн (YYYY-MM-DD)</label>
                            <input className={fieldClass} style={inputStyle} value={editForm.deadline} onChange={(e) => setEditForm({ ...editForm, deadline: e.target.value })} placeholder="2026-06-01" />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className={labelClass} style={{ color: 'var(--muted)' }}>Класс от</label>
                              <input type="number" min={1} max={12} className={fieldClass} style={inputStyle} value={editForm.gradeMin} onChange={(e) => setEditForm({ ...editForm, gradeMin: e.target.value })} />
                            </div>
                            <div>
                              <label className={labelClass} style={{ color: 'var(--muted)' }}>Класс до</label>
                              <input type="number" min={1} max={12} className={fieldClass} style={inputStyle} value={editForm.gradeMax} onChange={(e) => setEditForm({ ...editForm, gradeMax: e.target.value })} />
                            </div>
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <div>
                              <label className={labelClass} style={{ color: 'var(--muted)' }}>Возраст от</label>
                              <input type="number" min={0} max={99} className={fieldClass} style={inputStyle} value={editForm.ageMin} onChange={(e) => setEditForm({ ...editForm, ageMin: e.target.value })} />
                            </div>
                            <div>
                              <label className={labelClass} style={{ color: 'var(--muted)' }}>Возраст до</label>
                              <input type="number" min={0} max={99} className={fieldClass} style={inputStyle} value={editForm.ageMax} onChange={(e) => setEditForm({ ...editForm, ageMax: e.target.value })} />
                            </div>
                          </div>
                          <div>
                            <label className={labelClass} style={{ color: 'var(--muted)' }}>Организатор</label>
                            <input className={fieldClass} style={inputStyle} value={editForm.organizer} onChange={(e) => setEditForm({ ...editForm, organizer: e.target.value })} />
                          </div>
                          <div>
                            <label className={labelClass} style={{ color: 'var(--muted)' }}>Страна</label>
                            <input className={fieldClass} style={inputStyle} value={editForm.country} onChange={(e) => setEditForm({ ...editForm, country: e.target.value })} />
                          </div>
                          <div className="sm:col-span-2">
                            <label className={labelClass} style={{ color: 'var(--muted)' }}>Официальная ссылка</label>
                            <input className={fieldClass} style={inputStyle} value={editForm.link} onChange={(e) => setEditForm({ ...editForm, link: e.target.value })} />
                          </div>
                          <div>
                            <label className={labelClass} style={{ color: 'var(--muted)' }}>Требования (по строке)</label>
                            <textarea rows={3} className={fieldClass} style={inputStyle} value={editForm.requirements} onChange={(e) => setEditForm({ ...editForm, requirements: e.target.value })} />
                          </div>
                          <div>
                            <label className={labelClass} style={{ color: 'var(--muted)' }}>Что даёт (по строке)</label>
                            <textarea rows={3} className={fieldClass} style={inputStyle} value={editForm.benefits} onChange={(e) => setEditForm({ ...editForm, benefits: e.target.value })} />
                          </div>
                          <div>
                            <label className={labelClass} style={{ color: 'var(--muted)' }}>Документы (по строке)</label>
                            <textarea rows={2} className={fieldClass} style={inputStyle} value={editForm.documents} onChange={(e) => setEditForm({ ...editForm, documents: e.target.value })} />
                          </div>
                          <div>
                            <label className={labelClass} style={{ color: 'var(--muted)' }}>Теги (через запятую)</label>
                            <input className={fieldClass} style={inputStyle} value={editForm.tags} onChange={(e) => setEditForm({ ...editForm, tags: e.target.value })} />
                          </div>
                          <div className="sm:col-span-2 flex items-center gap-3 flex-wrap">
                            <label className="inline-flex items-center gap-2 text-[12px]" style={{ color: 'var(--fg-dim)' }}>
                              <input type="checkbox" checked={editForm.international} onChange={(e) => setEditForm({ ...editForm, international: e.target.checked })} />
                              Доступно международно
                            </label>
                            <button
                              type="submit"
                              disabled={busyId === draft.id}
                              className="btn-gold inline-flex items-center gap-2 text-[13px] disabled:opacity-50"
                            >
                              {busyId === draft.id ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                              Сохранить изменения
                            </button>
                          </div>
                        </form>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}

        {/* ======================= SOURCES TAB ======================= */}
        {tab === 'sources' && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={openNewSource}
                className="btn-gold inline-flex items-center gap-1.5 text-[13px]"
              >
                <Plus className="w-4 h-4" /> Добавить источник
              </button>
              <button
                type="button"
                onClick={() => runDiscovery(selectedSourceIds)}
                disabled={running || selectedSourceIds.length === 0}
                className="glass px-3 py-2 rounded-lg text-[13px] inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                style={{ color: 'var(--fg-dim)' }}
              >
                {running ? <Loader2 className="w-4 h-4 animate-spin" /> : <Play className="w-4 h-4" />}
                Запустить выбранные ({selectedSourceIds.length})
              </button>
              <span className="text-[12px]" style={{ color: 'var(--muted)' }}>
                Новые источники добавляются администратором; найденные возможности публикуются автоматически и сразу видны в каталоге.
              </span>
            </div>

            {sourceFormOpen && (
              <form onSubmit={saveSourceForm} className="glass p-4 sm:p-5 grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2 flex items-center justify-between">
                  <h3 className="font-bold text-[15px]" style={{ color: 'var(--fg)' }}>
                    {sourceForm.id ? 'Изменить источник' : 'Новый источник'}
                  </h3>
                  <button
                    type="button"
                    onClick={() => { setSourceFormOpen(false); setSourceForm(EMPTY_SOURCE); }}
                    className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                    style={{ background: 'var(--surface)', color: 'var(--fg-dim)' }}
                    aria-label="Закрыть"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div>
                  <label className={labelClass} style={{ color: 'var(--muted)' }}>Название</label>
                  <input required className={fieldClass} style={inputStyle} value={sourceForm.name} onChange={(e) => setSourceForm({ ...sourceForm, name: e.target.value })} placeholder="Например, Олимпиады Казахстана" />
                </div>
                <div>
                  <label className={labelClass} style={{ color: 'var(--muted)' }}>Ссылка (http/https)</label>
                  <input required type="url" className={fieldClass} style={inputStyle} value={sourceForm.url} onChange={(e) => setSourceForm({ ...sourceForm, url: e.target.value })} placeholder="https://example.edu/olympiads" />
                </div>
                <div>
                  <label className={labelClass} style={{ color: 'var(--muted)' }}>Тип источника</label>
                  <select className={fieldClass} style={inputStyle} value={sourceForm.kind} onChange={(e) => setSourceForm({ ...sourceForm, kind: e.target.value })}>
                    {SOURCE_KINDS.map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </div>
                <div>
                  <label className={labelClass} style={{ color: 'var(--muted)' }}>Язык источника</label>
                  <select className={fieldClass} style={inputStyle} value={sourceForm.language} onChange={(e) => setSourceForm({ ...sourceForm, language: e.target.value })}>
                    {SOURCE_LANGUAGES.map((value) => <option key={value} value={value}>{value}</option>)}
                  </select>
                </div>
                <div>
                  <label className={labelClass} style={{ color: 'var(--muted)' }}>Максимум записей за запуск</label>
                  <input type="number" min={1} max={50} className={fieldClass} style={inputStyle} value={sourceForm.maxItems} onChange={(e) => setSourceForm({ ...sourceForm, maxItems: e.target.value })} />
                </div>
                <div>
                  <label className={labelClass} style={{ color: 'var(--muted)' }}>Категория-подсказка</label>
                  <input className={fieldClass} style={inputStyle} value={sourceForm.categoryHint} onChange={(e) => setSourceForm({ ...sourceForm, categoryHint: e.target.value })} placeholder="STEM / Программирование" />
                </div>
                <div className="sm:col-span-2">
                  <label className={labelClass} style={{ color: 'var(--muted)' }}>Заметка администратора</label>
                  <input className={fieldClass} style={inputStyle} value={sourceForm.note} onChange={(e) => setSourceForm({ ...sourceForm, note: e.target.value })} placeholder="Проверено вручную, условия использования разрешают чтение" />
                </div>
                {sourceForm.kind === 'api' && (
                  <>
                    <div>
                      <label className={labelClass} style={{ color: 'var(--muted)' }}>Адаптер API</label>
                      <select className={fieldClass} style={inputStyle} value={sourceForm.adapter} onChange={(e) => setSourceForm({ ...sourceForm, adapter: e.target.value })}>
                        <option value="generic">generic (JSON-список)</option>
                        <option value="devpost">devpost</option>
                      </select>
                    </div>
                    <div>
                      <label className={labelClass} style={{ color: 'var(--muted)' }}>Путь к списку (data.items)</label>
                      <input className={fieldClass} style={inputStyle} value={sourceForm.listPath} onChange={(e) => setSourceForm({ ...sourceForm, listPath: e.target.value })} placeholder="data.items" />
                    </div>
                    {sourceForm.adapter === 'generic' && (
                      <>
                        <div>
                          <label className={labelClass} style={{ color: 'var(--muted)' }}>Путь к названию</label>
                          <input className={fieldClass} style={inputStyle} value={sourceForm.titlePath} onChange={(e) => setSourceForm({ ...sourceForm, titlePath: e.target.value })} placeholder="title" />
                        </div>
                        <div>
                          <label className={labelClass} style={{ color: 'var(--muted)' }}>Путь к ссылке</label>
                          <input className={fieldClass} style={inputStyle} value={sourceForm.urlPath} onChange={(e) => setSourceForm({ ...sourceForm, urlPath: e.target.value })} placeholder="url" />
                        </div>
                        <div>
                          <label className={labelClass} style={{ color: 'var(--muted)' }}>Путь к описанию</label>
                          <input className={fieldClass} style={inputStyle} value={sourceForm.summaryPath} onChange={(e) => setSourceForm({ ...sourceForm, summaryPath: e.target.value })} placeholder="summary" />
                        </div>
                        <div>
                          <label className={labelClass} style={{ color: 'var(--muted)' }}>Путь к дате</label>
                          <input className={fieldClass} style={inputStyle} value={sourceForm.datePath} onChange={(e) => setSourceForm({ ...sourceForm, datePath: e.target.value })} placeholder="deadline" />
                        </div>
                      </>
                    )}
                  </>
                )}
                <div className="sm:col-span-2 flex items-center gap-3 flex-wrap">
                  <label className="inline-flex items-center gap-2 text-[12px]" style={{ color: 'var(--fg-dim)' }}>
                    <input type="checkbox" checked={sourceForm.enabled} onChange={(e) => setSourceForm({ ...sourceForm, enabled: e.target.checked })} />
                    Включён в обход
                  </label>
                  <button type="submit" disabled={sourceBusy} className="btn-gold inline-flex items-center gap-2 text-[13px] disabled:opacity-50">
                    {sourceBusy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                    Сохранить источник
                  </button>
                </div>
              </form>
            )}

            <div className="glass overflow-x-auto">
              <table className="w-full text-[12px] border-collapse" style={{ color: 'var(--fg-dim)' }}>
                <thead>
                  <tr style={{ color: 'var(--muted)', textAlign: 'left' }}>
                    <th className="p-3 font-medium w-8" />
                    <th className="p-3 font-medium">Источник</th>
                    <th className="p-3 font-medium">Тип / язык</th>
                    <th className="p-3 font-medium">Статус</th>
                    <th className="p-3 font-medium">Последний запуск</th>
                    <th className="p-3 font-medium text-right">Действия</th>
                  </tr>
                </thead>
                <tbody>
                  {sources.map((source) => {
                    const health = source.health;
                    return (
                      <tr key={source.id} style={{ borderTop: '1px solid var(--border)' }}>
                        <td className="p-3 align-top">
                          <input
                            type="checkbox"
                            checked={selectedSourceIds.includes(source.id)}
                            onChange={() => toggleSelectedSource(source.id)}
                            aria-label={`Выбрать ${source.name}`}
                          />
                        </td>
                        <td className="p-3 align-top min-w-[220px]">
                          <div className="font-semibold text-[13px]" style={{ color: 'var(--fg)' }}>
                            {source.name}
                            {source.builtin && (
                              <span className="ml-2 text-[10px] uppercase tracking-wider px-1.5 py-0.5 rounded-full" style={{ background: 'var(--surface)', color: 'var(--muted)' }}>
                                встроенный
                              </span>
                            )}
                          </div>
                          <a href={source.url} target="_blank" rel="noreferrer" className="text-[11px] break-all hover:underline inline-flex items-center gap-1 mt-0.5" style={{ color: 'var(--muted)' }}>
                            <ExternalLink className="w-3 h-3 shrink-0" /> {source.url}
                          </a>
                          {source.note && <div className="text-[11px] mt-1" style={{ color: 'var(--muted)' }}>{source.note}</div>}
                        </td>
                        <td className="p-3 align-top whitespace-nowrap">
                          {source.kind} · {source.language.toUpperCase()}
                          <div className="text-[11px]" style={{ color: 'var(--muted)' }}>до {source.maxItems} записей</div>
                        </td>
                        <td className="p-3 align-top whitespace-nowrap">
                          <span
                            className="px-2 py-0.5 rounded-full text-[11px] font-medium"
                            style={{
                              background: source.enabled ? 'var(--success-soft)' : 'var(--surface)',
                              color: source.enabled ? 'var(--success)' : 'var(--muted)',
                            }}
                          >
                            {source.enabled ? 'включён' : 'выключен'}
                          </span>
                          {health?.lastStatus && (
                            <div
                              className="text-[11px] mt-1"
                              style={{ color: health.lastStatus === 'error' ? 'var(--danger)' : health.lastStatus === 'ok' ? 'var(--success)' : 'var(--muted)' }}
                              title={health.lastError ?? undefined}
                            >
                              {health.lastStatus === 'error' ? 'ошибка сбора' : health.lastStatus === 'empty' ? 'ничего не найдено' : 'успешно'}
                              {typeof health.itemsFound === 'number' ? ` · найдено ${health.itemsFound}` : ''}
                              {health.lastError ? ` · ${health.lastError}` : ''}
                            </div>
                          )}
                        </td>
                        <td className="p-3 align-top whitespace-nowrap" style={{ color: 'var(--muted)' }}>
                          {formatDate(health?.lastRunAt)}
                        </td>
                        <td className="p-3 align-top text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => toggleSourceEnabled(source)}
                              disabled={sourceBusy}
                              className="px-2 py-1 rounded-lg text-[11px] cursor-pointer disabled:opacity-50"
                              style={{ background: 'var(--surface)', color: 'var(--fg-dim)', border: '1px solid var(--border)' }}
                            >
                              {source.enabled ? 'Выключить' : 'Включить'}
                            </button>
                            <button
                              type="button"
                              onClick={() => openEditSource(source)}
                              className="w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer"
                              style={{ background: 'var(--surface)', color: 'var(--fg-dim)', border: '1px solid var(--border)' }}
                              aria-label="Изменить"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            {!source.builtin && (
                              <button
                                type="button"
                                onClick={() => removeSource(source)}
                                disabled={sourceBusy}
                                className="w-7 h-7 rounded-lg inline-flex items-center justify-center cursor-pointer disabled:opacity-50"
                                style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}
                                aria-label="Удалить"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )}

        {/* ======================= MONITORING TAB ======================= */}
        {tab === 'monitoring' && (
          <div className="grid gap-5 lg:grid-cols-[1fr_320px] items-start">
            <section className="glass p-4 sm:p-5">
              <h2 className="font-bold text-[16px] mb-3" style={{ color: 'var(--fg)' }}>История запусков</h2>
              {runs.length === 0 ? (
                <p className="text-[13px]" style={{ color: 'var(--muted)' }}>Запусков пока не было (или история пуста).</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-[12px] border-collapse" style={{ color: 'var(--fg-dim)' }}>
                    <thead>
                      <tr style={{ color: 'var(--muted)', textAlign: 'left' }}>
                        <th className="p-2 font-medium">Когда</th>
                        <th className="p-2 font-medium">Триггер</th>
                        <th className="p-2 font-medium">Источники</th>
                        <th className="p-2 font-medium">Собрано</th>
                        <th className="p-2 font-medium">Опубликовано</th>
                        <th className="p-2 font-medium">Дубли</th>
                        <th className="p-2 font-medium">Отсеяно</th>
                        <th className="p-2 font-medium">Ошибки</th>
                      </tr>
                    </thead>
                    <tbody>
                      {runs.map((run) => (
                        <tr key={run.id} style={{ borderTop: '1px solid var(--border)' }}>
                          <td className="p-2 whitespace-nowrap">{formatDate(run.startedAt)}</td>
                          <td className="p-2">{run.trigger}</td>
                          <td className="p-2">{run.sourcesUsed}</td>
                          <td className="p-2">{run.collected}</td>
                          <td className="p-2" style={{ color: 'var(--success)' }}>{run.added}</td>
                          <td className="p-2">{run.skipped}</td>
                          <td className="p-2">
                            {run.rejected + (run.expired ?? 0) + (run.offTarget ?? 0) + (run.invalid ?? 0)}
                          </td>
                          <td className="p-2" style={{ color: run.errors.length > 0 ? 'var(--danger)' : 'var(--muted)' }}>
                            {run.errors.length}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <aside className="flex flex-col gap-4">
              <section className="glass p-4 sm:p-5">
                <h2 className="font-bold text-[16px] mb-3 inline-flex items-center gap-2" style={{ color: 'var(--fg)' }}>
                  <Activity className="w-4 h-4" style={{ color: 'var(--accent)' }} /> Здоровье источников
                </h2>
                {errorSources.length === 0 ? (
                  <p className="text-[13px]" style={{ color: 'var(--muted)' }}>Ошибок сбора нет.</p>
                ) : (
                  <ul className="space-y-2">
                    {errorSources.map((source) => (
                      <li key={source.id} className="text-[12px] rounded-lg p-2.5" style={{ background: 'var(--danger-soft)', border: '1px solid color-mix(in srgb, var(--danger) 35%, transparent)' }}>
                        <div className="font-semibold" style={{ color: 'var(--danger)' }}>{source.name}</div>
                        <div style={{ color: 'var(--fg-dim)' }}>{source.health?.lastError ?? 'ошибка сбора'}</div>
                        <div className="text-[11px] mt-0.5" style={{ color: 'var(--muted)' }}>{formatDate(source.health?.lastRunAt)}</div>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="glass p-4 sm:p-5">
                <h2 className="font-bold text-[16px] mb-2 inline-flex items-center gap-2" style={{ color: 'var(--fg)' }}>
                  <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} /> Извлечение и перевод
                </h2>
                <p className="text-[13px]" style={{ color: 'var(--fg-dim)' }}>
                  {aiConfigured
                    ? 'LLM подключён: структурированное извлечение и перевод RU/EN/KZ активны.'
                    : 'LLM не настроен: работает детерминированное извлечение по правилам; переводы не создаются, пока не заданы ключи.'}
                </p>
                <p className="text-[12px] mt-2" style={{ color: 'var(--muted)' }}>
                  Найденные возможности публикуются автоматически и сразу видны в каталоге; дубли, просроченные и нецелевые записи отсеиваются. Лишнее можно удалить кнопкой «Удалить».
                </p>
              </section>

              <section className="glass p-4 sm:p-5">
                <h2 className="font-bold text-[16px] mb-2" style={{ color: 'var(--fg)' }}>Свежесть каталога</h2>
                <p className="text-[13px]" style={{ color: 'var(--fg-dim)' }}>
                  Просроченные возможности скрываются из каталога автоматически. Кнопки «Дедлайны каталога» и «Дубли» доступны сверху на любой вкладке.
                </p>
              </section>
            </aside>
          </div>
        )}
      </div>
    </div>
  );
}
