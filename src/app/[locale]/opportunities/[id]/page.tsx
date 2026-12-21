import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { getOpportunityById } from '@/lib/catalog/server';
import OpportunityDetails from '@/components/opportunities/OpportunityDetails';

export const dynamic = 'force-dynamic';

interface PageProps {
  params: Promise<{ locale: string; id: string }>;
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
  const { id } = await params;
  const opportunity = await getOpportunityById(decodeURIComponent(id)).catch(() => null);
  if (!opportunity) return { title: 'Opp Hub' };
  return {
    title: `${opportunity.title} — Opp Hub`,
    description: opportunity.description.slice(0, 160),
  };
}

export default async function OpportunityDetailsPage({ params }: PageProps) {
  const { locale, id } = await params;
  const opportunity = await getOpportunityById(decodeURIComponent(id)).catch(() => null);
  if (!opportunity) notFound();
  return <OpportunityDetails opportunity={opportunity} locale={locale} />;
}
