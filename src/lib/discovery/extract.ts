import { aiClient, parseJsonLoose, QWEN_EXTRACT_MODEL } from '@/lib/ai/qwen';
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

const SYSTEM_PROMPT = `Ты — аналитик образовательных возможностей для платформы Mentoria Hub (Казахстан, школьники 8–11 классов и студенты).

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
  const client = aiClient();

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

  const client = aiClient();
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
