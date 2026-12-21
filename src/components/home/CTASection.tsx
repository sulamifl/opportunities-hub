'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';

export default function CTASection() {
  const t = useTranslations('home');
  return (
    <section className="px-4 sm:px-6 py-12 sm:py-[60px] pb-20 sm:pb-[100px]" style={{ background: 'var(--bg)' }}>
      <div className="glass glass-xl max-w-[600px] mx-auto p-6 sm:p-10 text-center">
        <h3 className="font-display text-[clamp(1.5rem,5vw,2rem)] font-bold mb-3" style={{ color: 'var(--fg)' }}>{t('cta.title')}</h3>
        <p className="text-[14px] sm:text-[16px] mb-5 sm:mb-6" style={{ color: 'var(--fg-dim)' }}>
          {t('cta.description')}
        </p>
        <Link
          href="/onboarding"
          className="btn-gold inline-flex items-center justify-center gap-2 w-full sm:w-auto"
        >
          {t('cta.button')} →
        </Link>
      </div>
    </section>
  );
}
