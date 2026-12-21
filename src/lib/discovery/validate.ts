import {
  CATEGORIES,
  COST_TYPES,
  OPPORTUNITY_TYPE_VALUES,
  normalizeCategory,
  normalizeCostType,
  normalizeDeadline,
  normalizeFormat,
  normalizeLanguage,
  normalizeOpportunityType,
  type ExtractedOpportunity,
} from './extract';

export interface ValidationContext {
  url?: string;
  now?: Date;
}

export interface ValidationResult {
  valid: boolean;
  issues: string[];
  /** Нормализованная запись (без выдумывания отсутствующих данных) */
  value: ExtractedOpportunity;
}

function cleanList(values: unknown, limit = 10): string[] {
  if (!Array.isArray(values)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of values) {
    const value = String(raw ?? '').trim().replace(/\s+/g, ' ').slice(0, 160);
    if (!value || seen.has(value.toLowerCase())) continue;
    seen.add(value.toLowerCase());
    out.push(value);
    if (out.length >= limit) break;
  }
  return out;
}

function clampGrade(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  if (rounded < 1 || rounded > 12) return null;
  return rounded;
}

function clampAge(value: number | null | undefined): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  const rounded = Math.round(value);
  if (rounded < 8 || rounded > 99) return null;
  return rounded;
}

function normalizeCountry(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const v = value.trim().replace(/\s+/g, ' ').slice(0, 80);
  if (!v) return null;
  if (/^(worldwide|global|international|online|any|anywhere|весь мир|онлайн|дистанционно)$/i.test(v)) return null;
  return v;
}

/**
 * Стадия Validation конвейера: приводит поля к допустимому виду, отбрасывает записи
 * без обязательных данных и собирает список замечаний для модератора.
 * Ничего не додумывает: отсутствующие значения остаются null/[]/"unknown".
 */
export function validateExtracted(input: ExtractedOpportunity, ctx: ValidationContext = {}): ValidationResult {
  const issues: string[] = [];
  const now = ctx.now ?? new Date();

  const title = String(input.title ?? '').replace(/\s+/g, ' ').trim().slice(0, 200);
  if (title.length < 4) issues.push('title_missing');

  const description = String(input.description ?? '').replace(/[ \t]+/g, ' ').trim().slice(0, 1500);
  if (!description) issues.push('description_missing');

  const url = ctx.url ?? '';
  let linkOk = true;
  if (url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') linkOk = false;
    } catch {
      linkOk = false;
    }
    if (!linkOk) issues.push('invalid_url');
  }

  const category = CATEGORIES.includes(input.category) ? input.category : normalizeCategory(input.category);
  if (category !== input.category) issues.push('category_normalized');

  const opportunityType = OPPORTUNITY_TYPE_VALUES.includes(input.opportunityType)
    ? input.opportunityType
    : normalizeOpportunityType(input.opportunityType);
  if (opportunityType !== input.opportunityType) issues.push('type_normalized');

  const format = ['online', 'offline', 'hybrid'].includes(input.format)
    ? input.format
    : normalizeFormat(input.format);

  const costType = COST_TYPES.includes(input.costType) ? input.costType : normalizeCostType(input.costType);
  const language = normalizeLanguage(input.language, 'en');

  let gradeMin = clampGrade(input.gradeMin);
  let gradeMax = clampGrade(input.gradeMax);
  if (gradeMin !== null && gradeMax !== null && gradeMin > gradeMax) {
    issues.push('grade_range_fixed');
    gradeMax = gradeMin;
  }
  if (gradeMax !== null && gradeMin === null && gradeMax >= 12) gradeMin = 12;

  let ageMin = clampAge(input.ageMin);
  let ageMax = clampAge(input.ageMax);
  if (ageMin !== null && ageMax !== null && ageMin > ageMax) {
    issues.push('age_range_fixed');
    ageMax = ageMin;
  }

  const rawDeadline = normalizeDeadline(input.deadline);
  if (input.deadline && !rawDeadline) issues.push('deadline_invalid');
  if (rawDeadline && new Date(`${rawDeadline}T23:59:59Z`).getTime() < now.getTime()) {
    issues.push('deadline_in_past');
  }

  let confidence = Number.isFinite(input.confidence) ? Math.min(1, Math.max(0, input.confidence)) : 0.3;
  // Запись без срока или без описания не может быть «уверенной»
  if (!rawDeadline) confidence = Math.min(confidence, 0.75);
  if (description.length < 80) confidence = Math.min(confidence, 0.65);
  if (issues.includes('deadline_in_past')) confidence = Math.min(confidence, 0.2);

  const value: ExtractedOpportunity = {
    isOpportunity: true,
    title,
    description,
    category,
    opportunityType,
    format,
    gradeMin,
    gradeMax,
    ageMin,
    ageMax,
    deadline: rawDeadline,
    requirements: cleanList(input.requirements, 8),
    benefits: cleanList(input.benefits, 8),
    documents: cleanList(input.documents, 8),
    organizer: input.organizer ? String(input.organizer).trim().slice(0, 160) || null : null,
    country: normalizeCountry(input.country),
    costType,
    citizenship: cleanList(input.citizenship, 8),
    international: Boolean(input.international),
    tags: cleanList(input.tags, 6),
    language,
    confidence: Math.round(confidence * 100) / 100,
  };

  const valid = !issues.includes('title_missing') && !issues.includes('description_missing') && linkOk;
  return { valid, issues, value };
}

export function hasBlockingIssues(result: ValidationResult): boolean {
  return !result.valid;
}
