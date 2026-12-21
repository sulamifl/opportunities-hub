'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/hooks/useAuth';
import { useOpportunities } from '@/hooks/useOpportunities';
import { useFavorites } from '@/hooks/useFavorites';
import { filterOpportunities, type CatalogFilters } from '@/lib/catalog/filter';
import OpportunityCard from './OpportunityCard';
import OpportunityFilters from './OpportunityFilters';
import { SkeletonGrid } from '@/components/layout/Skeleton';
import { Search, SlidersHorizontal, RefreshCw } from 'lucide-react';

export default function OpportunityList() {
  const t = useTranslations('catalog');
  const { user, isAuthenticated } = useAuth();
  const { opportunities, loading, error, refresh } = useOpportunities();
  const { favorites, isFavorite, toggleFavorite } = useFavorites(Boolean(user));
  const [filters, setFilters] = useState<CatalogFilters>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [showMobileFilters, setShowMobileFilters] = useState(false);

  const filtered = useMemo(() => {
    const effective: CatalogFilters = { ...filters, query: searchQuery.trim() || undefined };
    return filterOpportunities(opportunities, effective);
  }, [opportunities, filters, searchQuery]);

  const handleReset = () => {
    setFilters({});
    setSearchQuery('');
  };

  const handleToggleSave = async (opportunityId: string) => {
    const opp = opportunities.find((o) => o.id === opportunityId);
    if (!opp) return;
    await toggleFavorite(opp);
  };

  if (loading) {
    return (
      <div className="min-h-screen pt-[88px] sm:pt-[100px] px-4 sm:px-6 pb-16" style={{ background: 'var(--bg)' }}>
        <div className="max-w-[1200px] mx-auto">
          <div className="h-8 w-64 rounded shimmer mb-8" />
          <div className="grid gap-5 lg:grid-cols-[260px_1fr]">
            <div className="h-[400px] rounded shimmer" />
            <SkeletonGrid count={6} />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pt-[88px] sm:pt-[100px] px-4 sm:px-6 pb-16" style={{ background: 'var(--bg)' }}>
      <div className="max-w-[1200px] mx-auto">
        {/* Header */}
        <div className="mb-6 sm:mb-8" data-reveal>
          <div className="text-[11px] sm:text-[12px] font-bold uppercase tracking-[0.15em] mb-2" style={{ color: 'var(--accent)' }}>
            {t('eyebrow')}
          </div>
          <h2 className="font-display text-[clamp(1.85rem,5vw,3rem)] font-black mb-2" style={{ color: 'var(--fg)' }}>
            <span className="gradient-text">{t('title')}</span>
          </h2>
          <p className="max-w-[640px] text-[14px] sm:text-[16px]" style={{ color: 'var(--fg-dim)' }}>
            {t('subtitle')}
          </p>
        </div>

        {/* Search + mobile filter toggle */}
        <div className="flex items-center gap-3 mb-6">
          <div className="relative flex-1 max-w-lg">
            <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4" style={{ color: 'var(--muted)' }} />
            <input
              type="search"
              placeholder={t('searchPlaceholder')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="glass-input w-full pl-10"
              aria-label={t('searchPlaceholder')}
            />
          </div>
          <button
            type="button"
            onClick={() => setShowMobileFilters(!showMobileFilters)}
            className="lg:hidden w-11 h-11 rounded-full flex items-center justify-center active-press shrink-0 cursor-pointer"
            style={{ background: 'var(--surface)', color: 'var(--fg)' }}
            aria-label="Toggle filters"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>

        {error && (
          <div className="glass p-4 sm:p-5 mb-5 flex flex-col sm:flex-row sm:items-center gap-3 justify-between" style={{ borderRadius: 'var(--radius-lg)', borderColor: 'var(--danger)' }}>
            <div>
              <p className="font-semibold text-[14px]" style={{ color: 'var(--fg)' }}>{t('errorTitle')}</p>
              <p className="text-[13px]" style={{ color: 'var(--fg-dim)' }}>{error}</p>
            </div>
            <button type="button" onClick={() => refresh()} className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-[13px] font-semibold cursor-pointer" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
              <RefreshCw className="w-3.5 h-3.5" /> {t('retry')}
            </button>
          </div>
        )}

        <div className="grid gap-5 lg:grid-cols-[260px_1fr] items-start">
          <div className={`${showMobileFilters ? 'block' : 'hidden'} lg:block`}>
            <OpportunityFilters
              filters={filters}
              onChange={setFilters}
              opportunities={opportunities}
              onReset={handleReset}
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-4">
              <span className="text-[13px] sm:text-[14px]" style={{ color: 'var(--muted)' }}>
                {t('found', { count: filtered.length })}
              </span>
              {(searchQuery || Object.keys(filters).length > 0) && (
                <button type="button" onClick={handleReset} className="text-[13px] underline cursor-pointer" style={{ color: 'var(--accent)', background: 'transparent', border: 'none' }}>
                  {t('reset')}
                </button>
              )}
            </div>

            {filtered.length > 0 ? (
              <div className="grid gap-4 sm:gap-5 grid-cols-1 md:grid-cols-2 stagger-children">
                {filtered.map((opportunity) => (
                  <OpportunityCard
                    key={opportunity.id}
                    opportunity={opportunity}
                    isSaved={isFavorite(opportunity.id)}
                    onSave={() => handleToggleSave(opportunity.id)}
                    onUnsave={() => handleToggleSave(opportunity.id)}
                    isAuthenticated={isAuthenticated}
                  />
                ))}
              </div>
            ) : (
              <div className="glass p-6 sm:p-10 text-center" style={{ borderRadius: 'var(--radius-lg)' }}>
                <p className="text-[16px] sm:text-[18px] font-semibold mb-1" style={{ color: 'var(--fg)' }}>{t('noResults')}</p>
                <p className="text-[13px] sm:text-[14px] mb-4" style={{ color: 'var(--fg-dim)' }}>{t('noResultsHint')}</p>
                <button type="button" onClick={handleReset} className="btn-gold inline-flex items-center justify-center px-5 py-2 cursor-pointer">
                  {t('reset')}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
