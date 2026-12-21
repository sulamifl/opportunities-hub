'use client';

import { useTranslations } from 'next-intl';

const FEATURES = [
  { key: 'opportunities', icon: '/images/feature-opps.png' },
  { key: 'courses', icon: '/images/feature-courses.png' },
  { key: 'aiAssistant', icon: '/images/feature-ai.png' },
  { key: 'roadmap', icon: '/images/feature-roadmap.png' },
] as const;

export default function FeaturesSection() {
  const t = useTranslations('home');
  return (
    <section className="px-6 py-20 max-md:py-12" style={{ background: 'var(--bg)' }}>
      <div className="max-w-[1200px] mx-auto">
        <div className="text-center mb-12">
          <div className="text-[12px] font-semibold uppercase tracking-[0.15em] mb-2" style={{ color: 'var(--accent)' }}>{t('title')}</div>
          <h2 className="font-display text-[clamp(2rem,4vw,3rem)] font-bold" style={{ color: 'var(--fg)' }}>
            {t('features.title')}
          </h2>
        </div>
        <div className="grid gap-4 sm:gap-5 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((f) => (
            <div
              key={f.key}
              className="glass glass-lg card-hover p-5 sm:p-7 transition-all text-center"
              style={{ transition: 'all 0.35s' }}
              onMouseOver={e => { e.currentTarget.style.background = 'var(--surface-hover)'; e.currentTarget.style.borderColor = 'var(--border-strong)'; e.currentTarget.style.transform = 'translateY(-4px)'; }}
              onMouseOut={e => { e.currentTarget.style.background = ''; e.currentTarget.style.borderColor = ''; e.currentTarget.style.transform = ''; }}
            >
              <div className="w-20 h-20 mx-auto mb-4 rounded-[14px] overflow-hidden glass flex items-center justify-center p-3">
                <img src={f.icon} alt={t(`features.${f.key}.title`)} className="w-full h-full object-contain opacity-80" />
              </div>
              <h3 className="font-bold text-[18px] mb-1.5" style={{ color: 'var(--fg)' }}>{t(`features.${f.key}.title`)}</h3>
              <p className="text-[14px] leading-relaxed" style={{ color: 'var(--fg-dim)' }}>{t(`features.${f.key}.description`)}</p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
