'use client';

import { useState, type CSSProperties } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { ArrowRight, CheckCircle2, Map, MonitorPlay, Sparkles, Trophy, X } from 'lucide-react';
import Modal from '@/components/ui/Modal';

const FEATURES = [
  { key: 'opportunities', color: 'feature-blue', href: '/opportunities', icon: Trophy, emoji: '🏆' },
  { key: 'courses', color: 'feature-green', href: '/courses', icon: MonitorPlay, emoji: '🎬' },
  { key: 'aiAssistant', color: 'feature-amber', href: '#assistant', icon: Sparkles, emoji: '🤖' },
  { key: 'roadmap', color: 'feature-violet', href: '/roadmap', icon: Map, emoji: '🗺️' },
] as const;

type FeatureKey = (typeof FEATURES)[number]['key'];

export default function FeaturesSection() {
  const t = useTranslations('home');
  const [selected, setSelected] = useState<FeatureKey | null>(null);

  const active = FEATURES.find((feature) => feature.key === selected) ?? null;
  const ActiveIcon = active?.icon;

  const openAssistant = () => {
    setSelected(null);
    window.setTimeout(() => {
      document.getElementById('voice-assistant-fab')?.click();
    }, 50);
  };

  return (
    <section className="relative px-4 sm:px-6 py-20 sm:py-24 overflow-hidden">
      <div className="blob blob-blue" style={{ width: 320, height: 320, top: '10%', right: '-140px', opacity: 0.35 }} aria-hidden="true" />
      <div className="blob blob-green" style={{ width: 300, height: 300, bottom: '-60px', left: '-120px', opacity: 0.35 }} aria-hidden="true" />

      <div className="relative max-w-[1200px] mx-auto">
        <div className="text-center mb-12 sm:mb-14" data-reveal>
          <span className="hero-badge mb-4">
            <span aria-hidden="true">🎯</span>
            {t('title')}
          </span>
          <h2 className="font-display text-[clamp(1.9rem,4.4vw,3rem)] font-black mt-4" style={{ color: 'var(--fg)' }}>
            {t('features.title')}
          </h2>
        </div>

        <div className="grid gap-5 sm:gap-6 grid-cols-1 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURES.map((feature, index) => {
            const Icon = feature.icon;
            return (
              <div
                key={feature.key}
                className={`feature-card ${feature.color}`}
                data-reveal
                style={{ '--reveal-delay': `${index * 90}ms` } as CSSProperties}
              >
                <div className="feature-icon" aria-hidden="true">
                  <Icon className="w-8 h-8" strokeWidth={2.2} />
                </div>
                <div className="text-[22px] mb-1.5" aria-hidden="true">{feature.emoji}</div>
                <h3 className="font-display font-black text-[18px] sm:text-[19px] mb-2" style={{ color: 'var(--fg)' }}>
                  {t(`features.${feature.key}.title`)}
                </h3>
                <p className="text-[14px] leading-relaxed mb-1" style={{ color: 'var(--fg-dim)' }}>
                  {t(`features.${feature.key}.description`)}
                </p>
                <button type="button" className="feature-more" onClick={() => setSelected(feature.key)}>
                  {t('features.more')}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            );
          })}
        </div>
      </div>

      <Modal
        open={active !== null}
        onClose={() => setSelected(null)}
        title={active ? t(`features.${active.key}.title`) : undefined}
        maxWidth={540}
      >
        {active && ActiveIcon && (
          <div>
            <div className={`feature-icon ${active.color} mx-0 mb-4`} style={{ transform: 'none' }} aria-hidden="true">
              <ActiveIcon className="w-8 h-8" strokeWidth={2.2} />
            </div>
            <div className="text-[12px] font-extrabold uppercase tracking-wider mb-1" style={{ color: 'var(--feature, var(--accent))' }}>
              {t('title')} · {active.emoji}
            </div>
            <h3 className="font-display text-[1.5rem] font-black mb-2" style={{ color: 'var(--fg)' }}>
              {t(`features.${active.key}.title`)}
            </h3>
            <p className="text-[14px] sm:text-[15px] leading-relaxed mb-4" style={{ color: 'var(--fg-dim)' }}>
              {t(`features.${active.key}.details`)}
            </p>
            <ul className="space-y-2.5 mb-6">
              {(t.raw(`features.${active.key}.bullets`) as string[]).map((bullet) => (
                <li key={bullet} className="flex items-start gap-2.5 text-[14px]" style={{ color: 'var(--fg)' }}>
                  <CheckCircle2 className="w-4 h-4 mt-0.5 shrink-0" style={{ color: 'var(--feature, var(--accent))' }} />
                  <span>{bullet}</span>
                </li>
              ))}
            </ul>
            <div className="flex flex-col sm:flex-row gap-3">
              {active.key === 'aiAssistant' ? (
                <button type="button" onClick={openAssistant} className="btn-gold inline-flex items-center justify-center gap-2">
                  {t(`features.${active.key}.cta`)}
                  <ArrowRight className="w-4 h-4" />
                </button>
              ) : (
                <Link
                  href={active.href}
                  onClick={() => setSelected(null)}
                  className="btn-gold inline-flex items-center justify-center gap-2 no-underline"
                >
                  {t(`features.${active.key}.cta`)}
                  <ArrowRight className="w-4 h-4" />
                </Link>
              )}
              <button type="button" onClick={() => setSelected(null)} className="btn-soft">
                <X className="w-4 h-4" />
                {t('features.close')}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </section>
  );
}
