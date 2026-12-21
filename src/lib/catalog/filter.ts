import type { Opportunity, Profile } from '@/types';

/**
 * Чистые функции каталога: поиск (RU/EN/KZ), фильтры и персональные рекомендации.
 * Используются и на сервере (`/api/catalog`, `/api/recommendations`), и в UI.
 */

export type DeadlineFilter = 'any' | 'week' | 'month' | '3months' | 'expired';
export type SortOption = 'deadline' | 'recent' | 'relevance';

export interface CatalogFilters {
  query?: string;
  category?: string;
  /** Тип возможности: olympiad | hackathon | scholarship | program | course | contest | other */
  type?: string;
  country?: string;
  format?: string;
  cost?: string;
  language?: string;
  /** Возраст участника (лет) */
  age?: number | string | null;
  /** Класс школы / курс (1–12; 12 = студент вуза) */
  grade?: number | string | null;
  deadline?: DeadlineFilter;
  /** true — только доступные международно (international = true) */
  international?: boolean;
  sort?: SortOption;
  limit?: number;
}

const DAY = 24 * 60 * 60 * 1000;

export function startOfUtcDay(date: Date = new Date()): number {
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate());
}

export function deadlineTimestamp(deadline: string | null | undefined): number | null {
  if (!deadline) return null;
  const raw = String(deadline).trim();
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  const ts = m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : Date.parse(raw);
  return Number.isNaN(ts) ? null : ts;
}

export function daysUntilDeadline(deadline: string | null | undefined, now: Date = new Date()): number | null {
  const ts = deadlineTimestamp(deadline);
  if (ts === null) return null;
  return Math.round((ts - startOfUtcDay(now)) / DAY);
}

export function isExpiredDeadline(deadline: string | null | undefined, now: Date = new Date()): boolean {
  const ts = deadlineTimestamp(deadline);
  if (ts === null) return false;
  return ts < startOfUtcDay(now);
}

function norm(value: unknown): string {
  return String(value ?? '').toLowerCase().replace(/ё/g, 'е').replace(/\s+/g, ' ').trim();
}

/** Синонимы для двуязычного поиска: запрос на RU/EN/KZ находит карточки на любом языке. */
const SYNONYM_GROUPS: string[][] = [
  ['олимпиада', 'олимпиады', 'олимпиад', 'олимпиаде', 'olympiad', 'olympiads', 'олимпиадалық'],
  ['хакатон', 'хакатоны', 'hackathon', 'hackathons', 'хакатондар'],
  ['стипендия', 'стипендии', 'стипендию', 'scholarship', 'scholarships', 'грант', 'гранты', 'grant', 'grants', 'fellowship'],
  ['курс', 'курсы', 'курсов', 'course', 'courses', 'mooc', 'онлайн-курс'],
  ['конкурс', 'конкурсы', 'contest', 'contests', 'competition', 'competitions', 'соревнование', 'соревнования', 'байқау', 'жарыс'],
  ['программа', 'программы', 'program', 'programme', 'programs', 'летняя школа', 'summer school', 'школа', 'school', 'стажировка', 'internship', 'обмен', 'exchange', 'конференция', 'conference'],
  ['бесплатно', 'бесплатный', 'бесплатное', 'бесплатные', 'free', 'тегін'],
  ['онлайн', 'online', 'дистанционно', 'remote', 'дистанционный'],
  ['офлайн', 'offline', 'offline event', 'очно'],
  ['гибрид', 'hybrid', 'гибридный'],
  ['казахстан', 'kazakhstan', 'казахстана', 'қазақстан', 'kz'],
  ['международная', 'международный', 'международные', 'international', 'worldwide', 'global', 'халықаралық'],
  ['программирование', 'programming', 'it', 'информатика', 'coding', 'код', 'разработка', 'software'],
  ['наука', 'science', 'научный', 'research', 'исследования', 'ғылым'],
  ['бизнес', 'business', 'предпринимательство', 'entrepreneurship', 'стартап', 'startup'],
  ['математика', 'math', 'mathematics', 'математический', 'математикалық'],
  ['языки', 'language', 'languages', 'английский', 'english', 'english language'],
  ['искусство', 'art', 'arts', 'дизайн', 'design', 'музыка', 'music', 'творчество'],
  ['социальный', 'social', 'social impact', 'волонтерство', 'volunteer', 'volunteering', 'социальные'],
];

const SYNONYM_INDEX: Map<string, Set<string>> = (() => {
  const index = new Map<string, Set<string>>();
  for (const group of SYNONYM_GROUPS) {
    for (const word of group) {
      const key = norm(word);
      if (!index.has(key)) index.set(key, new Set());
      for (const other of group) index.get(key)!.add(norm(other));
    }
  }
  return index;
})();

/** Расширяет токен синонимами (RU/EN/KZ). */
export function expandQueryToken(token: string): string[] {
  const t = norm(token);
  if (!t) return [];
  const out = new Set<string>([t]);
  const direct = SYNONYM_INDEX.get(t);
  if (direct) for (const s of direct) out.add(s);
  // Простое отсечение русских окончаний: «олимпиады» → «олимпиад», «хакатоны» → «хакатон»
  if (t.length >= 5) {
    for (const group of SYNONYM_GROUPS) {
      if (group.some((word) => norm(word).startsWith(t) || t.startsWith(norm(word)))) {
        for (const word of group) out.add(norm(word));
      }
    }
  }
  return [...out];
}

/** Все текстовые/смысловые поля карточки для поиска (включая переводы и синонимы признаков). */
export function buildSearchBlob(o: Opportunity): string {
  const parts: (string | null | undefined)[] = [
    o.title,
    o.title_en,
    o.title_ru,
    o.title_kz,
    o.description,
    o.description_en,
    o.description_ru,
    o.description_kz,
    o.category,
    o.opportunity_type,
    o.organizer,
    o.country,
    o.source,
    ...(Array.isArray(o.tags) ? o.tags : []),
    ...(Array.isArray(o.requirements) ? o.requirements : []),
    ...(Array.isArray(o.benefits) ? o.benefits : []),
    ...(Array.isArray(o.documents) ? o.documents : []),
    ...(Array.isArray(o.citizenship) ? o.citizenship : []),
  ];
  // Признаки, которые пользователь ищет словами
  if (o.opportunity_type) parts.push(...expandQueryToken(o.opportunity_type));
  if (o.format) parts.push(...expandQueryToken(o.format));
  if (o.cost_type === 'free') parts.push('бесплатно free тегін');
  if (o.cost_type === 'paid') parts.push('платно paid');
  if (o.international) parts.push('международная international worldwide');
  if (o.category) {
    const cat = norm(o.category);
    if (cat.includes('program')) parts.push('программирование programming it информатика');
    if (cat.includes('business')) parts.push('бизнес business предпринимательство');
    if (cat.includes('science')) parts.push('наука science');
    if (cat.includes('stem')) parts.push('stem математика физика');
    if (cat.includes('social')) parts.push('социальный social волонтерство volunteer');
    if (cat.includes('language')) parts.push('языки language английский english');
    if (cat.includes('art')) parts.push('искусство art дизайн');
    if (cat.includes('academic')) parts.push('академический academic стипендия scholarship');
  }
  return norm(parts.filter(Boolean).join(' '));
}

/** Совпадает ли карточка с поисковым запросом (все токены должны найтись). */
export function matchesQuery(o: Opportunity, query: string | undefined): boolean {
  const tokens = norm(query).split(' ').filter((t) => t.length >= 2);
  if (tokens.length === 0) return true;
  const blob = buildSearchBlob(o);
  return tokens.every((token) => expandQueryToken(token).some((variant) => blob.includes(variant)));
}

/** Возрастные границы карточки (по age_min/max или по классам; класс 12 = вуз, ~17+ лет). */
export function opportunityAgeRange(o: Opportunity): { min: number | null; max: number | null } {
  let min = typeof o.age_min === 'number' ? o.age_min : null;
  let max = typeof o.age_max === 'number' ? o.age_max : null;
  if (min === null && typeof o.grade_min === 'number') {
    min = o.grade_min >= 12 ? 17 : o.grade_min + 5;
  }
  if (max === null && typeof o.grade_max === 'number') {
    max = o.grade_max >= 12 ? 23 : o.grade_max + 6;
  }
  return { min, max };
}

export function opportunityGradeRange(o: Opportunity): { min: number | null; max: number | null } {
  let min = typeof o.grade_min === 'number' ? o.grade_min : null;
  let max = typeof o.grade_max === 'number' ? o.grade_max : null;
  // Если классов нет, но есть возраст — грубо переводим возраст в класс (класс ≈ возраст − 6)
  if (min === null && max === null && typeof o.age_min === 'number') min = Math.max(1, o.age_min - 6);
  if (max === null && typeof o.age_max === 'number') max = Math.min(12, Math.max(1, o.age_max - 6));
  return { min, max };
}

function matchesArrayField(list: string[] | undefined | null, value: string): boolean {
  if (!Array.isArray(list) || list.length === 0) return false;
  const v = norm(value);
  return list.some((entry) => {
    const e = norm(entry);
    return e === v || e.includes(v) || v.includes(e);
  });
}

function matchesCountry(o: Opportunity, country: string): boolean {
  const c = norm(country);
  if (c === 'international' || c === 'международная' || c === 'worldwide' || c === 'global') {
    return Boolean(o.international) || /international|worldwide|global|world|online/i.test(`${o.country ?? ''}`);
  }
  if (c === 'online' || c === 'онлайн') return o.format === 'online' || o.format === 'hybrid';
  const fields = [o.country, ...(o.allowed_countries ?? []), ...(o.citizenship ?? [])].filter(Boolean).map(norm);
  if (fields.some((f) => f === c || f.includes(c) || c.includes(f))) return true;
  return false;
}

export function matchesFilters(o: Opportunity, filters: CatalogFilters, now: Date = new Date()): boolean {
  const deadlineFilter = filters.deadline ?? 'any';
  const expired = isExpiredDeadline(o.deadline, now);
  if (expired && deadlineFilter !== 'expired') return false;
  if (!expired && deadlineFilter === 'expired') return false;

  if (filters.category && norm(filters.category) !== 'all') {
    if (norm(o.category) !== norm(filters.category)) return false;
  }
  if (filters.type && filters.type !== 'all') {
    if (norm(o.opportunity_type ?? 'other') !== norm(filters.type)) return false;
  }
  if (filters.format && filters.format !== 'all') {
    if (norm(o.format) !== norm(filters.format)) return false;
  }
  if (filters.cost && filters.cost !== 'all') {
    if (filters.cost === 'free_or_partial') {
      if (o.cost_type !== 'free' && o.cost_type !== 'partial') return false;
    } else if (norm(o.cost_type ?? 'unknown') !== norm(filters.cost)) {
      return false;
    }
  }
  if (filters.language && filters.language !== 'all') {
    const lang = norm(o.language ?? (o.title_ru || o.description_ru ? 'ru' : 'en'));
    const requested = norm(filters.language);
    if (lang !== requested) {
      // Карточку на другом языке можно найти, если есть перевод на выбранный язык
      const translated =
        (requested === 'ru' && Boolean(o.title_ru || o.description_ru)) ||
        (requested === 'en' && Boolean(o.title_en || o.description_en)) ||
        (requested === 'kz' && Boolean(o.title_kz || o.description_kz));
      if (!translated) return false;
    }
  }
  if (filters.age !== undefined && filters.age !== null && filters.age !== '') {
    const age = Number(filters.age);
    if (Number.isFinite(age) && age > 0) {
      const range = opportunityAgeRange(o);
      if (range.min !== null && age < range.min) return false;
      if (range.max !== null && age > range.max) return false;
    }
  }
  if (filters.grade !== undefined && filters.grade !== null && filters.grade !== '') {
    const grade = Number(filters.grade);
    if (Number.isFinite(grade) && grade > 0) {
      const range = opportunityGradeRange(o);
      if (range.min !== null && grade < range.min) return false;
      if (range.max !== null && grade > range.max) return false;
    }
  }
  if (filters.country && filters.country !== 'all') {
    if (!matchesCountry(o, filters.country)) return false;
  }
  if (filters.international === true && !o.international) return false;
  if (filters.deadline === 'week' || filters.deadline === 'month' || filters.deadline === '3months') {
    const days = daysUntilDeadline(o.deadline, now);
    if (days === null || days < 0) return false;
    const max = filters.deadline === 'week' ? 7 : filters.deadline === 'month' ? 30 : 90;
    if (days > max) return false;
  }
  if (filters.query && !matchesQuery(o, filters.query)) return false;
  return true;
}

function relevanceScore(o: Opportunity, query: string | undefined): number {
  let score = 0;
  if (o.is_featured) score += 2;
  if (typeof o.confidence === 'number') score += o.confidence;
  if (query) {
    const q = norm(query);
    const title = norm(`${o.title} ${o.title_ru ?? ''} ${o.title_en ?? ''} ${o.title_kz ?? ''}`);
    if (title.includes(q)) score += 6;
    const tokens = q.split(' ').filter((t) => t.length >= 2);
    const blob = buildSearchBlob(o);
    for (const token of tokens) {
      if (title.includes(token)) score += 2;
      else if (blob.includes(token)) score += 1;
    }
  }
  return score;
}

export function sortOpportunities(list: Opportunity[], sort: SortOption = 'deadline', query?: string): Opportunity[] {
  const copy = [...list];
  const ts = (o: Opportunity, key: 'created_at' | 'updated_at') => {
    const t = Date.parse(o[key] ?? o.created_at ?? '');
    return Number.isNaN(t) ? 0 : t;
  };
  if (sort === 'recent') {
    return copy.sort((a, b) => ts(b, 'created_at') - ts(a, 'created_at'));
  }
  if (sort === 'relevance') {
    return copy.sort(
      (a, b) =>
        relevanceScore(b, query) - relevanceScore(a, query) ||
        compareByDeadline(a, b)
    );
  }
  return copy.sort(compareByDeadline);
}

function compareByDeadline(a: Opportunity, b: Opportunity): number {
  const da = deadlineTimestamp(a.deadline);
  const db = deadlineTimestamp(b.deadline);
  if (da === null && db === null) return 0;
  if (da === null) return 1; // без срока — в конец
  if (db === null) return -1;
  return da - db;
}

/** Фильтрация + сортировка + опциональное ограничение выдачи. */
export function filterOpportunities(
  list: Opportunity[],
  filters: CatalogFilters = {},
  now: Date = new Date()
): Opportunity[] {
  const filtered = list.filter((o) => matchesFilters(o, filters, now));
  const sort: SortOption = filters.sort ?? (filters.query ? 'relevance' : 'deadline');
  const sorted = sortOpportunities(filtered, sort, filters.query);
  if (typeof filters.limit === 'number' && filters.limit > 0) return sorted.slice(0, filters.limit);
  return sorted;
}

// ============================================================================
// Персональные рекомендации (детерминированные, без внешних API)
// ============================================================================

export interface Recommendation {
  opportunity: Opportunity;
  score: number;
  /** Ключи причин: interest:<...>, age, grade, country, international, language, deadline:<days>, verified, fresh */
  reasons: string[];
}

function profileCountryTokens(profile: Partial<Profile>): string[] {
  return [profile.country_of_residence, profile.country]
    .filter((v): v is string => Boolean(v && String(v).trim()))
    .map(norm);
}

function splitList(values: string[] | string | undefined | null): string[] {
  if (!values) return [];
  if (Array.isArray(values)) return values.map((v) => String(v).trim()).filter(Boolean);
  return String(values).split(',').map((v) => v.trim()).filter(Boolean);
}

/**
 * Подбирает наиболее релевантные возможности под профиль (возраст, страна/гражданство,
 * интересы, класс/курс, языки). Никаких выдуманных данных: только скоринг карточек каталога.
 */
export function recommendOpportunities(
  profile: Partial<Profile> | null | undefined,
  items: Opportunity[],
  options: { limit?: number; now?: Date } = {}
): Recommendation[] {
  const now = options.now ?? new Date();
  const limit = Math.max(1, Math.min(30, options.limit ?? 6));
  const p = profile ?? {};
  const interests = splitList(p.interests);
  const goals = splitList(p.goals);
  const languages = splitList(p.languages).map(norm);
  const userCountries = profileCountryTokens(p);
  const citizenship = p.citizenship ? norm(p.citizenship) : '';
  const age = typeof p.age === 'number' && p.age > 0 ? p.age : null;
  const grade = typeof p.grade === 'number' && p.grade > 0 ? p.grade : null;

  const results: Recommendation[] = [];

  for (const o of items) {
    if (isExpiredDeadline(o.deadline, now)) continue;

    // Ограничения по гражданству/странам: если карточка явно ограничена, а пользователь не подходит — пропускаем
    if (citizenship && Array.isArray(o.citizenship) && o.citizenship.length > 0) {
      if (!matchesArrayField(o.citizenship, citizenship) && !userCountries.some((c) => matchesArrayField(o.citizenship, c))) {
        continue;
      }
    }

    let score = 0.5;
    const reasons: string[] = [];

    // Возраст
    if (age !== null) {
      const range = opportunityAgeRange(o);
      if (range.min !== null && age < range.min) continue;
      if (range.max !== null && age > range.max) continue;
      if (range.min !== null || range.max !== null) {
        score += 2;
        reasons.push('age');
      }
    }
    // Класс
    if (grade !== null) {
      const range = opportunityGradeRange(o);
      if (range.min !== null && grade < range.min) continue;
      if (range.max !== null && grade > range.max) continue;
      if (range.min !== null || range.max !== null) {
        score += 1.5;
        reasons.push('grade');
      }
    }

    // Интересы и цели
    const blob = buildSearchBlob(o);
    const matchedInterests: string[] = [];
    for (const raw of [...interests, ...goals]) {
      const interest = String(raw).trim();
      if (!interest) continue;
      const tokens = norm(interest).split(' ').filter((t) => t.length >= 3);
      if (tokens.length === 0) continue;
      if (tokens.some((token) => expandQueryToken(token).some((v) => blob.includes(v)))) {
        matchedInterests.push(interest);
      }
    }
    if (matchedInterests.length > 0) {
      score += Math.min(9, matchedInterests.length * 3);
      reasons.push(`interest:${matchedInterests[0]}`);
    }

    // Страна / международность
    if (o.country && userCountries.some((c) => norm(o.country).includes(c) || c.includes(norm(o.country)))) {
      score += 3;
      reasons.push('country');
    } else if (o.international) {
      score += 2;
      reasons.push('international');
    }

    // Язык: совпадение с языками пользователя или наличие перевода
    const oppLang = norm(o.language ?? 'en');
    if (languages.includes(oppLang)) {
      score += 1;
      reasons.push('language');
    } else if (
      (languages.includes('ru') && (o.title_ru || o.description_ru)) ||
      (languages.includes('en') && (o.title_en || o.description_en)) ||
      (languages.includes('kz') && (o.title_kz || o.description_kz))
    ) {
      score += 0.5;
      reasons.push('translated');
    }

    // Дедлайн
    const days = daysUntilDeadline(o.deadline, now);
    if (days !== null && days >= 0) {
      if (days <= 7) {
        score += 3;
        reasons.push(`deadline:${days}`);
      } else if (days <= 30) {
        score += 2;
        reasons.push(`deadline:${days}`);
      } else if (days <= 90) {
        score += 1;
      }
    }

    // Качество/проверенность
    if (o.is_featured) {
      score += 1;
      reasons.push('verified');
    }
    if (typeof o.confidence === 'number' && o.confidence >= 0.7) score += 1;

    results.push({
      opportunity: o,
      score: Math.round(score * 100) / 100,
      reasons,
    });
  }

  results.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const da = deadlineTimestamp(a.opportunity.deadline);
    const db = deadlineTimestamp(b.opportunity.deadline);
    if (da === null && db === null) return 0;
    if (da === null) return 1;
    if (db === null) return -1;
    return da - db;
  });

  // Если у пользователя нет заполненного профиля — всё равно возвращаем лучшие ближайшие карточки
  return results.slice(0, limit);
}

/** Разбор фильтров из query-параметров URL (для `/api/catalog`). */
export function parseCatalogSearchParams(searchParams: URLSearchParams): CatalogFilters {
  const get = (key: string): string | undefined => {
    const value = searchParams.get(key);
    return value && value !== 'all' ? value : undefined;
  };
  const filters: CatalogFilters = {
    query: get('q') ?? get('query'),
    category: get('category'),
    type: get('type'),
    country: get('country'),
    format: get('format'),
    cost: get('cost'),
    language: get('language'),
    age: get('age') ? Number(get('age')) : undefined,
    grade: get('grade') ? Number(get('grade')) : undefined,
    international: get('international') === '1' || get('international') === 'true' ? true : undefined,
  };
  const deadline = get('deadline');
  if (deadline === 'week' || deadline === 'month' || deadline === '3months' || deadline === 'expired' || deadline === 'any') {
    filters.deadline = deadline;
  }
  const sort = get('sort');
  if (sort === 'deadline' || sort === 'recent' || sort === 'relevance') filters.sort = sort;
  const limit = get('limit');
  if (limit && Number.isFinite(Number(limit))) filters.limit = Number(limit);
  return filters;
}

/** Локализация заголовка/описания карточки для отображения (fallback — оригинал). */
export function localizeOpportunity(
  o: Opportunity,
  locale: string
): { title: string; description: string; translated: boolean; originalLanguage: string } {
  const originalLanguage = o.language ?? (/[а-яё]/i.test(o.title) ? 'ru' : 'en');
  const loc = locale === 'ru' || locale === 'en' || locale === 'kz' ? locale : 'en';
  const titleKey = `title_${loc}` as const;
  const descKey = `description_${loc}` as const;
  const localizedTitle = o[titleKey];
  const localizedDesc = o[descKey];
  const isOriginal = loc === originalLanguage;
  const title = localizedTitle || (isOriginal ? o.title : o.title);
  const description = localizedDesc || o.description;
  const translated = !isOriginal && Boolean(localizedTitle || localizedDesc);
  return { title, description, translated, originalLanguage };
}
