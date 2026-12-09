export type SourceKind = 'rss' | 'html' | 'wp';
export type SourceLanguage = 'en' | 'ru' | 'kz';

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
}

export const DISCOVERY_SOURCES: DiscoverySource[] = [
  {
    id: 'opportunities-corners',
    name: 'Opportunities Corners',
    url: 'https://opportunitiescorners.com/feed/',
    kind: 'rss',
    language: 'en',
    maxItems: 12,
    enabled: true,
    note: 'Стипендии, стажировки, конференции, обмены — глобально',
  },
  {
    id: 'opportunities-for-africans',
    name: 'Opportunities for Africans',
    url: 'https://www.opportunitiesforafricans.com/feed/',
    kind: 'rss',
    language: 'en',
    maxItems: 12,
    enabled: true,
    note: 'Гранты, конкурсы, летние школы — много открытых worldwide программ',
  },
  {
    id: 'mlh-events',
    name: 'Major League Hacking — Events',
    url: 'https://mlh.io/events',
    kind: 'html',
    language: 'en',
    // Было 20: одна эта лента давала 15 из 18 записей каталога, остальным источникам не оставалось места в бюджете прогона
    maxItems: 12,
    minLinkText: 18,
    enabled: true,
    note: 'Хакатоны для школьников и студентов (США/Канада)',
  },
  {
    id: 'yessenov-foundation',
    name: 'Yessenov Foundation',
    url: 'https://yessenovfoundation.org/wp-json/wp/v2/posts?per_page=10&_fields=title,link,date,excerpt,content',
    kind: 'wp',
    language: 'ru',
    maxItems: 10,
    enabled: true,
    note: 'Казахстанские стипендии, стажировки, гранты (WP REST, ~4 КБ вместо 190 КБ RSS)',
  },
  {
    id: 'daryn-kz-ru',
    name: 'Дарын — Новости школьникам (RU)',
    url: 'https://daryn.kz/wp-json/wp/v2/posts?categories=5&per_page=20&_fields=title,link,date,excerpt,content',
    kind: 'wp',
    language: 'ru',
    maxItems: 20,
    enabled: true,
    note: 'РНПЦ «Дарын» Минпросвещения РК: олимпиады и конкурсы для школьников (WP REST, ~10 КБ вместо 30 МБ RSS)',
  },
  {
    id: 'daryn-kz-kz',
    name: 'Дарын — Оқушыларға арналған жаңалықтар (KZ)',
    url: 'https://daryn.kz/wp-json/wp/v2/posts?categories=184&per_page=20&_fields=title,link,date,excerpt,content',
    kind: 'wp',
    language: 'kz',
    maxItems: 20,
    enabled: true,
    note: 'Казахоязычная лента «Дарын» для школьников',
  },
  {
    id: 'daryn-kz-olympiads',
    name: 'Дарын — поиск «олимпиад»',
    url: 'https://daryn.kz/wp-json/wp/v2/posts?search=%D0%BE%D0%BB%D0%B8%D0%BC%D0%BF%D0%B8%D0%B0%D0%B4&per_page=20&_fields=title,link,date,excerpt,content',
    kind: 'wp',
    language: 'ru',
    // Замер: из 20 постов поиска модель приняла 2 — «Дарын» в основном публикует семинары
    // для учителей, поэтому лента быстро упирается в отказы. Бюджет держим маленьким.
    maxItems: 8,
    enabled: true,
    note: 'Ленты по категориям не покрывают информационные письма об олимпиадах — их находит поиск по WP REST',
  },
  {
    id: 'daryn-kz-contests',
    name: 'Дарын — поиск «конкурс»',
    url: 'https://daryn.kz/wp-json/wp/v2/posts?search=%D0%BA%D0%BE%D0%BD%D0%BA%D1%83%D1%80%D1%81&per_page=12&_fields=title,link,date,excerpt,content',
    kind: 'wp',
    language: 'ru',
    maxItems: 8,
    enabled: true,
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
    note: 'Научные конференции школьников (категория 9 живая, в отличие от «Правил и Положений» с 2021 года)',
  },
];

export function getSource(id: string): DiscoverySource | undefined {
  return DISCOVERY_SOURCES.find((s) => s.id === id);
}
