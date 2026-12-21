import { describe, expect, it } from 'vitest';
import type { DiscoverySource } from './sources';
import {
  parseDevpost,
  parseDevpostDeadline,
  parseFeed,
  parseGenericApi,
  parseHtmlLinks,
  parseTelegram,
  parseWpPosts,
  telegramFeedUrl,
} from './collect';

const source = (overrides: Partial<DiscoverySource> = {}): DiscoverySource => ({
  id: 'test-src',
  name: 'Test Source',
  url: 'https://example.org/feed/',
  kind: 'rss',
  language: 'en',
  maxItems: 10,
  enabled: true,
  ...overrides,
});

describe('parseFeed', () => {
  it('разбирает RSS item с CDATA, сущностями и датой', () => {
    const xml = `<?xml version="1.0"?><rss><channel>
      <item>
        <title><![CDATA[Global Science &amp; Tech Olympiad]]></title>
        <link>https://example.org/olympiad</link>
        <description><![CDATA[<p>Win prizes &amp; travel.</p>]]></description>
        <pubDate>Mon, 01 Dec 2026 10:00:00 GMT</pubDate>
      </item>
      <item>
        <title>No link here</title>
        <description>Skipped</description>
      </item>
    </channel></rss>`;
    const items = parseFeed(xml, source());
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      sourceId: 'test-src',
      title: 'Global Science & Tech Olympiad',
      url: 'https://example.org/olympiad',
      summary: 'Win prizes & travel.',
      publishedAt: '2026-12-01T10:00:00.000Z',
    });
  });

  it('разбирает Atom entry и соблюдает maxItems', () => {
    const entries = Array.from({ length: 5 }, (_, i) => `
      <entry>
        <title>Opportunity number ${i + 1} for students</title>
        <link rel="alternate" href="https://example.org/item-${i + 1}" />
        <summary>Details for opportunity ${i + 1}</summary>
        <updated>2026-12-0${i + 1}T00:00:00Z</updated>
      </entry>`).join('');
    const items = parseFeed(`<feed xmlns="http://www.w3.org/2005/Atom">${entries}</feed>`, source({ maxItems: 3 }));
    expect(items).toHaveLength(3);
    expect(items[0].url).toBe('https://example.org/item-1');
    expect(items[0].summary).toBe('Details for opportunity 1');
  });
});

describe('parseHtmlLinks', () => {
  it('берёт только длинные осмысленные ссылки и пропускает категории/теги', () => {
    const html = `
      <a href="/olympiad/2027-informatics">Республиканская олимпиада по информатике 2027</a>
      <a href="/category/programming">Programming opportunities for everyone</a>
      <a href="/short">Short</a>
      <a href="/olympiad/2027-informatics">Республиканская олимпиада по информатике 2027</a>
      <a href="javascript:void(0)">Some sufficiently long javascript link</a>
    `;
    const items = parseHtmlLinks(html, source({ url: 'https://example.org/', minLinkText: 15 }));
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://example.org/olympiad/2027-informatics');
  });
});

describe('parseWpPosts', () => {
  it('разбирает WordPress REST ответ и декодирует HTML', () => {
    const json = JSON.stringify([
      {
        title: { rendered: '&#8220;Абай оқулары&#8221; конкурс' },
        link: 'https://daryn.kz/blog/abay/',
        date: '2026-05-20T10:00:00',
        excerpt: { rendered: '<p>Конкурс для школьников &ndash; приём заявок.</p>' },
      },
      { title: { rendered: 'No link' } },
    ]);
    const items = parseWpPosts(json, source({ language: 'ru', url: 'https://daryn.kz/' }));
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://daryn.kz/blog/abay/');
    expect(items[0].summary).toContain('Конкурс для школьников – приём заявок.');
  });
});

describe('parseDevpostDeadline', () => {
  it('берёт дату окончания из диапазона одного года', () => {
    expect(parseDevpostDeadline('Oct 27 - Dec 22, 2026')).toBe('2026-12-22');
  });

  it('берёт дату окончания из диапазона с двумя годами', () => {
    expect(parseDevpostDeadline('Oct 27, 2026 - Jan 5, 2027')).toBe('2027-01-05');
  });

  it('разбирает одиночную дату и возвращает null для мусора', () => {
    expect(parseDevpostDeadline('Dec 22, 2026')).toBe('2026-12-22');
    expect(parseDevpostDeadline('soon')).toBeNull();
    expect(parseDevpostDeadline('')).toBeNull();
  });
});

describe('parseDevpost', () => {
  it('извлекает хакатоны, дедлайн и призы, отбрасывая записи без ссылки', () => {
    const json = JSON.stringify({
      hackathons: [
        {
          title: 'AI <b>Hackathon</b>',
          url: 'https://ai-hack.devpost.com/',
          submission_period_dates: 'Nov 1 - Dec 15, 2026',
          displayed_location: { location: 'Online' },
          themes: [{ name: 'Machine Learning' }, { name: 'AI' }],
          organization_name: 'Example Labs',
          prize_amount: '$10,000',
        },
        { title: 'Broken', url: 'not-a-url' },
      ],
    });
    const items = parseDevpost(json, source({ kind: 'api', id: 'devpost-hackathons' }));
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe('AI Hackathon');
    expect(items[0].summary).toContain('Themes: Machine Learning, AI');
    expect(items[0].summary).toContain('Submission deadline: 2026-12-15');
    expect(items[0].summary).toContain('Prize: $10,000');
  });
});

describe('parseGenericApi', () => {
  const apiSource = source({
    id: 'custom-api',
    kind: 'api',
    url: 'https://api.example.org/v1/opportunities',
    apiConfig: {
      adapter: 'generic',
      listPath: 'data.items',
      titlePath: 'attributes.name',
      urlPath: 'attributes.permalink',
      summaryPath: 'attributes.about',
      datePath: 'attributes.closes',
    },
  });

  it('использует пути из apiConfig и превращает относительные ссылки в абсолютные', () => {
    const json = JSON.stringify({
      data: {
        items: [
          {
            attributes: {
              name: 'Summer Research School',
              permalink: '/opportunities/summer-research',
              about: 'Research programme for high school students.',
              closes: '2027-03-01',
            },
          },
        ],
      },
    });
    const items = parseGenericApi(json, apiSource);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      title: 'Summer Research School',
      url: 'https://api.example.org/opportunities/summer-research',
      summary: 'Research programme for high school students.',
      publishedAt: '2027-03-01T00:00:00.000Z',
    });
  });

  it('автоопределяет первый массив, если listPath не задан, и переживает битый JSON', () => {
    const json = JSON.stringify({ meta: { total: 1 }, results: [{ title: 'Debate Cup', link: 'https://example.org/debate' }] });
    const items = parseGenericApi(json, source({ kind: 'api', apiConfig: { adapter: 'generic' } }));
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://example.org/debate');
    expect(parseGenericApi('{oops', apiSource)).toEqual([]);
  });
});

describe('telegramFeedUrl / parseTelegram', () => {
  it('преобразует ссылку на канал в публичную веб-версию t.me/s/<channel>', () => {
    expect(telegramFeedUrl('https://t.me/olympiads_kz')).toBe('https://t.me/s/olympiads_kz');
    expect(telegramFeedUrl('https://t.me/s/olympiads_kz')).toBe('https://t.me/s/olympiads_kz');
    expect(telegramFeedUrl('https://telegram.me/science_kz/')).toBe('https://t.me/s/science_kz');
  });

  it('разбирает публичные посты и отбрасывает слишком короткие', () => {
    const html = `
      <div class="tgme_widget_message_wrap">
        <div class="tgme_widget_message" data-post="science_kz/123">
          <div class="tgme_widget_message_text js-message_text">Олимпиада по физике для школьников 9–11 классов. Регистрация до 15 января.</div>
          <time datetime="2026-12-10T09:00:00+00:00"></time>
        </div>
      </div>
      <div class="tgme_widget_message_wrap">
        <div class="tgme_widget_message" data-post="science_kz/124">
          <div class="tgme_widget_message_text">short</div>
        </div>
      </div>`;
    const items = parseTelegram(html, source({ id: 'tg', name: '@science_kz', kind: 'telegram', url: 'https://t.me/science_kz', language: 'ru' }));
    expect(items).toHaveLength(1);
    expect(items[0].url).toBe('https://t.me/science_kz/123');
    expect(items[0].summary).toContain('Олимпиада по физике');
    expect(items[0].publishedAt).toBe('2026-12-10T09:00:00.000Z');
  });
});
