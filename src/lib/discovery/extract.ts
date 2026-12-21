import { aiClient, hasAI, parseJsonLoose, QWEN_EXTRACT_MODEL } from '@/lib/ai/qwen';
import type { RawItem } from './collect';
import type { OpportunityType } from './sources';
export type { OpportunityType } from './sources';

export const CATEGORIES = [
  'Programming',
  'Science',
  'Business',
  'Academic',
  'Social Impact',
  'STEM',
  'Languages',
  'Arts',
  'Sports',
  'Other',
] as const;

export const OPPORTUNITY_TYPE_VALUES: OpportunityType[] = [
  'olympiad',
  'hackathon',
  'scholarship',
  'program',
  'course',
  'contest',
  'other',
];

export const COST_TYPES = ['free', 'paid', 'partial', 'unknown'] as const;
export type CostType = (typeof COST_TYPES)[number];

export type OpportunityCategory = (typeof CATEGORIES)[number];
export type OpportunityFormat = 'online' | 'offline' | 'hybrid';

export interface ExtractedOpportunity {
  isOpportunity: true;
  title: string;
  description: string;
  category: OpportunityCategory;
  opportunityType: OpportunityType;
  format: OpportunityFormat;
  gradeMin: number | null;
  gradeMax: number | null;
  ageMin: number | null;
  ageMax: number | null;
  deadline: string | null;
  requirements: string[];
  benefits: string[];
  documents: string[];
  organizer: string | null;
  country: string | null;
  costType: CostType;
  citizenship: string[];
  international: boolean;
  tags: string[];
  language: 'ru' | 'en' | 'kz';
  confidence: number;
}

export interface RejectedItem {
  isOpportunity: false;
  reason: string;
}

export type ExtractionResult = ExtractedOpportunity | RejectedItem;

interface ModelItem {
  index: number;
  is_opportunity: boolean;
  reason?: string;
  title?: string;
  description?: string;
  category?: string;
  opportunity_type?: string;
  format?: string;
  grade_min?: number | null;
  grade_max?: number | null;
  age_min?: number | null;
  age_max?: number | null;
  deadline?: string | null;
  requirements?: string[];
  benefits?: string[];
  documents?: string[];
  organizer?: string | null;
  country?: string | null;
  cost_type?: string;
  citizenship?: string[];
  allowed_countries?: string[];
  international?: boolean;
  tags?: string[];
  language?: string;
  confidence?: number;
}

const SYSTEM_PROMPT = `Ты — аналитик образовательных возможностей для платформы Opp Hub (Казахстан, СНГ и мир; аудитория — школьники и студенты 14–22 лет, без верхнего ограничения по возрасту для подходящих программ).

Тебе дают список записей из внешних источников. Для КАЖДОЙ записи реши, является ли она конкретной образовательной возможностью, на которую можно подать заявку: олимпиада, конкурс, хакатон, IT-соревнование, стипендия, грант, стажировка, летняя/зимняя школа, образовательная программа, обмен, волонтёрская программа, бесплатный онлайн-курс с набором.

НЕ является возможностью: новость, мнение, подборка «топ-10», реклама платного курса без отбора, статья-совет, вакансия для опытных специалистов, событие, которое уже прошло, пост только для учителей.

Верни СТРОГО JSON:
{
  "items": [
    {
      "index": <номер записи из входа>,
      "is_opportunity": true|false,
      "reason": "почему нет (только если false)",
      "title": "краткое название без воды, на языке оригинала",
      "description": "2–3 предложения: что это, для кого, что даёт",
      "category": "Programming|Science|Business|Academic|Social Impact|STEM|Languages|Arts|Sports|Other",
      "opportunity_type": "olympiad|hackathon|scholarship|program|course|contest|other",
      "format": "online|offline|hybrid",
      "grade_min": <класс школы 1–11, для студентов вуза 12, или null>,
      "grade_max": <класс 1–12 или null>,
      "age_min": <минимальный возраст числом или null>,
      "age_max": <максимальный возраст числом или null>,
      "deadline": "YYYY-MM-DD"|null,
      "requirements": ["..."],
      "benefits": ["..."],
      "documents": ["..."],
      "organizer": "кто проводит или null",
      "country": "страна проведения (Kazakhstan, USA, Online...) или null",
      "cost_type": "free|paid|partial|unknown",
      "citizenship": ["гражданство/резидентство, если есть ограничение, иначе []"],
      "allowed_countries": ["страны, резиденты которых могут участвовать, если указано, иначе []"],
      "international": true|false,
      "tags": ["2–5 ключевых тегов"],
      "language": "ru|en|kz",
      "confidence": <0.0–1.0>
    }
  ]
}

Правила:
- Не выдумывай данные. Если в записи нет срока, возраста, организатора, стоимости, страны — ставь null (или [] для списков, "unknown" для cost_type).
- deadline — только если дата явно есть в тексте. Если указан диапазон дат, бери последний день приёма заявок.
- international = true, если участвовать могут из разных стран (онлайн, worldwide, «для школьников РК и СНГ» и т.п.).
- cost_type: free — участие/обучение бесплатное; partial — есть оплата/взнос или частичное покрытие; paid — платное; unknown — не указано.
- confidence — насколько уверен, что это реальная актуальная возможность (0.9 = явная олимпиада с дедлайном, 0.3 = обрывок без деталей).
- Если записи не хватает данных для названия — is_opportunity: false.`;

export function normalizeFormat(value: string | undefined): OpportunityFormat {
  const v = (value ?? '').toLowerCase();
  if (v.includes('online') || v.includes('онлайн') || v.includes('дистанц') || v.includes('remote') || v.includes('online')) return 'online';
  if (v.includes('hybrid') || v.includes('гибрид') || v.includes('смешан')) return 'hybrid';
  return 'offline';
}

export function normalizeCategory(value: string | undefined): OpportunityCategory {
  const v = (value ?? '').toLowerCase();
  const found = CATEGORIES.find((c) => c.toLowerCase() === v);
  if (found) return found;
  if (v.includes('program') || v.includes('code') || v.includes('it') || v.includes('computer')) return 'Programming';
  if (v.includes('science')) return 'Science';
  if (v.includes('business') || v.includes('economics')) return 'Business';
  if (v.includes('academic') || v.includes('scholar')) return 'Academic';
  if (v.includes('social') || v.includes('volunteer')) return 'Social Impact';
  if (v.includes('stem') || v.includes('math') || v.includes('physic')) return 'STEM';
  if (v.includes('language')) return 'Languages';
  if (v.includes('art') || v.includes('music')) return 'Arts';
  if (v.includes('sport')) return 'Sports';
  return 'Other';
}

export function normalizeOpportunityType(value: string | undefined): OpportunityType {
  const v = (value ?? '').toLowerCase();
  const found = OPPORTUNITY_TYPE_VALUES.find((t) => t === v);
  if (found) return found;
  if (v.includes('олимп') || v.includes('olymp')) return 'olympiad';
  if (v.includes('хак') || v.includes('hack') || v.includes('it') || v.includes('ctf')) return 'hackathon';
  if (v.includes('стипенд') || v.includes('scholar') || v.includes('грант') || v.includes('grant') || v.includes('fund')) return 'scholarship';
  if (v.includes('курс') || v.includes('course') || v.includes('mooc')) return 'course';
  if (v.includes('конкурс') || v.includes('contest') || v.includes('competition')) return 'contest';
  if (v.includes('программ') || v.includes('program') || v.includes('школ') || v.includes('school') || v.includes('конференц') || v.includes('conference')) return 'program';
  return 'other';
}

export function normalizeCostType(value: string | undefined): CostType {
  const v = (value ?? '').toLowerCase();
  const found = COST_TYPES.find((c) => c === v);
  if (found) return found;
  if (v.includes('free') || v.includes('бесплат') || v.includes('fully funded') || v.includes('full funding')) return 'free';
  if (v.includes('partial') || v.includes('частич')) return 'partial';
  if (v.includes('paid') || v.includes('платн')) return 'paid';
  return 'unknown';
}

export function normalizeLanguage(value: string | undefined, fallback: string): 'ru' | 'en' | 'kz' {
  const v = (value ?? '').toLowerCase();
  if (v === 'ru' || v === 'en' || v === 'kz') return v;
  if (v === 'kk' || v === 'kaz' || v === 'kz') return 'kz';
  if (fallback === 'ru' || fallback === 'kz') return fallback;
  return 'en';
}

export function normalizeDeadline(value: string | null | undefined): string | null {
  if (!value) return null;
  const iso = String(value).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (iso) {
    const d = new Date(`${iso[1]}-${iso[2]}-${iso[3]}T00:00:00Z`);
    if (!Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === `${iso[1]}-${iso[2]}-${iso[3]}`) return `${iso[1]}-${iso[2]}-${iso[3]}`;
    return null;
  }
  const parsed = new Date(String(value));
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

function toStringArray(value: unknown, limit = 10): string[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((entry) => String(entry ?? '').trim())
    .filter((entry) => entry.length > 0 && entry.length <= 160)
    .slice(0, limit);
}

const OPPORTUNITY_KEYWORDS = [/олимпиад/i,/olimpiad/i,/конкурс/i,/contest/i,/competition/i,/хакатон/i,/hackathon/i,/стипенди/i,/scholarship/i,/грант/i,/grant/i,/стажировк/i,/internship/i,/летн(яя|ей|юю) школ/i,/summer school/i,/winter school/i,/обмен/i,/exchange/i,/волонт/i,/volunteer/i,/курс/i,/course/i,/вебинар/i,/webinar/i,/марафон/i,/marathon/i,/форум/i,/forum/i,/конференц/i,/conference/i,/олимпиад/i,/бәйге/i,/байқау/i,/жарыс/i];
const NON_OPPORTUNITY_KEYWORDS = [/топ[- ]?\d/i,/top[- ]?\d/i,/how\s+to/i,/руководств/i,/guide/i,/совет/i,/советы/i,/tip/i,/новость/i,/news/i,/стать/i,/article/i,/реклам/i,/advert/i,/vakans|vakanc|ваканс/i];
const TEACHER_ONLY_TITLE = /(педагог|учител|мұғалім|ұстаз|преподавател|воспитател)/i;
const STUDENT_HINT = /(школьник|оқушы|учащ|сынып|класс|олимпиад|студент|student|school|олимп)/i;

export function extractGradesFromText(text: string): { gradeMin: number | null; gradeMax: number | null } {
  const range =
    text.match(/(\d{1,2})\s*[-–—]\s*(\d{1,2})\s*(?:класс|сынып)/i) ||
    text.match(/(?:классы?|сыныптар)\s*(\d{1,2})\s*[-–—]\s*(\d{1,2})/i) ||
    text.match(/grade[s]?\s*(\d{1,2})\s*[-–—]\s*(\d{1,2})/i);
  if (range) {
    const a = parseInt(range[1], 10);
    const b = parseInt(range[2], 10);
    if (a >= 1 && b >= 1 && a <= 12 && b <= 12) return { gradeMin: Math.min(a, b), gradeMax: Math.max(a, b) };
  }
  const single = text.match(/(\d{1,2})\s*[-–]?\s*(?:й|ый|ші|шы)\s*(?:класс|сынып)/i) || text.match(/grade\s*(\d{1,2})/i);
  if (single) {
    const g = parseInt(single[1], 10);
    if (g >= 1 && g <= 12) return { gradeMin: g, gradeMax: g };
  }
  return { gradeMin: null, gradeMax: null };
}

export function extractAgesFromText(text: string): { ageMin: number | null; ageMax: number | null } {
  const range =
    text.match(/(?:от\s+)?(\d{1,2})\s*(?:[-–—]|до)\s*(\d{1,2})\s*(?:лет|жас)/i) ||
    text.match(/ages?\s*(\d{1,2})\s*(?:[-–—]|to)\s*(\d{1,2})/i) ||
    text.match(/(\d{1,2})\s*[-–—]\s*(\d{1,2})\s*(?:years?\s*old|yo\b)/i);
  if (range) {
    const a = parseInt(range[1], 10);
    const b = parseInt(range[2], 10);
    if (a >= 8 && b <= 60 && a < b) return { ageMin: a, ageMax: b };
  }
  const plus = text.match(/(?:от\s+)?(\d{1,2})\s*\+?\s*(?:лет\s+и\s+старше|лет|жас|years?\s*(?:old)?\+)/i);
  if (plus) {
    const a = parseInt(plus[1], 10);
    if (a >= 8 && a <= 30) return { ageMin: a, ageMax: null };
  }
  return { ageMin: null, ageMax: null };
}

export function extractDeadlineFromText(text: string, now: Date = new Date()): string | null {
  const iso = text.match(/(\d{4})[/-](\d{1,2})[/-](\d{1,2})/);
  if (iso) {
    const candidate = normalizeDeadline(`${iso[1]}-${String(iso[2]).padStart(2, '0')}-${String(iso[3]).padStart(2, '0')}`);
    if (candidate) return candidate;
  }
  const ruMonth = text.match(
    /(?:до|дедлайн[:\s]+|deadline[:\s]+)\s*(\d{1,2})\s+(янв|фев|мар|апр|ма[йя]|июн|июл|авг|сен|окт|ноя|дек)[а-яё]*\s*(\d{4})?/i
  );
  if (ruMonth) {
    const months: Record<string, number> = { янв: 1, фев: 2, мар: 3, апр: 4, май: 5, мая: 5, июн: 6, июл: 7, авг: 8, сен: 9, окт: 10, ноя: 11, дек: 12 };
    const day = parseInt(ruMonth[1], 10);
    const month = months[ruMonth[2].toLowerCase()];
    let year = ruMonth[3] ? parseInt(ruMonth[3], 10) : now.getUTCFullYear();
    let candidate = normalizeDeadline(`${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
    if (!candidate) return null;
    if (!ruMonth[3] && new Date(`${candidate}T23:59:59Z`).getTime() < now.getTime()) {
      candidate = normalizeDeadline(`${year + 1}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`);
    }
    return candidate;
  }
  const enMonth = text.match(
    /(?:deadline|due|closes?|apply by|before)[:\s]+([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s*(\d{4})?/i
  );
  if (enMonth) {
    const monthNames: Record<string, number> = {
      jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4, may: 5,
      jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8, sep: 9, sept: 9, september: 9,
      oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
    };
    const month = monthNames[enMonth[1].toLowerCase()];
    if (!month) return null;
    let year = enMonth[3] ? parseInt(enMonth[3], 10) : now.getUTCFullYear();
    let candidate = normalizeDeadline(`${year}-${String(month).padStart(2, '0')}-${String(enMonth[2]).padStart(2, '0')}`);
    if (!candidate) return null;
    if (!enMonth[3] && new Date(`${candidate}T23:59:59Z`).getTime() < now.getTime()) {
      candidate = normalizeDeadline(`${year + 1}-${String(month).padStart(2, '0')}-${String(enMonth[2]).padStart(2, '0')}`);
    }
    return candidate;
  }
  return null;
}

export function categorizeByText(text: string): OpportunityCategory {
  const t = text.toLowerCase();
  const kws: Record<string, RegExp[]> = {
    Programming: [/программ/i,/код/i,/code/i,/разработ/i,/девелоп/i,/\bit\b/i,/hack/i,/devpost/i,/python/i,/ai\b/i,/ml\b/i],
    Science: [/наук/i,/science/i,/исследов/i,/research/i,/лаб/i,/physics/i,/chemistry/i,/biology/i],
    Business: [/бизне/i,/business/i,/предпринима/i,/эконом/i,/стартап/i,/startup/i,/entrepreneur/i],
    Academic: [/академич/i,/academic/i,/научн/i,/учеб/i,/scholar/i],
    'Social Impact': [/волонт/i,/social/i,/социал/i,/благотвор/i,/помощ/i,/volunteer/i,/sdg/i,/impact/i],
    STEM: [/stem/i,/стэм/i,/математ/i,/math/i,/физик/i,/хими/i,/биолог/i,/олимпиад/i,/олимп/i],
    Languages: [/язык/i,/language/i,/англий/i,/english/i,/китайск/i,/ielts/i,/toefl/i],
    Arts: [/арт/i,/\bart\b/i,/творчеств/i,/изобр/i,/музык/i,/music/i,/design/i,/дизайн/i],
    Sports: [/спорт/i,/sport/i,/физкультур/i], Other: [],
  };
  for (const cat of CATEGORIES) if (kws[cat]?.some((re) => re.test(t))) return cat;
  return 'Other';
}

function inferType(blob: string, title: string, categoryHint?: string): OpportunityType {
  const t = `${title} ${blob}`.toLowerCase();
  if (/олимпиад|olympiad|олимп/.test(t)) return 'olympiad';
  if (/хакатон|hackathon|ctf|devpost|coding competition|it-конкурс|it contest/.test(t)) return 'hackathon';
  if (/стипенд|scholarship|грант|grant|fully funded|полностью финанс|fellowship/.test(t)) return 'scholarship';
  if (/онлайн-курс|online course|mooc|course|курс(?!с)/.test(t) && /free|бесплат|сертификат|certificate|course|курс/.test(t)) return 'course';
  if (/конкурс|contest|competition|соревнован|олимпиад/.test(t)) return 'contest';
  if (/летн(яя|ей|юю) школ|summer school|winter school|программ|program|школ|school|конференц|conference|форум|forum|обмен|exchange|стажировк|internship|волонт|volunteer|вебинар|webinar/.test(t)) return 'program';
  const hint = (categoryHint ?? '').toLowerCase();
  if (hint && OPPORTUNITY_TYPE_VALUES.includes(hint as OpportunityType)) return hint as OpportunityType;
  return 'other';
}

function inferCostType(blob: string): CostType {
  const t = blob.toLowerCase();
  if (/бесплатн|free(?!\s*trial)|fully funded|full funding|полностью покрыва|no registration fee|стипенд|scholarship|grant|грант/.test(t)) return 'free';
  if (/частичн|partial(ly)? funded|tuition waiver|софинанс/.test(t)) return 'partial';
  if (/платн|paid|tuition fee|взнос|fee\b/.test(t)) {
    // «участие бесплатное», «no fee» уже отсеклись веткой free выше
    return /fee\b|взнос|tuition|платн|paid/.test(t) ? 'paid' : 'unknown';
  }
  return 'unknown';
}

function inferCountry(blob: string): string | null {
  const t = blob.toLowerCase();
  if (/kazakhstan|казахстан|қазақстан|almaty|astana|алматы|астана/.test(t)) return 'Kazakhstan';
  if (/kyrgyz|кыргыз|бишкек/.test(t)) return 'Kyrgyzstan';
  if (/uzbek|узбек|ташкент|tashkent/.test(t)) return 'Uzbekistan';
  if (/\busa\b|united states|сша/.test(t)) return 'USA';
  if (/united kingdom|\buk\b|великобритани/.test(t)) return 'United Kingdom';
  if (/germany|германи/.test(t)) return 'Germany';
  if (/turkey|турци/.test(t)) return 'Türkiye';
  return null;
}

function languageByText(text: string, fallback: string): 'ru' | 'en' | 'kz' {
  const t = text.toLowerCase();
  if (/[қғңөұүһі]/i.test(t)) return 'kz';
  if (/[а-яё]/i.test(t)) return 'ru';
  return fallback === 'ru' || fallback === 'kz' ? fallback : 'en';
}

function looksLikeOpportunity(title: string, summary: string): boolean {
  const blob = `${title} ${summary}`.toLowerCase();
  if (TEACHER_ONLY_TITLE.test(title) && !STUDENT_HINT.test(title)) return false;
  if (NON_OPPORTUNITY_KEYWORDS.some((re) => re.test(title))) return false;
  return OPPORTUNITY_KEYWORDS.some((re) => re.test(blob));
}

function deterministicExtract(item: RawItem, categoryHint?: string): ExtractionResult {
  const title = item.title.trim().slice(0, 200);
  const summary = (item.summary ?? '').trim();
  const blob = `${title} ${summary}`;
  if (!looksLikeOpportunity(title, summary)) {
    return { isOpportunity: false, reason: 'no opportunity keywords (deterministic fallback)' };
  }
  const grades = extractGradesFromText(blob);
  const ages = extractAgesFromText(blob);
  const deadline = extractDeadlineFromText(blob);
  const category = categorizeByText(blob);
  const opportunityType = inferType(blob, title, categoryHint);
  const format: OpportunityFormat = /гибрид|hybrid|смешан/i.test(blob)
    ? 'hybrid'
    : /онлайн|online|дистанц|remote|веб|zoom|webinar|вебинар/i.test(blob)
      ? 'online'
      : 'offline';
  const language = languageByText(blob, item.sourceLanguage);
  const international = /international|worldwide|global|any country|международ|всемирн|онлайн|online|remote|дистанц|all countries|open to all/i.test(blob);
  let confidence = 0.45;
  if (deadline) confidence += 0.2;
  if (grades.gradeMin !== null) confidence += 0.15;
  if (summary.length >= 120) confidence += 0.1;
  confidence = Math.min(1, Math.max(0, confidence));

  return {
    isOpportunity: true,
    title,
    description: summary.slice(0, 1200) || `Возможность: ${title}. Источник: ${item.sourceName}.`,
    category,
    opportunityType,
    format,
    gradeMin: grades.gradeMin,
    gradeMax: grades.gradeMax,
    ageMin: ages.ageMin,
    ageMax: ages.ageMax,
    deadline,
    requirements: [],
    benefits: [],
    documents: [],
    organizer: null,
    country: inferCountry(blob),
    costType: inferCostType(blob),
    citizenship: [],
    international,
    tags: [],
    language,
    confidence,
  };
}

function deterministicEnrichFromPage(pageText: string, now: Date = new Date()): { deadline: string | null; gradeMin: number | null; gradeMax: number | null; evidence: string } {
  const text = pageText.trim();
  const deadline = extractDeadlineFromText(text, now);
  const grades = extractGradesFromText(text);
  let evidence = '';
  if (deadline) {
    const m = text.match(/\d{1,2}[./-]\d{1,2}[./-]\d{4}/) || text.match(/\d{4}-\d{2}-\d{2}/);
    if (m) evidence = m[0].slice(0, 120);
  }
  if (grades.gradeMin !== null || grades.gradeMax !== null) {
    const m = text.match(/\d{1,2}\s*[-–—]\s*\d{1,2}\s*(?:класс|сынып)/i);
    if (m) evidence += (evidence ? ' | ' : '') + m[0].slice(0, 120);
  }
  return { deadline, gradeMin: grades.gradeMin, gradeMax: grades.gradeMax, evidence };
}

function buildUserPrompt(batch: RawItem[]): string {
  return batch
    .map((item, index) => {
      const parts = [
        `[${index}] Источник: ${item.sourceName} (${item.sourceLanguage})`,
        `URL: ${item.url}`,
        `Заголовок: ${item.title}`,
      ];
      if (item.summary) parts.push(`Текст: ${item.summary}`);
      if (item.publishedAt) parts.push(`Опубликовано: ${item.publishedAt}`);
      return parts.join('\n');
    })
    .join('\n\n');
}

function toModelOpportunity(modelItem: ModelItem, fallbackLanguage: string): ExtractedOpportunity {
  const title = (modelItem.title ?? '').trim().slice(0, 200);
  const description = (modelItem.description ?? '').trim().slice(0, 1500);
  const citizenship = toStringArray(modelItem.citizenship, 6);
  const allowed = toStringArray(modelItem.allowed_countries, 10);
  return {
    isOpportunity: true,
    title,
    description,
    category: normalizeCategory(modelItem.category),
    opportunityType: normalizeOpportunityType(modelItem.opportunity_type),
    format: normalizeFormat(modelItem.format),
    gradeMin: typeof modelItem.grade_min === 'number' ? modelItem.grade_min : null,
    gradeMax: typeof modelItem.grade_max === 'number' ? modelItem.grade_max : null,
    ageMin: typeof modelItem.age_min === 'number' ? modelItem.age_min : null,
    ageMax: typeof modelItem.age_max === 'number' ? modelItem.age_max : null,
    deadline: normalizeDeadline(modelItem.deadline),
    requirements: toStringArray(modelItem.requirements, 8),
    benefits: toStringArray(modelItem.benefits, 8),
    documents: toStringArray(modelItem.documents, 8),
    organizer: modelItem.organizer ? String(modelItem.organizer).trim().slice(0, 160) || null : null,
    country: modelItem.country ? String(modelItem.country).trim().slice(0, 80) || null : null,
    costType: normalizeCostType(modelItem.cost_type),
    citizenship: citizenship.length ? citizenship : allowed,
    international: Boolean(modelItem.international),
    tags: toStringArray(modelItem.tags, 6),
    language: normalizeLanguage(modelItem.language, fallbackLanguage),
    confidence: typeof modelItem.confidence === 'number' ? Math.min(1, Math.max(0, modelItem.confidence)) : 0.5,
  };
}

async function extractBatch(batch: RawItem[]): Promise<ExtractionResult[]> {
  const client = hasAI() ? aiClient() : null;
  if (!client) {
    return batch.map((item) => deterministicExtract(item));
  }

  const completion = await client.chat.completions.create({
    model: QWEN_EXTRACT_MODEL,
    messages: [
      { role: 'system', content: SYSTEM_PROMPT },
      { role: 'user', content: buildUserPrompt(batch) },
    ],
    response_format: { type: 'json_object' },
    temperature: 0.1,
  });

  const raw = completion.choices[0]?.message?.content ?? '{}';
  const parsed = parseJsonLoose<{ items?: ModelItem[] }>(raw);
  const items = parsed.items ?? [];

  return batch.map((_, index): ExtractionResult => {
    const modelItem = items.find((m) => m.index === index);

    if (!modelItem || modelItem.is_opportunity !== true || !modelItem.title) {
      return { isOpportunity: false, reason: modelItem?.reason ?? 'AI did not classify as opportunity' };
    }

    return toModelOpportunity(modelItem, batch[index].sourceLanguage);
  });
}

export interface ExtractionBatchResult {
  results: ExtractionResult[];
  errors: string[];
}

export async function extractOpportunities(
  items: RawItem[],
  batchSize = 6
): Promise<ExtractionBatchResult> {
  const results: ExtractionResult[] = [];
  const errors: string[] = [];

  for (let i = 0; i < items.length; i += batchSize) {
    const batch = items.slice(i, i + batchSize);
    try {
      const batchResults = await extractBatch(batch);
      results.push(...batchResults);
    } catch (error) {
      errors.push(
        `batch ${i / batchSize + 1}: ${error instanceof Error ? error.message : String(error)}`
      );
      // Модель недоступна/вернула мусор — не теряем пачку, используем детерминированный разбор.
      results.push(...batch.map((item) => deterministicExtract(item)));
    }
  }

  return { results, errors };
}

export interface PageFacts {
  deadline: string | null;
  gradeMin: number | null;
  gradeMax: number | null;
  /** Строка из текста, на которой основан вывод — нужна для отладки калибровки */
  evidence: string;
}

const PAGE_PROMPT = `Ты вытаскиваешь из текста страницы только два факта: срок подачи заявки и классы/возраст участия.

Верни СТРОГО JSON:
{
  "deadline": "YYYY-MM-DD"|null,
  "grade_min": <1–12 или null>,
  "grade_max": <1–12 или null>,
  "evidence": "цитата до 120 символов"
}

Правила:
- deadline — последний день приёма заявок. Если указан диапазон дат, бери конечную. Если срок уже прошёл в текущем году и год не указан — не выдумывай: иначе null.
- «до 15 марта» без года → подставь ближайший будущий год.
- grade_min/grade_max — классы школы (1–11). Студенты вуза → grade_min 12, grade_max null.
- Если в тексте нет ни срока, ни классов — верни все поля null и пустой evidence.
- Не додумывай. Нет данных — null.`;

export async function enrichFromPage(params: {
  title: string;
  url: string;
  language: string;
  pageText: string;
}): Promise<PageFacts | null> {
  const text = params.pageText.trim();
  if (text.length < 120) return null;

  const client = hasAI() ? aiClient() : null;
  if (!client) {
    return deterministicEnrichFromPage(text);
  }
  const completion = await client.chat.completions.create({
    model: QWEN_EXTRACT_MODEL,
    messages: [
      { role: 'system', content: PAGE_PROMPT },
      {
        role: 'user',
        content: [
          `Заголовок: ${params.title}`,
          `URL: ${params.url}`,
          `Язык: ${params.language}`,
          `Сегодня: ${new Date().toISOString().slice(0, 10)}`,
          '',
          'Текст страницы:',
          text.slice(0, 4000),
        ].join('\n'),
      },
    ],
    response_format: { type: 'json_object' },
    temperature: 0.1,
  });

  const raw = completion.choices[0]?.message?.content ?? '{}';
  const parsed = parseJsonLoose<{
    deadline?: string | null;
    grade_min?: number | null;
    grade_max?: number | null;
    evidence?: string;
  }>(raw);

  const deadline = normalizeDeadline(parsed.deadline);
  const gradeMin = typeof parsed.grade_min === 'number' ? parsed.grade_min : null;
  const gradeMax = typeof parsed.grade_max === 'number' ? parsed.grade_max : null;
  const evidence = String(parsed.evidence ?? '').trim().slice(0, 140);

  if (!deadline && gradeMin === null && gradeMax === null) return null;
  return { deadline, gradeMin, gradeMax, evidence };
}
