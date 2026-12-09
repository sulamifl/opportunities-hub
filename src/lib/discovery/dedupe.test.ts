import { describe, expect, it, vi } from 'vitest';

/**
 * Эмбеддинги подменяем: тесты не должны ходить в Qwen. Вектор кодирует «тема — Әбіш»,
 * поэтому пары с общим редким словом близки, а хакатоны — нет.
 */
vi.mock('@/lib/rag/embed', () => ({
  embedTexts: async (texts: string[]) => texts.map((text) => (/әбіш/i.test(text) ? [1, 0] : [0, 1])),
  cosineSimilarity: (a: number[], b: number[]) => a[0] * b[0] + a[1] * b[1],
}));

const { findDuplicateGroups, linkKey } = await import('./dedupe');

describe('linkKey', () => {
  it('приравнивает ru/kz копии одного поста Дарына', () => {
    expect(linkKey('https://daryn.kz/blog/2026/05/23/ro7-8-korytyndi-2/')).toBe(
      linkKey('https://daryn.kz/ru/blog/2026/05/23/ro7-8-korytyndi-ru/')
    );
  });

  it('снимает языковой суффикс и номер копии', () => {
    expect(linkKey('https://daryn.kz/ru/blog/2026/06/13/m-makataev-2026-ru/')).toBe(
      'daryn.kz/2026-06-13/m-makataev-2026'
    );
  });

  it('не склеивает разные даты и разные слаги', () => {
    expect(linkKey('https://daryn.kz/blog/2026/05/23/abish-okulary/')).not.toBe(
      linkKey('https://daryn.kz/blog/2026/05/24/abish-okulary/')
    );
    expect(linkKey('https://mlh.com/events/hackbu')).not.toBe(
      linkKey('https://mlh.com/events/shehacks')
    );
  });

  it('возвращает null, когда ссылки нет, она без слага или слаг слишком короткий', () => {
    expect(linkKey(null)).toBeNull();
    expect(linkKey('')).toBeNull();
    expect(linkKey('https://mlh.com/')).toBeNull();
    // слаг из одной буквы — это не адрес поста, а обрывок ссылки
    expect(linkKey('https://daryn.kz/blog/2026/05/23/a/')).toBeNull();
  });
});

describe('findDuplicateGroups', () => {
  it('склеивает ru/kz пары по ссылке, оставляя более полную запись', async () => {
    const groups = await findDuplicateGroups([
      {
        id: 'kz',
        title: '«Әбіш оқулары» республикалық ғылыми-шығармашылық конкурсы',
        link: 'https://daryn.kz/blog/2026/05/20/abish-okulary/',
        deadline: '2026-12-01',
        description: 'д'.repeat(200),
      },
      { id: 'ru', title: 'Әбіш оқулары', link: 'https://daryn.kz/ru/blog/2026/05/20/abish-okulary-ru/' },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].keep).toBe('kz');
    expect(groups[0].drop).toEqual(['ru']);
    expect(groups[0].by).toBe('link');
    expect(groups[0].similarity).toBe(1);
  });

  it('не склеивает разные хакатоны с общим словом hacks', async () => {
    const groups = await findDuplicateGroups([
      { id: 'q', title: 'QHacks', link: 'https://qhacks.io/' },
      { id: 'qwer', title: 'QWER Hacks', link: 'https://qwer.tech/' },
      { id: 'data', title: 'DataHacks', link: 'https://datahacks.io/' },
    ]);
    expect(groups).toEqual([]);
  });

  it('ловит перепечатку на другом сайте по редкому слову и смыслу', async () => {
    const groups = await findDuplicateGroups([
      { id: 'a', title: 'Әбіш оқулары', link: 'https://daryn.kz/blog/2026/05/20/abish-okulary/' },
      { id: 'b', title: 'Республикалық «Әбіш оқулары» конкурсы', link: 'https://example.org/news/abish' },
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0].by).toBe('semantics');
    expect(groups[0].drop).toHaveLength(1);
  });

  it('одна запись — не группа', async () => {
    expect(await findDuplicateGroups([{ id: 'a', title: 'QHacks' }])).toEqual([]);
  });
});
