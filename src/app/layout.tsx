import type { Metadata, Viewport } from 'next';
import { Noto_Sans_Thai, Plus_Jakarta_Sans } from 'next/font/google';
import { LanguageProvider } from '@/components/LanguageProvider';
import { PrivacyProvider } from '@/components/PrivacyProvider';
import { PwaProvider } from '@/components/PwaProvider';
import { ThemeProvider } from '@/components/ThemeProvider';
import { getRootMetadata } from '@/lib/i18n/messages/common';
import { getServerLocale } from '@/lib/i18n/server';
import { getHtmlLang } from '@/lib/i18n/types';
import './globals.css';

const notoThai = Noto_Sans_Thai({
  subsets: ['thai', 'latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-noto-thai',
});

const jakarta = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-jakarta',
});

export async function generateMetadata(): Promise<Metadata> {
  const locale = await getServerLocale();
  const text = getRootMetadata(locale);
  return {
    applicationName: 'MyHub',
    title: text.title,
    description: text.description,
    manifest: '/manifest.webmanifest',
    appleWebApp: {
      capable: true,
      statusBarStyle: 'default',
      title: 'MyHub',
    },
    formatDetection: {
      telephone: false,
    },
    icons: {
      icon: [
        { url: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
        { url: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
      ],
      apple: [
        { url: '/icons/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
      ],
    },
  };
}

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#4f46e5' },
    { media: '(prefers-color-scheme: dark)', color: '#020617' },
  ],
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

const themeInitScript = `(function(){try{var t=localStorage.getItem('myhub-theme');var d=t==='dark'||(t!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(d)document.documentElement.classList.add('dark');else document.documentElement.classList.remove('dark');}catch(e){}})();`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  const initialLocale = await getServerLocale();
  return (
    <html
      lang={getHtmlLang(initialLocale)}
      data-privacy="hidden"
      suppressHydrationWarning
      className={`${notoThai.variable} ${jakarta.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeInitScript }} />
      </head>
      <body className="min-h-screen antialiased">
        <LanguageProvider initialLocale={initialLocale}>
          <ThemeProvider>
            <PrivacyProvider>
              <PwaProvider>{children}</PwaProvider>
            </PrivacyProvider>
          </ThemeProvider>
        </LanguageProvider>
      </body>
    </html>
  );
}
