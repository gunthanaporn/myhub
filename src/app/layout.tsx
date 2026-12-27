import type { Metadata, Viewport } from 'next';
import { Noto_Sans_Thai, Plus_Jakarta_Sans } from 'next/font/google';
import { PrivacyProvider } from '@/components/PrivacyProvider';
import { PwaProvider } from '@/components/PwaProvider';
import { ThemeProvider } from '@/components/ThemeProvider';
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

export const metadata: Metadata = {
  applicationName: 'MyHub',
  title: 'MyHub — ศูนย์รวมเว็บแอปส่วนตัว',
  description:
    'Hub หน้าเดียวสำหรับรวมเว็บแอปทั้งหมด (CondoLoan Tracker, Quick Notes, GunKey Condo, SubTrack และแอปใหม่ในอนาคต) บน Supabase โปรเจกต์กลาง',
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

export const viewport: Viewport = {
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#4f46e5' },
    { media: '(prefers-color-scheme: dark)', color: '#020617' },
  ],
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
};

const clientInitScript = `(function(){try{var t=localStorage.getItem('myhub-theme');var d=t==='dark'||(t!=='light'&&window.matchMedia('(prefers-color-scheme: dark)').matches);if(d)document.documentElement.classList.add('dark');else document.documentElement.classList.remove('dark');if(localStorage.getItem('myhub-privacy')==='hidden')document.documentElement.dataset.privacy='hidden';}catch(e){}})();`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="th" suppressHydrationWarning className={`${notoThai.variable} ${jakarta.variable}`}>
      <head>
        <script dangerouslySetInnerHTML={{ __html: clientInitScript }} />
      </head>
      <body className="min-h-screen antialiased">
        <ThemeProvider>
          <PrivacyProvider>
            <PwaProvider>{children}</PwaProvider>
          </PrivacyProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
