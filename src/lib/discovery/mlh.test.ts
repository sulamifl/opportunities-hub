import { describe, expect, it } from 'vitest';
import { findMlhDate, hostKey, mlhKey, parseMlhSeason, type MlhCalendar } from './mlh';

/**
 * Кусок настоящей разметки `https://www.mlh.com/seasons/2027/events/`:
 * карточка — это <a> с itemType schema.org/Event, внутри meta startDate и utm_content.
 */
const CARD = `<a href="https://www.shehacks.ca/?utm_source=mlh&utm_medium=referral&utm_content=SheHacks%2B+11" target="_blank" rel="noopener noreferrer" itemScope="" itemType="https://schema.org/Event"><meta itemProp="url" content="https://www.shehacks.ca/"/><meta itemProp="startDate" content="2027-01-08T22:00:00Z"/><meta itemProp="endDate" content="2027-01-10T22:00:00Z"/><img alt="SheHacks+ 11 background"/></a>`;

const CARD_WITHOUT_DATE = `<a href="https://example.org/?utm_content=Broken+Event" itemType="https://schema.org/Event"><meta itemProp="url" content="https://example.org"/></a>`;

const CARD_DELTA = `<a href="https://www.deltahacks.com/?utm_content=DeltaHacks" itemType="https://schema.org/Event"><meta itemProp="url" content="https://www.deltahacks.com/"/><meta itemProp="startDate" content="2027-01-09T22:00:00Z"/></a>`;

describe('mlhKey', () => {
  it('не зависит от регистра и пунктуации', () => {
    expect(mlhKey('HackBI X')).toBe(mlhKey('hackbi-x'));
    expect(mlhKey('«Әбіш оқулары»')).toBe(mlhKey('Әбіш оқулары'));
  });

  it('разные события дают разные ключи', () => {
    expect(mlhKey('QHacks')).not.toBe(mlhKey('QWER Hacks'));
  });
});

describe('hostKey', () => {
  it('снимает www и приводит к нижнему регистру', () => {
    expect(hostKey('https://WWW.SheHacks.ca/x?y=1')).toBe('shehacks.ca');
  });

  it('пусто и мусор — null', () => {
    expect(hostKey(null)).toBeNull();
    expect(hostKey('')).toBeNull();
    expect(hostKey('не ссылка')).toBeNull();
  });
});

describe('parseMlhSeason', () => {
  it('достаёт название из utm_content, дату и сайт события', () => {
    const events = parseMlhSeason(CARD);
    expect(events).toHaveLength(1);
    expect(events[0]).toEqual({
      title: 'SheHacks+ 11',
      date: '2027-01-08',
      link: 'https://www.shehacks.ca/',
    });
  });

  it('пропускает карточки без startDate', () => {
    expect(parseMlhSeason(CARD_WITHOUT_DATE)).toEqual([]);
  });

  it('читает несколько карточек подряд', () => {
    const events = parseMlhSeason(CARD + CARD_DELTA);
    expect(events.map((event) => [event.title, event.date])).toEqual([
      ['SheHacks+ 11', '2027-01-08'],
      ['DeltaHacks', '2027-01-09'],
    ]);
  });

  it('обрезает служебный alt-суффикс', () => {
    const withoutUtm = CARD.replace(/\?utm_content=[^"]+/, '');
    expect(parseMlhSeason(withoutUtm)[0].title).toBe('SheHacks+ 11');
  });
});

describe('findMlhDate', () => {
  const calendar: MlhCalendar = {
    byTitle: new Map([
      ['shehacks11', '2027-01-08'],
      ['qwerhacks', '2027-01-15'],
    ]),
    byHost: new Map([
      ['shehacks.ca', '2027-01-08'],
      ['qwer.tech', '2027-01-15'],
    ]),
    events: [],
    errors: [],
  };

  it('находит дату по названию', () => {
    expect(findMlhDate(calendar, { title: 'SheHacks+ 11' })).toBe('2027-01-08');
  });

  it('находит дату по хосту, если название не совпало', () => {
    expect(
      findMlhDate(calendar, { title: 'QWER Hackathon', link: 'https://qwer.tech/?utm_source=mlh' })
    ).toBe('2027-01-15');
  });

  it('не придумывает дату для незнакомого события', () => {
    expect(findMlhDate(calendar, { title: 'HackBU', link: 'https://hackbu.org/' })).toBeNull();
  });
});
