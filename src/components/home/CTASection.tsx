'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { ArrowRight, Compass, Rocket } from 'lucide-react';

export default function CTASection() {
  const t = useTranslations('home');
  return (
    <section className="px-4 sm:px-6 pb-16 sm:pb-24 pt-2" data-reveal>
      <div className="cta-band max-w-[1060px] mx-auto">
        <div className="text-[44px] leading-none mb-4 select-none" aria-hidden="true">🚀</div>
        <h3 className="font-display text-[clamp(1.7rem,4.6vw,2.7rem)] font-black mb-3" style={{ color: '#ffffff' }}>
          {t('cta.title')}
        </h3>
        <p className="text-[15px] sm:text-[17px] leading-relaxed max-w-[560px] mx-auto mb-7" style={{ color: '#dbeafe' }}>
          {t('cta.description')}
        </p>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-3 sm:gap-4">
          <Link href="/onboarding" className="btn-light w-full sm:w-auto">
            <Rocket className="w-4 h-4" />
            {t('cta.button')}
            <ArrowRight className="w-4 h-4" />
          </Link>
          <Link href="/opportunities" className="btn-ghost-light w-full sm:w-auto">
            <Compass className="w-4 h-4" />
            {t('cta.secondary')}
          </Link>
        </div>
      </div>
    </section>
  );
}
