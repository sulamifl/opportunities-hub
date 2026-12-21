import type { ApiConfig, DiscoverySource } from './sources';
import { safeFetchText } from './net';

export interface RawItem {
  sourceId: string;
  sourceName: string;
  sourceLanguage: string;
  title: string;
  url: string;
  summary: string;
  publishedAt?: string;
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  ldquo: '“',
  rdquo: '”',
  mdash: '—',
  ndash: '–',
  hellip: '…',
};

export function decodeEntities(input: string): string {
  return input
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => safeFromCode(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => safeFromCode(parseInt(dec, 10)))
    .replace(/&([a-z]+);/gi, (full, name) => ENTITIES[String(name).toLowerCase()] ?? full);
}

function safeFromCode(code: number): string {
  try {
    return String.fromCodePoint(code);
  } catch {
    return '';
  }
}

export function stripHtml(input: string): string {
  return decodeEntities(
    input
      .replace(/<script[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style[\s\S]*?<\/style>/gi, ' ')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/\s+/g, ' ')
    .trim();
}

function extractTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)</${tag}>`, 'i');
  const match = block.match(re);
  if (!match) return '';
  return match[1].replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/, '$1').trim();
}

function extractAtomLink(block: string): string {
  const hrefFirst = block.match(/<link[^>]*rel=["']alternate["'][^>]*href=["']([^"']+)["']/i);
  if (hrefFirst) return hrefFirst[1];
  const anyHref = block.match(/<link[^>]*href=["']([^"']+)["']/i);
  if (anyHref) return anyHref[1];
  return extractTag(block, 'link');
}

export function parseFeed(xml: string, source: DiscoverySource): RawItem[] {
  const blocks = [
    ...xml.matchAll(/<item[\s>][\s\S]*?<\/item>/gi),
    ...xml.matchAll(/<entry[\s>][\s\S]*?<\/entry>/gi),
  ].map((m) => m[0]);

  const items: RawItem[] = [];

  for (const block of blocks) {
    const title = stripHtml(extractTag(block, 'title'));
    const url = (extractAtomLink(block) || extractTag(block, 'guid')).trim();
    const summary = stripHtml(
      extractTag(block, 'description') ||
        extractTag(block, 'summary') ||
        extractTag(block, 'content:encoded') ||
        extractTag(block, 'content')
    ).slice(0, 700);
    const publishedAtRaw = extractTag(block, 'pubDate') || extractTag(block, 'updated');

    if (!title || !/^https?:\/\//i.test(url)) continue;

    items.push({
      sourceId: source.id,
      sourceName: source.name,
      sourceLanguage: source.language,
      title,
      url,
      summary,
      publishedAt: publishedAtRaw ? new Date(publishedAtRaw).toISOString() : undefined,
    });

    if (items.length >= source.maxItems) break;
  }

  return items;
}

const SKIP_PATH = /\/(tag|tags|category|categories|author|authors|page|search|login|signup|about|contact|privacy|terms|feed)(\/|$)/i;

export function parseHtmlLinks(html: string, source: DiscoverySource): RawItem[] {
  const anchorRe = /<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi;
  const seen = new Set<string>();
  const items: RawItem[] = [];
  const minLen = source.minLinkText ?? 20;

  for (const match of html.matchAll(anchorRe)) {
    const hrefRaw = match[1];
    const text = stripHtml(match[2]);

    if (!text || text.length < minLen) continue;
    if (hrefRaw.startsWith('#') || hrefRaw.startsWith('mailto:') || hrefRaw.startsWith('tel:')) continue;

    let url: string;
    try {
      url = new URL(hrefRaw, source.url).toString();
    } catch {
      continue;
    }

    if (!/^https?:\/\//i.test(url)) continue;
    if (SKIP_PATH.test(new URL(url).pathname)) continue;
    if (seen.has(url)) continue;

    seen.add(url);
    items.push({
      sourceId: source.id,
      sourceName: source.name,
      sourceLanguage: source.language,
      title: text.slice(0, 200),
      url,
      summary: '',
    });

    if (items.length >= source.maxItems) break;
  }

  return items;
}

interface WpPost {
  title?: { rendered?: string };
  link?: string;
  date?: string;
  excerpt?: { rendered?: string };
  content?: { rendered?: string };
}

/** WordPress REST API (`/wp-json/wp/v2/posts`) — компактная альтернатива RSS на 30 МБ */
export function parseWpPosts(json: string, source: DiscoverySource): RawItem[] {
  let posts: WpPost[];
  try {
    const parsed = JSON.parse(json);
    if (!Array.isArray(parsed)) return [];
    posts = parsed as WpPost[];
  } catch {
    return [];
  }

  const items: RawItem[] = [];
  const seen = new Set<string>();

  for (const post of posts) {
    const title = stripHtml(post.title?.rendered ?? '');
    const url = (post.link ?? '').trim();

    if (!title || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);

    items.push({
      sourceId: source.id,
      sourceName: source.name,
      sourceLanguage: source.language,
      title: title.slice(0, 200),
      url,
      // content несёт дедлайны и классы, которых нет в excerpt — модели это нужно
      summary: stripHtml(post.content?.rendered || post.excerpt?.rendered || '').slice(0, 1200),
      publishedAt: post.date ? new Date(post.date).toISOString() : undefined,
    });

    if (items.length >= source.maxItems) break;
  }

  return items;
}

export async function fetchText(url: string, accept?: string): Promise<string> {
  // Единая точка выхода в сеть: SSRF-проверка, robots.txt, троттлинг, таймаут (см. net.ts)
  return safeFetchText(url, { accept });
}

const NOISE_TAGS = /<(script|style|nav|header|footer|aside|form|svg|noscript)[\s\S]*?<\/\1>/gi;

/**
 * Текст детальной страницы для второго прохода по дедлайнам.
 * Анонс в ленте часто обрезан, а срок подачи и классы участия есть только на самой странице.
 */
export async function fetchDetailText(url: string, maxChars = 4000): Promise<string> {
  // Ссылки, сохранённые до нормализации, содержат `&` — раскодируем на месте.
  const target = decodeEntities(url);
  if (!/^https?:\/\//i.test(target)) throw new Error(`unsupported url: ${url}`);
  const html = await fetchText(target);
  const cleaned = html
    .replace(NOISE_TAGS, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/(p|div|li|h[1-6]|tr|br)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n');
  return stripHtml(cleaned).replace(/\n{3,}/g, '\n\n').trim().slice(0, maxChars);
}

export interface CollectResult {
  items: RawItem[];
  errors: { sourceId: string; error: string }[];
}

// ============================================================================
// API-коннекторы (Devpost, универсальный JSON) и Telegram-каналы
// ============================================================================

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
  jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

function isoDate(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const d = new Date(Date.UTC(year, month - 1, day));
  if (d.getUTCMonth() !== month - 1 || d.getUTCDate() !== day) return null;
  return d.toISOString().slice(0, 10);
}

/**
 * Дедлайн Devpost: "Oct 27 - Dec 22, 2026" или "Oct 27, 2026 - Jan 5, 2027"
 * или одиночная дата "Dec 22, 2026". Возвращает дату окончания приёма в ISO.
 */
export function parseDevpostDeadline(range: string): string | null {
  const text = (range ?? '').replace(/\s+/g, ' ').trim();
  if (!text) return null;

  const both = text.match(
    /([a-z]{3})[a-z]*\.?\s+(\d{1,2})(?:,?\s*(\d{4}))?\s*[-–—]\s*([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s*(\d{4})/i
  );
  if (both) {
    const endMonth = MONTHS[both[4].toLowerCase()];
    const endDay = Number(both[5]);
    const endYear = Number(both[6]);
    if (endMonth) return isoDate(endYear, endMonth, endDay);
  }

  const single = text.match(/([a-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s*(\d{4})/i);
  if (single) {
    const month = MONTHS[single[1].toLowerCase()];
    if (month) return isoDate(Number(single[3]), month, Number(single[2]));
  }
  return null;
}

interface DevpostHackathon {
  title?: string;
  url?: string;
  submission_period_dates?: string;
  displayed_location?: { location?: string } | string;
  themes?: { name?: string }[];
  organization_name?: string;
  prize_amount?: string;
  open_state?: string;
}

/** Devpost API: https://devpost.com/api/hackathons?status[]=open */
export function parseDevpost(json: string, source: DiscoverySource): RawItem[] {
  let parsed: { hackathons?: DevpostHackathon[] };
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  const list = Array.isArray(parsed.hackathons) ? parsed.hackathons : [];
  const items: RawItem[] = [];
  const seen = new Set<string>();

  for (const hack of list) {
    const title = stripHtml(hack.title ?? '');
    const url = (hack.url ?? '').trim();
    if (!title || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);

    const deadline = parseDevpostDeadline(hack.submission_period_dates ?? '');
    const themes = (hack.themes ?? []).map((t) => t.name).filter(Boolean).join(', ');
    const location =
      typeof hack.displayed_location === 'string'
        ? hack.displayed_location
        : (hack.displayed_location?.location ?? '');
    const prize = stripHtml((hack.prize_amount ?? '').replace(/<[^>]+>/g, '')).slice(0, 60);

    const parts = [
      'Hackathon (Devpost).',
      hack.organization_name ? `Organizer: ${stripHtml(hack.organization_name)}.` : '',
      themes ? `Themes: ${themes}.` : '',
      location ? `Location: ${location}.` : '',
      prize ? `Prize: ${prize}.` : '',
      deadline ? `Submission deadline: ${deadline}.` : '',
    ].filter(Boolean);

    items.push({
      sourceId: source.id,
      sourceName: source.name,
      sourceLanguage: source.language,
      title: title.slice(0, 200),
      url,
      summary: parts.join(' ').slice(0, 1200),
    });
    if (items.length >= source.maxItems) break;
  }
  return items;
}

function getByPath(root: unknown, path: string | undefined): unknown {
  if (!path) return root;
  return path.split('.').reduce<unknown>((acc, key) => {
    if (acc && typeof acc === 'object') return (acc as Record<string, unknown>)[key];
    return undefined;
  }, root);
}

/** Универсальный JSON API-коннектор: пути к полям задаются в `source.apiConfig`. */
export function parseGenericApi(json: string, source: DiscoverySource): RawItem[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(json);
  } catch {
    return [];
  }
  const config: ApiConfig = source.apiConfig ?? {};
  let list = getByPath(parsed, config.listPath);
  if (!Array.isArray(list) && parsed && typeof parsed === 'object') {
    // Автоопределение: первый массив в корне ответа
    list = Object.values(parsed as Record<string, unknown>).find((value) => Array.isArray(value));
  }
  if (!Array.isArray(list)) return [];

  const items: RawItem[] = [];
  const seen = new Set<string>();
  for (const entry of list) {
    const titleRaw = getByPath(entry, config.titlePath ?? 'title');
    const urlRaw = getByPath(entry, config.urlPath ?? 'url') ?? getByPath(entry, config.urlPath ?? 'link');
    const title = stripHtml(String(titleRaw ?? ''));
    let url = String(urlRaw ?? '').trim();
    if (url && !/^https?:\/\//i.test(url)) {
      try {
        url = new URL(url, source.url).toString();
      } catch {
        continue;
      }
    }
    if (!title || !/^https?:\/\//i.test(url) || seen.has(url)) continue;
    seen.add(url);

    const summaryRaw = getByPath(entry, config.summaryPath ?? 'summary') ?? getByPath(entry, 'description');
    const dateRaw = getByPath(entry, config.datePath ?? 'date') ?? getByPath(entry, 'published_at');
    const summary = stripHtml(String(summaryRaw ?? '')).slice(0, 1200);
    const publishedAt = dateRaw && !Number.isNaN(new Date(String(dateRaw)).getTime())
      ? new Date(String(dateRaw)).toISOString()
      : undefined;

    items.push({
      sourceId: source.id,
      sourceName: source.name,
      sourceLanguage: source.language,
      title: title.slice(0, 200),
      url,
      summary,
      publishedAt,
    });
    if (items.length >= source.maxItems) break;
  }
  return items;
}

/** Публичная веб-версия Telegram-канала: t.me/<channel> → t.me/s/<channel>. */
export function telegramFeedUrl(rawUrl: string): string {
  const url = new URL(rawUrl);
  const parts = url.pathname.split('/').filter(Boolean);
  if (parts[0] === 's' && parts[1]) return `https://t.me/s/${parts[1]}`;
  if (parts[0]) return `https://t.me/s/${parts[0]}`;
  throw new Error(`Unsupported Telegram channel URL: ${rawUrl}`);
}

/**
 * Парсит публичную страницу канала `t.me/s/<channel>` (без API-ключей и без обхода
 * ограничений: только открытые превью-посты). Пост = одна сырая запись.
 */
export function parseTelegram(html: string, source: DiscoverySource, feedUrl?: string): RawItem[] {
  const channel = (() => {
    try {
      return new URL(feedUrl ?? telegramFeedUrl(source.url)).pathname.split('/').filter(Boolean)[1] ?? '';
    } catch {
      return '';
    }
  })();

  const chunks = html.split(/class="[^"]*tgme_widget_message_wrap/).slice(1);
  const items: RawItem[] = [];
  const seen = new Set<string>();

  for (const chunk of chunks) {
    const postMatch = chunk.match(/data-post=["']([^"']+)["']/);
    const textMatch = chunk.match(/class="[^"]*tgme_widget_message_text[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
    if (!postMatch || !textMatch) continue;

    const text = stripHtml(textMatch[1].replace(/<br\s*\/?>/gi, '\n')).trim();
    if (text.length < 25) continue;

    const post = postMatch[1];
    const url = `https://t.me/${post}`;
    if (seen.has(url)) continue;
    seen.add(url);

    const firstLine = (text.split('\n')[0] || text).replace(/\s+/g, ' ').trim();
    const title = (firstLine.length >= 12 ? firstLine : text).slice(0, 140);
    const timeMatch = chunk.match(/<time[^>]*datetime=["']([^"']+)["']/i);
    const publishedAt = timeMatch && !Number.isNaN(new Date(timeMatch[1]).getTime())
      ? new Date(timeMatch[1]).toISOString()
      : undefined;

    items.push({
      sourceId: source.id,
      sourceName: source.name || `Telegram @${channel}`,
      sourceLanguage: source.language,
      title,
      url,
      summary: text.slice(0, 1200),
      publishedAt,
    });
    if (items.length >= source.maxItems) break;
  }
  return items;
}

/**
 * Бюджет прогона делится между источниками по кругу, а не «первым N позициям».
 *
 * Почему: `items.slice(0, limit)` всегда срезал конец списка, поэтому источники,
 * стоящие последними (поиск «олимпиад» и «конференции» Дaryn), не доходили до модели
 * ни разу — при живых лентах они давали ноль записей. Круговой обход даёт каждому
 * источнику равную долю бюджета и сохраняет порядок внутри источника (свежее выше).
 */
export function takeFairShare(items: RawItem[], limit: number): RawItem[] {
  if (limit <= 0) return [];
  if (items.length <= limit) return [...items];

  const queues = new Map<string, RawItem[]>();
  for (const item of items) {
    const queue = queues.get(item.sourceId) ?? [];
    queue.push(item);
    queues.set(item.sourceId, queue);
  }

  const taken: RawItem[] = [];
  let moved = true;
  while (taken.length < limit && moved) {
    moved = false;
    for (const queue of queues.values()) {
      const next = queue.shift();
      if (!next) continue;
      moved = true;
      taken.push(next);
      if (taken.length >= limit) break;
    }
  }

  return taken;
}

export async function collectFromSources(sources: DiscoverySource[]): Promise<CollectResult> {
  const results = await Promise.allSettled(
    sources.map(async (source) => {
      if (source.kind === 'wp') {
        const body = await fetchText(source.url, 'application/json');
        return parseWpPosts(body, source);
      }

      if (source.kind === 'api') {
        const body = await fetchText(source.url, 'application/json');
        const isDevpost =
          source.apiConfig?.adapter === 'devpost' || /devpost\.com\/api\/hackathons/i.test(source.url);
        return isDevpost ? parseDevpost(body, source) : parseGenericApi(body, source);
      }

      if (source.kind === 'telegram') {
        const feedUrl = telegramFeedUrl(source.url);
        const body = await fetchText(feedUrl);
        const items = parseTelegram(body, source, feedUrl);
        if (items.length === 0) throw new Error('Telegram: no public posts parsed (channel closed or layout changed)');
        return items;
      }

      const body = await fetchText(source.url);
      const isFeed =
        source.kind === 'rss' || /<(rss|feed|channel)[\s>]/i.test(body.slice(0, 2000));
      return isFeed ? parseFeed(body, source) : parseHtmlLinks(body, source);
    })
  );

  const items: RawItem[] = [];
  const errors: { sourceId: string; error: string }[] = [];

  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      // В HTML-лентах ссылки приходят с экранированными амперсандами (`&`):
      // с такой строкой fetchDetailText получает 402/fetch failed вместо страницы.
      items.push(...result.value.map((item) => ({ ...item, url: decodeEntities(item.url) })));
    } else {
      errors.push({
        sourceId: sources[index].id,
        error: result.reason instanceof Error ? result.reason.message : String(result.reason),
      });
    }
  });

  return { items, errors };
}
