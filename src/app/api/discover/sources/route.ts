import { NextResponse } from 'next/server';
import { requireDiscoveryAdmin } from '@/lib/user/server';
import {
  deleteSource,
  getAllSources,
  getSourceHealth,
  saveSource,
  type SourceInput,
} from '@/lib/discovery/registry';
import { publicSource } from '@/lib/discovery/public';

export const dynamic = 'force-dynamic';

/** Список источников + здоровье. */
export async function GET(request: Request) {
  const denied = await requireDiscoveryAdmin(request);
  if (denied) return denied;
  try {
    const [sources, health] = await Promise.all([getAllSources(), getSourceHealth()]);
    return NextResponse.json({
      sources: sources.map((source) => ({ ...publicSource(source), health: health[source.id] ?? null })),
    });
  } catch (error) {
    return NextResponse.json(
      { error: error instanceof Error ? error.message : 'Failed to load sources' },
      { status: 500 }
    );
  }
}

/** Создать или изменить источник (PUT/POST). */
async function save(request: Request) {
  const denied = await requireDiscoveryAdmin(request);
  if (denied) return denied;
  let body: SourceInput | null = null;
  try {
    body = (await request.json()) as SourceInput;
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  if (!body || typeof body !== 'object') {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }
  const result = await saveSource(body);
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ source: publicSource(result.source) });
}

export async function POST(request: Request) {
  return save(request);
}

export async function PUT(request: Request) {
  return save(request);
}

export async function DELETE(request: Request) {
  const denied = await requireDiscoveryAdmin(request);
  if (denied) return denied;
  let id = new URL(request.url).searchParams.get('id')?.trim() ?? '';
  if (!id) {
    try {
      const body = (await request.json()) as { id?: string };
      id = typeof body.id === 'string' ? body.id.trim() : '';
    } catch {
      // no body
    }
  }
  if (!id) return NextResponse.json({ error: 'id is required' }, { status: 400 });
  const result = await deleteSource(id);
  if ('error' in result) return NextResponse.json({ error: result.error }, { status: 400 });
  return NextResponse.json({ ok: true });
}
