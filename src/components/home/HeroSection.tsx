'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';

export default function HeroSection() {
  const t = useTranslations('home');
  return (
    <section className="relative min-h-screen flex items-center justify-center overflow-hidden">
      {/* Hero background image */}
      <div className="absolute inset-0 z-0">
        <img src="/images/hero-bg.png" alt="" className="w-full h-full object-cover opacity-60" />
      </div>
      {/* Gradient overlay */}
      <div className="absolute inset-0 z-[1]" style={{
        background: 'radial-gradient(ellipse at center, transparent 30%, rgba(10,10,15,0.85) 100%)',
      }} />
      {/* Brand watermark */}
      <div className="absolute inset-0 z-0 opacity-[0.04] pointer-events-none select-none flex items-center justify-center">
        <span className="font-display text-[clamp(6rem,18vw,14rem)] font-black" style={{ color: 'var(--fg)' }}>OPP HUB</span>
      </div>

      {/* Content */}
      <div className="relative z-10 text-center px-4 sm:px-6 max-w-[800px] mx-auto w-full">
        <div className="glass glass-xl p-6 sm:p-10 md:p-14 animate-fadeIn">
          <h1 className="font-display text-[clamp(2rem,8vw,4rem)] font-bold leading-[1.1] mb-4" style={{ color: 'var(--fg)' }}>
            <span style={{ color: 'var(--accent)' }}>{t('hero.headline')}</span>
          </h1>
          <p className="text-[15px] sm:text-[18px] mb-6 sm:mb-8 leading-relaxed px-1" style={{ color: 'var(--fg-dim)' }}>
            {t('hero.subheadline')}
          </p>
          <div className="flex flex-col sm:flex-row gap-3 sm:gap-4 justify-center items-center">
            <Link
              href="/opportunities"
              className="btn-gold inline-flex items-center justify-center gap-2 no-underline w-full sm:w-auto"
            >
              {t('hero.ctaPrimary')} →
            </Link>
            <Link
              href="/courses"
              className="inline-flex items-center justify-center gap-2 px-6 py-3 rounded-full text-[14px] font-semibold no-underline transition-all w-full sm:w-auto"
              style={{ background: 'transparent', color: 'var(--fg)', border: '1.5px solid var(--border-strong)' }}
            >
              {t('hero.ctaSecondary')}
            </Link>
          </div>
        </div>

        {/* Scroll indicator */}
        <div className="mt-8 sm:mt-12 flex flex-col items-center gap-2" >
          <div className="w-5 h-9 sm:w-6 sm:h-10 rounded-full border-2 flex items-start justify-center pt-1.5 sm:pt-2" style={{ borderColor: 'var(--border-strong)' }}>
            <span style={{ color: 'var(--accent)' }}>▼</span>
          </div>
          <span className="text-[11px] sm:text-[12px] uppercase tracking-wider" style={{ color: 'var(--muted)' }}>Scroll</span>
        </div>
      </div>
    </section>
  );
}
