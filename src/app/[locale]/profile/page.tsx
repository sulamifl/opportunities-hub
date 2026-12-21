'use client';

import { useEffect, useState } from 'react';
import { useTranslations, useLocale } from 'next-intl';
import { usePathname, useRouter } from '@/i18n/navigation';
import { useAuth } from '@/hooks/useAuth';
import { INTERESTS, GOALS, LANGUAGES } from '@/lib/constants';
import { Loader2, Save } from 'lucide-react';

const EDUCATION_LEVELS = [
  { value: 'school', key: 'levelSchool' },
  { value: 'student', key: 'levelStudent' },
  { value: 'graduate', key: 'levelGraduate' },
] as const;

const fieldClass = 'glass-input w-full';
const labelClass = 'block text-[13px] font-semibold mb-1.5';

export default function ProfilePage() {
  const t = useTranslations('profile');
  const locale = useLocale();
  const router = useRouter();
  const pathname = usePathname();
  const { profile, user, isAuthenticated, isLoading, updateProfile } = useAuth();

  const [fullName, setFullName] = useState('');
  const [age, setAge] = useState('');
  const [grade, setGrade] = useState('');
  const [educationLevel, setEducationLevel] = useState('');
  const [courseYear, setCourseYear] = useState('');
  const [country, setCountry] = useState('');
  const [citizenship, setCitizenship] = useState('');
  const [languages, setLanguages] = useState<string[]>([]);
  const [interests, setInterests] = useState<string[]>([]);
  const [goals, setGoals] = useState<string[]>([]);
  const [uiLanguage, setUiLanguage] = useState(locale);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<'idle' | 'saved' | 'error'>('idle');
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    if (!profile) return;
    setFullName(profile.full_name ?? '');
    setAge(profile.age ? String(profile.age) : '');
    setGrade(profile.grade ? String(profile.grade) : '');
    setEducationLevel(profile.education_level ?? '');
    setCourseYear(profile.course_year ? String(profile.course_year) : '');
    setCountry(profile.country_of_residence ?? profile.country ?? '');
    setCitizenship(profile.citizenship ?? '');
    setLanguages(profile.languages ?? [profile.language ?? 'ru']);
    setInterests(profile.interests ?? []);
    setGoals(profile.goals ?? []);
    setUiLanguage(profile.language ?? locale);
  }, [profile, locale]);

  const toggle = (list: string[], setList: (next: string[]) => void, value: string, max?: number) => {
    if (list.includes(value)) setList(list.filter((item) => item !== value));
    else if (!max || list.length < max) setList([...list, value]);
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setStatus('idle');
    setErrorMessage('');
    const result = await updateProfile({
      full_name: fullName.trim(),
      age: age ? Number(age) : undefined,
      grade: grade ? Number(grade) : undefined,
      education_level: educationLevel || undefined,
      course_year: courseYear ? Number(courseYear) : undefined,
      country_of_residence: country.trim() || undefined,
      citizenship: citizenship.trim() || undefined,
      languages: languages.length > 0 ? languages : [locale],
      interests,
      goals,
      language: uiLanguage,
    });
    setSaving(false);
    if (result && 'error' in result && result.error) {
      setStatus('error');
      setErrorMessage(result.error.message || t('error'));
      return;
    }
    setStatus('saved');
    if (uiLanguage !== locale) {
      router.replace(pathname, { locale: uiLanguage });
    }
    window.setTimeout(() => setStatus('idle'), 2500);
  };

  if (isLoading) {
    return (
      <div className="min-h-screen pt-[120px] flex justify-center" style={{ background: 'var(--bg)' }}>
        <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--accent)' }} />
      </div>
    );
  }

  if (!isAuthenticated) {
    return (
      <div className="min-h-screen flex items-center justify-center px-4" style={{ background: 'var(--bg)' }}>
        <div className="glass glass-xl p-8 text-center max-w-md">
          <h1 className="font-display text-2xl font-bold mb-3" style={{ color: 'var(--fg)' }}>{t('title')}</h1>
          <p className="text-[14px] mb-5" style={{ color: 'var(--fg-dim)' }}>{t('signIn')}</p>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent('opphub:open-auth', { detail: { mode: 'login' } }))}
            className="btn-gold inline-flex items-center justify-center px-6 py-2.5 cursor-pointer"
          >
            {t('signIn')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen pt-[88px] sm:pt-[100px] px-4 sm:px-6 pb-16" style={{ background: 'var(--bg)' }}>
      <div className="max-w-[820px] mx-auto">
        <div className="mb-6">
          <div className="text-[11px] sm:text-[12px] font-semibold uppercase tracking-[0.15em] mb-1" style={{ color: 'var(--accent)' }}>
            Opp Hub
          </div>
          <h1 className="font-display text-[clamp(1.75rem,5vw,2.6rem)] font-bold mb-1" style={{ color: 'var(--fg)' }}>{t('title')}</h1>
          <p className="text-[14px]" style={{ color: 'var(--fg-dim)' }}>{t('subtitle')}</p>
        </div>

        <form onSubmit={handleSubmit} className="glass p-5 sm:p-7 flex flex-col gap-6" style={{ borderRadius: 'var(--radius-lg)' }}>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className={labelClass} htmlFor="profile-name" style={{ color: 'var(--fg-secondary)' }}>{t('fullName')}</label>
              <input id="profile-name" type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className={fieldClass} maxLength={120} />
            </div>
            <div>
              <label className={labelClass} htmlFor="profile-age" style={{ color: 'var(--fg-secondary)' }}>{t('age')}</label>
              <input id="profile-age" type="number" min={10} max={99} value={age} onChange={(e) => setAge(e.target.value)} className={fieldClass} placeholder="14–22" />
            </div>
            <div>
              <label className={labelClass} htmlFor="profile-grade" style={{ color: 'var(--fg-secondary)' }}>{t('grade')}</label>
              <input id="profile-grade" type="number" min={1} max={12} value={grade} onChange={(e) => setGrade(e.target.value)} className={fieldClass} placeholder="1–12" />
            </div>
            <div>
              <label className={labelClass} htmlFor="profile-edu" style={{ color: 'var(--fg-secondary)' }}>{t('educationLevel')}</label>
              <select id="profile-edu" value={educationLevel} onChange={(e) => setEducationLevel(e.target.value)} className={fieldClass} style={{ background: 'var(--surface)', color: 'var(--fg)' }}>
                <option value="">—</option>
                {EDUCATION_LEVELS.map((level) => (
                  <option key={level.value} value={level.value}>{t(level.key)}</option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass} htmlFor="profile-course" style={{ color: 'var(--fg-secondary)' }}>{t('courseYear')}</label>
              <input id="profile-course" type="number" min={1} max={8} value={courseYear} onChange={(e) => setCourseYear(e.target.value)} className={fieldClass} placeholder="1–6" />
            </div>
            <div>
              <label className={labelClass} htmlFor="profile-country" style={{ color: 'var(--fg-secondary)' }}>{t('country')}</label>
              <input id="profile-country" type="text" value={country} onChange={(e) => setCountry(e.target.value)} className={fieldClass} placeholder="Kazakhstan" maxLength={80} />
            </div>
            <div>
              <label className={labelClass} htmlFor="profile-citizenship" style={{ color: 'var(--fg-secondary)' }}>{t('citizenship')}</label>
              <input id="profile-citizenship" type="text" value={citizenship} onChange={(e) => setCitizenship(e.target.value)} className={fieldClass} placeholder="Kazakhstan" maxLength={80} />
            </div>
            <div>
              <label className={labelClass} htmlFor="profile-language" style={{ color: 'var(--fg-secondary)' }}>{t('language')}</label>
              <select id="profile-language" value={uiLanguage} onChange={(e) => setUiLanguage(e.target.value)} className={fieldClass} style={{ background: 'var(--surface)', color: 'var(--fg)' }}>
                {LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>{lang.flag} {lang.name}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="text-[13px] font-semibold mb-2" style={{ color: 'var(--fg-secondary)' }}>{t('languages')}</div>
            <div className="flex flex-wrap gap-2">
              {LANGUAGES.map((lang) => {
                const active = languages.includes(lang.code);
                return (
                  <button
                    key={lang.code}
                    type="button"
                    onClick={() => toggle(languages, setLanguages, lang.code)}
                    className="px-4 py-2 rounded-full text-[13px] font-medium cursor-pointer transition-all"
                    style={{
                      background: active ? 'var(--accent)' : 'var(--surface)',
                      color: active ? '#0a0a0f' : 'var(--fg-dim)',
                      border: active ? 'none' : '1px solid var(--border)',
                    }}
                  >
                    {lang.flag} {lang.name}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-[13px] font-semibold mb-1" style={{ color: 'var(--fg-secondary)' }}>{t('interests')}</div>
            <div className="text-[12px] mb-2" style={{ color: 'var(--muted)' }}>{t('selectHint')}</div>
            <div className="flex flex-wrap gap-2">
              {INTERESTS.map((interest) => {
                const active = interests.includes(interest);
                return (
                  <button
                    key={interest}
                    type="button"
                    onClick={() => toggle(interests, setInterests, interest)}
                    className="px-3.5 py-1.5 rounded-full text-[12px] font-medium cursor-pointer transition-all"
                    style={{
                      background: active ? 'var(--accent)' : 'var(--surface)',
                      color: active ? '#0a0a0f' : 'var(--fg-dim)',
                      border: active ? 'none' : '1px solid var(--border)',
                    }}
                  >
                    {interest}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <div className="text-[13px] font-semibold mb-2" style={{ color: 'var(--fg-secondary)' }}>{t('goals')}</div>
            <div className="flex flex-wrap gap-2">
              {GOALS.map((goal) => {
                const active = goals.includes(goal);
                return (
                  <button
                    key={goal}
                    type="button"
                    onClick={() => toggle(goals, setGoals, goal, 3)}
                    className="px-3.5 py-1.5 rounded-full text-[12px] font-medium cursor-pointer transition-all"
                    style={{
                      background: active ? 'var(--accent)' : 'var(--surface)',
                      color: active ? '#0a0a0f' : 'var(--fg-dim)',
                      border: active ? 'none' : '1px solid var(--border)',
                    }}
                  >
                    {goal}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" disabled={saving} className="btn-gold inline-flex items-center gap-2 cursor-pointer disabled:opacity-60">
              {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
              {saving ? t('saving') : t('save')}
            </button>
            {status === 'saved' && <span className="text-[13px] font-medium" style={{ color: '#63b388' }}>{t('saved')}</span>}
            {status === 'error' && <span className="text-[13px] font-medium" style={{ color: '#e0a0a0' }}>{errorMessage || t('error')}</span>}
          </div>
        </form>
      </div>
    </div>
  );
}
