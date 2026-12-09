import { decodeEntities, fetchText } from './collect';

/**
 * Календарь MLH. Страницы самих событий рендерятся JS (и часть за Cloudflare — 402),
 * поэтому второй проход по ним возвращал `found: 0`. А страница сезона — статичный HTML
 * с schema.org-разметкой: в каждой карточке есть `itemProp="startDate"` и `utm_content`
 * с точным названием события. Оттуда даты берутся без LLM.
 */

export interface MlhEventDate {
  title: string;
  date: string;
  link: string;
}

const SEASON_URLS = ['https://www.mlh.com/seasons/2027/events/', 'https://www.mlh.com/seasons/2026/events/'];

/** Ключ события: регистр и пунктуация не важны, «HackBI X» = «hackbi x» = «HackBI-X». */
export function mlhKey(title: string): string {
  return title
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, '')
    .trim();
}

export function hostKey(link: string | null | undefined): string | null {
  if (!link) return null;
  try {
    return new URL(link).hostname.replace(/^www\./, '').toLowerCase();
  } catch {
    return null;
  }
}

export function parseMlhSeason(html: string): MlhEventDate[] {
  const cards = html.matchAll(
    /<a href="([^"]+)"[^>]*itemType="https:\/\/schema\.org\/Event">([\s\S]*?)<\/a>/g
  );
  const events: MlhEventDate[] = [];

  for (const [, href, body] of cards) {
    const start = /itemProp="startDate" content="([^"]+)"/.exec(body)?.[1];
    const date = start ? start.slice(0, 10) : '';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;

    const rawTitle = /utm_content=([^&"]+)/.exec(href)?.[1];
    const alt = /alt="([^"]+)"/.exec(body)?.[1] ?? '';
    let title = '';
    try {
      title = rawTitle ? decodeURIComponent(rawTitle.replace(/\+/g, ' ')) : '';
    } catch {
      title = rawTitle?.replace(/\+/g, ' ') ?? '';
    }
    if (!title) title = alt;
    title = decodeEntities(title)
      .replace(/\s*background.*$/i, '')
      .trim();
    if (!title) continue;

    const link = /<meta itemProp="url" content="([^"]+)"/.exec(body)?.[1] ?? '';
    events.push({ title, date, link });
  }

  return events;
}

export interface MlhCalendar {
  byTitle: Map<string, string>;
  byHost: Map<string, string>;
  events: MlhEventDate[];
  errors: string[];
}

/**
 * Даты по названию и по хосту сайта события. Одно и то же событие может попасть в каталог
 * с внешним адресом (utm-метка) — тогда спасает совпадение хоста.
 */
export async function fetchMlhCalendar(urls: string[] = SEASON_URLS): Promise<MlhCalendar> {
  const loaded: MlhEventDate[] = [];
  const errors: string[] = [];

  for (const url of urls) {
    try {
      loaded.push(...parseMlhSeason(await fetchText(url, 'text/html')));
    } catch (error) {
      errors.push(`${url}: ${error instanceof Error ? error.message : 'ошибка'}`);
    }
  }

  const today = new Date().toISOString().slice(0, 10);
  const group = (keyOf: (event: MlhEventDate) => string | null): Map<string, string> => {
    const buckets = new Map<string, MlhEventDate[]>();
    for (const event of loaded) {
      const key = keyOf(event);
      if (!key) continue;
      buckets.set(key, [...(buckets.get(key) ?? []), event]);
    }
    const result = new Map<string, string>();
    for (const [key, list] of buckets) {
      // Приоритет — ближайшая будущая дата: у события может быть несколько сезонов.
      const future = list.map((event) => event.date).filter((date) => date >= today).sort();
      const all = list.map((event) => event.date).sort();
      result.set(key, future[0] ?? all[0]);
    }
    return result;
  };

  return {
    byTitle: group((event) => mlhKey(event.title) || null),
    byHost: group((event) => hostKey(event.link)),
    events: loaded,
    errors,
  };
}

/** Дата события MLH для записи каталога: сначала по названию, потом по хосту ссылки. */
export function findMlhDate(
  calendar: MlhCalendar,
  item: { title: string; link?: string | null }
): string | null {
  const byTitle = calendar.byTitle.get(mlhKey(item.title));
  if (byTitle) return byTitle;
  const host = hostKey(item.link);
  return host ? calendar.byHost.get(host) ?? null : null;
}
