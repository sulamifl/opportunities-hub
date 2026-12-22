import { NextResponse } from 'next/server';
import { requireDiscoveryAdmin } from '@/lib/user/server';
import { deleteDraft, reviewDraft, updateDraft, type DraftEditPatch } from '@/lib/discovery/store';
import type { CostType, OpportunityType } from '@/lib/discovery/extract';

export const dynamic = 'force-dynamic';

const TYPES: OpportunityType[] = ['olympiad', 'hackathon', 'scholarship', 'program', 'course', 'contest', 'other'];
const COSTS: CostType[] = ['free', 'paid', 'partial', 'unknown'];
const FORMATS = ['online', 'offline', 'hybrid'];

function asStringList(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  return value.map((v) => String(v ?? '').trim()).filter(Boolean).slice(0, 12);
}

function asIntOrNull(value: unknown): number | null | undefined {
  if (value === undefined) return undefined;
  if (value === null || value === '') return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return undefined;
  return Math.max(0, Math.min(99, Math.round(n)));
}

/** Ручная правка черновика/публикации модератором (до или после approve). */
function parseEditPatch(raw: Record<string, unknown>): DraftEditPatch {
  const patch: DraftEditPatch = {};
  const str = (value: unknown) => (typeof value === 'string' ? value : undefined);

  const title = str(raw.title);
  if (title !== undefined) patch.title = title;
  const description = str(raw.description);
  if (description !== undefined) patch.description = description;
  const category = str(raw.category);
  if (category !== undefined) patch.category = category;
  if (typeof raw.opportunityType === 'string' && TYPES.includes(raw.opportunityType as OpportunityType)) {
    patch.opportunityType = raw.opportunityType as OpportunityType;
  }
  if (typeof raw.format === 'string' && FORMATS.includes(raw.format)) patch.format = raw.format;
  const gradeMin = asIntOrNull(raw.gradeMin);
  if (gradeMin !== undefined) patch.gradeMin = gradeMin === null ? null : Math.min(12, Math.max(1, gradeMin));
  const gradeMax = asIntOrNull(raw.gradeMax);
  if (gradeMax !== undefined) patch.gradeMax = gradeMax === null ? null : Math.min(12, Math.max(1, gradeMax));
  const ageMin = asIntOrNull(raw.ageMin);
  if (ageMin !== undefined) patch.ageMin = ageMin === null ? null : Math.min(99, Math.max(8, ageMin));
  const ageMax = asIntOrNull(raw.ageMax);
  if (ageMax !== undefined) patch.ageMax = ageMax === null ? null : Math.min(99, Math.max(8, ageMax));
  if (raw.deadline !== undefined) {
    patch.deadline = raw.deadline === null ? null : String(raw.deadline).trim();
  }
  const requirements = asStringList(raw.requirements);
  if (requirements) patch.requirements = requirements;
  const benefits = asStringList(raw.benefits);
  if (benefits) patch.benefits = benefits;
  const documents = asStringList(raw.documents);
  if (documents) patch.documents = documents;
  if (raw.organizer !== undefined) patch.organizer = raw.organizer === null ? null : String(raw.organizer).slice(0, 160);
  if (raw.country !== undefined) patch.country = raw.country === null ? null : String(raw.country).slice(0, 80);
  if (typeof raw.costType === 'string' && COSTS.includes(raw.costType as CostType)) {
    patch.costType = raw.costType as CostType;
  }
  if (typeof raw.language === 'string') patch.language = raw.language;
  if (typeof raw.international === 'boolean') patch.international = raw.international;
  const tags = asStringList(raw.tags);
  if (tags) patch.tags = tags;
  if (typeof raw.link === 'string') patch.link = raw.link.trim();
  for (const key of ['titleEn', 'titleRu', 'titleKz', 'descriptionEn', 'descriptionRu', 'descriptionKz'] as const) {
    if (raw[key] !== undefined) {
      patch[key] = raw[key] === null ? null : String(raw[key]).slice(0, key.startsWith('title') ? 200 : 2000);
    }
  }
  return patch;
}

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireDiscoveryAdmin(request);
  if (denied) return denied;

  const { id } = await params;

  let body: Record<string, unknown> = {};
  try {
    const parsed = await request.json();
    body = parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {};
  } catch {
    return NextResponse.json({ error: 'Invalid JSON body' }, { status: 400 });
  }

  // 1) Модерация: { action: 'approve' | 'reject' }
  if (body.action !== undefined) {
    const action = body.action;
    if (action !== 'approve' && action !== 'reject') {
      return NextResponse.json({ error: 'action must be "approve" or "reject"' }, { status: 400 });
    }
    const result = await reviewDraft(id, action);
    if ('error' in result) {
      return NextResponse.json({ error: result.error }, { status: 404 });
    }
    return NextResponse.json({ draft: result.draft });
  }

  // 2) Ручная правка полей: { patch: {...} } или плоский объект полей
  const rawPatch =
    body.patch && typeof body.patch === 'object' ? (body.patch as Record<string, unknown>) : body;
  const patch = parseEditPatch(rawPatch);
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: 'No editable fields provided' }, { status: 400 });
  }
  const result = await updateDraft(id, patch);
  if ('error' in result) {
    return NextResponse.json({ error: result.error }, { status: 404 });
  }
  return NextResponse.json({ draft: result.draft });
}

export async function DELETE(
  request: Request,
  { params }: { params: Promise<{ id: string }> }
) {
  const denied = await requireDiscoveryAdmin(request);
  if (denied) return denied;

  const { id } = await params;
  const result = await deleteDraft(id);
  if ('error' in result) {
    return NextResponse.json({ error: result.error }, { status: 404 });
  }
  return NextResponse.json({ ok: true, id: result.id });
}
