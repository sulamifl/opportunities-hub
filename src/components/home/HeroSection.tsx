'use client';

import { useState, type CSSProperties } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { ArrowRight, Sparkles, Compass } from 'lucide-react';
import Modal from '@/components/ui/Modal';

const PILLS = [
  { key: 'olympiads', emoji: '🏅' },
  { key: 'hackathons', emoji: '💻' },
  { key: 'scholarships', emoji: '🎓' },
  { key: 'programs', emoji: '🌟' },
  { key: 'courses', emoji: '📚' },
] as const;

const FLOATERS: Array<{ emoji: string; style: CSSProperties }> = [
  { emoji: '🏆', style: { top: '16%', left: '7%', '--delay': '0s', '--tilt-angle': '-8deg' } as CSSProperties },
  { emoji: '🚀', style: { top: '22%', right: '8%', '--delay': '1.2s', '--tilt-angle': '7deg' } as CSSProperties },
  { emoji: '💡', style: { bottom: '24%', left: '10%', '--delay': '2.1s', '--tilt-angle': '6deg' } as CSSProperties },
  { emoji: '🎓', style: { bottom: '18%', right: '11%', '--delay': '0.6s', '--tilt-angle': '-6deg' } as CSSProperties },
];

const STEP_COLORS = ['feature-blue', 'feature-green', 'feature-violet'];

export default function HeroSection() {
  const t = useTranslations('home');
  const [howOpen, setHowOpen] = useState(false);

  const steps = [1, 2, 3].map((num) => ({
    num,
    title: t(`howItWorks.step${num}Title`),
    text: t(`howItWorks.step${num}Text`),
  }));

  return (
    <section className="hero-shell">
      {/* Colorful animated background blobs */}
      <div className="absolute inset-0 z-0 pointer-events-none" aria-hidden="true">
        <div className="blob blob-blue" style={{ width: 440, height: 440, top: '-130px', left: '-90px' }} />
        <div className="blob blob-green" style={{ width: 400, height: 400, bottom: '-130px', right: '-70px' }} />
        <div className="blob blob-violet" style={{ width: 260, height: 260, top: '16%', right: '12%' }} />
        <div className="blob blob-amber" style={{ width: 220, height: 220, bottom: '14%', left: '10%' }} />
      </div>

      {/* Floating emoji stickers (desktop) */}
      <div className="hidden lg:block" aria-hidden="true">
        {FLOATERS.map((item) => (
          <span key={item.emoji} className="float-emoji" style={item.style}>
            {item.emoji}
          </span>
        ))}
      </div>

      <div className="relative z-10 w-full max-w-[900px] mx-auto text-center">
        <div data-reveal style={{ '--reveal-delay': '30ms' } as CSSProperties}>
          <span className="hero-badge">
            <span aria-hidden="true">✨</span>
            {t('hero.badge')}
          </span>
        </div>

        <h1 className="hero-title mt-6 mb-5" data-reveal style={{ '--reveal-delay': '110ms' } as CSSProperties}>
          <span className="gradient-text">{t('hero.headline')}</span>
        </h1>

        <p
          className="text-[16px] sm:text-[19px] leading-relaxed max-w-[660px] mx-auto mb-8"
          style={{ color: 'var(--fg-dim)', '--reveal-delay': '150ms' } as CSSProperties}
          data-reveal
        >
          {t('hero.subheadline')}
        </p>

        <div
          className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4"
          data-reveal
          style={{ '--reveal-delay': '180ms' } as CSSProperties}
        >
          <Link
            href="/opportunities"
            className="btn-gold w-full sm:w-auto inline-flex items-center justify-center gap-2 no-underline"
            style={{ padding: '15px 32px', fontSize: 15 }}
          >
            {t('hero.ctaPrimary')}
            <ArrowRight className="w-4 h-4" />
          </Link>
          <button
            type="button"
            onClick={() => setHowOpen(true)}
            className="btn-soft w-full sm:w-auto"
            style={{ padding: '14px 28px', fontSize: 15 }}
          >
            <Sparkles className="w-4 h-4" style={{ color: 'var(--accent)' }} />
            {t('hero.howItWorks')}
          </button>
        </div>

        <div
          className="mt-10 flex flex-wrap justify-center gap-2.5 sm:gap-3"
          data-reveal
          style={{ '--reveal-delay': '260ms' } as CSSProperties}
        >
          {PILLS.map((pill) => (
            <span key={pill.key} className="hero-pill">
              <span aria-hidden="true">{pill.emoji}</span>
              {t(`hero.pills.${pill.key}`)}
            </span>
          ))}
        </div>
      </div>

      <div className="absolute bottom-6 left-1/2 -translate-x-1/2 z-10 hidden sm:flex flex-col items-center gap-2 scroll-hint" aria-hidden="true">
        <div
          className="w-5 h-9 rounded-full border-2 flex items-start justify-center pt-1.5"
          style={{ borderColor: 'var(--border-strong)' }}
        >
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: 'var(--accent)' }} />
        </div>
      </div>

      <Modal open={howOpen} onClose={() => setHowOpen(false)} title={t('howItWorks.title')} maxWidth={640}>
        <div className="text-center mb-6">
          <div
            className="w-14 h-14 rounded-2xl mx-auto mb-3 flex items-center justify-center"
            style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
          >
            <Compass className="w-7 h-7" />
          </div>
          <h2 className="font-display text-[1.6rem] sm:text-[1.9rem] font-black" style={{ color: 'var(--fg)' }}>
            {t('howItWorks.title')}
          </h2>
          <p className="text-[14px] mt-1" style={{ color: 'var(--fg-dim)' }}>
            {t('howItWorks.subtitle')}
          </p>
        </div>

        <div className="space-y-3">
          {steps.map((step, index) => (
            <div key={step.num} className={`how-step ${STEP_COLORS[index]}`}>
              <div className="how-step-num" aria-hidden="true">{step.num}</div>
              <div>
                <div className="text-[11px] font-extrabold uppercase tracking-wider mb-0.5" style={{ color: 'var(--feature, var(--accent))' }}>
                  {t('howItWorks.stepLabel')} {step.num}
                </div>
                <h3 className="font-bold text-[15px] sm:text-[16px]" style={{ color: 'var(--fg)' }}>
                  {step.title}
                </h3>
                <p className="text-[13px] sm:text-[14px] leading-relaxed mt-0.5" style={{ color: 'var(--fg-dim)' }}>
                  {step.text}
                </p>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-6 flex flex-col sm:flex-row gap-3 justify-center">
          <Link
            href="/onboarding"
            onClick={() => setHowOpen(false)}
            className="btn-gold inline-flex items-center justify-center gap-2 no-underline"
          >
            {t('howItWorks.cta')}
            <ArrowRight className="w-4 h-4" />
          </Link>
          <Link
            href="/courses"
            onClick={() => setHowOpen(false)}
            className="btn-soft no-underline"
          >
            {t('howItWorks.secondary')}
          </Link>
        </div>
      </Modal>
    </section>
  );
}
