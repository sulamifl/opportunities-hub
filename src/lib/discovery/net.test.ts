import { describe, expect, it } from 'vitest';
import { assertPublicHttpUrl, isAllowedByRobots, isPrivateIp, parseRobots } from './net';

describe('isPrivateIp', () => {
  it('блокирует приватные, loopback и служебные IPv4-диапазоны', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '0.0.0.0', '100.64.0.1', '224.0.0.1']) {
      expect(isPrivateIp(ip), ip).toBe(true);
    }
  });

  it('пропускает публичные IPv4-адреса', () => {
    for (const ip of ['8.8.8.8', '1.1.1.1', '93.184.216.34', '172.32.0.1']) {
      expect(isPrivateIp(ip), ip).toBe(false);
    }
  });

  it('блокирует приватные IPv6, ipv4-mapped и NAT64', () => {
    for (const ip of ['::1', '::', 'fc00::1', 'fd12::1', 'fe80::1', 'ff02::1', '::ffff:127.0.0.1', '::ffff:10.0.0.1', '64:ff9b::7f00:1']) {
      expect(isPrivateIp(ip), ip).toBe(true);
    }
  });

  it('пропускает публичные IPv6 и не-IP строки считает небезопасными', () => {
    expect(isPrivateIp('2606:4700:4700::1111')).toBe(false);
    expect(isPrivateIp('example.com')).toBe(true);
  });
});

describe('assertPublicHttpUrl', () => {
  it('принимает публичные http/https ссылки', () => {
    expect(assertPublicHttpUrl('https://example.org/olympiads?page=1').hostname).toBe('example.org');
    expect(assertPublicHttpUrl('http://8.8.8.8/').protocol).toBe('http:');
  });

  it('отклоняет не-HTTP протоколы, учётные данные и приватные хосты', () => {
    const bad = [
      'ftp://example.org/file',
      'file:///etc/passwd',
      'javascript:alert(1)',
      'https://user:pass@example.org/',
      'http://localhost:3000/',
      'http://service.local/',
      'http://metadata.google.internal/',
      'http://127.0.0.1/',
      'http://[::1]/',
      'http://169.254.169.254/latest/meta-data/',
      'http://192.168.0.10/',
      'not a url',
    ];
    for (const url of bad) {
      expect(() => assertPublicHttpUrl(url), url).toThrow();
    }
  });
});

describe('robots.txt', () => {
  const robots = [
    'User-agent: *',
    'Disallow: /private/',
    'Allow: /private/public-page',
    '',
    'User-agent: OppHubBot',
    'Disallow: /admin/',
    'Allow: /blog/',
    'Disallow: /*.pdf$',
  ].join('\n');

  it('выбирает группу для нашего бота, если она есть', () => {
    const policy = parseRobots(robots);
    expect(isAllowedByRobots('/blog/post-1', policy)).toBe(true);
    expect(isAllowedByRobots('/admin/users', policy)).toBe(false);
    expect(isAllowedByRobots('/private/page', policy)).toBe(true);
    expect(isAllowedByRobots('/files/report.pdf', policy)).toBe(false);
    expect(isAllowedByRobots('/files/report.pdf?x=1', policy)).toBe(true);
  });

  it('без группы для бота применяет правила для *', () => {
    const policy = parseRobots('User-agent: *\nDisallow: /private/\nAllow: /private/open\n');
    expect(isAllowedByRobots('/private/secret', policy)).toBe(false);
    expect(isAllowedByRobots('/private/open/page', policy)).toBe(true);
    expect(isAllowedByRobots('/catalog/', policy)).toBe(true);
  });

  it('при нескольких группах для * объединяет их и учитывает пустой Disallow', () => {
    const policy = parseRobots('User-agent: Googlebot\nDisallow: /\n\nUser-agent: *\nDisallow:\n\nUser-agent: *\nDisallow: /tmp/\n');
    expect(isAllowedByRobots('/page', policy)).toBe(true);
    expect(isAllowedByRobots('/tmp/file', policy)).toBe(false);
  });

  it('denyAll запрещает всё', () => {
    const policy = { rules: [{ allow: true, pattern: '/' }], denyAll: true };
    expect(isAllowedByRobots('/', policy)).toBe(false);
  });

  it('учитывает комментарии и экранированные символы в шаблонах', () => {
    const policy = parseRobots('User-agent: * # all bots\nDisallow: /search?q= # no search\n');
    expect(isAllowedByRobots('/search?q=test', policy)).toBe(false);
    expect(isAllowedByRobots('/search', policy)).toBe(true);
  });
});
