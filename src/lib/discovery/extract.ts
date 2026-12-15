import { aiClient, hasAI, parseJsonLoose, QWEN_EXTRACT_MODEL } from '@/lib/ai/qwen';
import type { RawItem } from './collect';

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

export type OpportunityCategory = (typeof CATEGORIES)[number];
export type OpportunityFormat = 'online' | 'offline' | 'hybrid';

export interface ExtractedOpportunity {
  isOpportunity: true;
  title: string;
  description: string;
  category: OpportunityCategory;
  format: OpportunityFormat;
  gradeMin: number | null;
  gradeMax: number | null;
  deadline: string | null;
  requirements: string[];
  benefits: string[];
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
  format?: string;
  grade_min?: number | null;
  grade_max?: number | null;
  deadline?: string | null;
  requirements?: string[];
  benefits?: string[];
  language?: string;
  confidence?: number;
}

const SYSTEM_PROMPT = `Ты — аналитик образовательных возможностей для платформы Opp Hub (Казахстан, школьники 8–11 классов и студенты).

Тебе дают список записей из внешних источников. Для КАЖДОЙ записи реши, является ли она конкретной образовательной возможностью, на которую можно подать заявку: олимпиада, конкурс, хакатон, стипендия, грант, стажировка, летняя школа, обмен, волонтёрская программа, бесплатный курс с набором.

НЕ является возможностью: новость, мнение, подборка «топ-10», реклама платного курса без отбора, статья-совет, вакансия для опытных специалистов, событие, которое уже прошло.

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
      "format": "online|offline|hybrid",
      "grade_min": <число или null>,
      "grade_max": <число или null>,
      "deadline": "YYYY-MM-DD"|null,
      "requirements": ["..."],
      "benefits": ["..."],
      "language": "ru|en|kz",
      "confidence": <0.0–1.0>
    }
  ]
}

Правила:
- grade_min/grade_max — классы школы (1–11). Если программа для студентов вуза, ставь 12 и null в grade_max.
- deadline — только если дата явно есть в тексте. Не выдумывай.
- confidence — насколько уверен, что это реальная актуальная возможность (0.9 = явная олимпиада с дедлайном, 0.3 = обрывок без деталей).
- Если записи не хватает данных для названия — is_opportunity: false.`;

function normalizeFormat(value: string | undefined): OpportunityFormat {
  const v = (value ?? '').toLowerCase();
  if (v.includes('online') || v.includes('онлайн')) return 'online';
  if (v.includes('hybrid') || v.includes('гибрид')) return 'hybrid';
  return 'offline';
}

function normalizeCategory(value: string | undefined): OpportunityCategory {
  const v = (value ?? '').toLowerCase();
  const found = CATEGORIES.find((c) => c.toLowerCase() === v);
  if (found) return found;
  if (v.includes('program') || v.includes('code') || v.includes('it')) return 'Programming';
  if (v.includes('science')) return 'Science';
  if (v.includes('business') || v.includes('economics')) return 'Business';
  if (v.includes('academic') || v.includes('scholar')) return 'Academic';
  if (v.includes('social') || v.includes('volunteer')) return 'Social Impact';
  if (v.includes('stem') || v.includes('math')) return 'STEM';
  if (v.includes('language')) return 'Languages';
  if (v.includes('art')) return 'Arts';
  if (v.includes('sport')) return 'Sports';
  return 'Other';
}

function normalizeLanguage(value: string | undefined, fallback: string): 'ru' | 'en' | 'kz' {
  const v = (value ?? '').toLowerCase();
  if (v === 'ru' || v === 'en' || v === 'kz') return v;
  if (fallback === 'ru' || fallback === 'kz') return fallback;
  return 'en';
}

function normalizeDeadline(value: string | null | undefined): string | null {
  if (!value) return null;
  const iso = String(value).match(/^\d{4}-\d{2}-\d{2}$/);
  if (iso) return value as string;
  const parsed = new Date(String(value));
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toISOString().slice(0, 10);
}

const OPPORTUNITY_KEYWORDS = [/олимпиад/i,/olimpiad/i,/конкурс/i,/contest/i,/хакатон/i,/hackathon/i,/стипенди/i,/scholarship/i,/грант/i,/grant/i,/стажировк/i,/internship/i,/летн(яя|ей) школ/i,/summer school/i,/обмен/i,/exchange/i,/волонт/i,/volunteer/i,/курс/i,/course/i,/вебинар/i,/webinar/i,/марафон/i,/marathon/i,/форум/i,/forum/i,/конференц/i,/conference/i];
const NON_OPPORTUNITY_KEYWORDS = [/топ[- ]?\d/i,/top[- ]?\d/i,/how\s+to/i,/руководств/i,/guide/i,/совет/i,/советы/i,/tip/i,/новость/i,/news/i,/стать/i,/article/i,/реклам/i,/advert/i,/vakans|vakanc|ваканс/i];

function extractGradesFromText(text: string): { gradeMin: number | null; gradeMax: number | null } {
  const range = text.match(/(\d{1,2})\s*[-–—]\s*(\d{1,2})\s*класс/i) || text.match(/классы?\s*(\d{1,2})\s*[-–—]\s*(\d{1,2})/i) || text.match(/grade[s]?\s*(\d{1,2})\s*[-–—]\s*(\d{1,2})/i);
  if (range) return { gradeMin: parseInt(range[1], 10), gradeMax: parseInt(range[2], 10) };
  const single = text.match(/(\d{1,2})-й\s*класс/i) || text.match(/grade\s*(\d{1,2})/i);
  if (single) { const g = parseInt(single[1], 10); return { gradeMin: g, gradeMax: g }; }
  if (/школьник|school student|учащ/i.test(text)) return { gradeMin: 8, gradeMax: 11 };
  return { gradeMin: null, gradeMax: null };
}

function extractDeadlineFromText(text: string): string | null {
  const iso = text.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
  if (iso) { const d = new Date(`${iso[1]}-${String(iso[2]).padStart(2,'0')}-${String(iso[3]).padStart(2,'0')}T23:59:59Z`); if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10); }
  const ruMonth = text.match(/до\s+(\d{1,2})\s+(янв|фев|мар|апр|май|июн|июл|авг|сен|окт|ноя|дек)[а-я]*\s*(\d{4})?/i);
  if (ruMonth) { const months: Record<string, number> = { янв:1, фев:2, мар:3, апр:4, май:5, июн:6, июл:7, авг:8, сен:9, окт:10, ноя:11, дек:12 }; const day = parseInt(ruMonth[1], 10); const month = months[ruMonth[2].toLowerCase()]; const year = ruMonth[3] ? parseInt(ruMonth[3], 10) : new Date().getFullYear(); const d = new Date(year, month - 1, day, 23, 59, 59); if (!Number.isNaN(d.getTime()) && d.getTime() >= new Date().getTime() - 86400000) return d.toISOString().slice(0, 10); }
  const dl = text.match(/дедлайн[:]\s*(\d{1,2})[\/\.](\d{1,2})[\/\.](\d{4})/i) || text.match(/deadline[:]\s*(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/i);
  if (dl) { if (dl[1].length === 4) { const d = new Date(`${dl[1]}-${String(dl[2]).padStart(2,'0')}-${String(dl[3]).padStart(2,'0')}T23:59:59Z`); if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10); } else { const d = new Date(`${dl[3]}-${String(dl[2]).padStart(2,'0')}-${String(dl[1]).padStart(2,'0')}T23:59:59Z`); if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10); } }
  return null;
}

function categorizeByText(text: string): OpportunityCategory {
  const t = text.toLowerCase();
  const kws: Record<string, RegExp[]> = {
    Programming: [/программ/i,/код/i,/code/i,/разработ/i,/девелоп/i,/it\b/i],
    Science: [/наук/i,/science/i,/исследов/i,/research/i,/лаб/i],
    Business: [/бизне/i,/business/i,/предпринима/i,/эконом/i,/стартап/i],
    Academic: [/академич/i,/academic/i,/научн/i,/учеб/i],
    'Social Impact': [/волонт/i,/social/i,/социал/i,/благотвор/i,/помощ/i],
    STEM: [/stem|стэм/i,/математ/i,/math/i,/физик/i,/хими/i,/биолог/i],
    Languages: [/язык/i,/language/i,/англий/i,/english/i,/китайск/i],
    Arts: [/арт/i,/art/i,/творчеств/i,/изобр/i,/музык/i],
    Sports: [/спорт/i,/sport/i,/физкультур/i], Other: [],
  };
  for (const cat of CATEGORIES) if (kws[cat]?.some((re) => re.test(t))) return cat;
  return 'Other';
}

function formatByText(text: string): OpportunityFormat {
  const t = text.toLowerCase();
  if (/гибрид|hybrid|смешан/i.test(t)) return 'hybrid';
  if (/онлайн|online|дистанц|remote|веб/i.test(t)) return 'online';
  return 'offline';
}

function languageByText(text: string, fallback: string): 'ru' | 'en' | 'kz' {
  const t = text.toLowerCase();
  if (/[қғңөұүһі]/i.test(t)) return 'kz';
  if (/[а-яё]/i.test(t)) return 'ru';
  return (fallback === 'ru' || fallback === 'kz') ? fallback : 'en';
}

function looksLikeOpportunity(title: string, summary: string): boolean {
  const blob = (title + ' ' + summary).toLowerCase();
  if (NON_OPPORTUNITY_KEYWORDS.some((re) => re.test(blob))) return false;
  return OPPORTUNITY_KEYWORDS.some((re) => re.test(blob));
}

function deterministicExtract(item: RawItem): ExtractionResult {
  const title = item.title.trim().slice(0, 200);
  const summary = (item.summary ?? '').trim();
  const blob = title + ' ' + summary;
  if (!looksLikeOpportunity(title, summary)) {
    return { isOpportunity: false, reason: 'no opportunity keywords (deterministic fallback)' };
  }
  const grades = extractGradesFromText(blob);
  const deadline = extractDeadlineFromText(blob) ?? null;
  const category = categorizeByText(blob);
  const format = formatByText(blob);
  const language = languageByText(blob, item.sourceLanguage);
  let confidence = 0.45;
  if (deadline) confidence += 0.2;
  if (grades.gradeMin !== null) confidence += 0.15;
  if (summary.length >= 120) confidence += 0.1;
  confidence = Math.min(1, Math.max(0, confidence));
  return {
    isOpportunity: true, title,
    description: summary.slice(0, 1200) || `Возможность: ${title}. Источник: ${item.sourceName}.`,
    category, format, gradeMin: grades.gradeMin, gradeMax: grades.gradeMax,
    deadline, requirements: [], benefits: [], language, confidence,
  };
}

function deterministicEnrichFromPage(pageText: string): { deadline: string | null; gradeMin: number | null; gradeMax: number | null; evidence: string } {
  const text = pageText.trim();
  const deadline = extractDeadlineFromText(text);
  const grades = extractGradesFromText(text);
  let evidence = '';
  if (deadline) { const m = text.match(/\d{1,2}[\/\-]\d{1,2}[\/\-]\d{4}/); if (m) evidence = m[0].slice(0, 120); }
  if (grades.gradeMin !== null || grades.gradeMax !== null) {
    const m = text.match(/\d{1,2}\s*[-–—]\s*\d{1,2}\s*класс/i);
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

async function extractBatch(batch: RawItem[]): Promise<ExtractionResult[]> {
  if (!hasAI()) {
    return batch.map(deterministicExtract);
  }
  const client = aiClient();
  if (!client) {
    return batch.map(deterministicExtract);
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

    return {
      isOpportunity: true,
      title: modelItem.title.trim().slice(0, 200),
      description: (modelItem.description ?? '').trim().slice(0, 1200),
      category: normalizeCategory(modelItem.category),
      format: normalizeFormat(modelItem.format),
      gradeMin: typeof modelItem.grade_min === 'number' ? modelItem.grade_min : null,
      gradeMax: typeof modelItem.grade_max === 'number' ? modelItem.grade_max : null,
      deadline: normalizeDeadline(modelItem.deadline),
      requirements: Array.isArray(modelItem.requirements) ? modelItem.requirements.slice(0, 8) : [],
      benefits: Array.isArray(modelItem.benefits) ? modelItem.benefits.slice(0, 8) : [],
      language: normalizeLanguage(modelItem.language, batch[index].sourceLanguage),
      confidence: typeof modelItem.confidence === 'number' ? Math.min(1, Math.max(0, modelItem.confidence)) : 0.5,
    };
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
      results.push(...batch.map(() => ({ isOpportunity: false as const, reason: 'extraction failed' })));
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

const PAGE_PROMPT = `Ты вытаскиваешь из текста страницы только два факта: срок подачи заявки и классы участия.

Верни СТРОГО JSON:
{
  "deadline": "YYYY-MM-DD"|null,
  "grade_min": <1–12 или null>,
  "grade_max": <1–11 или null>,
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

  if (!hasAI()) {
    return deterministicEnrichFromPage(text);
  }
  const client = aiClient();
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
