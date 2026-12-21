'use client';

import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { ArrowRight, Bookmark, Compass, GraduationCap, Map, Sparkles, UserRound } from 'lucide-react';

export default function Footer() {
  const t = useTranslations('footer');
  const year = new Date().getFullYear();

  const platformLinks = [
    { href: '/opportunities', label: t('opportunities'), icon: Compass },
    { href: '/courses', label: t('courses'), icon: GraduationCap },
    { href: '/roadmap', label: t('roadmap'), icon: Map },
    { href: '/dashboard', label: t('dashboard'), icon: Bookmark },
  ];

  const personalLinks = [
    { href: '/profile', label: t('profile'), icon: UserRound },
    { href: '/onboarding', label: t('onboarding'), icon: Sparkles },
    { href: '/discovery', label: t('discovery'), icon: Compass },
  ];

  return (
    <footer className="site-footer">
      <div className="container-page">
        {/* CTA band */}
        <div className="footer-cta mb-12 sm:mb-16" data-reveal>
          <div className="flex flex-col sm:flex-row items-center justify-between gap-6 text-center sm:text-left">
            <div>
              <h3 className="font-display text-[clamp(1.45rem,3.4vw,2.15rem)] font-black mb-2" style={{ color: '#ffffff' }}>
                {t('ctaTitle')}
              </h3>
              <p className="text-[14px] sm:text-[15px] leading-relaxed max-w-[560px]" style={{ color: '#dbeafe' }}>
                {t('ctaText')}
              </p>
            </div>
            <Link href="/onboarding" className="btn-light shrink-0">
              {t('ctaButton')}
              <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>

        {/* Main footer grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[1.6fr_1fr_1fr] gap-10 lg:gap-16">
          <div>
            <Link href="/" className="inline-flex items-center gap-2.5 no-underline mb-4">
              <img src="/images/logo-icon.svg" alt="Opp Hub" className="w-10 h-10" />
              <span className="font-display text-[24px] font-black gradient-text">Opp Hub</span>
            </Link>
            <p className="text-[14px] leading-relaxed max-w-[360px]" style={{ color: 'var(--fg-dim)' }}>
              {t('tagline')}
            </p>
            <div className="flex flex-wrap gap-2 mt-5" aria-hidden="true">
              {['🏅', '💻', '🎓', '🌟', '📚'].map((emoji) => (
                <span
                  key={emoji}
                  className="w-9 h-9 rounded-xl flex items-center justify-center text-[16px]"
                  style={{ background: 'var(--surface)', border: '1.5px solid var(--border)' }}
                >
                  {emoji}
                </span>
              ))}
            </div>
          </div>

          <div>
            <h4 className="footer-col-title">{t('platform')}</h4>
            <ul className="space-y-2.5">
              {platformLinks.map((link) => {
                const Icon = link.icon;
                return (
                  <li key={link.href}>
                    <Link href={link.href} className="footer-link">
                      <Icon className="w-4 h-4" />
                      {link.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>

          <div>
            <h4 className="footer-col-title">{t('forYou')}</h4>
            <ul className="space-y-2.5">
              {personalLinks.map((link) => {
                const Icon = link.icon;
                return (
                  <li key={link.href}>
                    <Link href={link.href} className="footer-link">
                      <Icon className="w-4 h-4" />
                      {link.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </div>

        {/* Bottom bar */}
        <div
          className="mt-16 sm:mt-18 pt-8 flex flex-col sm:flex-row items-center justify-between gap-4"
          style={{ borderTop: '1.5px solid var(--border)' }}
        >
          <p className="text-[13px] text-center sm:text-left" style={{ color: 'var(--muted)' }}>
            {t('rights', { year })}
          </p>
          <div className="flex items-center gap-2">
            {['RU', 'EN', 'KZ'].map((code) => (
              <span
                key={code}
                className="text-[11px] font-extrabold tracking-wider px-2.5 py-1 rounded-full"
                style={{ background: 'var(--accent-soft)', color: 'var(--accent)' }}
              >
                {code}
              </span>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
