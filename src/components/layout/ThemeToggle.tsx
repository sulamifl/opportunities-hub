'use client';

import { useTheme } from './ThemeProvider';

export default function ThemeToggle() {
  const { toggleTheme } = useTheme();

  return (
    <button
      type="button"
      onClick={toggleTheme}
      className="w-10 h-10 rounded-full flex items-center justify-center text-[18px] cursor-pointer transition-all hover:scale-110 active-press"
      style={{ background: 'var(--surface)', border: '1.5px solid var(--border)' }}
      aria-label="Toggle color theme"
      title="Light / dark theme"
    >
      <span className="theme-icon-sun" aria-hidden="true">☀️</span>
      <span className="theme-icon-moon" aria-hidden="true">🌙</span>
    </button>
  );
}
