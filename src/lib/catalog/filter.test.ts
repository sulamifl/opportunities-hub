import { describe, expect, it } from 'vitest';
import type { Opportunity } from '@/types';
import {
  daysUntilDeadline,
  filterOpportunities,
  isExpiredDeadline,
  localizeOpportunity,
  matchesQuery,
  parseCatalogSearchParams,
  recommendOpportunities,
} from './filter';

const NOW = new Date('2026-12-21T10:00:00Z');

const opp = (overrides: Partial<Opportunity> & { id: string }): Opportunity => ({
  title: 'Opportunity',
  description: 'Описание возможности для школьников и студентов.',
  category: 'STEM',
  format: 'online',
  deadline: '2027-01-15',
  requirements: [],
  benefits: [],
  is_featured: false,
  created_at: '2026-12-01T00:00:00Z',
  ...overrides,
});

const LIST: Opportunity[] = [
  opp({
    id: 'olymp',
    title: 'Республиканская олимпиада по информатике',
    title_en: 'National Informatics Olympiad',
    description: 'Олимпиада для школьников 8–11 классов по программированию.',
    opportunity_type: 'olympiad',
    category: 'Programming',
    format: 'offline',
    country: 'Казахстан',
    grade_min: 8,
    grade_max: 11,
    age_min: 14,
    age_max: 18,
    cost_type: 'free',
    language: 'ru',
    deadline: '2026-12-28',
    tags: ['алгоритмы', 'python'],
  }),
  opp({
    id: 'scholarship',
    title: 'Global Merit Scholarship for Students',
    title_ru: 'Международная стипендия для студентов',
    description: 'A fully funded scholarship for university students worldwide.',
    opportunity_type: 'scholarship',
    category: 'University Prep',
    format: 'hybrid',
    country: 'Germany',
    international: true,
    grade_min: 12,
    age_min: 17,
    age_max: 25,
    cost_type: 'free',
    language: 'en',
    deadline: '2027-02-10',
    tags: ['scholarship', 'research'],
  }),
  opp({
    id: 'hack',
    title: 'AI Hackathon 2027',
    description: 'Online hackathon to build machine learning projects with mentors.',
    opportunity_type: 'hackathon',
    category: 'Programming',
    format: 'online',
    international: true,
    cost_type: 'free',
    language: 'en',
    deadline: '2027-01-05',
    tags: ['ai', 'hackathon'],
  }),
  opp({
    id: 'expired',
    title: 'Expired Summer School',
    opportunity_type: 'program',
    deadline: '2026-12-01',
    language: 'en',
  }),
  opp({
    id: 'nodate',
    title: 'Открытый курс по физике',
    opportunity_type: 'course',
    category: 'Science',
    format: 'online',
    cost_type: 'free',
    language: 'ru',
    deadline: null,
  }),
];

describe('deadline helpers', () => {
  it('считает дни до дедлайна по UTC-дню', () => {
    expect(daysUntilDeadline('2026-12-21', NOW)).toBe(0);
    expect(daysUntilDeadline('2026-12-28', NOW)).toBe(7);
    expect(daysUntilDeadline(null, NOW)).toBeNull();
  });

  it('определяет прошедший дедлайн, но не трогает отсутствующий', () => {
    expect(isExpiredDeadline('2026-12-20', NOW)).toBe(true);
    expect(isExpiredDeadline('2026-12-21', NOW)).toBe(false);
    expect(isExpiredDeadline(null, NOW)).toBe(false);
  });
});

describe('matchesQuery', () => {
  it('находит русскоязычную карточку по русскому запросу', () => {
    expect(matchesQuery(LIST[0], 'олимпиада информатика')).toBe(true);
    expect(matchesQuery(LIST[0], 'программированию')).toBe(true);
    expect(matchesQuery(LIST[0], 'биология')).toBe(false);
  });

  it('находит англоязычную карточку по английскому запросу', () => {
    expect(matchesQuery(LIST[2], 'hackathon ai')).toBe(true);
    expect(matchesQuery(LIST[2], 'machine learning')).toBe(true);
    expect(matchesQuery(LIST[2], 'chemistry')).toBe(false);
  });

  it('ищет по русским и английским синонимам (олимпиада ↔ olympiad)', () => {
    expect(matchesQuery(LIST[0], 'olympiad')).toBe(true);
    expect(matchesQuery(LIST[1], 'стипендия')).toBe(true);
  });

  it('пустой запрос не фильтрует', () => {
    expect(matchesQuery(LIST[0], '')).toBe(true);
    expect(matchesQuery(LIST[0], undefined)).toBe(true);
  });
});

describe('filterOpportunities', () => {
  it('по умолчанию скрывает просроченные и сортирует по ближайшему дедлайну', () => {
    const result = filterOpportunities(LIST, {}, NOW);
    expect(result.map((o) => o.id)).toEqual(['olymp', 'hack', 'scholarship', 'nodate']);
    expect(result.some((o) => o.id === 'expired')).toBe(false);
  });

  it('фильтр deadline=expired показывает только просроченные', () => {
    const result = filterOpportunities(LIST, { deadline: 'expired' }, NOW);
    expect(result.map((o) => o.id)).toEqual(['expired']);
  });

  it('фильтр deadline=week оставляет дедлайны в пределах 7 дней, month — в пределах 30', () => {
    expect(filterOpportunities(LIST, { deadline: 'week' }, NOW).map((o) => o.id)).toEqual(['olymp']);
    expect(filterOpportunities(LIST, { deadline: 'month' }, NOW).map((o) => o.id)).toEqual(['olymp', 'hack']);
  });

  it('фильтрует по типу, категории, формату и стоимости', () => {
    expect(filterOpportunities(LIST, { type: 'hackathon' }, NOW).map((o) => o.id)).toEqual(['hack']);
    expect(filterOpportunities(LIST, { category: 'Programming' }, NOW).map((o) => o.id)).toEqual(['olymp', 'hack']);
    expect(filterOpportunities(LIST, { format: 'hybrid' }, NOW).map((o) => o.id)).toEqual(['scholarship']);
    expect(filterOpportunities(LIST, { cost: 'free_or_partial' }, NOW).map((o) => o.id)).toEqual([
      'olymp',
      'hack',
      'scholarship',
      'nodate',
    ]);
  });

  it('фильтрует по возрасту, классу, стране и международности', () => {
    expect(filterOpportunities(LIST, { age: 15 }, NOW).map((o) => o.id)).toEqual(['olymp', 'hack', 'nodate']);
    expect(filterOpportunities(LIST, { age: 20 }, NOW).map((o) => o.id)).toEqual(['hack', 'scholarship', 'nodate']);
    expect(filterOpportunities(LIST, { grade: 9 }, NOW).map((o) => o.id)).toEqual(['olymp', 'hack', 'nodate']);
    expect(filterOpportunities(LIST, { grade: 12 }, NOW).map((o) => o.id)).toEqual(['hack', 'scholarship', 'nodate']);
    expect(filterOpportunities(LIST, { country: 'Казахстан' }, NOW).map((o) => o.id)).toEqual(['olymp']);
    expect(filterOpportunities(LIST, { international: true }, NOW).map((o) => o.id)).toEqual(['hack', 'scholarship']);
  });

  it('фильтрует по языку с учётом переводов', () => {
    expect(filterOpportunities(LIST, { language: 'ru' }, NOW).map((o) => o.id)).toEqual([
      'olymp',
      'scholarship',
      'nodate',
    ]);
    expect(filterOpportunities(LIST, { language: 'en' }, NOW).map((o) => o.id)).toEqual([
      'olymp',
      'hack',
      'scholarship',
    ]);
  });

  it('сортирует по релевантности и уважает limit', () => {
    const result = filterOpportunities(LIST, { query: 'hackathon', sort: 'relevance', limit: 1 }, NOW);
    expect(result.map((o) => o.id)).toEqual(['hack']);
  });
});

describe('parseCatalogSearchParams', () => {
  it('разбирает query-параметры каталога и игнорирует all', () => {
    const params = new URLSearchParams(
      'q=олимпиада&category=all&type=hackathon&age=16&grade=10&international=1&deadline=month&limit=12'
    );
    const filters = parseCatalogSearchParams(params);
    expect(filters).toMatchObject({
      query: 'олимпиада',
      type: 'hackathon',
      age: 16,
      grade: 10,
      international: true,
      deadline: 'month',
      limit: 12,
    });
    expect(filters.category).toBeUndefined();
  });
});

describe('localizeOpportunity', () => {
  it('подставляет переводы для ru/en/kz и оставляет оригинал при отсутствии', () => {
    const en = localizeOpportunity(LIST[0], 'en');
    expect(en.title).toBe('National Informatics Olympiad');
    const ru = localizeOpportunity(LIST[1], 'ru');
    expect(ru.title).toBe('Международная стипендия для студентов');
    const kz = localizeOpportunity(LIST[1], 'kz');
    expect(kz.title).toBe(LIST[1].title);
  });
});

describe('recommendOpportunities', () => {
  it('поднимает карточки, совпадающие по интересам, возрасту, стране и языку', () => {
    const recs = recommendOpportunities(
      {
        age: 16,
        grade: 10,
        country_of_residence: 'Казахстан',
        interests: ['python'],
        languages: ['ru'],
      },
      LIST,
      { limit: 4, now: NOW }
    );
    expect(recs[0].opportunity.id).toBe('olymp');
    expect(recs[0].reasons).toContain('interest:python');
    expect(recs[0].reasons).toContain('country');
    expect(recs.map((r) => r.opportunity.id)).not.toContain('expired');
  });

  it('не рекомендует карточку с неподходящим возрастом или гражданством', () => {
    const restricted = opp({
      id: 'kids',
      title: 'Kids Math Circle',
      age_min: 10,
      age_max: 12,
      description: 'Math club for children 10–12 years old.',
    });
    const citizensOnly = opp({
      id: 'citizens',
      title: 'Scholarship for Kazakhstan citizens only',
      citizenship: ['Kazakhstan'],
      description: 'Only citizens of Kazakhstan may apply.',
    });
    const recs = recommendOpportunities(
      { age: 18, citizenship: 'Russia', languages: ['ru'] },
      [...LIST, restricted, citizensOnly],
      { limit: 10, now: NOW }
    );
    expect(recs.map((r) => r.opportunity.id)).not.toContain('kids');
    expect(recs.map((r) => r.opportunity.id)).not.toContain('citizens');
  });

  it('без профиля возвращает лучшие по скорингу карточки (международные и с близким сроком выше)', () => {
    const recs = recommendOpportunities(null, LIST, { limit: 2, now: NOW });
    expect(recs.map((r) => r.opportunity.id)).toEqual(['hack', 'olymp']);
  });
});
