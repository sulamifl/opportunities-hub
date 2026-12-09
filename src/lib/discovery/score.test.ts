import { describe, expect, it } from 'vitest';
import { calibrateConfidence, isExpired, scoreTier } from './score';

/** Фиксированная «сегодня»: без неё тесты на дни до дедлайна плавают. */
const NOW = new Date('2026-12-09T00:00:00Z');

const schoolOlympiad = {
  url: 'https://daryn.kz/ru/blog/2026/12/01/informatics-ru/',
  title: 'Республиканская олимпиада по информатике для школьников 8–11 классов',
  description:
    'Олимпиада для школьников 8–11 классов: два тура, задачи по алгоритмам и программированию. ' +
    'Победители получают дипломы и льготы при поступлении в вузы Казахстана. ' +
    'Отбор проходит через школьный и районный этапы, участие бесплатное.',
  deadline: '2027-02-01',
  gradeMin: 8,
  gradeMax: 11,
  requirements: ['Знание основ алгоритмов'],
  benefits: ['Диплом', 'Льготы при поступлении'],
  language: 'ru',
  sourceName: 'Дарын',
  llmConfidence: 0.9,
};

const phdScholarship = {
  url: 'https://example.com/phd-fellowship',
  title: 'PhD Fellowship for early career researchers',
  description:
    'Fellowship for PhD students and postdoctoral researchers with publications and professionals experience.',
  deadline: '2026-10-01',
  gradeMin: 12,
  gradeMax: null,
  requirements: [],
  benefits: [],
  language: 'en',
  sourceName: 'Aggregator',
  llmConfidence: 0.9,
};

describe('isExpired', () => {
  it('считает прошедший срок прошедшим', () => {
    expect(isExpired('2026-12-08', NOW)).toBe(true);
  });

  it('не считает сегодняшний срок прошедшим', () => {
    expect(isExpired('2026-12-09', NOW)).toBe(false);
  });

  it('не считает будущий срок прошедшим', () => {
    expect(isExpired('2027-01-30', NOW)).toBe(false);
  });

  it('без срока или с мусором — не просрочено', () => {
    expect(isExpired(null, NOW)).toBe(false);
    expect(isExpired('', NOW)).toBe(false);
    expect(isExpired('скоро', NOW)).toBe(false);
  });
});

describe('calibrateConfidence', () => {
  it('школьную олимпиаду со сроком поднимает выше 0.9', () => {
    const { score, signals } = calibrateConfidence(schoolOlympiad, NOW);
    expect(score).toBeGreaterThan(0.9);
    expect(signals.map((signal) => signal.label)).toContain('попадает в 8–11 классы');
  });

  it('вузовскую стипендию с прошедшим сроком опускает ниже порога 0.6', () => {
    const { score, signals } = calibrateConfidence(phdScholarship, NOW);
    const labels = signals.map((signal) => signal.label);
    expect(score).toBeLessThan(0.6);
    expect(labels).toContain('только вуз / аспирантура');
    expect(labels.some((label) => label.startsWith('дедлайн в прошлом'))).toBe(true);
  });

  it('школьная запись всегда выше вузовской при равной оценке модели', () => {
    const school = calibrateConfidence(schoolOlympiad, NOW).score;
    const phd = calibrateConfidence(phdScholarship, NOW).score;
    expect(school - phd).toBeGreaterThan(0.3);
  });

  it('заголовок-подборка штрафуется', () => {
    const listicle = calibrateConfidence(
      { ...schoolOlympiad, title: 'Топ-10 олимпиад для школьников' },
      NOW
    );
    const penalty = listicle.signals.find((signal) => signal.label === 'заголовок-подборка или статья');
    expect(penalty?.delta).toBe(-0.15);

    // У сильной записи сумма упирается в потолок 1.0, и штраф там не виден —
    // поэтому проверяем ещё и на скромной записи, где потолка нет.
    const lean = {
      url: null,
      title: 'Олимпиада по информатике',
      description: 'Коротко.',
      deadline: null,
      gradeMin: null,
      gradeMax: null,
      requirements: [],
      benefits: [],
      language: 'en',
      llmConfidence: 0.6,
    };
    const plain = calibrateConfidence(lean, NOW).score;
    const withListicle = calibrateConfidence({ ...lean, title: 'Топ-10 олимпиад для школьников' }, NOW);
    expect(withListicle.score).toBeLessThan(plain);
  });

  it('видит школьную аудиторию в русском заголовке', () => {
    const { signals } = calibrateConfidence(
      { ...schoolOlympiad, title: 'Олимпиада для школьников', description: 'Классы 8–11.' },
      NOW
    );
    expect(signals.map((signal) => signal.label)).toContain('явно про школьников');
  });

  it('результат всегда в диапазоне 0..1 и округлён до сотых', () => {
    const { score } = calibrateConfidence(
      { ...schoolOlympiad, llmConfidence: 5, benefits: ['a'], requirements: ['b'] },
      NOW
    );
    expect(score).toBeLessThanOrEqual(1);
    expect(score).toBeGreaterThanOrEqual(0);
    expect(Number(score.toFixed(2))).toBe(score);
  });
});

describe('scoreTier', () => {
  it('раскладывает по трём уровням', () => {
    expect(scoreTier(0.9)).toBe('high');
    expect(scoreTier(0.7)).toBe('high');
    expect(scoreTier(0.5)).toBe('medium');
    expect(scoreTier(0.45)).toBe('medium');
    expect(scoreTier(0.44)).toBe('low');
  });
});
