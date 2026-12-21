'use client';

import { useState } from 'react';
import AssistantPanel from './AssistantPanel';

export default function VoiceAssistant() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <>
      {/* Voice FAB */}
      <button
        id="voice-assistant-fab"
        onClick={() => setIsOpen(!isOpen)}
        aria-label="AI assistant"
        className="fixed bottom-5 sm:bottom-7 right-5 sm:right-7 z-[200] w-12 h-12 sm:w-14 sm:h-14 rounded-full border-none cursor-pointer flex items-center justify-center transition-all"
        style={{
          background: 'var(--accent-grad)',
          color: 'var(--on-accent)',
          boxShadow: '0 0 40px var(--accent-glow)',
        }}
        onMouseEnter={e => { e.currentTarget.style.transform = 'scale(1.1)'; }}
        onMouseLeave={e => { e.currentTarget.style.transform = 'scale(1)'; }}
      >
        {/* Pulse ring */}
        <span className="absolute inset-0 rounded-full" style={{
          border: '2px solid var(--accent)',
          animation: 'pulseRing 2s infinite',
        }} />
        <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 1a3 3 0 0 0-3 3v8a3 3 0 0 0 6 0V4a3 3 0 0 0-3-3z" />
          <path d="M19 10v2a7 7 0 0 1-14 0v-2" />
          <line x1="12" y1="19" x2="12" y2="23" />
          <line x1="8" y1="23" x2="16" y2="23" />
        </svg>
      </button>

      <AssistantPanel isOpen={isOpen} onClose={() => setIsOpen(false)} />
    </>
  );
}
