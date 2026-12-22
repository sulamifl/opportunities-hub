import { promises as fs } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { aiClient, hasAI } from '@/lib/ai/qwen';

export const EMBED_MODEL = process.env.QWEN_EMBED_MODEL ?? 'text-embedding-v4';

const DATA_DIR = path.resolve(process.cwd(), process.env.DISCOVERY_DATA_DIR?.trim() || '.data');
const CACHE_FILE = path.join(DATA_DIR, 'embed-cache.json');

type Cache = Record<string, number[]>;

let memoryCache: Cache | null = null;
let persistTimer: NodeJS.Timeout | null = null;

function hash(text: string): string {
  return crypto.createHash('sha1').update(`${EMBED_MODEL}:${text}`).digest('hex');
}

async function loadCache(): Promise<Cache> {
  if (memoryCache) return memoryCache;
  try {
    memoryCache = JSON.parse(await fs.readFile(CACHE_FILE, 'utf8')) as Cache;
  } catch {
    memoryCache = {};
  }
  return memoryCache;
}

function schedulePersist(): void {
  if (persistTimer) return;
  persistTimer = setTimeout(async () => {
    persistTimer = null;
    try {
      await fs.mkdir(DATA_DIR, { recursive: true });
      await fs.writeFile(CACHE_FILE, JSON.stringify(memoryCache ?? {}), 'utf8');
    } catch {
      // кеш не критичен — при ошибке просто пересчитаем в следующий раз
    }
  }, 500);
}

/**
 * Эмбеддинги для набора текстов. Уже посчитанные тексты берутся из кеша.
 * Возвращает null, если AI не настроен — вызывающая сторона переходит на keyword-поиск.
 */
export async function embedTexts(texts: string[]): Promise<number[][] | null> {
  if (!hasAI() || texts.length === 0) return null;

  const cache = await loadCache();
  const missing = texts.filter((t) => !cache[hash(t)]);

  if (missing.length > 0) {
    const client = aiClient();
    if (!client) return null;
    const unique = Array.from(new Set(missing));

    for (let i = 0; i < unique.length; i += 10) {
      const batch = unique.slice(i, i + 10);
      try {
        const response = await client.embeddings.create({
          model: EMBED_MODEL,
          input: batch,
          encoding_format: 'float',
        });
        response.data.forEach((entry, index) => {
          const text = batch[index];
          if (text && entry.embedding) cache[hash(text)] = entry.embedding as number[];
        });
      } catch {
        // сеть/лимиты — работаем без эмбеддингов для этого батча
        return null;
      }
    }
    schedulePersist();
  }

  return texts.map((t) => cache[hash(t)] ?? []);
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || !b.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}
