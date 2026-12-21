'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useAuth } from '@/hooks/useAuth';
import { useRouter } from '@/i18n/navigation';
import { INTERESTS, GOALS, GRADES } from '@/lib/constants';
import type { Profile } from '@/types';

const pillClass = 'tag-pill rounded-full px-4 sm:px-5 py-2.5 sm:py-3 text-[14px] sm:text-[15px] font-medium border-2 cursor-pointer transition-all font-sans';

export default function OnboardingPage() {
  const t = useTranslations('onboarding');
  const { updateProfile, isAuthenticated } = useAuth();
  const router = useRouter();
  const [step, setStep] = useState(0);
  const [grade, setGrade] = useState(0);
  const [selectedInterests, setSelectedInterests] = useState<string[]>([]);
  const [selectedGoals, setSelectedGoals] = useState<string[]>([]);
  const [age, setAge] = useState('');
  const [country, setCountry] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const steps = [
    {
      title: t('stepGrade'),
      sub: t('gradeHint'),
      render: () => (
        <div className="flex flex-wrap gap-2.5 justify-center">
          {GRADES.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGrade(g)}
              className={pillClass}
              style={{
                borderColor: grade === g ? 'var(--accent)' : 'var(--border)',
                background: grade === g ? 'var(--accent)' : 'transparent',
                color: grade === g ? 'var(--on-accent)' : 'var(--fg-dim)',
              }}
            >
              {t('gradeLabel')} {g}
            </button>
          ))}
        </div>
      ),
    },
    {
      title: t('stepInterests'),
      sub: t('interestsHint'),
      render: () => (
        <div className="flex flex-wrap gap-2.5 justify-center">
          {INTERESTS.map((i) => (
            <button
              key={i}
              type="button"
              onClick={() => setSelectedInterests((p) => (p.includes(i) ? p.filter((x) => x !== i) : [...p, i]))}
              className={pillClass}
              style={{
                borderColor: selectedInterests.includes(i) ? 'var(--accent)' : 'var(--border)',
                background: selectedInterests.includes(i) ? 'var(--accent)' : 'transparent',
                color: selectedInterests.includes(i) ? 'var(--on-accent)' : 'var(--fg-dim)',
                fontWeight: selectedInterests.includes(i) ? 600 : 500,
              }}
            >
              {i}
            </button>
          ))}
        </div>
      ),
    },
    {
      title: t('stepGoals'),
      sub: t('goalsHint'),
      render: () => (
        <div className="flex flex-wrap gap-2.5 justify-center">
          {GOALS.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() =>
                setSelectedGoals((p) => (p.includes(g) ? p.filter((x) => x !== g) : p.length < 3 ? [...p, g] : p))
              }
              className={pillClass}
              style={{
                borderColor: selectedGoals.includes(g) ? 'var(--accent)' : 'var(--border)',
                background: selectedGoals.includes(g) ? 'var(--accent)' : 'transparent',
                color: selectedGoals.includes(g) ? 'var(--on-accent)' : 'var(--fg-dim)',
                fontWeight: selectedGoals.includes(g) ? 600 : 500,
              }}
            >
              {g}
            </button>
          ))}
        </div>
      ),
    },
    {
      title: t('stepBasics'),
      sub: t('subtitle'),
      render: () => (
        <div className="grid gap-3 sm:grid-cols-2 text-left max-w-[420px] mx-auto">
          <div>
            <label className="block text-[13px] font-semibold mb-1.5" style={{ color: 'var(--fg-dim)' }} htmlFor="onboarding-age">
              {t('age')}
            </label>
            <input
              id="onboarding-age"
              type="number"
              min={10}
              max={99}
              value={age}
              onChange={(e) => setAge(e.target.value)}
              placeholder={t('agePlaceholder')}
              className="glass-input w-full"
            />
          </div>
          <div>
            <label className="block text-[13px] font-semibold mb-1.5" style={{ color: 'var(--fg-dim)' }} htmlFor="onboarding-country">
              {t('country')}
            </label>
            <input
              id="onboarding-country"
              type="text"
              value={country}
              onChange={(e) => setCountry(e.target.value)}
              placeholder={t('countryPlaceholder')}
              maxLength={80}
              className="glass-input w-full"
            />
          </div>
        </div>
      ),
    },
  ];

  const canProceed = () => {
    if (step === 0) return grade > 0;
    if (step === 1) return selectedInterests.length > 0;
    if (step === 2) return selectedGoals.length > 0;
    return true;
  };

  const handleComplete = async () => {
    setLoading(true);
    setError('');
    const updates: Partial<Profile> = {
      grade,
      interests: selectedInterests,
      goals: selectedGoals,
    };
    if (age) updates.age = Number(age);
    if (country.trim()) updates.country_of_residence = country.trim();
    const result = await updateProfile(updates);
    setLoading(false);
    if (result && 'error' in result && result.error) {
      setError(result.error.message || 'Could not save profile');
      return;
    }
    router.push('/dashboard');
  };

  const handleNext = () => {
    if (step < steps.length - 1) setStep(step + 1);
    else void handleComplete();
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4 sm:px-6 py-24 sm:py-0" style={{ background: 'var(--bg)' }}>
      <div className="glass glass-xl max-w-[560px] w-full p-6 sm:p-10 md:p-12 text-center">
        {/* Dots */}
        <div className="flex justify-center gap-2 sm:gap-2.5 mb-5 sm:mb-7">
          {steps.map((_, i) => (
            <span
              key={i}
              className="h-2 rounded transition-all"
              style={{
                width: i === step ? '24px' : '8px',
                background: i <= step ? 'var(--accent)' : 'var(--border)',
                borderRadius: i === step ? '4px' : '50%',
              }}
            />
          ))}
        </div>

        <h2 className="font-display text-[1.5rem] sm:text-[2rem] font-bold mb-2" style={{ color: 'var(--fg)' }}>
          {steps[step].title}
        </h2>
        <p className="mb-5 sm:mb-7 text-[14px] sm:text-[16px]" style={{ color: 'var(--fg-dim)' }}>
          {steps[step].sub}
        </p>
        {steps[step].render()}

        {error && (
          <p className="mt-4 text-[13px]" style={{ color: 'var(--danger)' }}>{error}</p>
        )}

        <div className="flex gap-2 sm:gap-3 justify-center mt-5 sm:mt-7">
          {step > 0 && (
            <button
              type="button"
              onClick={() => setStep(step - 1)}
              className="rounded-full px-4 sm:px-6 py-2.5 sm:py-3 text-[14px] sm:text-[15px] font-semibold cursor-pointer font-sans transition-all"
              style={{ background: 'transparent', color: 'var(--fg)', border: '1.5px solid var(--border-strong)' }}
            >
              {t('back')}
            </button>
          )}
          <button
            type="button"
            onClick={handleNext}
            disabled={!canProceed() || loading}
            className="rounded-full px-4 sm:px-6 py-2.5 sm:py-3 text-[14px] sm:text-[15px] font-semibold cursor-pointer font-sans transition-all disabled:opacity-40"
            style={{ background: 'var(--accent)', color: 'var(--on-accent)', boxShadow: '0 0 40px var(--accent-glow)' }}
          >
            {loading ? t('saving') : step === steps.length - 1 ? t('finish') : t('continue')}
          </button>
        </div>

        {!isAuthenticated && (
          <p className="mt-4 text-[12px]" style={{ color: 'var(--muted)' }}>
            Sign in first — profile changes are saved to your account.
          </p>
        )}
      </div>
    </div>
  );
}
