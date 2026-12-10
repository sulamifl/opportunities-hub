import type { DiscoverySource } from './sources';

export interface RawItem {
  sourceId: string;
  sourceName: string;
  sourceLanguage: string;
  title: string;
  url: string;
  summary: string;
  publishedAt?: string;
}

const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36 MentoriaHubBot/1.0';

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
  const response = await fetch(url, {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: accept ?? 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
      'Accept-Language': 'ru,kk;q=0.9,en;q=0.8',
    },
    signal: AbortSignal.timeout(20_000),
    cache: 'no-store',
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }

  return response.text();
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
