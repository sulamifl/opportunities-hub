'use client';

import { useLocale, useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { Bookmark, Calendar, ExternalLink, Globe2, MapPin, Clock } from 'lucide-react';
import { daysUntilDeadline, isExpiredDeadline, localizeOpportunity } from '@/lib/catalog/filter';
import type { Opportunity } from '@/types';

interface Props {
  opportunity: Opportunity;
  isSaved: boolean;
  onSave: () => void;
  onUnsave: () => void;
  isAuthenticated: boolean;
}

function intlLocale(locale: string): string {
  if (locale === 'ru') return 'ru-RU';
  if (locale === 'kz') return 'kk-KZ';
  return 'en-US';
}

export default function OpportunityCard({ opportunity, isSaved, onSave, onUnsave, isAuthenticated }: Props) {
  const locale = useLocale();
  const t = useTranslations('catalog');
  const { title, description } = localizeOpportunity(opportunity, locale);

  const days = daysUntilDeadline(opportunity.deadline);
  const expired = isExpiredDeadline(opportunity.deadline);
  const deadlineText = !opportunity.deadline
    ? t('noDeadline')
    : new Date(`${opportunity.deadline.slice(0, 10)}T00:00:00Z`).toLocaleDateString(intlLocale(locale), {
        month: 'short',
        day: 'numeric',
        year: 'numeric',
        timeZone: 'UTC',
      });

  const typeLabel = t(`types.${opportunity.opportunity_type ?? 'other'}` as 'types.all');
  const costLabel =
    opportunity.cost_type && opportunity.cost_type !== 'unknown'
      ? t(`costs.${opportunity.cost_type}` as 'costs.all')
      : null;
  const formatLabel = t(opportunity.format as 'online' | 'offline' | 'hybrid');

  const ageText =
    opportunity.age_min != null || opportunity.age_max != null
      ? opportunity.age_min != null && opportunity.age_max != null
        ? `${opportunity.age_min}–${opportunity.age_max}`
        : opportunity.age_min != null
          ? `${opportunity.age_min}+`
          : `≤ ${opportunity.age_max}`
      : null;

  const handleSaveClick = () => {
    if (!isAuthenticated) {
      window.dispatchEvent(new CustomEvent('opphub:open-auth', { detail: { mode: 'login' } }));
      return;
    }
    if (isSaved) onUnsave();
    else onSave();
  };

  return (
    <article className="glass glass-lg card-hover opp-card p-4 sm:p-6 flex flex-col gap-3 sm:gap-4 transition-all hover-lift">
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-1.5 sm:gap-2 mb-2 flex-wrap">
            <span className="badge-gold text-[11px] sm:text-[12px]">{typeLabel}</span>
            <span className="badge-violet text-[11px] sm:text-[12px]">{formatLabel}</span>
            {opportunity.category && (
              <span className="text-[11px] sm:text-[12px] px-2 py-0.5 rounded-full" style={{ background: 'var(--surface)', color: 'var(--fg-dim)', border: '1px solid var(--border)' }}>
                {opportunity.category}
              </span>
            )}
            {costLabel && (
              <span className="badge-green text-[11px] sm:text-[12px]">{costLabel}</span>
            )}
            {opportunity.international && (
              <span className="text-[11px] sm:text-[12px] inline-flex items-center gap-1 px-2 py-0.5 rounded-full" style={{ background: 'var(--info-soft)', color: 'var(--fg)' }}>
                <Globe2 className="w-3 h-3" /> {t('international')}
              </span>
            )}
          </div>
          <h3 className="font-bold text-[16px] sm:text-[18px] leading-tight" style={{ color: 'var(--fg)' }}>
            <Link href={`/opportunities/${opportunity.id}`} className="no-underline hover:underline" style={{ color: 'inherit' }}>
              {title}
            </Link>
          </h3>
          {opportunity.organizer && (
            <p className="text-[12px] mt-1" style={{ color: 'var(--muted)' }}>{opportunity.organizer}</p>
          )}
        </div>
        <button
          type="button"
          onClick={handleSaveClick}
          className="w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center transition-all active-press shrink-0 cursor-pointer"
          style={{
            background: isSaved ? 'var(--accent)' : 'var(--surface)',
            border: isSaved ? 'none' : '1px solid var(--border)',
            color: isSaved ? 'var(--on-accent)' : 'var(--fg-dim)',
          }}
          aria-label={isSaved ? t('saved') : t('save')}
          title={isAuthenticated ? (isSaved ? t('saved') : t('save')) : t('signInToSave')}
        >
          <Bookmark className="w-4 h-4" fill={isSaved ? 'currentColor' : 'none'} />
        </button>
      </div>

      <p className="text-[14px] leading-relaxed line-clamp-3" style={{ color: 'var(--fg-dim)' }}>
        {description}
      </p>

      <div className="flex flex-col gap-1.5 text-[13px]" style={{ color: 'var(--muted)' }}>
        <div className="flex items-center gap-2">
          <Calendar className="w-3.5 h-3.5 shrink-0" />
          <span style={{ color: expired ? 'var(--danger)' : days !== null && days <= 7 ? 'var(--accent)' : undefined }}>
            {t('deadline')}: {deadlineText}
            {!expired && days !== null && days >= 0 && (
              <> · {days === 0 ? t('today') : t('daysLeft', { days })}</>
            )}
            {expired && <> · {t('past')}</>}
          </span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {opportunity.country && (
            <span className="inline-flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{opportunity.country}</span>
          )}
          {ageText && (
            <span className="inline-flex items-center gap-1"><Clock className="w-3.5 h-3.5" />{t('age')}: {ageText} {t('years')}</span>
          )}
          {opportunity.grade_min != null && (
            <span>{opportunity.grade_min}{opportunity.grade_max ? `–${opportunity.grade_max}` : '+'}</span>
          )}
        </div>
      </div>

      <div className="flex items-center gap-2 mt-auto">
        <Link
          href={`/opportunities/${opportunity.id}`}
          className="btn-gold flex-1 justify-center inline-flex items-center gap-2 no-underline text-center"
        >
          {t('viewDetails')}
        </Link>
        {opportunity.link && (
          <a
            href={opportunity.link}
            target="_blank"
            rel="noopener noreferrer"
            className="w-11 h-11 rounded-full flex items-center justify-center shrink-0 no-underline transition-all"
            style={{ background: 'var(--surface)', color: 'var(--fg-dim)', border: '1px solid var(--border)' }}
            title={t('officialLink')}
            aria-label={t('officialLink')}
          >
            <ExternalLink className="w-4 h-4" />
          </a>
        )}
      </div>
    </article>
  );
}
