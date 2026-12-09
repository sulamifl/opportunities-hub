/**
 * Детерминированная калибровка уверенности.
 *
 * Проблема, которую решает модуль: LLM почти всегда возвращает confidence >= 0.8,
 * из-за чего шкала не различает «явная олимпиада с дедлайном» и «обрывок поста».
 * Здесь оценка модели учитывается лишь как один из сигналов, а остальное считают
 * проверяемые признаки записи: дедлайн, классы, полнота описания, домен-первоисточник.
 */

export interface ScoreInput {
  url?: string | null;
  title: string;
  description?: string | null;
  deadline?: string | null;
  gradeMin?: number | null;
  gradeMax?: number | null;
  requirements?: string[] | null;
  benefits?: string[] | null;
  language?: string | null;
  sourceName?: string | null;
  /** сырая оценка модели, 0..1 */
  llmConfidence?: number | null;
}

export interface ScoreSignal {
  label: string;
  delta: number;
}

export interface CalibrationResult {
  /** итоговая уверенность 0..1, округлённая до 0.01 */
  score: number;
  signals: ScoreSignal[];
}

/** Домены-агрегаторы: там перепечатки, первоисточник обычно другой */
const AGGREGATOR_HOSTS = [
  'opportunitiescorners',
  'opportunitiesforafricans',
  'opportunitydesk',
  'scholarshipdb',
  'mlh.io',
];

/** Признаки школьной аудитории */
/**
 * Кириллические варианты — без `\b`: в JS граница слова считается по ASCII,
 * поэтому `/\bтоп/` и `/\bолимпиад/` на русском тексте не срабатывают вообще.
 */
const SCHOOL_PATTERNS = [
  /high\s*school/i,
  /school\s*student/i,
  /школьник/i,
  /учащ(ихся|иеся)/i,
  /\bgrade[s]?\s*\d/i,
  /класс/i,
  /\bteen(s|ager)?\b/i,
  /olympiad|олимпиад/i,
  /hackathon|хакатон/i,
  /scholarship|стипенди/i,
  /summer\s*school|летн(яя|ей)\s*школ/i,
  /volunteer|волонт/i,
  /\bfor\s+students\b/i,
];

/** Признаки не-школьной аудитории: вуз, аспирантура, профессиональный опыт */
const ADULT_PATTERNS = [
  /\bph\.?d\b/i,
  /\bpostdoc/i,
  /\bdoctoral\b/i,
  /\bearly[- ]career\b/i,
  /\bprofessionals?\b/i,
  /\bgraduates?\b/i,
  /\bmaster'?s\b/i,
  /\bresearchers?\b/i,
  /\bfellows?\b/i,
  /\bmid[- ]career\b/i,
];

/** Заголовки-подборки и «вечные» статьи — это не возможность */
const LISTICLE_PATTERNS = [
  /^\s*(top|best)\s*[- ]?\d+/i,
  /(^|[^а-яё])топ[\s-]*\d+/i,
  /\b\d+\s+(best|ways|tips|reasons)\b/i,
  /\b(how\s+to|guide|tips)\b/i,
  /\b(deadline\s+extended\s+again)\b/i,
];

function hostOf(url: string | null | undefined): string {
  if (!url) return '';
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

function daysUntil(deadline: string | null | undefined, now: Date): number | null {
  if (!deadline) return null;
  // Дедлайн живёт до конца своих суток: считаем полные сутки до 23:59:59 этого дня.
  // floor, а не round: иначе срок, прошедший несколько часов назад, округляется до 0
  // и запись остаётся в очереди как «дедлайн через 0 дн.».
  const date = new Date(`${String(deadline).slice(0, 10)}T23:59:59Z`);
  if (Number.isNaN(date.getTime())) return null;
  return Math.floor((date.getTime() - now.getTime()) / 86400000);
}

/**
 * Срок подачи уже прошёл. Такие записи не показываем в очереди как рабочие:
 * админ всё равно отклонит их вручную, а место в очереди и внимание они занимают.
 */
export function isExpired(deadline: string | null | undefined, now: Date = new Date()): boolean {
  const days = daysUntil(deadline, now);
  return days !== null && days < 0;
}

function textBlob(input: ScoreInput): string {
  return [input.title, input.description].filter(Boolean).join(' \n ');
}

export function calibrateConfidence(input: ScoreInput, now: Date = new Date()): CalibrationResult {
  const signals: ScoreSignal[] = [];
  let score = 0;

  const push = (label: string, delta: number) => {
    if (delta === 0) return;
    score += delta;
    signals.push({ label, delta: Number(delta.toFixed(2)) });
  };

  // 1. База: запись уже прошла отсев модели, поэтому стартуем чуть выше середины.
  push('базовая оценка', 0.32);

  // 2. Оценка модели — лишь малая поправка, сжатая в узкий коридор.
  const llm = typeof input.llmConfidence === 'number' ? input.llmConfidence : 0.6;
  push('оценка модели', (Math.min(1, Math.max(0, llm)) - 0.5) * 0.2);

  // 3. Дедлайн — самый сильный внешний признак актуальности.
  const days = daysUntil(input.deadline, now);
  if (days === null) {
    // нет дедлайна — не штрафуем: часть программ с открытым набором его не публикует
  } else if (days < 0) {
    push(`дедлайн в прошлом (${input.deadline})`, -0.5);
  } else if (days <= 7) {
    push(`дедлайн через ${days} дн.`, 0.12);
  } else if (days <= 180) {
    push('дедлайн в пределах полугода', 0.22);
  } else {
    push('дедлайн далеко', 0.14);
  }

  // 4. Классы: для 8–11 — целевая аудитория платформы.
  const min = input.gradeMin ?? null;
  const max = input.gradeMax ?? null;
  if (min === null && max === null) {
    push('классы не указаны', -0.1);
  } else {
    const low = min ?? 1;
    const high = max ?? 12;
    if (low <= 11 && high >= 8) push('попадает в 8–11 классы', 0.14);
    else if (low >= 12) push('только вуз / аспирантура', -0.2);
    else push('вне 8–11 классов', -0.08);
  }

  // 5. Полнота описания.
  const descLength = (input.description ?? '').trim().length;
  if (descLength >= 240) push('подробное описание', 0.06);
  else if (descLength >= 120) push('описание средней полноты', 0.03);
  else if (descLength < 80) push('описание почти пустое', -0.1);

  // 6. Конкретика: что дают и что требуют.
  if ((input.benefits ?? []).length > 0) push('указаны выгоды', 0.05);
  if ((input.requirements ?? []).length > 0) push('указаны требования', 0.04);

  // 7. Признаки школьной аудитории в тексте.
  const blob = textBlob(input);
  const schoolHits = SCHOOL_PATTERNS.filter((re) => re.test(blob)).length;
  if (schoolHits >= 2) push('явно про школьников', 0.07);
  else if (schoolHits === 1) push('упоминание школьной аудитории', 0.03);

  // 8. Мусорные форматы и «взрослая» аудитория.
  if (LISTICLE_PATTERNS.some((re) => re.test(input.title))) {
    push('заголовок-подборка или статья', -0.15);
  }
  const adultHits = ADULT_PATTERNS.filter((re) => re.test(blob)).length;
  if (adultHits >= 2) push('аудитория — вуз/профессионалы', -0.12);
  else if (adultHits === 1) push('возможно не школьная аудитория', -0.05);

  // 9. Первоисточник против агрегатора.
  const host = hostOf(input.url);
  if (host) {
    if (AGGREGATOR_HOSTS.some((a) => host.includes(a))) {
      push('перепечатка на агрегаторе', -0.04);
    } else if (/(\.edu|\.gov|\.kz|\.ac\.[a-z]{2}|\.org)$/.test(host)) {
      push('домен-первоисточник', 0.05);
    }
  }

  // 10. Близость к аудитории по языку.
  const language = (input.language ?? '').toLowerCase();
  if (language === 'ru' || language === 'kz') push('язык аудитории', 0.02);

  const clamped = Math.min(1, Math.max(0, score));
  return { score: Math.round(clamped * 100) / 100, signals };
}

/** Быстрый путь: только итоговая оценка */
export function calibratedScore(input: ScoreInput, now?: Date): number {
  return calibrateConfidence(input, now).score;
}

/** Уровень для UI/сортировки */
export function scoreTier(score: number): 'high' | 'medium' | 'low' {
  if (score >= 0.7) return 'high';
  if (score >= 0.45) return 'medium';
  return 'low';
}
