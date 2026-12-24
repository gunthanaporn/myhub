export type HubAppKind = 'external' | 'internal';

export type HubAppIconKey =
  | 'Building2'
  | 'CalendarClock'
  | 'StickyNote'
  | 'LayoutGrid'
  | 'Wallet'
  | 'CheckSquare'
  | 'FolderKanban'
  | 'Sparkles'
  | 'Globe'
  | 'BookOpen'
  | 'Landmark';

export const HUB_ICON_OPTIONS: HubAppIconKey[] = [
  'Building2',
  'CalendarClock',
  'StickyNote',
  'LayoutGrid',
  'Wallet',
  'CheckSquare',
  'FolderKanban',
  'Sparkles',
  'Globe',
  'BookOpen',
  'Landmark',
];

export const HUB_ACCENT_OPTIONS = [
  '#4f46e5',
  '#059669',
  '#d97706',
  '#0284c7',
  '#e11d48',
  '#7c3aed',
  '#0d9488',
  '#475569',
];

export interface HubApp {
  id: string;
  slug: string;
  name: string;
  description: string;
  kind: HubAppKind;
  url: string;
  schemaName: string;
  icon: HubAppIconKey;
  accentColor: string;
  category: string;
  isPinned: boolean;
  isArchived: boolean;
  sortOrder: number;
}

export interface HubAppInput {
  slug?: string;
  name: string;
  description: string;
  kind: HubAppKind;
  url: string;
  schemaName: string;
  icon: HubAppIconKey;
  accentColor: string;
  category: string;
  isPinned: boolean;
}

export interface HubNote {
  id: string;
  title: string;
  content: string;
  tag: string;
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
}

export function isValidIconKey(value: string): value is HubAppIconKey {
  return (HUB_ICON_OPTIONS as string[]).includes(value);
}

export function getDefaultHubApps(envUrls?: {
  gunkeyUrl?: string;
  subtrackUrl?: string;
}): HubApp[] {
  return [
    {
      id: 'default-gunkey',
      slug: 'gunkey-condo',
      name: 'GunKey Condo',
      description: 'จัดการคอนโดปล่อยเช่า สัญญาเช่า ใบแจ้งหนี้ มิเตอร์น้ำ งานซ่อม และเงินประกัน',
      kind: 'external',
      url: envUrls?.gunkeyUrl?.trim() ?? '',
      schemaName: 'gunkey',
      icon: 'Building2',
      accentColor: '#059669',
      category: 'property',
      isPinned: true,
      isArchived: false,
      sortOrder: 10,
    },
    {
      id: 'default-subtrack',
      slug: 'subtrack',
      name: 'SubTrack',
      description: 'ติดตาม Subscription รายเดือน/รายปี ตี้หารเก็บเงินเพื่อน และแจ้งเตือนวันต่ออายุ',
      kind: 'external',
      url: envUrls?.subtrackUrl?.trim() ?? '',
      schemaName: 'subtrack',
      icon: 'CalendarClock',
      accentColor: '#4f46e5',
      category: 'finance',
      isPinned: true,
      isArchived: false,
      sortOrder: 20,
    },
    {
      id: 'default-condo-loan',
      slug: 'condo-loan',
      name: 'CondoLoan Tracker',
      description:
        'จัดการและติดตามการผ่อนคอนโด คำนวณดอกเบี้ยลดต้นลดดอกรายวัน จำลองการโปะ และบันทึกค่าใช้จ่ายคอนโด',
      kind: 'internal',
      url: '/apps/condo-loan',
      schemaName: 'condoloan',
      icon: 'Landmark',
      accentColor: '#0d9488',
      category: 'finance',
      isPinned: true,
      isArchived: false,
      sortOrder: 25,
    },
    {
      id: 'default-notes',
      slug: 'quick-notes',
      name: 'Quick Notes',
      description: 'สมุดโน้ตด่วนในตัว MyHub (ต้นแบบแอปภายในสำหรับเพิ่มโปรเจกต์ถัดไป)',
      kind: 'internal',
      url: '/apps/notes',
      schemaName: 'hub',
      icon: 'StickyNote',
      accentColor: '#d97706',
      category: 'productivity',
      isPinned: true,
      isArchived: false,
      sortOrder: 30,
    },
  ];
}
