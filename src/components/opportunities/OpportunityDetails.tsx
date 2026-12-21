'use client';

import { useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import {
  ArrowLeft,
  Bookmark,
  Calendar,
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Globe2,
  MapPin,
  Building2,
  Languages,
  Wallet,
  AlertCircle,
  Loader2,
} from 'lucide-react';
import { daysUntilDeadline, isExpiredDeadline, localizeOpportunity } from '@/lib/catalog/filter';
import { useAuth } from '@/hooks/useAuth';
import { useFavorites } from '@/hooks/useFavorites';
import { TRACKER_STATUS_LIST, useTracker, type TrackerStatus } from '@/hooks/useTracker';
import type { Opportunity } from '@/types';

interface Props {
  opportunity: Opportunity | null;
  locale: string;
}

function intlLocale(locale: string): string {
  if (locale === 'ru') return 'ru-RU';
  if (locale === 'kz') return 'kk-KZ';
  return 'en-US';
}

function formatDate(value: string | null | undefined, locale: string): string {
  if (!value) return '—';
  const date = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(intlLocale(locale), { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
}

function openAuth() {
  window.dispatchEvent(new CustomEvent('opphub:open-auth', { detail: { mode: 'login' } }));
}

export default function OpportunityDetails({ opportunity, locale }: Props) {
  const t = useTranslations('catalog');
  const tt = useTranslations('tracker');
  const { user, isAuthenticated } = useAuth();
  const { isFavorite, toggleFavorite } = useFavorites(Boolean(user));
  const { entries, getEntry, setStatus, removeEntry } = useTracker(Boolean(user));

  const entry = opportunity ? getEntry(opportunity.id) : null;
  const [notes, setNotes] = useState(entry?.notes ?? '');
  const [notesSaved, setNotesSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setNotes(entry?.notes ?? '');
  }, [entry?.notes]);

  const localized = useMemo(
    () => (opportunity ? localizeOpportunity(opportunity, locale) : null),
    [opportunity, locale]
  );

  if (!opportunity || !localized) {
    return (
      <div className="min-h-screen pt-[120px] px-4 pb-16 flex items-start justify-center" style={{ background: 'var(--bg)' }}>
        <div className="glass p-8 text-center max-w-md" style={{ borderRadius: 'var(--radius-lg)' }}>
          <AlertCircle className="w-8 h-8 mx-auto mb-3" style={{ color: 'var(--accent)' }} />
          <h1 className="font-display text-2xl font-bold mb-2" style={{ color: 'var(--fg)' }}>{t('notFound')}</h1>
          <p className="text-[14px] mb-5" style={{ color: 'var(--fg-dim)' }}>{t('notFoundHint')}</p>
          <Link href="/opportunities" className="btn-gold inline-flex items-center gap-2 no-underline">
            <ArrowLeft className="w-4 h-4" /> {t('backToCatalog')}
          </Link>
        </div>
      </div>
    );
  }

  const expired = isExpiredDeadline(opportunity.deadline);
  const days = daysUntilDeadline(opportunity.deadline);
  const typeLabel = t(`types.${opportunity.opportunity_type ?? 'other'}` as 'types.all');
  const formatLabel = t(opportunity.format as 'online' | 'offline' | 'hybrid');
  const costLabel =
    opportunity.cost_type && opportunity.cost_type !== 'unknown'
      ? t(`costs.${opportunity.cost_type}` as 'costs.all')
      : t('unknownCost');
  const ageText =
    opportunity.age_min != null || opportunity.age_max != null
      ? opportunity.age_min != null && opportunity.age_max != null
        ? `${opportunity.age_min}–${opportunity.age_max} ${t('years')}`
        : opportunity.age_min != null
          ? `${t('age')}: ${opportunity.age_min}+`
          : `${t('age')}: ≤ ${opportunity.age_max}`
      : '—';
  const gradeText =
    opportunity.grade_min != null || opportunity.grade_max != null
      ? `${opportunity.grade_min ?? 1}${opportunity.grade_max != null ? `–${opportunity.grade_max}` : '+'}`
      : null;
  const saved = isFavorite(opportunity.id);

  const handleSave = async () => {
    if (!isAuthenticated) return openAuth();
    await toggleFavorite(opportunity);
  };

  const handleStatus = async (status: TrackerStatus) => {
    if (!isAuthenticated) return openAuth();
    setError(null);
    setBusy(true);
    const result = await setStatus(opportunity.id, status, notes);
    if (result.error) setError(result.error);
    setBusy(false);
  };

  const handleSaveNotes = async () => {
    if (!isAuthenticated) return openAuth();
    if (!entry) {
      // если статус ещё не выбран — начнём с «Интересно»
      await handleStatus('interested');
      return;
    }
    setError(null);
    setBusy(true);
    const result = await setStatus(opportunity.id, entry.status as TrackerStatus, notes);
    setBusy(false);
    if (result.error) setError(result.error);
    else {
      setNotesSaved(true);
      window.setTimeout(() => setNotesSaved(false), 2000);
    }
  };

  const handleRemove = async () => {
    setBusy(true);
    await removeEntry(opportunity.id);
    setBusy(false);
  };

  return (
    <div className="min-h-screen pt-[88px] sm:pt-[100px] px-4 sm:px-6 pb-16" style={{ background: 'var(--bg)' }}>
      <div className="max-w-[1100px] mx-auto">
        <Link href="/opportunities" className="inline-flex items-center gap-2 text-[13px] no-underline mb-5" style={{ color: 'var(--fg-dim)' }}>
          <ArrowLeft className="w-4 h-4" /> {t('backToCatalog')}
        </Link>

        <div className="glass glass-xl p-5 sm:p-8 mb-5" style={{ borderRadius: 'var(--radius-lg)' }} data-reveal>
          <div className="flex flex-wrap items-center gap-2 mb-3">
            <span className="badge-gold text-[12px]">{typeLabel}</span>
            <span className="badge-violet text-[12px]">{formatLabel}</span>
            {opportunity.category && (
              <span className="text-[12px] px-2.5 py-1 rounded-full" style={{ background: 'var(--surface)', color: 'var(--fg-dim)', border: '1px solid var(--border)' }}>
                {opportunity.category}
              </span>
            )}
            {opportunity.international && (
              <span className="inline-flex items-center gap-1 text-[12px] px-2.5 py-1 rounded-full" style={{ background: 'var(--info-soft)', color: 'var(--fg)' }}>
                <Globe2 className="w-3.5 h-3.5" /> {t('international')}
              </span>
            )}
            {opportunity.is_featured && (
              <span className="inline-flex items-center gap-1 text-[12px] px-2.5 py-1 rounded-full" style={{ background: 'var(--success-soft)', color: 'var(--fg)' }}>
                <CheckCircle2 className="w-3.5 h-3.5" /> {t('source')}: {opportunity.source ?? 'Opp Hub'}
              </span>
            )}
          </div>

          <h1 className="font-display text-[clamp(1.5rem,4vw,2.4rem)] font-bold leading-tight mb-3" style={{ color: 'var(--fg)' }}>
            {localized.title}
          </h1>

          <div className="flex flex-wrap gap-x-5 gap-y-2 text-[13px] sm:text-[14px] mb-5" style={{ color: 'var(--fg-dim)' }}>
            {opportunity.organizer && (
              <span className="inline-flex items-center gap-1.5"><Building2 className="w-4 h-4" />{opportunity.organizer}</span>
            )}
            {opportunity.country && (
              <span className="inline-flex items-center gap-1.5"><MapPin className="w-4 h-4" />{opportunity.country}</span>
            )}
            <span className="inline-flex items-center gap-1.5" style={{ color: expired ? 'var(--danger)' : days !== null && days <= 7 ? 'var(--accent)' : undefined }}>
              <Calendar className="w-4 h-4" />
              {t('deadline')}: {formatDate(opportunity.deadline, locale)}
              {opportunity.deadline && !expired && days !== null && (
                <> · {days === 0 ? t('today') : t('daysLeft', { days })}</>
              )}
              {expired && <> · {t('past')}</>}
            </span>
          </div>

          {expired && (
            <div className="mb-4 flex items-center gap-2 text-[13px] px-3 py-2 rounded-[var(--radius-sm)]" style={{ background: 'var(--danger-soft)', color: 'var(--danger)' }}>
              <AlertCircle className="w-4 h-4" /> {t('expiredNotice')}
            </div>
          )}

          <div className="flex flex-col sm:flex-row gap-3">
            {opportunity.link && (
              <a
                href={opportunity.link}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-gold inline-flex items-center justify-center gap-2 no-underline flex-1 sm:flex-none sm:px-8"
              >
                {t('apply')} <ExternalLink className="w-4 h-4" />
              </a>
            )}
            <button
              type="button"
              onClick={handleSave}
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-[var(--radius-sm)] font-semibold text-[14px] cursor-pointer transition-all"
              style={{
                background: saved ? 'var(--accent)' : 'var(--surface)',
                color: saved ? 'var(--on-accent)' : 'var(--fg)',
                border: saved ? 'none' : '1px solid var(--border)',
              }}
            >
              <Bookmark className="w-4 h-4" fill={saved ? 'currentColor' : 'none'} />
              {saved ? t('saved') : isAuthenticated ? t('save') : t('signInToSave')}
            </button>
          </div>
        </div>

        <div className="grid gap-5 lg:grid-cols-[1fr_320px] items-start">
          {/* Main content */}
          <div className="flex flex-col gap-5">
            <section className="glass p-5 sm:p-6" style={{ borderRadius: 'var(--radius-lg)' }} data-reveal>
              <h2 className="font-bold text-[18px] mb-3" style={{ color: 'var(--fg)' }}>{t('about')}</h2>
              <p className="text-[14px] sm:text-[15px] leading-relaxed whitespace-pre-line" style={{ color: 'var(--fg-dim)' }}>
                {localized.description}
              </p>
              {localized.translated && (
                <p className="mt-3 text-[12px] inline-flex items-center gap-1.5" style={{ color: 'var(--muted)' }}>
                  <Languages className="w-3.5 h-3.5" /> {opportunity.title}
                </p>
              )}

              {opportunity.requirements.length > 0 && (
                <div className="mt-5">
                  <h3 className="font-semibold text-[14px] mb-2" style={{ color: 'var(--fg)' }}>{t('requirements')}</h3>
                  <ul className="list-disc pl-5 text-[14px] space-y-1" style={{ color: 'var(--fg-dim)' }}>
                    {opportunity.requirements.map((req, i) => <li key={i}>{req}</li>)}
                  </ul>
                </div>
              )}

              {opportunity.benefits.length > 0 && (
                <div className="mt-5">
                  <h3 className="font-semibold text-[14px] mb-2" style={{ color: 'var(--fg)' }}>{t('benefits')}</h3>
                  <ul className="list-disc pl-5 text-[14px] space-y-1" style={{ color: 'var(--fg-dim)' }}>
                    {opportunity.benefits.map((benefit, i) => <li key={i}>{benefit}</li>)}
                  </ul>
                </div>
              )}

              {(opportunity.documents?.length ?? 0) > 0 && (
                <div className="mt-5">
                  <h3 className="font-semibold text-[14px] mb-2 inline-flex items-center gap-1.5" style={{ color: 'var(--fg)' }}>
                    <FileText className="w-4 h-4" /> {t('documents')}
                  </h3>
                  <ul className="list-disc pl-5 text-[14px] space-y-1" style={{ color: 'var(--fg-dim)' }}>
                    {opportunity.documents!.map((doc, i) => <li key={i}>{doc}</li>)}
                  </ul>
                </div>
              )}

              {(opportunity.tags?.length ?? 0) > 0 && (
                <div className="mt-5 flex flex-wrap gap-2">
                  {opportunity.tags!.map((tag, i) => (
                    <span key={i} className="text-[12px] px-2.5 py-1 rounded-full" style={{ background: 'var(--surface)', color: 'var(--fg-dim)', border: '1px solid var(--border)' }}>
                      #{tag}
                    </span>
                  ))}
                </div>
              )}
            </section>

            {/* Application tracker */}
            <section className="glass p-5 sm:p-6" style={{ borderRadius: 'var(--radius-lg)' }} id="tracker" data-reveal>
              <h2 className="font-bold text-[18px] mb-1" style={{ color: 'var(--fg)' }}>{tt('title')}</h2>
              <p className="text-[13px] mb-4" style={{ color: 'var(--fg-dim)' }}>{tt('subtitle')}</p>

              {!isAuthenticated ? (
                <button type="button" onClick={openAuth} className="btn-gold inline-flex items-center gap-2 cursor-pointer">
                  {tt('signIn')}
                </button>
              ) : (
                <div>
                  <div className="flex flex-wrap gap-2 mb-4">
                    {TRACKER_STATUS_LIST.map((status) => {
                      const active = entry?.status === status;
                      return (
                        <button
                          key={status}
                          type="button"
                          disabled={busy}
                          onClick={() => handleStatus(status)}
                          className="px-3.5 py-2 rounded-full text-[13px] font-medium cursor-pointer transition-all disabled:opacity-60"
                          style={{
                            background: active ? 'var(--accent)' : 'var(--surface)',
                            color: active ? 'var(--on-accent)' : 'var(--fg-dim)',
                            border: active ? 'none' : '1px solid var(--border)',
                          }}
                        >
                          {tt(`status.${status}`)}
                        </button>
                      );
                    })}
                  </div>

                  <label className="block text-[13px] font-semibold mb-1.5" style={{ color: 'var(--fg-dim)' }} htmlFor="tracker-notes">
                    {tt('notes')}
                  </label>
                  <textarea
                    id="tracker-notes"
                    rows={3}
                    value={notes}
                    onChange={(e) => { setNotes(e.target.value); setNotesSaved(false); }}
                    placeholder={tt('notesPlaceholder')}
                    className="glass-input w-full mb-3"
                  />
                  <div className="flex flex-wrap items-center gap-3">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={handleSaveNotes}
                      className="btn-gold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60"
                    >
                      {busy && <Loader2 className="w-4 h-4 animate-spin" />}
                      {entry ? tt('update') : tt('addToTracker')}
                    </button>
                    {entry && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={handleRemove}
                        className="px-4 py-2 rounded-[var(--radius-sm)] text-[13px] cursor-pointer"
                        style={{ background: 'transparent', color: 'var(--fg-dim)', border: '1px solid var(--border)' }}
                      >
                        {tt('remove')}
                      </button>
                    )}
                    {notesSaved && <span className="text-[13px]" style={{ color: 'var(--success)' }}>{tt('saved')}</span>}
                    {error && <span className="text-[13px]" style={{ color: 'var(--danger)' }}>{error}</span>}
                  </div>
                </div>
              )}
            </section>
          </div>

          {/* Sidebar meta */}
          <aside className="glass p-5 sm:p-6 flex flex-col gap-3.5" style={{ borderRadius: 'var(--radius-lg)' }} data-reveal>
            <h2 className="font-bold text-[16px]" style={{ color: 'var(--fg)' }}>{t('detailsTitle')}</h2>
            <MetaRow icon={<Wallet className="w-4 h-4" />} label={t('costLabel')} value={costLabel} />
            <MetaRow icon={<Globe2 className="w-4 h-4" />} label={t('language')} value={(opportunity.language ?? '—').toUpperCase()} />
            <MetaRow icon={<Clock className="w-4 h-4" />} label={t('age')} value={ageText} />
            {gradeText && <MetaRow icon={<CheckCircle2 className="w-4 h-4" />} label={t('gradeLabel')} value={gradeText} />}
            <MetaRow icon={<MapPin className="w-4 h-4" />} label={t('country')} value={opportunity.country ?? (opportunity.format === 'online' ? t('online') : '—')} />
            <MetaRow icon={<Calendar className="w-4 h-4" />} label={t('deadline')} value={formatDate(opportunity.deadline, locale)} />
            {opportunity.organizer && <MetaRow icon={<Building2 className="w-4 h-4" />} label={t('organizer')} value={opportunity.organizer} />}
            {opportunity.source && <MetaRow icon={<CheckCircle2 className="w-4 h-4" />} label={t('source')} value={opportunity.source} />}
            {opportunity.last_checked_at && (
              <MetaRow icon={<Clock className="w-4 h-4" />} label={t('lastChecked')} value={formatDate(opportunity.last_checked_at, locale)} />
            )}
            {opportunity.citizenship && opportunity.citizenship.length > 0 && (
              <MetaRow icon={<Globe2 className="w-4 h-4" />} label={t('citizenshipLabel')} value={opportunity.citizenship.join(', ')} />
            )}
            {opportunity.allowed_countries && opportunity.allowed_countries.length > 0 && (
              <MetaRow icon={<Globe2 className="w-4 h-4" />} label={t('allowedCountriesLabel')} value={opportunity.allowed_countries.join(', ')} />
            )}
            {opportunity.link && (
              <a
                href={opportunity.link}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-[var(--radius-sm)] text-[13px] font-semibold no-underline"
                style={{ background: 'var(--surface)', color: 'var(--fg)', border: '1px solid var(--border)' }}
              >
                {t('officialLink')} <ExternalLink className="w-4 h-4" />
              </a>
            )}
          </aside>
        </div>
      </div>
    </div>
  );
}

function MetaRow({ icon, label, value }: { icon: React.ReactNode; label: string; value: string }) {
  return (
    <div className="flex items-start gap-2.5 text-[13px]">
      <span className="mt-0.5 shrink-0" style={{ color: 'var(--muted)' }}>{icon}</span>
      <div className="min-w-0">
        <div className="text-[11px] uppercase tracking-wide" style={{ color: 'var(--muted)' }}>{label}</div>
        <div style={{ color: 'var(--fg)' }}>{value}</div>
      </div>
    </div>
  );
}
