import { aiClient, hasAI, parseJsonLoose, QWEN_EXTRACT_MODEL } from '@/lib/ai/qwen';

export interface TranslationInput {
  title: string;
  description: string;
  language: string;
  /** Языки, на которые нужен перевод (по умолчанию ru + en). */
  targets?: ('ru' | 'en' | 'kz')[];
}

export interface TranslationResult {
  status: 'done' | 'failed' | 'unavailable';
  titleEn: string | null;
  titleRu: string | null;
  titleKz: string | null;
  descriptionEn: string | null;
  descriptionRu: string | null;
  descriptionKz: string | null;
}

const EMPTY: TranslationResult = {
  status: 'unavailable',
  titleEn: null,
  titleRu: null,
  titleKz: null,
  descriptionEn: null,
  descriptionRu: null,
  descriptionKz: null,
};

const TRANSLATE_PROMPT = `Ты — переводчик образовательных анонсов для платформы Opp Hub (Казахстан/СНГ/мир).
Переведи заголовок и описание возможности на русский (ru) и английский (en) языки.
Правила:
- Не добавляй факты, которых нет в оригинале. Имена собственные, названия организаций и даты не переводи, если это не принято.
- Сроки и числа сохраняй как в оригинале.
- Если оригинал уже на целевом языке — верни его без изменений.
Верни СТРОГО JSON:
{"title_ru": "...", "description_ru": "...", "title_en": "...", "description_en": "..."}`;

/**
 * Перевод карточки возможности на RU/EN через LLM (Qwen/OpenAI-совместимый API).
 * Без настроенного ключа возвращает status: 'unavailable' и НИЧЕГО не выдумывает —
 * карточка показывается на языке оригинала с пометкой языка.
 */
export async function translateOpportunity(input: TranslationInput): Promise<TranslationResult> {
  const language = (input.language || 'en').toLowerCase();
  const result: TranslationResult = {
    ...EMPTY,
    status: 'unavailable',
    ...(language === 'en' ? { titleEn: input.title, descriptionEn: input.description } : {}),
    ...(language === 'ru' ? { titleRu: input.title, descriptionRu: input.description } : {}),
    ...(language === 'kz' ? { titleKz: input.title, descriptionKz: input.description } : {}),
  };

  if (!hasAI()) return result;
  const client = aiClient();
  if (!client) return result;

  try {
    const completion = await client.chat.completions.create({
      model: QWEN_EXTRACT_MODEL,
      messages: [
        { role: 'system', content: TRANSLATE_PROMPT },
        {
          role: 'user',
          content: `Язык оригинала: ${language}\nЗаголовок: ${input.title}\nОписание: ${input.description.slice(0, 1500)}`,
        },
      ],
      response_format: { type: 'json_object' },
      temperature: 0.1,
    });
    const parsed = parseJsonLoose<{
      title_ru?: string;
      description_ru?: string;
      title_en?: string;
      description_en?: string;
    }>(completion.choices[0]?.message?.content ?? '{}');

    const titleRu = parsed.title_ru?.trim().slice(0, 200) || null;
    const descriptionRu = parsed.description_ru?.trim().slice(0, 1500) || null;
    const titleEn = parsed.title_en?.trim().slice(0, 200) || null;
    const descriptionEn = parsed.description_en?.trim().slice(0, 1500) || null;
    if (!titleRu && !titleEn) return { ...result, status: 'failed' };

    return {
      status: 'done',
      titleEn: titleEn ?? result.titleEn,
      titleRu: titleRu ?? result.titleRu,
      titleKz: result.titleKz,
      descriptionEn: descriptionEn ?? result.descriptionEn,
      descriptionRu: descriptionRu ?? result.descriptionRu,
      descriptionKz: result.descriptionKz,
    };
  } catch {
    return { ...result, status: 'failed' };
  }
}
