import type { MetadataRoute } from 'next';

export default function manifest(): MetadataRoute.Manifest {
  return {
    id: '/',
    name: 'MyHub — ศูนย์รวมเว็บแอปส่วนตัว',
    short_name: 'MyHub',
    description:
      'ศูนย์รวมเว็บแอปส่วนตัว รวม CondoLoan Tracker, Quick Notes, GunKey Condo และ SubTrack ไว้ในที่เดียวพร้อมแจ้งเตือนบนมือถือ',
    lang: 'th',
    start_url: '/',
    scope: '/',
    display: 'standalone',
    display_override: ['standalone', 'minimal-ui'],
    background_color: '#020617',
    theme_color: '#4f46e5',
    categories: ['productivity', 'finance', 'utilities'],
    icons: [
      {
        src: '/icons/icon-192.png',
        sizes: '192x192',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'any',
      },
      {
        src: '/icons/icon-maskable-512.png',
        sizes: '512x512',
        type: 'image/png',
        purpose: 'maskable',
      },
    ],
    shortcuts: [
      {
        name: 'CondoLoan Tracker',
        short_name: 'ผ่อนคอนโด',
        description: 'ติดตามการผ่อนคอนโด คำนวณดอกเบี้ยลดต้นลดดอก และจำลองการโปะ',
        url: '/apps/condo-loan',
        icons: [
          {
            src: '/icons/shortcut-condoloan.png',
            sizes: '192x192',
            type: 'image/png',
          },
        ],
      },
      {
        name: 'Quick Notes',
        short_name: 'โน้ตด่วน',
        description: 'สมุดโน้ตด่วนในตัว MyHub',
        url: '/apps/notes',
        icons: [
          {
            src: '/icons/shortcut-notes.png',
            sizes: '192x192',
            type: 'image/png',
          },
        ],
      },
      {
        name: 'ศูนย์รวมแจ้งเตือน',
        short_name: 'แจ้งเตือน',
        description: 'รวมแจ้งเตือนสำคัญจาก CondoLoan, GunKey และ SubTrack',
        url: '/notifications',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
        ],
      },
      {
        name: 'ตั้งค่า & การแจ้งเตือน',
        short_name: 'ตั้งค่า',
        description: 'เช็กสถานะ Supabase กลางและจัดการแจ้งเตือน PWA',
        url: '/settings',
        icons: [
          {
            src: '/icons/icon-192.png',
            sizes: '192x192',
            type: 'image/png',
          },
        ],
      },
    ],
  };
}
