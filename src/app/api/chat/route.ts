import { NextResponse } from 'next/server';
import { aiClient, hasAI, QWEN_MODEL } from '@/lib/ai/qwen';
import { formatContext, searchCatalog } from '@/lib/rag';

export const dynamic = 'force-dynamic';

interface ChatMessage {
  role: 'user' | 'assistant' | 'system';
  content: string;
}

interface Profile {
  grade?: number;
  interests?: string[];
  goals?: string[];
  country?: string;
}

export async function POST(request: Request) {
  try {
    if (!hasAI()) {
      return NextResponse.json({
        response: 'ИИ-ассистент пока не настроен. Добавьте QWEN_API_KEY или OPENAI_API_KEY в переменные окружения, чтобы общаться с Джарвисом.',
        message: 'ИИ-ассистент пока не настроен. Добавьте QWEN_API_KEY или OPENAI_API_KEY в переменные окружения.',
        sources: [],
      }, { status: 200 });
    }

    const { messages, profile } = (await request.json()) as {
      messages?: ChatMessage[];
      profile?: Profile;
    };

    if (!Array.isArray(messages) || messages.length === 0) {
      return NextResponse.json({ error: 'Messages are required' }, { status: 400 });
    }

    const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';

    // RAG: достаём из каталога только релевантные записи, а не весь список
    const retrieved = await searchCatalog(lastUserMessage, {
      topK: 5,
      grade: typeof profile?.grade === 'number' ? profile.grade : null,
    });
    const context = formatContext(retrieved);

    const systemPrompt = `Ты — Джарвис, AI-наставник платформы Opp Hub (образовательные возможности и асинхронные курсы для школьников Казахстана и СНГ).

Профиль ученика:
${profile ? `- Класс: ${profile.grade ?? 'не указан'}
- Интересы: ${profile.interests?.join(', ') || 'не указаны'}
- Цели: ${profile.goals?.join(', ') || 'не указаны'}
- Страна: ${profile.country ?? 'не указана'}` : 'Профиль недоступен'}

Каталог платформы (единственный источник фактов о возможностях и курсах):
${context}

Правила:
1. Рекомендуй только записи из каталога выше. Не придумывай названия, дедлайны и условия.
2. Если в каталоге нет подходящего — прямо скажи, что сейчас такого нет, и предложи, что есть близкого.
3. Для каждой рекомендации указывай название и, если есть, дедлайн.
4. Отвечай коротко и по делу, на языке ученика (русский/английский).`;

    const client = aiClient();
    if (!client) {
      return NextResponse.json({
        response: 'ИИ-ассистент временно недоступен.',
        message: 'ИИ-ассистент временно недоступен.',
        sources: [],
      }, { status: 503 });
    }
    const completion = await client.chat.completions.create({
      model: QWEN_MODEL,
      messages: [
        { role: 'system', content: systemPrompt },
        ...messages.filter((m) => m.role !== 'system').slice(-8),
      ],
      temperature: 0.4,
      max_tokens: 700,
    });

    const answer = completion.choices[0]?.message?.content?.trim() ?? '';

    return NextResponse.json({
      // `response` — поле, которое читает AssistantPanel
      response: answer,
      message: answer,
      sources: retrieved.map(({ doc, score, matchedBy }) => ({
        id: doc.id,
        type: doc.type,
        title: doc.title,
        link: doc.link ?? null,
        category: doc.category,
        deadline: doc.deadline ?? null,
        score: Number(score.toFixed(3)),
        matchedBy,
      })),
    });
  } catch (error) {
    console.error('Chat API error:', error);
    return NextResponse.json({ error: 'Failed to generate response' }, { status: 500 });
  }
}
