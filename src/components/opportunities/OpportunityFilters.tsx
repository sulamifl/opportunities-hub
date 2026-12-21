'use client';

import { useMemo } from 'react';
import { useTranslations } from 'next-intl';
import type { CatalogFilters } from '@/lib/catalog/filter';
import type { Opportunity } from '@/types';

interface Props {
  filters: CatalogFilters;
  onChange: (filters: CatalogFilters) => void;
  /** Каталог — чтобы собрать список стран из реальных данных */
  opportunities?: Opportunity[];
  onReset?: () => void;
}

const CATEGORY_OPTIONS = [
  'Programming',
  'STEM',
  'Science',
  'Business',
  'Academic',
  'Social Impact',
  'Languages',
  'Arts',
  'Sports',
  'Humanities',
  'Finance',
  'University Prep',
  'Other',
];

const TYPE_OPTIONS = ['olympiad', 'hackathon', 'scholarship', 'program', 'course', 'contest', 'other'] as const;
const FORMAT_OPTIONS = ['online', 'offline', 'hybrid'] as const;
const COST_OPTIONS = ['free', 'partial', 'paid', 'unknown'] as const;
const LANGUAGE_OPTIONS = [
  { value: 'ru', label: 'Русский' },
  { value: 'en', label: 'English' },
  { value: 'kz', label: 'Қазақша' },
];
const DEADLINE_OPTIONS = ['any', 'week', 'month', '3months', 'expired'] as const;
const SORT_OPTIONS = ['deadline', 'recent', 'relevance'] as const;

const selectClass =
  'w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-[var(--bg)] px-3 py-2.5 text-[14px] text-[var(--fg)]';
const labelClass = 'block text-[13px] font-semibold text-[var(--fg-secondary)] mb-1.5';

export default function OpportunityFilters({ filters, onChange, opportunities = [], onReset }: Props) {
  const t = useTranslations('filters');
  const tc = useTranslations('catalog');

  const countries = useMemo(() => {
    const set = new Set<string>();
    for (const o of opportunities) {
      if (o.country && o.country.trim()) set.add(o.country.trim());
      for (const c of o.allowed_countries ?? []) if (c.trim()) set.add(c.trim());
    }
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [opportunities]);

  const categories = useMemo(() => {
    const set = new Set<string>(CATEGORY_OPTIONS);
    for (const o of opportunities) if (o.category) set.add(o.category);
    return [...set];
  }, [opportunities]);

  const update = (patch: Partial<CatalogFilters>) => onChange({ ...filters, ...patch });
  const clear = () => {
    if (onReset) onReset();
    else onChange({});
  };

  const resetButton = (
    <button
      type="button"
      onClick={clear}
      className="w-full rounded-[var(--radius-sm)] border border-[var(--border)] bg-transparent px-4 py-2 text-[13px] font-medium text-[var(--fg)] transition-all hover:bg-[var(--surface-hover)] cursor-pointer"
    >
      {t('reset')}
    </button>
  );

  return (
    <aside className="sidebar rounded-[var(--radius-lg)] border border-[var(--border)] bg-[var(--surface)] p-5 sm:p-6 h-fit lg:sticky lg:top-[88px]">
      <h4 className="text-[14px] font-bold uppercase tracking-wider text-[var(--fg-muted)] mb-4">
        {t('title')}
      </h4>

      <div className="mb-4">
        <label className={labelClass} htmlFor="filter-type">{t('type')}</label>
        <select
          id="filter-type"
          value={filters.type || 'all'}
          onChange={(e) => update({ type: e.target.value === 'all' ? undefined : e.target.value })}
          className={selectClass}
        >
          <option value="all">{tc('types.all')}</option>
          {TYPE_OPTIONS.map((type) => (
            <option key={type} value={type}>{tc(`types.${type}`)}</option>
          ))}
        </select>
      </div>

      <div className="mb-4">
        <label className={labelClass} htmlFor="filter-category">{t('category')}</label>
        <select
          id="filter-category"
          value={filters.category || 'all'}
          onChange={(e) => update({ category: e.target.value === 'all' ? undefined : e.target.value })}
          className={selectClass}
        >
          <option value="all">{t('all')}</option>
          {categories.map((cat) => (
            <option key={cat} value={cat}>{cat}</option>
          ))}
        </select>
      </div>

      <div className="mb-4">
        <label className={labelClass} htmlFor="filter-country">{t('country')}</label>
        <select
          id="filter-country"
          value={filters.country || 'all'}
          onChange={(e) => update({ country: e.target.value === 'all' ? undefined : e.target.value })}
          className={selectClass}
        >
          <option value="all">{t('countryPlaceholder')}</option>
          <option value="International">{tc('international')}</option>
          <option value="Online">{tc('online')}</option>
          {countries.map((country) => (
            <option key={country} value={country}>{country}</option>
          ))}
        </select>
      </div>

      <label className="flex items-center gap-2 mb-4 text-[13px] cursor-pointer" style={{ color: 'var(--fg-secondary)' }}>
        <input
          type="checkbox"
          checked={filters.international === true}
          onChange={(e) => update({ international: e.target.checked ? true : undefined })}
          className="w-4 h-4 accent-[var(--accent)]"
        />
        {t('internationalOnly')}
      </label>

      <div className="mb-4">
        <label className={labelClass} htmlFor="filter-format">{t('format')}</label>
        <select
          id="filter-format"
          value={filters.format || 'all'}
          onChange={(e) => update({ format: e.target.value === 'all' ? undefined : e.target.value })}
          className={selectClass}
        >
          <option value="all">{t('all')}</option>
          {FORMAT_OPTIONS.map((fmt) => (
            <option key={fmt} value={fmt}>{tc(fmt)}</option>
          ))}
        </select>
      </div>

      <div className="mb-4">
        <label className={labelClass} htmlFor="filter-cost">{t('cost')}</label>
        <select
          id="filter-cost"
          value={filters.cost || 'all'}
          onChange={(e) => update({ cost: e.target.value === 'all' ? undefined : e.target.value })}
          className={selectClass}
        >
          <option value="all">{tc('costs.all')}</option>
          <option value="free_or_partial">{tc('costs.free_or_partial')}</option>
          {COST_OPTIONS.map((cost) => (
            <option key={cost} value={cost}>
              {cost === 'unknown' ? tc('unknownCost') : tc(`costs.${cost}`)}
            </option>
          ))}
        </select>
      </div>

      <div className="mb-4">
        <label className={labelClass} htmlFor="filter-language">{t('language')}</label>
        <select
          id="filter-language"
          value={filters.language || 'all'}
          onChange={(e) => update({ language: e.target.value === 'all' ? undefined : e.target.value })}
          className={selectClass}
        >
          <option value="all">{t('anyLanguage')}</option>
          {LANGUAGE_OPTIONS.map((lang) => (
            <option key={lang.value} value={lang.value}>{lang.label}</option>
          ))}
        </select>
      </div>

      <div className="grid grid-cols-2 gap-3 mb-4">
        <div>
          <label className={labelClass} htmlFor="filter-age">{t('age')}</label>
          <input
            id="filter-age"
            type="number"
            inputMode="numeric"
            min={8}
            max={99}
            placeholder={t('agePlaceholder')}
            value={filters.age ?? ''}
            onChange={(e) => update({ age: e.target.value ? Number(e.target.value) : undefined })}
            className={selectClass}
          />
        </div>
        <div>
          <label className={labelClass} htmlFor="filter-grade">{t('grade')}</label>
          <input
            id="filter-grade"
            type="number"
            inputMode="numeric"
            min={1}
            max={12}
            placeholder={t('gradePlaceholder')}
            value={filters.grade ?? ''}
            onChange={(e) => update({ grade: e.target.value ? Number(e.target.value) : undefined })}
            className={selectClass}
          />
        </div>
      </div>

      <div className="mb-4">
        <label className={labelClass} htmlFor="filter-deadline">{t('deadline')}</label>
        <select
          id="filter-deadline"
          value={filters.deadline || 'any'}
          onChange={(e) =>
            update({ deadline: e.target.value === 'any' ? undefined : (e.target.value as CatalogFilters['deadline']) })
          }
          className={selectClass}
        >
          {DEADLINE_OPTIONS.map((deadline) => (
            <option key={deadline} value={deadline}>{tc(`deadlines.${deadline}`)}</option>
          ))}
        </select>
      </div>

      <div className="mb-5">
        <label className={labelClass} htmlFor="filter-sort">{tc('sort.label')}</label>
        <select
          id="filter-sort"
          value={filters.sort || 'deadline'}
          onChange={(e) => update({ sort: e.target.value as CatalogFilters['sort'] })}
          className={selectClass}
        >
          {SORT_OPTIONS.map((sort) => (
            <option key={sort} value={sort}>{tc(`sort.${sort}`)}</option>
          ))}
        </select>
      </div>

      {resetButton}
    </aside>
  );
}
