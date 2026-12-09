import OpenAI from 'openai';

// Qwen (Alibaba DashScope) совместим с OpenAI API, поэтому используем тот же SDK
// с подменённым baseURL. Работает и с OPENAI_API_KEY как fallback.
export const QWEN_BASE_URL =
  process.env.QWEN_BASE_URL ?? 'https://dashscope.aliyuncs.com/compatible-mode/v1';

export const QWEN_MODEL = process.env.QWEN_MODEL ?? 'qwen-plus';
export const QWEN_EXTRACT_MODEL = process.env.QWEN_EXTRACT_MODEL ?? QWEN_MODEL;

export function aiConfig(): { apiKey: string; baseURL: string } | null {
  const qwenKey = process.env.QWEN_API_KEY;
  if (qwenKey) return { apiKey: qwenKey, baseURL: QWEN_BASE_URL };

  const openaiKey = process.env.OPENAI_API_KEY;
  if (openaiKey) return { apiKey: openaiKey, baseURL: 'https://api.openai.com/v1' };

  return null;
}

export function hasAI(): boolean {
  return aiConfig() !== null;
}

export function aiClient(): OpenAI {
  const cfg = aiConfig();
  if (!cfg) {
    throw new Error('AI is not configured: set QWEN_API_KEY or OPENAI_API_KEY');
  }
  return new OpenAI({
    apiKey: cfg.apiKey,
    baseURL: cfg.baseURL,
    timeout: 60_000,
    maxRetries: 1,
  });
}

/** Достаёт JSON из ответа модели, даже если он обёрнут в ```json ... ``` */
export function parseJsonLoose<T>(raw: string): T {
  const fenced = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = (fenced ? fenced[1] : raw).trim();

  try {
    return JSON.parse(candidate) as T;
  } catch {
    const start = candidate.search(/[[{]/);
    if (start === -1) throw new Error(`AI response is not JSON: ${raw.slice(0, 200)}`);
    const openChar = candidate[start];
    const closeChar = openChar === '{' ? '}' : ']';
    const end = candidate.lastIndexOf(closeChar);
    if (end <= start) throw new Error(`AI response is not JSON: ${raw.slice(0, 200)}`);
    return JSON.parse(candidate.slice(start, end + 1)) as T;
  }
}
