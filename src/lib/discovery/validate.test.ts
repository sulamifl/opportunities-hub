import { describe, expect, it } from 'vitest';
import type { ExtractedOpportunity } from './extract';
import { hasBlockingIssues, validateExtracted } from './validate';

const NOW = new Date('2026-12-21T00:00:00Z');

const base = (overrides: Partial<ExtractedOpportunity> = {}): ExtractedOpportunity => ({
  isOpportunity: true,
  title: 'AI Hackathon for School Students',
  description:
    'Online hackathon where school and university students build machine learning projects with mentors and present them to a jury.',
  category: 'Programming',
  opportunityType: 'hackathon',
  format: 'online',
  gradeMin: 8,
  gradeMax: 12,
  ageMin: 14,
  ageMax: 22,
  deadline: '2027-01-20',
  requirements: ['Team of 2–4 students', 'Basic Python'],
  benefits: ['Mentorship', 'Prizes'],
  documents: [],
  organizer: 'Example Org',
  country: 'worldwide',
  costType: 'free',
  citizenship: [],
  international: true,
  tags: ['ai', 'hackathon'],
  language: 'en',
  confidence: 0.9,
  ...overrides,
});

describe('validateExtracted', () => {
  it('пропускает корректную запись и нормализует worldwide → null', () => {
    const result = validateExtracted(base(), { url: 'https://example.org/hack', now: NOW });
    expect(result.valid).toBe(true);
    expect(hasBlockingIssues(result)).toBe(false);
    expect(result.value.country).toBeNull();
    expect(result.value.deadline).toBe('2027-01-20');
    expect(result.issues).toEqual([]);
  });

  it('отклоняет запись без названия, описания или с неверной ссылкой', () => {
    expect(validateExtracted(base({ title: 'AI' }), { now: NOW }).issues).toContain('title_missing');
    expect(validateExtracted(base({ description: '   ' }), { now: NOW }).issues).toContain('description_missing');
    const badUrl = validateExtracted(base(), { url: 'javascript:alert(1)', now: NOW });
    expect(badUrl.valid).toBe(false);
    expect(badUrl.issues).toContain('invalid_url');
  });

  it('понижает уверенность и помечает дедлайн в прошлом', () => {
    const result = validateExtracted(base({ deadline: '2026-12-01', confidence: 0.95 }), { now: NOW });
    expect(result.issues).toContain('deadline_in_past');
    expect(result.value.confidence).toBeLessThanOrEqual(0.2);
  });

  it('исправляет перевёрнутый диапазон классов и возрастов, не выдумывая значения', () => {
    const result = validateExtracted(base({ gradeMin: 11, gradeMax: 8, ageMin: 20, ageMax: 16 }), { now: NOW });
    expect(result.issues).toContain('grade_range_fixed');
    expect(result.issues).toContain('age_range_fixed');
    expect(result.value.gradeMax).toBe(11);
    expect(result.value.ageMax).toBe(20);
  });

  it('считает grade 12 студенческим и отбрасывает некорректные значения', () => {
    const result = validateExtracted(base({ gradeMin: null, gradeMax: 12, ageMin: 0, ageMax: 200 }), { now: NOW });
    expect(result.value.gradeMin).toBe(12);
    expect(result.value.ageMin).toBeNull();
    expect(result.value.ageMax).toBeNull();
  });

  it('очищает списки от пустых и дублирующихся значений', () => {
    const result = validateExtracted(
      base({ requirements: [' Python ', 'python', '', 'Team'], tags: ['ai', 'AI', 'ml'] }),
      { now: NOW }
    );
    expect(result.value.requirements).toEqual(['Python', 'Team']);
    expect(result.value.tags).toEqual(['ai', 'ml']);
  });

  it('снижает уверенность без дедлайна или с коротким описанием', () => {
    const noDeadline = validateExtracted(base({ deadline: null, confidence: 0.95 }), { now: NOW });
    expect(noDeadline.value.confidence).toBeLessThanOrEqual(0.75);
    const short = validateExtracted(base({ description: 'Short text about a hackathon for students.' }), { now: NOW });
    expect(short.value.confidence).toBeLessThanOrEqual(0.65);
  });

  it('нормализует категорию и тип, если модель вернула синоним', () => {
    const result = validateExtracted(
      base({ category: 'IT' as ExtractedOpportunity['category'], opportunityType: 'олимпиада' as ExtractedOpportunity['opportunityType'] }),
      { now: NOW }
    );
    expect(result.issues).toContain('category_normalized');
    expect(result.issues).toContain('type_normalized');
    expect(result.value.opportunityType).toBe('olympiad');
  });
});
