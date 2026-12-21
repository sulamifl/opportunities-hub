export type SourceKind = 'rss' | 'html' | 'wp' | 'telegram' | 'api';
export type SourceLanguage = 'en' | 'ru' | 'kz';

/** Настройки для `kind: 'api'` — какие поля JSON-ответа брать как элементы ленты. */
export interface ApiConfig {
  /** Готовый адаптер под конкретный API (например, devpost). */
  adapter?: 'devpost' | 'generic';
  /** Путь к массиву элементов (точечная нотация: "data.items"). */
  listPath?: string;
  titlePath?: string;
  urlPath?: string;
  summaryPath?: string;
  datePath?: string;
}

export interface DiscoverySource {
  id: string;
  name: string;
  url: string;
  kind: SourceKind;
  language: SourceLanguage;
  /** Максимум записей с одного обхода */
  maxItems: number;
  /** Минимальная длина текста ссылки для html-источников */
  minLinkText?: number;
  enabled: boolean;
  note?: string;
  categoryHint?: string;
  apiConfig?: ApiConfig;
  /** Встроенный источник из кода (нельзя удалить, можно отключить) */
  builtin?: boolean;
}

/**
 * Встроенные источники. Пользовательские источники (добавленные админом)
 * хранятся в хранилище (файл/Supabase) и подмешиваются в `getAllSources()`.
 *
 * Проверенные вживую ленты:
 *  - Devpost API — открытые хакатоны с точными датами приёма работ;
 *  - «Дарын» (WP REST) — олимпиады и конкурсы школьников РК (RU/KZ);
 *  - Yessenov Foundation — стипендии и программы Казахстана;
 *  - Scholars4Dev, ScholarshipRoar, OpportunitiesCircle, Opportunities for Africans,
 *    Opportunities Corners — международные стипендии, летние школы, гранты;
 *  - MLH Events — хакатоны (HTML).
 * Telegram-коннектор поддерживает публичные каналы вида https://t.me/<channel>,
 * но встроенных каналов нет: доступность t.me зависит от сети, канал добавляет админ.
 */
export const DISCOVERY_SOURCES: DiscoverySource[] = [
  {
    id: 'opportunities-corners',
    name: 'Opportunities Corners',
    url: 'https://opportunitiescorners.com/feed/',
    kind: 'rss',
    language: 'en',
    maxItems: 10,
    enabled: true,
    categoryHint: 'scholarship',
    note: 'Стипендии, стажировки, конференции, обмены — глобально',
  },
  {
    id: 'opportunities-for-africans',
    name: 'Opportunities for Africans',
    url: 'https://www.opportunitiesforafricans.com/feed/',
    kind: 'rss',
    language: 'en',
    maxItems: 8,
    enabled: true,
    categoryHint: 'scholarship',
    note: 'Гранты, конкурсы, летние школы — много открытых worldwide программ',
  },
  {
    id: 'devpost-hackathons',
    name: 'Devpost — открытые хакатоны',
    url: 'https://devpost.com/api/hackathons?status[]=open&page=1',
    kind: 'api',
    language: 'en',
    maxItems: 12,
    enabled: true,
    categoryHint: 'hackathon',
    apiConfig: { adapter: 'devpost' },
    note: 'Открытые хакатоны (Devpost API): сроки приёма работ, призы, организатор',
  },
  {
    id: 'mlh-events',
    name: 'Major League Hacking — Events',
    url: 'https://mlh.io/events',
    kind: 'html',
    language: 'en',
    maxItems: 10,
    minLinkText: 18,
    enabled: true,
    categoryHint: 'hackathon',
    note: 'Хакатоны для школьников и студентов (США/Канада/онлайн)',
  },
  {
    id: 'yessenov-foundation',
    name: 'Yessenov Foundation',
    url: 'https://yessenovfoundation.org/wp-json/wp/v2/posts?per_page=10&_fields=title,link,date,excerpt,content',
    kind: 'wp',
    language: 'ru',
    maxItems: 8,
    enabled: true,
    categoryHint: 'scholarship',
    note: 'Казахстанские стипендии, стажировки, гранты (WP REST)',
  },
  {
    id: 'daryn-kz-ru',
    name: 'Дарын — Новости школьникам (RU)',
    url: 'https://daryn.kz/wp-json/wp/v2/posts?categories=5&per_page=20&_fields=title,link,date,excerpt,content',
    kind: 'wp',
    language: 'ru',
    maxItems: 14,
    enabled: true,
    categoryHint: 'olympiad',
    note: 'РНПЦ «Дарын» Минпросвещения РК: олимпиады и конкурсы для школьников',
  },
  {
    id: 'daryn-kz-kz',
    name: 'Дарын — Оқушыларға арналған жаңалықтар (KZ)',
    url: 'https://daryn.kz/wp-json/wp/v2/posts?categories=184&per_page=20&_fields=title,link,date,excerpt,content',
    kind: 'wp',
    language: 'kz',
    maxItems: 12,
    enabled: true,
    categoryHint: 'olympiad',
    note: 'Казахоязычная лента «Дарын» для школьников',
  },
  {
    id: 'daryn-kz-olympiads',
    name: 'Дарын — поиск «олимпиад»',
    url: 'https://daryn.kz/wp-json/wp/v2/posts?search=%D0%BE%D0%BB%D0%B8%D0%BC%D0%BF%D0%B8%D0%B0%D0%B4&per_page=20&_fields=title,link,date,excerpt,content',
    kind: 'wp',
    language: 'ru',
    maxItems: 8,
    enabled: true,
    categoryHint: 'olympiad',
    note: 'Информационные письма об олимпиадах, которых нет в лентах категорий',
  },
  {
    id: 'daryn-kz-contests',
    name: 'Дарын — поиск «конкурс»',
    url: 'https://daryn.kz/wp-json/wp/v2/posts?search=%D0%BA%D0%BE%D0%BD%D0%BA%D1%83%D1%80%D1%81&per_page=12&_fields=title,link,date,excerpt,content',
    kind: 'wp',
    language: 'ru',
    maxItems: 8,
    enabled: true,
    categoryHint: 'contest',
    note: 'Республиканские конкурсы и фестивали для школьников',
  },
  {
    id: 'daryn-kz-conferences',
    name: 'Дарын — Конференции',
    url: 'https://daryn.kz/wp-json/wp/v2/posts?categories=9&per_page=10&_fields=title,link,date,excerpt,content',
    kind: 'wp',
    language: 'ru',
    maxItems: 6,
    enabled: true,
    categoryHint: 'program',
    note: 'Научные конференции школьников',
  },
  {
    id: 'scholars4dev',
    name: 'Scholars4Dev',
    url: 'https://www.scholars4dev.com/feed/',
    kind: 'rss',
    language: 'en',
    maxItems: 8,
    enabled: true,
    categoryHint: 'scholarship',
    note: 'Международные стипендии и гранты для студентов и школьников',
  },
  {
    id: 'scholarshiproar',
    name: 'ScholarshipRoar',
    url: 'https://scholarshiproar.com/feed/',
    kind: 'rss',
    language: 'en',
    maxItems: 8,
    enabled: true,
    categoryHint: 'scholarship',
    note: 'Стипендии, летние школы и конкурсы',
  },
  {
    id: 'opportunitiescircle',
    name: 'Opportunities Circle',
    url: 'https://www.opportunitiescircle.com/feed/',
    kind: 'rss',
    language: 'en',
    maxItems: 8,
    enabled: true,
    categoryHint: 'program',
    note: 'Конференции, стажировки, обмены и программы',
  },
  {
    id: 'fundsforngos',
    name: 'FundsforNGOs',
    url: 'https://www2.fundsforngos.org/feed/',
    kind: 'rss',
    language: 'en',
    maxItems: 5,
    enabled: false,
    categoryHint: 'grant',
    note: 'Гранты (часто для НКО — включайте, если нужны гранты для организаций)',
  },
];

export function getSource(id: string): DiscoverySource | undefined {
  return DISCOVERY_SOURCES.find((s) => s.id === id);
}

/** Приводит запись из БД/файла к DiscoverySource (без потери полей). */
export function withBuiltinFlag(source: DiscoverySource, builtin = DISCOVERY_SOURCES.some((s) => s.id === source.id)): DiscoverySource {
  return { ...source, builtin };
}

export const OPPORTUNITY_TYPES = ['olympiad', 'hackathon', 'scholarship', 'program', 'course', 'contest', 'other'] as const;
export type OpportunityType = (typeof OPPORTUNITY_TYPES)[number];
