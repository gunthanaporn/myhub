import type { Locale } from '../types.ts';
import { pickLocale } from '../types.ts';

export interface PageMetadataText {
  title: string;
  description: string;
}

export function getRootMetadata(locale: Locale): PageMetadataText {
  return pickLocale(locale, {
    th: {
      title: 'MyHub — ศูนย์รวมเว็บแอปส่วนตัว',
      description:
        'Hub หน้าเดียวสำหรับรวมเว็บแอปทั้งหมด (CondoLoan Tracker, Quick Notes, GunKey Condo, SubTrack และแอปใหม่ในอนาคต) บน Supabase โปรเจกต์กลาง',
    },
    en: {
      title: 'MyHub — Personal Web App Hub',
      description:
        'A single hub bringing together all personal web apps (CondoLoan Tracker, Quick Notes, GunKey Condo, SubTrack, and future apps) on a central Supabase project.',
    },
    zh: {
      title: 'MyHub — 个人应用中心',
      description:
        '统一汇总个人全部 Web 应用（CondoLoan Tracker、快捷笔记、GunKey Condo、SubTrack 及未来新应用），共用中心 Supabase 项目。',
    },
  });
}

export function getCondoLoanMetadata(locale: Locale): PageMetadataText {
  return pickLocale(locale, {
    th: {
      title: 'CondoLoan Tracker — ระบบจัดการและติดตามการผ่อนคอนโด | MyHub',
      description:
        'ติดตามการผ่อนคอนโดแบบลดต้นลดดอกรายวัน รองรับดอกเบี้ยขั้นบันได โปะกลางเดือน เครื่องคำนวณจำลองการโปะ คลังเอกสาร และรายงานสรุปรายปี',
    },
    en: {
      title: 'CondoLoan Tracker — Mortgage & Prepayment Manager | MyHub',
      description:
        'Track your condo mortgage with daily reducing-balance interest, tiered rates, mid-month prepayments, payoff simulator, document vault, and annual reports.',
    },
    zh: {
      title: 'CondoLoan Tracker — 公寓房贷与提前还款管理 | MyHub',
      description:
        '按日递减计息追踪公寓房贷，支持阶梯利率、月中提前还款、还款模拟、文档库及年度报告。',
    },
  });
}

export function getNotificationsMetadata(locale: Locale): PageMetadataText {
  return pickLocale(locale, {
    th: {
      title: 'ศูนย์รวมแจ้งเตือน | MyHub',
      description:
        'รวมทุกการแจ้งเตือนสำคัญจาก CondoLoan Tracker, GunKey Condo และ SubTrack พร้อมประวัติการส่ง Web Push ในหน้าเดียว',
    },
    en: {
      title: 'Alerts Center | MyHub',
      description:
        'Unified center for important alerts across CondoLoan Tracker, GunKey Condo, and SubTrack, plus Web Push delivery history.',
    },
    zh: {
      title: '通知中心 | MyHub',
      description:
        '汇总 CondoLoan Tracker、GunKey Condo 和 SubTrack 的重要提醒及 Web Push 发送历史记录。',
    },
  });
}

export function getPageTitle(pathname: string, locale: Locale): string {
  if (pathname.startsWith('/apps/condo-loan')) {
    return getCondoLoanMetadata(locale).title;
  }
  if (pathname.startsWith('/apps/notes')) {
    return pickLocale(locale, {
      th: 'โน้ตด่วน — Quick Notes | MyHub',
      en: 'Quick Notes | MyHub',
      zh: '快捷笔记 — Quick Notes | MyHub',
    });
  }
  if (pathname.startsWith('/notifications')) {
    return getNotificationsMetadata(locale).title;
  }
  if (pathname.startsWith('/settings')) {
    return pickLocale(locale, {
      th: 'ตั้งค่า & สถานะระบบ | MyHub',
      en: 'Settings & System Status | MyHub',
      zh: '设置与系统状态 | MyHub',
    });
  }
  if (pathname.startsWith('/login')) {
    return pickLocale(locale, {
      th: 'เข้าสู่ระบบ | MyHub',
      en: 'Sign In | MyHub',
      zh: '登录 | MyHub',
    });
  }
  return getRootMetadata(locale).title;
}

const DEFAULT_APP_DESCRIPTIONS: Record<
  string,
  { th: string; en: string; zh: string }
> = {
  'gunkey-condo': {
    th: 'จัดการคอนโดปล่อยเช่า สัญญาเช่า ใบแจ้งหนี้ มิเตอร์น้ำ งานซ่อม และเงินประกัน',
    en: 'Manage rental condos, leases, invoices, water meters, maintenance, and deposits.',
    zh: '管理出租公寓、租赁合同、账单、水表、维修工单及押金。',
  },
  subtrack: {
    th: 'ติดตาม Subscription รายเดือน/รายปี ตี้หารเก็บเงินเพื่อน และแจ้งเตือนวันต่ออายุ',
    en: 'Track monthly/annual subscriptions, split-sharing with friends, and renewal alerts.',
    zh: '追踪月付/年付订阅、好友拼车分摊及续费提醒。',
  },
  'condo-loan': {
    th: 'จัดการและติดตามการผ่อนคอนโด คำนวณดอกเบี้ยลดต้นลดดอกรายวัน จำลองการโปะ และบันทึกค่าใช้จ่ายคอนโด',
    en: 'Track condo mortgage repayments with daily reducing-balance interest, prepayment simulation, and condo expenses.',
    zh: '管理并追踪公寓房贷，按日递减计息、模拟提前还款并记录公寓支出。',
  },
  carfleet: {
    th: 'บริหารพอร์ตรถเช่า 3 คัน คำนวณค่าคอมมิชชั่นเพื่อน ติดตามค่างวดรถ เป้าวันเช่าคืนทุน และแจ้งเตือนประกัน',
    en: 'Track your 3-car rental fleet, partner commissions, loan installments, break-even days, and insurance alerts.',
    zh: '管理 3 辆出租车队、合作方佣金、车贷分期、回本天数与保险到期提醒。',
  },
  'quick-notes': {
    th: 'สมุดโน้ตด่วนในตัว MyHub (ต้นแบบแอปภายในสำหรับเพิ่มโปรเจกต์ถัดไป)',
    en: 'Built-in quick notepad inside MyHub (internal app template for future projects).',
    zh: 'MyHub 内置快捷记事本（用于新增内部应用的参考模板）。',
  },
};

export function getLocalizedAppDescription(
  app: { slug: string; description: string },
  locale: Locale
): string {
  const slug = app.slug.trim().toLowerCase();
  const defaults = DEFAULT_APP_DESCRIPTIONS[slug];
  const trimmed = app.description.trim();
  if (defaults && (trimmed === '' || trimmed === defaults.th)) {
    return defaults[locale];
  }
  return app.description;
}

export function getLocalizedWidgetStatusMessage(
  widgetKey: 'gunkey' | 'subtrack' | 'notes' | 'condoLoan' | 'carfleet',
  status: string,
  locale: Locale,
  rawMessage?: string
): string {
  const trimmed = (rawMessage ?? '').trim();

  if (status === 'preview') {
    if (
      widgetKey === 'condoLoan' &&
      trimmed.includes('04_condoloan_schema.sql')
    ) {
      return pickLocale(locale, {
        th: 'รันไฟล์ 04_condoloan_schema.sql เพื่อซิงก์คลาวด์ หรือใช้งาน LocalStorage ได้ทันที',
        en: 'Run 04_condoloan_schema.sql to enable cloud sync, or use LocalStorage right away.',
        zh: '运行 04_condoloan_schema.sql 开启云同步，或立即使用本地存储。',
      });
    }
    if (widgetKey === 'condoLoan' && trimmed.includes('LocalStorage')) {
      return pickLocale(locale, {
        th: 'ใช้งานผ่าน LocalStorage ได้ทันทีใน /apps/condo-loan',
        en: 'Ready to use with LocalStorage in /apps/condo-loan.',
        zh: '可直接在 /apps/condo-loan 中通过本地存储使用。',
      });
    }
    if (widgetKey === 'gunkey') {
      return pickLocale(locale, {
        th: 'เชื่อมต่อบัญชีเพื่อดึงสรุปผู้เช่า บิลค่าเช่า และงานแจ้งซ่อมแบบอัตโนมัติ',
        en: 'Connect your account to automatically load tenant, rent invoice, and maintenance summaries.',
        zh: '连接账号以自动汇总租客、租金账单和报修记录。',
      });
    }
    if (widgetKey === 'carfleet') {
      return pickLocale(locale, {
        th: 'เชื่อมต่อบัญชีเพื่อดึงสรุปรายได้รถเช่า ค่างวด ยอดรอโอน และแจ้งเตือนประกันภัยแบบอัตโนมัติ',
        en: 'Connect your account to load rental cash flow, installments, pending payouts, and insurance alerts.',
        zh: '连接账号以自动汇总租车现金流、车贷分期、待结算与保险提醒。',
      });
    }
    if (widgetKey === 'subtrack') {
      return pickLocale(locale, {
        th: 'เชื่อมต่อบัญชีเพื่อดึงยอดค่าสมาชิกต่อเดือนและรอบตัดบิลถัดไป',
        en: 'Connect your account to load monthly subscription totals and upcoming renewals.',
        zh: '连接账号以自动获取月度订阅支出及下次续费日期。',
      });
    }
    if (widgetKey === 'notes') {
      return pickLocale(locale, {
        th: 'เริ่มจดโน้ตด่วนได้ทันที',
        en: 'Start capturing quick notes right away.',
        zh: '立即开始记录快捷笔记。',
      });
    }
    return pickLocale(locale, {
      th: 'เปิดใช้งานใน /apps/condo-loan เพื่อเริ่มติดตามการผ่อนคอนโด',
      en: 'Open /apps/condo-loan to start tracking your condo loan.',
      zh: '打开 /apps/condo-loan 开始追踪公寓房贷。',
    });
  }

  if (status === 'unconfigured') {
    if ((widgetKey === 'gunkey' || widgetKey === 'carfleet') && trimmed.includes('SUPABASE_SERVICE_ROLE_KEY')) {
      const schemaLabel = widgetKey === 'carfleet' ? 'carfleet' : 'gunkey';
      return pickLocale(locale, {
        th: `ต้องตั้งค่า SUPABASE_SERVICE_ROLE_KEY ฝั่ง Server เพื่ออ่าน schema ${schemaLabel}`,
        en: `Configure SUPABASE_SERVICE_ROLE_KEY on the server to read the ${schemaLabel} schema.`,
        zh: `请在服务端配置 SUPABASE_SERVICE_ROLE_KEY 以读取 ${schemaLabel} schema。`,
      });
    }
    if ((widgetKey === 'gunkey' || widgetKey === 'carfleet') && trimmed.includes('Admin Client')) {
      return pickLocale(locale, {
        th: 'ไม่สามารถสร้าง Admin Client ได้',
        en: 'Unable to initialize the Admin Client.',
        zh: '无法初始化 Admin Client。',
      });
    }
    return pickLocale(locale, {
      th: 'ยังไม่ได้ตั้งค่า Supabase',
      en: 'Supabase is not configured yet.',
      zh: '尚未配置 Supabase。',
    });
  }

  if (status === 'error' && trimmed.startsWith('เชื่อมต่อ schema ')) {
    const schemaName =
      widgetKey === 'notes'
        ? 'hub'
        : widgetKey === 'gunkey'
          ? 'gunkey'
          : widgetKey === 'carfleet'
            ? 'carfleet'
            : 'subtrack';
    return pickLocale(locale, {
      th: `เชื่อมต่อ schema ${schemaName} ไม่สำเร็จ`,
      en: `Failed to connect to the ${schemaName} schema.`,
      zh: `连接 ${schemaName} schema 失败。`,
    });
  }

  if (trimmed) return trimmed;

  return pickLocale(locale, {
    th: 'ไม่สามารถโหลดข้อมูลสรุปได้',
    en: 'Unable to load summary data.',
    zh: '无法加载摘要数据。',
  });
}
