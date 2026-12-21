import dns from 'node:dns/promises';
import net from 'node:net';

/**
 * Безопасные сетевые запросы для конвейера сбора.
 *
 * Зачем модуль:
 *  - SSRF-защита: пользователь/админ может добавить источник с любым URL, а второй проход
 *    дочитывает страницы по ссылкам из лент. Нельзя ходить в localhost, приватные сети и
 *    метаданные облака (169.254.169.254), в том числе через редиректы и DNS.
 *  - robots.txt: соблюдаем правила для нашего User-Agent (OppHubBot), с кэшем на хост.
 *  - Вежливость: не чаще одного запроса к хосту за интервал, таймаут и лимит размера ответа.
 */

export const BOT_TOKEN = 'OppHubBot';
export const USER_AGENT =
  'Mozilla/5.0 (compatible; OppHubBot/1.0; +https://opphub.kz/bot; educational opportunity aggregator)';

const REQUEST_TIMEOUT_MS = 20_000;
const ROBOTS_TIMEOUT_MS = 8_000;
const MAX_BYTES = 2_000_000;
const MAX_REDIRECTS = 4;
const HOST_MIN_INTERVAL_MS = 700;
const ROBOTS_TTL_MS = 60 * 60 * 1000;
const ROBOTS_FAIL_TTL_MS = 5 * 60 * 1000;

/** Блокируем заведомо непубличные диапазоны IPv4/IPv6. */
export function isPrivateIp(ip: string): boolean {
  const value = ip.trim().toLowerCase();
  const family = net.isIP(value);
  if (family === 4) return isPrivateIpv4(value);
  if (family === 6) return isPrivateIpv6(value);
  return true;
}

function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number(n));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = parts;
  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // private
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT 100.64/10
  if (a === 127) return true; // loopback
  if (a === 169 && b === 254) return true; // link-local / cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // private
  if (a === 192 && b === 168) return true; // private
  if (a === 192 && b === 0 && (parts[2] === 0 || parts[2] === 2)) return true; // IETF / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmarking
  if (a === 198 && b === 51 && parts[2] === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && parts[2] === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast / reserved / broadcast
  return false;
}

function isPrivateIpv6(ip: string): boolean {
  const value = ip.split('%')[0];
  if (value === '::' || value === '::1') return true;
  // IPv4-mapped (::ffff:127.0.0.1) и NAT64 (64:ff9b::7f00:1)
  const mapped = value.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i);
  if (mapped) return isPrivateIpv4(mapped[1]);
  const hexMapped = value.match(/^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/i);
  if (hexMapped) {
    const hi = parseInt(hexMapped[1], 16);
    const lo = parseInt(hexMapped[2], 16);
    return isPrivateIpv4(`${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`);
  }
  if (/^(64:ff9b|64:ff9b:1):/i.test(value)) return true;
  const first = value.split(':')[0];
  const prefix = parseInt(first || '0', 16);
  if (Number.isNaN(prefix)) return true;
  if ((prefix & 0xfe00) === 0xfc00) return true; // unique local fc00::/7
  if ((prefix & 0xffc0) === 0xfe80) return true; // link-local fe80::/10
  if ((prefix & 0xff00) === 0xff00) return true; // multicast
  return false;
}

/** Проверяет, что URL — публичный http(s)-адрес, пригодный для исходящего запроса. */
export function assertPublicHttpUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Invalid URL: ${raw}`);
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new Error(`Unsupported URL protocol: ${url.protocol}`);
  }
  if (url.username || url.password) {
    throw new Error('URLs with embedded credentials are not allowed');
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa')
  ) {
    throw new Error(`Blocked private host: ${host}`);
  }
  if (net.isIP(host) && isPrivateIp(host)) {
    throw new Error(`Blocked private IP address: ${host}`);
  }
  return url;
}

/** Резолвит DNS и убеждается, что все адреса хоста публичные. */
export async function assertPublicHost(hostname: string): Promise<void> {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw new Error(`Blocked private IP address: ${host}`);
    return;
  }
  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (!records.length) throw new Error(`DNS lookup returned no addresses for ${host}`);
  for (const record of records) {
    if (isPrivateIp(record.address)) throw new Error(`Blocked host ${host} resolves to private address`);
  }
}

// ============================================================================
// robots.txt
// ============================================================================

export interface RobotsRule {
  allow: boolean;
  pattern: string;
}

export interface RobotsPolicy {
  rules: RobotsRule[];
  /** true — robots.txt недоступен (сеть/5xx/429), консервативно запрещаем обход. */
  denyAll: boolean;
}

/**
 * Парсит robots.txt и возвращает правила для нашей группы (OppHubBot),
 * а если отдельной группы нет — для `*`.
 */
export function parseRobots(body: string, token: string = BOT_TOKEN): RobotsPolicy {
  const groups: { agents: string[]; rules: RobotsRule[] }[] = [];
  let current: { agents: string[]; rules: RobotsRule[] } | null = null;
  let lastWasAgent = false;

  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx < 0) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();

    if (field === 'user-agent') {
      if (!current || !lastWasAgent) {
        current = { agents: [], rules: [] };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }

    lastWasAgent = false;
    if (!current) continue;
    if (field === 'disallow' || field === 'allow') {
      // Пустой Disallow ничего не запрещает
      if (!value) continue;
      current.rules.push({ allow: field === 'allow', pattern: value });
    }
  }

  const wanted = token.toLowerCase();
  const specific = groups.filter((g) => g.agents.some((a) => a !== '*' && wanted.includes(a)));
  const wildcard = groups.filter((g) => g.agents.includes('*'));
  const selected = specific.length > 0 ? specific : wildcard;
  const rules = selected.flatMap((g) => g.rules);
  return { rules, denyAll: false };
}

function patternToRegex(pattern: string): RegExp {
  const anchored = pattern.endsWith('$');
  const core = anchored ? pattern.slice(0, -1) : pattern;
  const escaped = core
    .split('*')
    .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
    .join('.*');
  return new RegExp(`^${escaped}${anchored ? '$' : ''}`);
}

/** Правило с самым длинным совпадением побеждает; при равенстве — Allow. */
export function isAllowedByRobots(pathWithQuery: string, policy: RobotsPolicy): boolean {
  if (policy.denyAll) return false;
  let best: RobotsRule | null = null;
  for (const rule of policy.rules) {
    if (!patternToRegex(rule.pattern).test(pathWithQuery)) continue;
    if (
      !best ||
      rule.pattern.length > best.pattern.length ||
      (rule.pattern.length === best.pattern.length && rule.allow && !best.allow)
    ) {
      best = rule;
    }
  }
  return best ? best.allow : true;
}

// ============================================================================
// Кэш и сеть
// ============================================================================

const robotsCache = new Map<string, { policy: RobotsPolicy; expires: number }>();
const hostChains = new Map<string, Promise<unknown>>();
const hostLastStart = new Map<string, number>();

export function resetNetState(): void {
  robotsCache.clear();
  hostChains.clear();
  hostLastStart.clear();
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/** Простой per-host троттлинг: запросы к одному хосту идут последовательно с паузой. */
async function throttleHost(host: string, minIntervalMs = HOST_MIN_INTERVAL_MS): Promise<void> {
  const previous = hostChains.get(host) ?? Promise.resolve();
  const run = previous
    .catch(() => undefined)
    .then(async () => {
      const last = hostLastStart.get(host) ?? 0;
      const wait = minIntervalMs - (Date.now() - last);
      if (wait > 0) await sleep(wait);
      hostLastStart.set(host, Date.now());
    });
  hostChains.set(host, run);
  await run;
}

async function fetchRaw(
  url: string,
  options: { accept?: string; timeoutMs?: number; maxBytes?: number } = {}
): Promise<{ status: number; text: string; contentType: string; finalUrl: string }> {
  const target = assertPublicHttpUrl(url);
  await assertPublicHost(target.hostname);
  await throttleHost(target.hostname);

  const response = await fetch(target.toString(), {
    headers: {
      'User-Agent': USER_AGENT,
      Accept: options.accept ?? 'text/html,application/xhtml+xml,application/xml;q=0.9,application/json;q=0.8,*/*;q=0.5',
      'Accept-Language': 'ru,kk;q=0.9,en;q=0.8',
    },
    redirect: 'manual',
    signal: AbortSignal.timeout(options.timeoutMs ?? REQUEST_TIMEOUT_MS),
    cache: 'no-store',
  });

  if ((response.status >= 300 && response.status < 400) || response.status === 301) {
    const location = response.headers.get('location');
    if (!location) throw new Error(`Redirect without Location from ${url}`);
    if (MAX_REDIRECTS <= 0) throw new Error(`Too many redirects for ${url}`);
    return { status: response.status, text: '', contentType: '', finalUrl: new URL(location, target).toString() };
  }

  if (!response.ok) {
    throw new Error(`HTTP ${response.status} for ${url}`);
  }

  const declared = Number(response.headers.get('content-length') ?? 0);
  const maxBytes = options.maxBytes ?? MAX_BYTES;
  if (declared && declared > maxBytes) throw new Error(`Response too large (${declared} bytes) for ${url}`);

  const text = await response.text();
  if (text.length > maxBytes) throw new Error(`Response too large (${text.length} chars) for ${url}`);
  return {
    status: response.status,
    text,
    contentType: response.headers.get('content-type') ?? '',
    finalUrl: target.toString(),
  };
}

async function getRobotsPolicy(url: URL): Promise<RobotsPolicy> {
  const origin = url.origin;
  const cached = robotsCache.get(origin);
  if (cached && cached.expires > Date.now()) return cached.policy;

  let policy: RobotsPolicy;
  try {
    const response = await fetchRaw(new URL('/robots.txt', origin).toString(), {
      accept: 'text/plain,*/*;q=0.5',
      timeoutMs: ROBOTS_TIMEOUT_MS,
    });
    policy = parseRobots(response.text);
    robotsCache.set(origin, { policy, expires: Date.now() + ROBOTS_TTL_MS });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const statusMatch = message.match(/^HTTP (\d{3})/);
    const status = statusMatch ? Number(statusMatch[1]) : 0;
    // 404/403 и прочие 4xx (кроме 429) — robots.txt нет, обход разрешён.
    if (status >= 400 && status < 500 && status !== 429) {
      policy = { rules: [], denyAll: false };
      robotsCache.set(origin, { policy, expires: Date.now() + ROBOTS_TTL_MS });
    } else {
      policy = { rules: [], denyAll: true };
      robotsCache.set(origin, { policy, expires: Date.now() + ROBOTS_FAIL_TTL_MS });
    }
  }
  return policy;
}

export interface SafeFetchOptions {
  accept?: string;
  timeoutMs?: number;
  maxBytes?: number;
  /** Соблюдать robots.txt (по умолчанию true). */
  robots?: boolean;
}

/**
 * Единственная точка исходящих запросов конвейера:
 * проверка URL/DNS (SSRF) на каждом редиректе + robots.txt + троттлинг + лимиты.
 */
export async function safeFetchText(url: string, options: SafeFetchOptions = {}): Promise<string> {
  let current = assertPublicHttpUrl(url);
  const robots = options.robots !== false;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (robots) {
      const policy = await getRobotsPolicy(current);
      const path = `${current.pathname}${current.search}`;
      if (!isAllowedByRobots(path, policy)) {
        throw new Error(`Disallowed by robots.txt: ${current.toString()}`);
      }
    }

    const response = await fetchRaw(current.toString(), options);
    if (response.status >= 300 && response.status < 400) {
      current = assertPublicHttpUrl(response.finalUrl);
      continue;
    }
    return response.text;
  }

  throw new Error(`Too many redirects for ${url}`);
}
