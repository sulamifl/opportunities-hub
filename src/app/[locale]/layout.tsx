import { NextIntlClientProvider } from 'next-intl';
import { getMessages } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { routing } from '@/i18n/routing';
import type { Metadata, Viewport } from 'next';
import Navbar from '@/components/layout/Navbar';
import ThemeProvider from '@/components/layout/ThemeProvider';
import VoiceAssistant from '@/components/ai-assistant/VoiceAssistant';
import Footer from '@/components/layout/Footer';
import ToastContainer from '@/components/layout/Toast';
import ScrollEffects from '@/components/layout/ScrollEffects';
import '@/app/globals.css';

export const metadata: Metadata = {
  title: 'Opp Hub — Educational Opportunities & Async Learning',
  description: 'Find competitions, scholarships, internships, and self-paced courses tailored for students in Kazakhstan & CIS.',
  keywords: ['education', 'scholarships', 'competitions', 'courses', 'opp-hub', 'kazakhstan'],
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 5,
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#f3f7ff' },
    { media: '(prefers-color-scheme: dark)', color: '#070c1e' },
  ],
};

export default async function LocaleLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ locale: string }>;
}) {
  const { locale } = await params;
  if (!routing.locales.includes(locale as any)) {
    notFound();
  }
  const messages = await getMessages();

  return (
    <>
      <ThemeProvider>
        <NextIntlClientProvider messages={messages}>
          <ScrollEffects />
          <Navbar />
          <main className="min-h-screen">
            {children}
          </main>
          <Footer />
          <VoiceAssistant />
          <ToastContainer toasts={[]} />
        </NextIntlClientProvider>
      </ThemeProvider>
    </>
  );
}
