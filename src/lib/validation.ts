import crypto from 'node:crypto';

const SCHEMA_IDENTIFIER_RE = /^[a-z_][a-z0-9_]*$/;
const INTERNAL_PATH_RE = /^\/[a-zA-Z0-9\-_/.?=&%#]*$/;

export function resolveSchemaName(raw: string | undefined, fallback = 'public'): string {
  const candidate = (raw ?? '').trim();
  if (candidate && SCHEMA_IDENTIFIER_RE.test(candidate)) {
    return candidate;
  }
  const safeFallback = fallback.trim();
  return SCHEMA_IDENTIFIER_RE.test(safeFallback) ? safeFallback : 'public';
}

export function sanitizeAppUrl(
  raw: string,
  kind: 'external' | 'internal'
): string | null {
  const trimmed = raw.trim();
  if (kind === 'internal') {
    if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return null;
    if (!INTERNAL_PATH_RE.test(trimmed)) return null;
    return trimmed;
  }

  if (trimmed === '') return '';

  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString();
  } catch {
    return null;
  }
}

export function isAllowedOwnerEmail(
  email: string | null | undefined,
  allowlistRaw: string | undefined
): boolean {
  const allowlist = (allowlistRaw ?? '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean);

  if (allowlist.length === 0) {
    return true;
  }

  const normalized = (email ?? '').trim().toLowerCase();
  if (!normalized) return false;
  return allowlist.includes(normalized);
}

export function verifyCronBearerToken(
  authHeader: string | null,
  secret: string | undefined
): boolean {
  const expectedSecret = (secret ?? '').trim();
  if (!expectedSecret || !authHeader) return false;
  const expectedHeader = `Bearer ${expectedSecret}`;
  const a = Buffer.from(authHeader, 'utf8');
  const b = Buffer.from(expectedHeader, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function slugifyAppName(name: string): string {
  const cleaned = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || `app-${Date.now().toString(36)}`;
}
