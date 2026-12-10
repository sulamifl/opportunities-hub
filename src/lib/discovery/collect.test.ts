import { describe, expect, it } from 'vitest';
import { takeFairShare, type RawItem } from './collect';

const item = (sourceId: string, index: number): RawItem => ({
  sourceId,
  sourceName: sourceId,
  sourceLanguage: 'ru',
  title: `${sourceId} ${index}`,
  url: `https://example.org/${sourceId}/${index}`,
  summary: '',
});

describe('takeFairShare', () => {
  it('короткий список возвращает целиком и в том же порядке', () => {
    const items = [item('a', 1), item('b', 1)];
    expect(takeFairShare(items, 10)).toEqual(items);
  });

  it('при limit 0 не берёт ничего', () => {
    expect(takeFairShare([item('a', 1)], 0)).toEqual([]);
  });

  it('не срезает конец списка: последний источник получает свою долю', () => {
    // Источники идут подряд, как их отдаёт collectFromSources (Promise.all).
    const items = [
      item('mlh', 1),
      item('mlh', 2),
      item('mlh', 3),
      item('mlh', 4),
      item('daryn-ru', 1),
      item('daryn-ru', 2),
      item('daryn-olympiads', 1),
      item('daryn-conferences', 1),
    ];

    const taken = takeFairShare(items, 4);
    const sources = new Set(taken.map((entry) => entry.sourceId));
    // slice(0, 4) дал бы только mlh — источники в конце не доходили до модели
    expect(sources).toEqual(new Set(['mlh', 'daryn-ru', 'daryn-olympiads', 'daryn-conferences']));
  });

  it('уважает бюджет и порядок внутри источника (свежее выше)', () => {
    const items = [item('mlh', 1), item('mlh', 2), item('mlh', 3), item('kz', 1), item('kz', 2)];

    const taken = takeFairShare(items, 3);
    expect(taken.map((entry) => entry.title)).toEqual(['mlh 1', 'kz 1', 'mlh 2']);
  });

  it('добирает остаток, когда у одного источника очередь кончилась', () => {
    const items = [item('big', 1), item('big', 2), item('big', 3), item('small', 1)];

    expect(takeFairShare(items, 4)).toHaveLength(4);
    expect(takeFairShare(items, 10)).toHaveLength(4);
  });
});
