'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useNotifications } from '@/hooks/useNotifications';
import { Link, usePathname, useRouter } from '@/i18n/navigation';
import { useLocale, useTranslations } from 'next-intl';
import AuthModal from './AuthModal';
import ThemeToggle from './ThemeToggle';
import { Bell } from 'lucide-react';

const LOCALES = [
  { code: 'ru', label: 'RU' },
  { code: 'en', label: 'EN' },
  { code: 'kz', label: 'KZ' },
] as const;

export default function Navbar() {
  const t = useTranslations('nav');
  const locale = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const { user, isAuthenticated, signOut, isAdmin } = useAuth();
  const { unread, refresh: refreshNotifications } = useNotifications(isAuthenticated);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const navLinks = [
    { href: '/opportunities', label: t('opportunities') },
    { href: '/courses', label: t('courses') },
    { href: '/roadmap', label: t('roadmap') },
    { href: '/discovery', label: t('discovery') },
  ];

  const openAuth = (mode: 'login' | 'register') => {
    setAuthMode(mode);
    setAuthModalOpen(true);
  };

  useEffect(() => {
    const onOpenAuth = (event: Event) => {
      const detail = (event as CustomEvent<{ mode?: 'login' | 'register' }>).detail;
      openAuth(detail?.mode === 'register' ? 'register' : 'login');
    };
    window.addEventListener('opphub:open-auth', onOpenAuth);
    const onNotifications = () => {
      if (isAuthenticated) void refreshNotifications();
    };
    window.addEventListener('opphub:notifications-changed', onNotifications);
    return () => {
      window.removeEventListener('opphub:open-auth', onOpenAuth);
      window.removeEventListener('opphub:notifications-changed', onNotifications);
    };
  }, [isAuthenticated, refreshNotifications]);

  const switchLocale = (next: string) => {
    if (next === locale) return;
    router.replace(pathname, { locale: next });
  };

  const localeButtons = (compact = false) => (
    <div className="flex items-center gap-0.5 rounded-full p-0.5" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
      {LOCALES.map((item) => (
        <button
          key={item.code}
          type="button"
          onClick={() => switchLocale(item.code)}
          className={`${compact ? 'px-2 py-1 text-[11px]' : 'px-2 py-1 text-[11px] sm:text-[12px]'} rounded-full font-semibold cursor-pointer transition-all`}
          style={{
            background: locale === item.code ? 'var(--accent)' : 'transparent',
            color: locale === item.code ? '#0a0a0f' : 'var(--fg-dim)',
          }}
          aria-label={`${t('language')}: ${item.label}`}
        >
          {item.label}
        </button>
      ))}
    </div>
  );

  return (
    <>
      <nav className="fixed top-0 left-0 right-0 z-[100] h-[72px] flex items-center justify-between px-4 sm:px-6 lg:px-10"
        style={{ background: 'var(--surface)', backdropFilter: 'blur(18px)', borderBottom: '1px solid var(--border)' }}
      >
        {/* Logo */}
        <Link href="/" className="flex items-center gap-2 sm:gap-2.5 no-underline shrink-0">
          <img src="/images/logo-icon.svg" alt="Opp Hub" className="w-8 h-8 sm:w-9 sm:h-9" />
          <span className="font-display text-[17px] sm:text-[22px] font-bold tracking-tight" style={{ color: 'var(--fg)' }}>
            Opp Hub
          </span>
        </Link>

        {/* Desktop Nav */}
        <div className="hidden md:flex items-center gap-0.5">
          {navLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="px-3 py-2 rounded-[20px] text-[14px] font-medium no-underline transition-all hover:bg-[var(--surface-hover)]"
              style={{ color: 'var(--fg-dim)' }}
            >
              {link.label}
            </Link>
          ))}
          {isAdmin && (
            <Link
              href="/admin"
              className="px-3 py-2 rounded-[20px] text-[14px] font-medium no-underline transition-all"
              style={{ color: 'var(--accent)' }}
            >
              {t('admin')}
            </Link>
          )}
        </div>

        {/* Right Actions */}
        <div className="flex items-center gap-2 sm:gap-3">
          <div className="hidden lg:block">{localeButtons()}</div>
          <ThemeToggle />

          {isAuthenticated ? (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <Link
                href="/dashboard#notifications"
                className="relative w-9 h-9 sm:w-10 sm:h-10 rounded-full flex items-center justify-center no-underline transition-all"
                style={{ background: 'var(--surface)', color: 'var(--fg-dim)', border: '1px solid var(--border)' }}
                title={t('notifications')}
                aria-label={t('notifications')}
              >
                <Bell className="w-4 h-4" />
                {unread > 0 && (
                  <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full text-[10px] font-bold flex items-center justify-center" style={{ background: 'var(--accent)', color: '#0a0a0f' }}>
                    {unread > 9 ? '9+' : unread}
                  </span>
                )}
              </Link>
              <Link
                href="/dashboard"
                className="hidden sm:flex items-center gap-2 px-3 sm:px-4 py-2 rounded-[20px] text-[13px] sm:text-[14px] font-medium no-underline transition-all"
                style={{ background: 'var(--surface)', color: 'var(--fg)' }}
              >
                <span className="max-w-[90px] truncate">{t('dashboard')}</span>
              </Link>
              <Link
                href="/profile"
                className="hidden xl:flex items-center gap-2 px-3 py-2 rounded-[20px] text-[13px] font-medium no-underline"
                style={{ background: 'var(--surface)', color: 'var(--fg-dim)' }}
                title={user?.email ?? t('profile')}
              >
                {t('profile')}
              </Link>
              <button
                onClick={signOut}
                className="px-2.5 sm:px-4 py-2 rounded-[20px] text-[12px] sm:text-[14px] font-medium cursor-pointer transition-all"
                style={{ background: 'transparent', color: 'var(--fg-dim)', border: '1px solid var(--border)' }}
              >
                <span className="hidden sm:inline">{t('logout')}</span>
                <span className="sm:hidden">⎋</span>
              </button>
            </div>
          ) : (
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                onClick={() => openAuth('login')}
                className="hidden sm:inline-flex px-4 py-2 rounded-[20px] text-[14px] font-medium cursor-pointer transition-all"
                style={{ background: 'transparent', color: 'var(--fg-dim)', border: '1px solid var(--border)' }}
              >
                {t('login')}
              </button>
              <button
                onClick={() => openAuth('register')}
                className="px-3 sm:px-4 py-2 rounded-[20px] text-[12px] sm:text-[14px] font-semibold cursor-pointer transition-all"
                style={{ background: 'var(--accent)', color: '#0a0a0f', boxShadow: '0 0 30px var(--accent-glow)' }}
              >
                {t('getStarted')}
              </button>
            </div>
          )}

          {/* Mobile hamburger */}
          <button
            className="md:hidden w-11 h-11 min-w-[44px] min-h-[44px] flex flex-col items-center justify-center gap-1.5 cursor-pointer rounded-full active-press"
            style={{ background: 'var(--surface)' }}
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            aria-label="Menu"
          >
            <span className="w-5 h-0.5 rounded transition-all" style={{ background: 'var(--fg)', transform: mobileMenuOpen ? 'rotate(45deg) translateY(4px)' : 'none' }} />
            <span className="w-5 h-0.5 rounded transition-all" style={{ background: 'var(--fg)', opacity: mobileMenuOpen ? 0 : 1 }} />
            <span className="w-5 h-0.5 rounded transition-all" style={{ background: 'var(--fg)', transform: mobileMenuOpen ? 'rotate(-45deg) translateY(-4px)' : 'none' }} />
          </button>
        </div>
      </nav>

      {/* Mobile Menu Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-[99] flex flex-col items-center justify-center gap-4 px-6"
          style={{ background: 'var(--bg)', backdropFilter: 'blur(20px)' }}
        >
          {navLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              onClick={() => setMobileMenuOpen(false)}
              className="font-display text-[clamp(1.4rem,6vw,2rem)] font-bold no-underline transition-all py-1.5"
              style={{ color: 'var(--fg)' }}
            >
              {link.label}
            </Link>
          ))}
          {isAuthenticated && (
            <>
              <Link href="/dashboard" onClick={() => setMobileMenuOpen(false)} className="font-display text-[clamp(1.4rem,6vw,2rem)] font-bold no-underline py-1.5" style={{ color: 'var(--accent)' }}>
                {t('dashboard')}
              </Link>
              <Link href="/profile" onClick={() => setMobileMenuOpen(false)} className="font-display text-[clamp(1.4rem,6vw,2rem)] font-bold no-underline py-1.5" style={{ color: 'var(--fg)' }}>
                {t('profile')}
              </Link>
            </>
          )}
          {isAdmin && (
            <Link href="/admin" onClick={() => setMobileMenuOpen(false)} className="font-display text-[clamp(1.4rem,6vw,2rem)] font-bold no-underline py-1.5" style={{ color: 'var(--accent)' }}>
              {t('admin')}
            </Link>
          )}

          <div className="mt-2">{localeButtons(true)}</div>

          {/* Mobile auth actions */}
          <div className="flex flex-col items-center gap-3 mt-2 w-full max-w-[260px]">
            {!isAuthenticated ? (
              <>
                <button
                  onClick={() => { setMobileMenuOpen(false); openAuth('login'); }}
                  className="w-full py-3 rounded-[20px] text-[15px] font-semibold cursor-pointer"
                  style={{ background: 'var(--surface)', color: 'var(--fg)' }}
                >
                  {t('login')}
                </button>
                <button
                  onClick={() => { setMobileMenuOpen(false); openAuth('register'); }}
                  className="w-full py-3 rounded-[20px] text-[15px] font-semibold cursor-pointer"
                  style={{ background: 'var(--accent)', color: '#0a0a0f' }}
                >
                  {t('getStarted')}
                </button>
              </>
            ) : (
              <button
                onClick={() => { setMobileMenuOpen(false); signOut(); }}
                className="w-full py-3 rounded-[20px] text-[15px] font-semibold cursor-pointer"
                style={{ background: 'var(--surface)', color: 'var(--fg)' }}
              >
                {t('logout')}
              </button>
            )}
          </div>

          <button onClick={() => setMobileMenuOpen(false)} className="absolute top-5 right-5 w-11 h-11 rounded-full flex items-center justify-center text-[20px] cursor-pointer active-press" style={{ background: 'var(--surface)', color: 'var(--fg-dim)' }}>
            ✕
          </button>
        </div>
      )}

      <AuthModal isOpen={authModalOpen} onClose={() => setAuthModalOpen(false)} mode={authMode} />
    </>
  );
}
