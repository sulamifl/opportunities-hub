'use client';

export default function Footer() {
  return (
    <footer className="border-t border-[var(--border)]" style={{ background: 'var(--bg-alt)' }}>
      <div className="container-page py-10 sm:py-12">
        {/* Expanded top section: brand + newsletter */}
        <div className="mb-10 sm:mb-12 p-6 sm:p-8 rounded-2xl" style={{ background: 'var(--surface)', border: '1px solid var(--border)' }}>
          <div className="flex flex-col sm:flex-row items-center sm:items-start justify-between gap-4 sm:gap-6">
            <div className="flex items-center gap-2">
              <img src="/images/logo-icon.svg" alt="Opp Hub" className="w-8 h-8 sm:w-10 sm:h-10" />
              <span className="font-display text-[22px] sm:text-[26px] font-bold" style={{ color: 'var(--fg)' }}>Opp Hub</span>
            </div>
            <p className="text-[14px] sm:text-[15px] leading-relaxed text-center sm:text-left" style={{ color: 'var(--fg-dim)' }}>
              Empowering students in Kazakhstan & CIS with educational opportunities and async learning.
            </p>
            {/* Simple newsletter signup */}
            <form className="flex gap-2 w-full sm:w-auto max-w-xs" onSubmit={e => { e.preventDefault(); alert('Thanks for subscribing!'); }}>
              <input
                type="email"
                placeholder="Your email"
                className="flex-1 px-4 py-2 rounded-full text-[14px] focus:outline-none focus:ring-2"
                style={{ background: 'var(--bg)', color: 'var(--fg)', border: '1px solid var(--border)' }}
              />
              <button
                type="submit"
                className="px-5 py-2 rounded-full text-[14px] font-semibold no-underline transition-all"
                style={{ background: 'var(--accent)', color: '#0a0a0f' }}
              >
                Subscribe
              </button>
            </form>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-6 sm:gap-8">
          {/* Brand */}
          <div className="col-span-2 md:col-span-1">
            <div className="flex items-center gap-2 mb-3 sm:mb-4">
              <img src="/images/logo-icon.svg" alt="Opp Hub" className="w-7 h-7 sm:w-8 sm:h-8" />
              <span className="font-display text-[18px] sm:text-[20px] font-bold" style={{ color: 'var(--fg)' }}>Opp Hub</span>
            </div>
            <p className="text-[13px] sm:text-[14px] leading-relaxed" style={{ color: 'var(--fg-dim)' }}>
              Empowering students in Kazakhstan & CIS with educational opportunities and async learning.
            </p>
          </div>

          {/* Links */}
          <div>
            <h4 className="font-semibold text-[14px] mb-4 uppercase tracking-wider" style={{ color: 'var(--fg)' }}>Platform</h4>
            <ul className="space-y-2">
              {['Opportunities', 'Courses', 'Roadmap', 'Dashboard'].map(item => (
                <li key={item}>
                  <a href={`/${item.toLowerCase()}`} className="text-[14px] no-underline transition-all" style={{ color: 'var(--fg-dim)' }}
                    onMouseEnter={e => e.currentTarget.style.color = 'var(--accent)'}
                    onMouseLeave={e => e.currentTarget.style.color = 'var(--fg-dim)'}
                  >
                    {item}
                  </a>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h4 className="font-semibold text-[14px] mb-4 uppercase tracking-wider" style={{ color: 'var(--fg)' }}>Resources</h4>
            <ul className="space-y-2">
              {['Help Center', 'Blog', 'Community', 'Mentors'].map(item => (
                <li key={item}>
                  <span className="text-[14px] cursor-default" style={{ color: 'var(--fg-dim)' }}>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h4 className="font-semibold text-[14px] mb-4 uppercase tracking-wider" style={{ color: 'var(--fg)' }}>Legal</h4>
            <ul className="space-y-2">
              {['Privacy Policy', 'Terms of Service', 'Cookie Policy'].map(item => (
                <li key={item}>
                  <span className="text-[14px] cursor-default" style={{ color: 'var(--fg-dim)' }}>{item}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>

        {/* Bottom */}
        <div className="mt-10 pt-6 border-t flex flex-col sm:flex-row items-center justify-between gap-4" style={{ borderColor: 'var(--border)' }}>
          <p className="text-[13px]" style={{ color: 'var(--muted)' }}>
            © 2026 Opp Hub. Built for students in Kazakhstan & CIS.
          </p>
          <div className="flex items-center gap-4">
            {['🇰🇿', '🇷🇺', '🇬🇧'].map(flag => (
              <span key={flag} className="text-[18px] cursor-pointer opacity-60 hover:opacity-100 transition-opacity">{flag}</span>
            ))}
          </div>
        </div>
      </div>
    </footer>
  );
}
