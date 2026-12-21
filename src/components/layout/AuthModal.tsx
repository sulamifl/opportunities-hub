'use client';

import { useEffect, useState } from 'react';
import { useAuth } from '@/hooks/useAuth';
import { useRouter } from '@/i18n/navigation';
import { useTranslations } from 'next-intl';

export default function AuthModal({ isOpen, onClose, mode = 'login' }: { isOpen: boolean; onClose: () => void; mode?: 'login' | 'register' }) {
  const t = useTranslations('auth');
  const [authMode, setAuthMode] = useState(mode);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [fullName, setFullName] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const { signIn, signUp } = useAuth();
  const router = useRouter();

  useEffect(() => {
    if (isOpen) {
      setAuthMode(mode);
      setError('');
    }
  }, [isOpen, mode]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);

    try {
      if (authMode === 'login') {
        const { error } = await signIn(email, password);
        if (error) throw error;
        onClose();
        router.push('/dashboard');
      } else {
        const { error } = await signUp(email, password, fullName);
        if (error) throw error;
        onClose();
        router.push('/onboarding');
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'An error occurred');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="modal-overlay" role="presentation" onClick={onClose}>
      <div
        className="modal-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby="auth-modal-title"
        style={{ maxWidth: 420 }}
        onClick={e => e.stopPropagation()}
      >
        {/* Close button */}
        <button
          onClick={onClose}
          className="modal-close"
          aria-label="Close"
          type="button"
        >
          ✕
        </button>

        {/* Header */}
        <div className="text-center mb-6">
          <div className="w-14 h-14 rounded-2xl mx-auto mb-4 flex items-center justify-center text-[26px]"
            style={{ background: 'var(--accent-grad)', color: 'var(--on-accent)', boxShadow: '0 10px 26px var(--accent-glow)' }}
          >
            <span aria-hidden="true">🔐</span>
          </div>
          <h2 id="auth-modal-title" className="font-display text-[1.5rem] sm:text-[1.75rem] font-black" style={{ color: 'var(--fg)' }}>
            {authMode === 'login' ? t('login.title') : t('register.title')}
          </h2>
          <p className="text-[13px] sm:text-[14px] mt-1" style={{ color: 'var(--fg-dim)' }}>
            {authMode === 'login' ? t('login.subtitle') : t('register.subtitle')}
          </p>
        </div>

        {/* Error */}
        {error && (
          <div className="mb-4 p-3 rounded-[var(--radius-sm)] text-[14px]"
            style={{ background: 'var(--danger-soft)', color: 'var(--danger)', border: '1px solid var(--danger)' }}
          >
            {error}
          </div>
        )}

        {/* Form */}
        <form onSubmit={handleSubmit} className="space-y-4">
          {authMode === 'register' && (
            <div>
              <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--fg-dim)' }}>
                {t('register.fullName')}
              </label>
              <input
                type="text"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="w-full px-4 py-3 rounded-[var(--radius-sm)] text-[14px] outline-none transition-all"
                style={{ background: 'var(--bg)', color: 'var(--fg)', border: '1.5px solid var(--border)' }}
                onFocus={e => e.target.style.borderColor = 'var(--accent)'}
                onBlur={e => e.target.style.borderColor = 'var(--border)'}
                placeholder="Aruzhan S."
                required
              />
            </div>
          )}

          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--fg-dim)' }}>
              {t('login.email')}
            </label>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full px-4 py-3 rounded-[var(--radius-sm)] text-[14px] outline-none transition-all"
              style={{ background: 'var(--surface)', color: 'var(--fg)', border: '1px solid var(--border)' }}
              onFocus={e => e.target.style.borderColor = 'var(--accent)'}
              onBlur={e => e.target.style.borderColor = 'var(--border)'}
              placeholder="you@example.com"
              required
            />
          </div>

          <div>
            <label className="block text-[13px] font-medium mb-1.5" style={{ color: 'var(--fg-dim)' }}>
              {t('login.password')}
            </label>
            <input
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              minLength={6}
              className="w-full px-4 py-3 rounded-[var(--radius-sm)] text-[14px] outline-none transition-all"
              style={{ background: 'var(--surface)', color: 'var(--fg)', border: '1px solid var(--border)' }}
              onFocus={e => e.target.style.borderColor = 'var(--accent)'}
              onBlur={e => e.target.style.borderColor = 'var(--border)'}
              placeholder="••••••"
              required
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full btn-gold py-3.5 text-[15px] disabled:opacity-50"
          >
            {loading ? (
              <span className="flex items-center justify-center gap-2">
                <span className="w-4 h-4 border-2 border-current border-t-transparent rounded-full animate-spin" />
                {t('login.loading')}
              </span>
            ) : authMode === 'login' ? t('login.submit') : t('register.submit')}
          </button>
        </form>

        {/* Toggle mode */}
        <p className="mt-5 text-center text-[14px]" style={{ color: 'var(--fg-dim)' }}>
          {authMode === 'login' ? (
            <>
              {t('login.noAccount')}{' '}
              <button
                onClick={() => { setError(''); setAuthMode('register'); }}
                className="font-semibold cursor-pointer transition-all"
                style={{ color: 'var(--accent)' }}
              >
                {t('login.register')}
              </button>
            </>
          ) : (
            <>
              {t('register.hasAccount')}{' '}
              <button
                onClick={() => { setError(''); setAuthMode('login'); }}
                className="font-semibold cursor-pointer transition-all"
                style={{ color: 'var(--accent)' }}
              >
                {t('register.login')}
              </button>
            </>
          )}
        </p>
      </div>
    </div>
  );
}
