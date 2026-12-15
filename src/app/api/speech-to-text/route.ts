import { NextResponse } from 'next/server';
import OpenAI from 'openai';

function getOpenAI(): OpenAI | null {
  const key = process.env.OPENAI_API_KEY;
  if (!key || key === 'your-openai-key') return null;
  return new OpenAI({ apiKey: key });
}

export async function POST(request: Request) {
  try {
    const openai = getOpenAI();
    if (!openai) {
      return NextResponse.json({ error: 'OpenAI API key is not configured' }, { status: 503 });
    }

    const formData = await request.formData();
    const audioFile = formData.get('audio') as File;

    if (!audioFile) {
      return NextResponse.json({ error: 'No audio file provided' }, { status: 400 });
    }

    const transcription = await openai.audio.transcriptions.create({
      file: audioFile,
      model: 'whisper-1',
    });

    return NextResponse.json({ text: transcription.text });
  } catch (error: any) {
    console.error('Speech-to-text error:', error);
    const message = error?.message || 'Failed to transcribe audio';
    const status = error?.status || 500;
    return NextResponse.json(
      { error: message },
      { status }
    );
  }
}
