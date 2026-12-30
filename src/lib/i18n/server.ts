import { cookies } from 'next/headers';
import type { NextRequest } from 'next/server';
import {
  DEFAULT_LOCALE,
  isLocale,
  LOCALE_COOKIE_NAME,
  normalizeLocale,
  type Locale,
} from './types';

export async function getServerLocale(): Promise<Locale> {
  try {
    const cookieStore = await cookies();
    const raw = cookieStore.get(LOCALE_COOKIE_NAME)?.value;
    return isLocale(raw) ? raw : DEFAULT_LOCALE;
  } catch {
    return DEFAULT_LOCALE;
  }
}

export function readLocaleFromRequest(
  request: NextRequest,
  override?: unknown
): Locale {
  if (isLocale(override)) {
    return override;
  }
  if (typeof override === 'string' && override.trim()) {
    return normalizeLocale(override);
  }
  const cookieValue = request.cookies.get(LOCALE_COOKIE_NAME)?.value;
  if (isLocale(cookieValue)) {
    return cookieValue;
  }
  return DEFAULT_LOCALE;
}
