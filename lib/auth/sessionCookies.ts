import { NextResponse } from 'next/server.js';
import type { Session } from '@supabase/supabase-js';

export const ACCESS_TOKEN_COOKIE = 'sb-access-token';
export const REFRESH_TOKEN_COOKIE = 'sb-refresh-token';
export const MFA_PENDING_COOKIE = 'sb-mfa-pending';
export const RECOVERY_ACCESS_COOKIE = 'sb-recovery-access';
export const RECOVERY_REFRESH_COOKIE = 'sb-recovery-refresh';

const REFRESH_TOKEN_MAX_AGE = 60 * 60 * 24 * 30;
const MFA_PENDING_MAX_AGE = 5 * 60;
const recoveryCookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'strict' as const,
  path: '/api/auth/recovery/reset',
  maxAge: MFA_PENDING_MAX_AGE,
};

const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production',
  sameSite: 'lax' as const,
  path: '/',
};

export function setAuthCookies(
  response: NextResponse,
  session: Pick<Session, 'access_token' | 'refresh_token' | 'expires_in'>
): NextResponse {
  setAccessTokenCookie(response, session.access_token, session.expires_in);
  response.cookies.set(REFRESH_TOKEN_COOKIE, session.refresh_token, {
    ...cookieOptions,
    maxAge: REFRESH_TOKEN_MAX_AGE,
  });
  return response;
}

export function setAccessTokenCookie(
  response: NextResponse,
  accessToken: string,
  maxAge: number
): NextResponse {
  response.cookies.set(ACCESS_TOKEN_COOKIE, accessToken, {
    ...cookieOptions,
    maxAge,
  });
  return response;
}

export function clearAuthCookies(response: NextResponse): NextResponse {
  for (const name of [ACCESS_TOKEN_COOKIE, REFRESH_TOKEN_COOKIE]) {
    response.cookies.set(name, '', { ...cookieOptions, maxAge: 0 });
  }
  response.cookies.set(MFA_PENDING_COOKIE, '', {
    ...cookieOptions,
    maxAge: 0,
  });
  return response;
}

export function setPendingMfaCookies(
  response: NextResponse,
  session: Pick<Session, 'access_token' | 'refresh_token' | 'expires_in'>
): NextResponse {
  response.cookies.set(ACCESS_TOKEN_COOKIE, session.access_token, {
    ...cookieOptions,
    maxAge: MFA_PENDING_MAX_AGE,
  });
  response.cookies.set(REFRESH_TOKEN_COOKIE, session.refresh_token, {
    ...cookieOptions,
    maxAge: MFA_PENDING_MAX_AGE,
  });
  response.cookies.set(MFA_PENDING_COOKIE, '1', {
    ...cookieOptions,
    maxAge: MFA_PENDING_MAX_AGE,
  });
  return response;
}

export function clearPendingMfaCookie(response: NextResponse): NextResponse {
  response.cookies.set(MFA_PENDING_COOKIE, '', {
    ...cookieOptions,
    maxAge: 0,
  });
  return response;
}

export function setRecoveryCookies(
  response: NextResponse,
  session: Pick<Session, 'access_token' | 'refresh_token'>
): NextResponse {
  response.cookies.set(RECOVERY_ACCESS_COOKIE, session.access_token, recoveryCookieOptions);
  response.cookies.set(RECOVERY_REFRESH_COOKIE, session.refresh_token, recoveryCookieOptions);
  return response;
}

export function clearRecoveryCookies(response: NextResponse): NextResponse {
  response.cookies.set(RECOVERY_ACCESS_COOKIE, '', { ...recoveryCookieOptions, maxAge: 0 });
  response.cookies.set(RECOVERY_REFRESH_COOKIE, '', { ...recoveryCookieOptions, maxAge: 0 });
  return response;
}

export function createSignInResponse(
  session: Pick<Session, 'access_token' | 'refresh_token' | 'expires_in'>
): NextResponse {
  return setAuthCookies(
    NextResponse.json({ authenticated: true }),
    session
  );
}
