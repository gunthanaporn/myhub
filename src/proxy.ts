import { createServerClient } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { getSupabasePublicConfig, isSupabaseConfigured } from './lib/supabase/config';
import { isAllowedOwnerEmail } from './lib/validation';

export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Always let Vercel Cron endpoint handle its own bearer token auth
  if (pathname.startsWith('/api/cron/')) {
    return NextResponse.next();
  }

  // Allow Preview / Setup Mode before central Supabase env vars are configured
  if (!isSupabaseConfigured()) {
    return NextResponse.next();
  }

  const { url, anonKey, hubSchema } = getSupabasePublicConfig();
  let response = NextResponse.next({ request });

  const supabase = createServerClient(url, anonKey, {
    db: { schema: hubSchema },
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet) {
        cookiesToSet.forEach(({ name, value }) => {
          request.cookies.set(name, value);
        });
        response = NextResponse.next({ request });
        cookiesToSet.forEach(({ name, value, options }) => {
          response.cookies.set(name, value, options);
        });
      },
    },
  });

  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  // API routes return JSON 401/403 from their own handlers instead of HTML redirects
  if (pathname.startsWith('/api/')) {
    return response;
  }

  const isLoginPage = pathname === '/login';
  if (!user && !isLoginPage) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = '/login';
    const hasAuthCookie = request.cookies
      .getAll()
      .some((c) => c.name.includes('-auth-token'));
    if (authError && hasAuthCookie) {
      console.error('[MyHub proxy] supabase.auth.getUser failed:', authError.message);
      loginUrl.search =
        authError.name === 'AuthRetryableFetchError'
          ? '?error=auth_network'
          : '';
    } else {
      loginUrl.search = '';
    }
    return NextResponse.redirect(loginUrl);
  }

  if (user && !isAllowedOwnerEmail(user.email, process.env.MYHUB_OWNER_EMAIL)) {
    if (!isLoginPage) {
      const loginUrl = request.nextUrl.clone();
      loginUrl.pathname = '/login';
      loginUrl.search = '?error=forbidden';
      return NextResponse.redirect(loginUrl);
    }
    return response;
  }

  if (user && isLoginPage) {
    const homeUrl = request.nextUrl.clone();
    homeUrl.pathname = '/';
    homeUrl.search = '';
    return NextResponse.redirect(homeUrl);
  }

  return response;
}

export const config = {
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|manifest\\.webmanifest|manifest\\.json|sw\\.js|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|webmanifest)$).*)',
  ],
};
