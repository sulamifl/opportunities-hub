'use client';

import { useEffect, useMemo, useState } from 'react';
import { Link } from '@/i18n/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { useAuth } from '@/hooks/useAuth';
import { useCourses } from '@/hooks/useCourses';
import { useFavorites } from '@/hooks/useFavorites';
import { useTracker, type TrackerStatus } from '@/hooks/useTracker';
import { useNotifications } from '@/hooks/useNotifications';
import { apiFetch } from '@/lib/api-client';
import { daysUntilDeadline, isExpiredDeadline, localizeOpportunity } from '@/lib/catalog/filter';
import OpportunityCard from '@/components/opportunities/OpportunityCard';
import type { Opportunity } from '@/types';
import {
  Bell,
  Bookmark,
  CalendarClock,
  Check,
  ExternalLink,
  GraduationCap,
  Loader2,
  Settings,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';

interface RecommendationItem {
  opportunity: Opportunity;
  score: number;
  reasons: string[];
}

const STATUSES: TrackerStatus[] = ['interested', 'planning', 'applied', 'accepted', 'rejected'];

const STATUS_STYLE: Record<TrackerStatus, { bg: string; color: string }> = {
  interested: { bg: 'var(--accent-soft)', color: 'var(--accent)' },
  planning: { bg: 'var(--info-soft)', color: 'var(--info)' },
  applied: { bg: 'var(--info-soft)', color: 'var(--info)' },
  accepted: { bg: 'var(--success-soft)', color: 'var(--success)' },
  rejected: { bg: 'var(--danger-soft)', color: 'var(--danger)' },
};

function formatDate(value: string | null | undefined, locale: string): string {
  if (!value) return '—';
  const date = new Date(value.length <= 10 ? `${value}T00:00:00Z` : value);
  if (Number.isNaN(date.getTime())) return value;
  const tag = locale === 'ru' ? 'ru-RU' : locale === 'kz' ? 'kk-KZ' : 'en-US';
  return date.toLocaleDateString(tag, { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

export default function DashboardPage() {
  const t = useTranslations('dashboard');
  const tt = useTranslations('tracker');
  const tn = useTranslations('notifications');
  const tc = useTranslations('catalog');
  const locale = useLocale();
  const { user, profile, isAuthenticated } = useAuth();
  const { courses, enrollments, fetchEnrollments } = useCourses();
  const { favorites, isFavorite, toggleFavorite, removeFavorite } = useFavorites(Boolean(user));
  const { entries, loading: trackerLoading, error: trackerError, setStatus, removeEntry } = useTracker(Boolean(user));
  const { notifications, unread, markRead, markAllRead } = useNotifications(Boolean(user));

  const [recommendations, setRecommendations] = useState<RecommendationItem[]>([]);
  const [recLoading, setRecLoading] = useState(false);
  const [recError, setRecError] = useState<string | null>(null);
  const [notesDraft, setNotesDraft] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    if (user) void fetchEnrollments(user.id);
  }, [user, fetchEnrollments]);

  useEffect(() => {
    if (!isAuthenticated) {
      setRecommendations([]);
      return;
    }
    let cancelled = false;
    const loadRecommendations = async () => {
      setRecLoading(true);
      setRecError(null);
      try {
        const response = await apiFetch('/api/recommendations', {
          method: 'POST',
          body: JSON.stringify({ profile: profile ?? {}, limit: 4 }),
        });
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data?.error || `HTTP ${response.status}`);
        if (!cancelled) setRecommendations(Array.isArray(data.items) ? (data.items as RecommendationItem[]) : []);
      } catch (error) {
        if (!cancelled) setRecError(error instanceof Error ? error.message : 'Failed to load recommendations');
      } finally {
        if (!cancelled) setRecLoading(false);
      }
    };
    void loadRecommendations();
    return () => {
      cancelled = true;
    };
  }, [isAuthenticated, profile]);

  useEffect(() => {
    setNotesDraft((prev) => {
      const next = { ...prev };
      for (const entry of entries) {
        if (!(entry.opportunity_id in next)) next[entry.opportunity_id] = entry.notes ?? '';
      }
      return next;
    });
  }, [entries]);

  const enrolledCourses = useMemo(
    () => courses.filter((c) => enrollments.some((e) => e.course_id === c.id)),
    [courses, enrollments]
  );

  const trackedOpportunities = useMemo(() => {
    const map = new Map<string, Opportunity>();
    for (const entry of entries) if (entry.opportunity) map.set(entry.opportunity.id, entry.opportunity);
    for (const fav of favorites) if (fav.opportunity) map.set(fav.opportunity.id, fav.opportunity);
    return map;
  }, [entries, favorites]);

  const upcoming = useMemo(() => {
    return [...trackedOpportunities.values()]
      .filter((o) => o.deadline && !isExpiredDeadline(o.deadline))
      .map((o) => ({ opportunity: o, days: daysUntilDeadline(o.deadline) ?? 999 }))
      .filter((item) => item.days >= 0 && item.days <= 30)
      .sort((a, b) => a.days - b.days)
      .slice(0, 5);
  }, [trackedOpportunities]);

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4 sm:px-6" style={{ background: 'var(--bg)' }}>
        <div className="glass glass-xl p-6 sm:p-10 text-center max-w-md">
          <h1 className="font-display text-xl sm:text-2xl font-bold mb-2" style={{ color: 'var(--fg)' }}>{t('title')}</h1>
          <p className="text-[14px] mb-5" style={{ color: 'var(--fg-dim)' }}>{t('signInPrompt')}</p>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('opphub:open-auth', { detail: { mode: 'login' } }))}
            className="btn-gold inline-flex items-center justify-center px-6 py-2.5 cursor-pointer"
          >
            {t('signInAction')}
          </button>
        </div>
      </div>
    );
  }

  const flash = (text: string) => {
    setMessage(text);
    window.setTimeout(() => setMessage(null), 2500);
  };

  const handleStatusChange = async (opportunityId: string, status: TrackerStatus) => {
    setBusyId(opportunityId);
    const result = await setStatus(opportunityId, status, notesDraft[opportunityId]);
    if (result.error) flash(result.error);
    setBusyId(null);
  };

  const handleSaveNotes = async (opportunityId: string, status: TrackerStatus) => {
    setBusyId(opportunityId);
    const result = await setStatus(opportunityId, status, notesDraft[opportunityId] ?? '');
    setBusyId(null);
    if (result.error) flash(result.error);
    else flash(tt('saved'));
  };

  const handleRemoveEntry = async (opportunityId: string) => {
    setBusyId(opportunityId);
    const result = await removeEntry(opportunityId);
    setBusyId(null);
    if (result.error) flash(result.error);
  };

  return (
    <div className="min-h-screen pt-[88px] sm:pt-[100px] px-4 sm:px-6 pb-16" style={{ background: 'var(--bg)' }}>
      <div className="max-w-[1200px] mx-auto">
        <div className="flex flex-wrap items-end justify-between gap-4 mb-7">
          <div>
            <div className="text-[11px] sm:text-[12px] font-semibold uppercase tracking-[0.15em] mb-1" style={{ color: 'var(--accent)' }}>
              Opp Hub
            </div>
            <h1 className="font-display text-[clamp(1.75rem,5vw,2.75rem)] font-bold mb-1" style={{ color: 'var(--fg)' }}>
              {t('title')}
            </h1>
            <p className="text-[14px]" style={{ color: 'var(--fg-dim)' }}>
              {profile?.full_name ? `${profile.full_name} · ` : ''}{t('welcome')}
            </p>
          </div>
          <Link href="/profile" className="inline-flex items-center gap-2 px-4 py-2 rounded-full text-[13px] font-semibold no-underline" style={{ background: 'var(--surface)', color: 'var(--fg)', border: '1px solid var(--border)' }}>
            <Settings className="w-4 h-4" /> {t('profile')}
          </Link>
        </div>

        {message && (
          <div className="glass p-3 mb-4 text-[13px]" style={{ color: 'var(--accent)' }}>{message}</div>
        )}

        <div className="grid gap-5 lg:grid-cols-[1fr_340px] items-start">
          {/* Main column */}
          <div className="flex flex-col gap-5">
            {/* Recommendations */}
            <section className="glass p-5 sm:p-6" style={{ borderRadius: 'var(--radius-lg)' }}>
              <div className="flex items-center justify-between gap-3 mb-1">
                <h2 className="font-bold text-[18px] inline-flex items-center gap-2" style={{ color: 'var(--fg)' }}>
                  <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} /> {t('recommendations')}
                </h2>
                <Link href="/opportunities" className="text-[13px] no-underline" style={{ color: 'var(--accent)' }}>
                  {tc('title')} →
                </Link>
              </div>
              <p className="text-[13px] mb-4" style={{ color: 'var(--fg-dim)' }}>{t('recommendationsHint')}</p>

              {recLoading ? (
                <div className="flex items-center gap-2 text-[13px]" style={{ color: 'var(--muted)' }}>
                  <Loader2 className="w-4 h-4 animate-spin" /> {t('recommendations')}…
                </div>
              ) : recError ? (
                <p className="text-[13px]" style={{ color: 'var(--danger)' }}>{recError}</p>
              ) : recommendations.length === 0 ? (
                <p className="text-[13px]" style={{ color: 'var(--fg-dim)' }}>{t('recommendationsEmpty')}</p>
              ) : (
                <div className="grid gap-4 md:grid-cols-2">
                  {recommendations.map((rec) => (
                    <OpportunityCard
                      key={rec.opportunity.id}
                      opportunity={rec.opportunity}
                      isSaved={isFavorite(rec.opportunity.id)}
                      onSave={() => { void toggleFavorite(rec.opportunity); flash(tc('saved')); }}
                      onUnsave={() => { void toggleFavorite(rec.opportunity); }}
                      isAuthenticated={isAuthenticated}
                    />
                  ))}
                </div>
              )}
            </section>

            {/* Application tracker board */}
            <section className="glass p-5 sm:p-6" style={{ borderRadius: 'var(--radius-lg)' }} id="tracker">
              <h2 className="font-bold text-[18px] mb-1" style={{ color: 'var(--fg)' }}>{t('tracker')}</h2>
              <p className="text-[13px] mb-4" style={{ color: 'var(--fg-dim)' }}>{tt('subtitle')}</p>

              {trackerError && <p className="text-[13px] mb-3" style={{ color: 'var(--danger)' }}>{trackerError}</p>}

              {trackerLoading && entries.length === 0 ? (
                <div className="flex items-center gap-2 text-[13px]" style={{ color: 'var(--muted)' }}>
                  <Loader2 className="w-4 h-4 animate-spin" /> …
                </div>
              ) : entries.length === 0 ? (
                <div className="text-center py-4">
                  <p className="text-[14px] font-semibold mb-1" style={{ color: 'var(--fg)' }}>{tt('empty')}</p>
                  <p className="text-[13px] mb-4" style={{ color: 'var(--fg-dim)' }}>{tt('emptyHint')}</p>
                  <Link href="/opportunities" className="btn-gold inline-flex items-center gap-2 no-underline">
                    {t('savedOpportunities')}
                  </Link>
                </div>
              ) : (
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {STATUSES.map((status) => {
                    const group = entries.filter((entry) => entry.status === status);
                    return (
                      <div key={status} className="rounded-[var(--radius-md)] p-3" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                        <div className="flex items-center justify-between mb-2.5">
                          <span className="text-[12px] font-semibold px-2.5 py-1 rounded-full" style={{ background: STATUS_STYLE[status].bg, color: STATUS_STYLE[status].color }}>
                            {tt(`status.${status}`)}
                          </span>
                          <span className="text-[12px]" style={{ color: 'var(--muted)' }}>{group.length}</span>
                        </div>
                        {group.length === 0 ? (
                          <p className="text-[12px]" style={{ color: 'var(--muted)' }}>—</p>
                        ) : (
                          <div className="flex flex-col gap-3">
                            {group.map((entry) => {
                              const opp = entry.opportunity;
                              const localized = opp ? localizeOpportunity(opp, locale) : null;
                              const busy = busyId === entry.opportunity_id;
                              return (
                                <div key={entry.id} className="rounded-[var(--radius-sm)] p-3" style={{ background: 'var(--bg)', border: '1px solid var(--border)' }}>
                                  <Link
                                    href={`/opportunities/${entry.opportunity_id}`}
                                    className="block text-[13px] font-semibold no-underline leading-snug mb-1"
                                    style={{ color: 'var(--fg)' }}
                                  >
                                    {localized?.title ?? opp?.title ?? entry.opportunity_id}
                                  </Link>
                                  {opp?.deadline && (
                                    <div className="text-[11px] mb-2" style={{ color: 'var(--muted)' }}>
                                      {tc('deadline')}: {formatDate(opp.deadline, locale)}
                                    </div>
                                  )}
                                  <label className="block text-[11px] mb-1" style={{ color: 'var(--muted)' }} htmlFor={`notes-${entry.id}`}>
                                    {tt('notes')}
                                  </label>
                                  <textarea
                                    id={`notes-${entry.id}`}
                                    rows={2}
                                    value={notesDraft[entry.opportunity_id] ?? ''}
                                    onChange={(event) => setNotesDraft((prev) => ({ ...prev, [entry.opportunity_id]: event.target.value }))}
                                    placeholder={tt('notesPlaceholder')}
                                    className="glass-input w-full text-[12px] mb-2"
                                  />
                                  <div className="flex items-center gap-1.5 flex-wrap">
                                    <select
                                      value={entry.status}
                                      disabled={busy}
                                      onChange={(event) => handleStatusChange(entry.opportunity_id, event.target.value as TrackerStatus)}
                                      className="text-[11px] rounded-[var(--radius-sm)] px-2 py-1.5 cursor-pointer"
                                      style={{ background: 'var(--surface)', color: 'var(--fg)', border: '1px solid var(--border)' }}
                                      aria-label={tt('update')}
                                    >
                                      {STATUSES.map((s) => (
                                        <option key={s} value={s}>{tt(`status.${s}`)}</option>
                                      ))}
                                    </select>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => handleSaveNotes(entry.opportunity_id, entry.status)}
                                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-[var(--radius-sm)] text-[11px] font-semibold cursor-pointer disabled:opacity-50"
                                      style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}
                                    >
                                      {busy ? <Loader2 className="w-3 h-3 animate-spin" /> : <Check className="w-3 h-3" />}
                                      {tt('save')}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => handleRemoveEntry(entry.opportunity_id)}
                                      className="inline-flex items-center gap-1 px-2 py-1.5 rounded-[var(--radius-sm)] text-[11px] cursor-pointer disabled:opacity-50 ml-auto"
                                      style={{ background: 'transparent', color: 'var(--muted)', border: '1px solid var(--border)' }}
                                    >
                                      <Trash2 className="w-3 h-3" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Saved opportunities */}
            <section className="glass p-5 sm:p-6" style={{ borderRadius: 'var(--radius-lg)' }} id="saved">
              <h2 className="font-bold text-[18px] mb-4 inline-flex items-center gap-2" style={{ color: 'var(--fg)' }}>
                <Bookmark className="w-4 h-4" style={{ color: 'var(--accent)' }} /> {t('saved')}
              </h2>
              {favorites.length === 0 ? (
                <p className="text-[13px]" style={{ color: 'var(--fg-dim)' }}>{t('noSaved')}</p>
              ) : (
                <div className="flex flex-col gap-3">
                  {favorites.map((fav) => {
                    const opp = fav.opportunity;
                    if (!opp) return null;
                    const loc = localizeOpportunity(opp, locale);
                    return (
                      <div key={fav.opportunity_id} className="flex items-start justify-between gap-3 py-2" style={{ borderBottom: '1px solid var(--border)' }}>
                        <div className="min-w-0">
                          <Link href={`/opportunities/${opp.id}`} className="text-[14px] font-semibold no-underline" style={{ color: 'var(--fg)' }}>
                            {loc.title}
                          </Link>
                          <div className="text-[12px] mt-1" style={{ color: 'var(--muted)' }}>
                            {tc('deadline')}: {formatDate(opp.deadline, locale)}
                            {opp.country ? ` · ${opp.country}` : ''}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {opp.link && (
                            <a href={opp.link} target="_blank" rel="noopener noreferrer" className="w-8 h-8 rounded-full flex items-center justify-center no-underline" style={{ background: 'var(--surface)', color: 'var(--fg-dim)', border: '1px solid var(--border)' }} title={tc('officialLink')}>
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => removeFavorite(opp.id)}
                            className="w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
                            style={{ background: 'transparent', color: 'var(--muted)', border: '1px solid var(--border)' }}
                            aria-label={tc('reset')}
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Courses (existing feature kept) */}
            <section className="glass p-5 sm:p-6" style={{ borderRadius: 'var(--radius-lg)' }}>
              <h2 className="font-bold text-[18px] mb-4 inline-flex items-center gap-2" style={{ color: 'var(--fg)' }}>
                <GraduationCap className="w-4 h-4" style={{ color: 'var(--accent)' }} /> {t('myCourses')}
              </h2>
              {enrolledCourses.length > 0 ? (
                <div className="flex flex-col gap-3">
                  {enrolledCourses.map((course) => {
                    const enrollment = enrollments.find((e) => e.course_id === course.id);
                    const pct = enrollment?.progress_percent || 0;
                    return (
                      <div key={course.id} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 py-2">
                        <div className="min-w-0">
                          <strong className="text-[14px]" style={{ color: 'var(--fg)' }}>{course.title}</strong>
                          <div className="text-[12px]" style={{ color: 'var(--muted)' }}>{pct}%</div>
                        </div>
                        <div className="w-full sm:w-[160px]">
                          <div className="progress-bar"><div className="progress-fill" style={{ width: `${pct}%`, background: pct === 100 ? 'var(--success)' : '' }} /></div>
                        </div>
                        <Link href={`/courses/${course.id}`} className="rounded-full px-4 py-1.5 text-[12px] font-semibold no-underline text-center" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>
                          {pct === 100 ? 'Review' : 'Continue'}
                        </Link>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <p className="text-[13px]" style={{ color: 'var(--fg-dim)' }}>{t('emptyCourses')}</p>
              )}
            </section>
          </div>

          {/* Sidebar */}
          <aside className="flex flex-col gap-5">
            {/* Profile summary */}
            <section className="glass p-5" style={{ borderRadius: 'var(--radius-lg)' }}>
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-bold text-[16px]" style={{ color: 'var(--fg)' }}>{t('profile')}</h2>
                <Link href="/profile" className="text-[12px] no-underline" style={{ color: 'var(--accent)' }}>✎</Link>
              </div>
              <div className="text-[13px] space-y-1.5" style={{ color: 'var(--fg-dim)' }}>
                <div><strong style={{ color: 'var(--fg)' }}>{profile?.full_name || user?.email || '—'}</strong></div>
                <div>
                  {profile?.age ? `${profile.age} · ` : ''}
                  {profile?.grade ? `grade/course ${profile.grade}` : ''}
                </div>
                {(profile?.country_of_residence || profile?.country) && (
                  <div>{profile.country_of_residence || profile.country}</div>
                )}
                {(profile?.interests?.length ?? 0) > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {profile!.interests.slice(0, 8).map((interest) => (
                      <span key={interest} className="text-[11px] px-2 py-0.5 rounded-full" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
                        {interest}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Deadlines */}
            <section className="glass p-5" style={{ borderRadius: 'var(--radius-lg)' }}>
              <h2 className="font-bold text-[16px] mb-3 inline-flex items-center gap-2" style={{ color: 'var(--fg)' }}>
                <CalendarClock className="w-4 h-4" style={{ color: 'var(--accent)' }} /> {t('deadlines')}
              </h2>
              {upcoming.length === 0 ? (
                <p className="text-[13px]" style={{ color: 'var(--fg-dim)' }}>{t('noDeadlines')}</p>
              ) : (
                <ul className="space-y-2.5">
                  {upcoming.map(({ opportunity, days }) => {
                    const loc = localizeOpportunity(opportunity, locale);
                    return (
                      <li key={opportunity.id} className="text-[13px]">
                        <Link href={`/opportunities/${opportunity.id}`} className="no-underline" style={{ color: 'var(--fg)' }}>
                          <span className="font-semibold" style={{ color: days <= 7 ? 'var(--accent)' : 'var(--fg)' }}>
                            {days === 0 ? tc('today') : tc('daysLeft', { days })}
                          </span>
                          {' — '}{loc.title}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Notifications */}
            <section className="glass p-5" style={{ borderRadius: 'var(--radius-lg)' }} id="notifications">
              <div className="flex items-center justify-between gap-2 mb-3">
                <h2 className="font-bold text-[16px] inline-flex items-center gap-2" style={{ color: 'var(--fg)' }}>
                  <Bell className="w-4 h-4" style={{ color: 'var(--accent)' }} /> {tn('title')}
                  {unread > 0 && (
                    <span className="text-[10px] px-1.5 py-0.5 rounded-full font-bold" style={{ background: 'var(--accent)', color: 'var(--on-accent)' }}>{unread}</span>
                  )}
                </h2>
                {unread > 0 && (
                  <button type="button" onClick={() => void markAllRead()} className="text-[11px] underline cursor-pointer" style={{ color: 'var(--accent)', background: 'transparent', border: 'none' }}>
                    {tn('markAllRead')}
                  </button>
                )}
              </div>
              {notifications.length === 0 ? (
                <p className="text-[13px]" style={{ color: 'var(--fg-dim)' }}>{tn('empty')}</p>
              ) : (
                <ul className="flex flex-col gap-2.5">
                  {notifications.slice(0, 12).map((n) => {
                    const days = n.deadline ? daysUntilDeadline(n.deadline) : null;
                    const title = n.type === 'new_match'
                      ? tn('newMatchTitle', { title: n.opportunity_title || n.title })
                      : days === 0
                        ? tn('deadlineToday', { title: n.opportunity_title || n.title })
                        : days !== null && days > 0
                          ? tn('deadlineTitle', { days, title: n.opportunity_title || n.title })
                          : n.title;
                    const body = n.type === 'new_match'
                      ? tn('newMatchBody')
                      : n.deadline ? tn('deadlineBody', { date: formatDate(n.deadline, locale) }) : n.body;
                    return (
                      <li
                        key={n.id}
                        className="rounded-[var(--radius-sm)] p-3"
                        style={{
                          background: n.is_read ? 'transparent' : 'var(--surface)',
                          border: '1px solid var(--border)',
                        }}
                      >
                        <div className="text-[13px] font-medium leading-snug" style={{ color: 'var(--fg)' }}>{title}</div>
                        {body && <div className="text-[12px] mt-0.5" style={{ color: 'var(--fg-dim)' }}>{body}</div>}
                        <div className="flex items-center gap-3 mt-2 text-[12px]">
                          {n.link && (
                            <Link href={n.link.replace(/^\/[a-z]{2}(?=\/)/, '')} className="no-underline font-semibold" style={{ color: 'var(--accent)' }} onClick={() => { if (!n.is_read) void markRead(n.id); }}>
                              {tn('open')} →
                            </Link>
                          )}
                          {!n.is_read && (
                            <button type="button" onClick={() => void markRead(n.id)} className="cursor-pointer" style={{ background: 'transparent', border: 'none', color: 'var(--muted)' }}>
                              {tn('markRead')}
                            </button>
                          )}
                        </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          </aside>
        </div>
      </div>
    </div>
  );
}
