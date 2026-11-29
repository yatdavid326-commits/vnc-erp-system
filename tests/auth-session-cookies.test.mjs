import assert from 'node:assert/strict';
import test from 'node:test';
import { NextResponse } from 'next/server.js';
import {
  ACCESS_TOKEN_COOKIE,
  clearAuthCookies,
  createSignInResponse,
  MFA_PENDING_COOKIE,
  RECOVERY_ACCESS_COOKIE,
  RECOVERY_REFRESH_COOKIE,
  REFRESH_TOKEN_COOKIE,
  clearRecoveryCookies,
  setRecoveryCookies,
} from '../lib/auth/sessionCookies.ts';
import { validateSameOriginJsonRequest } from '../lib/auth/validateSameOriginJsonRequest.ts';
import { parseSignInLimit, signInClientKey, upstreamSignInErrorResponse } from '../lib/auth/signInRateLimit.ts';
import { requiresAal2 } from '../lib/auth/mfaAssurance.ts';

test('recovery session cookies are short-lived and scoped to the recovery endpoint', () => {
  const response = setRecoveryCookies(NextResponse.json({}), {
    access_token: 'recovery-access',
    refresh_token: 'recovery-refresh',
  });
  for (const name of [RECOVERY_ACCESS_COOKIE, RECOVERY_REFRESH_COOKIE]) {
    const cookie = response.cookies.get(name);
    assert.equal(cookie.httpOnly, true);
    assert.equal(cookie.sameSite, 'strict');
    assert.equal(cookie.path, '/api/auth/recovery/reset');
    assert.equal(cookie.maxAge, 300);
  }
  clearRecoveryCookies(response);
  for (const name of [RECOVERY_ACCESS_COOKIE, RECOVERY_REFRESH_COOKIE]) {
    assert.equal(response.cookies.get(name).maxAge, 0);
  }
});

test('MFA assurance requires AAL2 only when the account and JWT require it', () => {
  assert.equal(requiresAal2('aal1', 'aal1', 'aal2'), true);
  assert.equal(requiresAal2(undefined, undefined, 'aal2'), true);
  assert.equal(requiresAal2('aal2', 'aal2', 'aal2'), false);
  assert.equal(requiresAal2('aal1', 'aal1', 'aal1'), false);
  assert.equal(requiresAal2('aal1', 'aal2', 'aal2'), false);
});

test('upstream sign-in rate limits are not reported as incorrect credentials', async () => {
  const limited = upstreamSignInErrorResponse({ status: 429, message: 'Too many requests' });
  assert.equal(limited.status, 429);
  assert.match((await limited.json()).error, /temporalmente limitado/);
  assert.equal(limited.headers.get('retry-after'), null);
  assert.equal(limited.cookies.getAll().length, 0);

  const invalid = upstreamSignInErrorResponse({ status: 400, message: 'Invalid credentials' });
  assert.equal(invalid.status, 401);
  assert.deepEqual(await invalid.json(), { error: 'Invalid credentials' });
});

test('sign-in limiter uses only a valid Vercel client address in production', () => {
  const headers = new Headers({
    'x-vercel-forwarded-for': '203.0.113.1',
    'x-forwarded-for': '198.51.100.1',
  });
  const key = signInClientKey(headers, true, true, 'test-secret');
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(key, signInClientKey(new Headers({ 'x-vercel-forwarded-for': '203.0.113.1' }), true, true, 'test-secret'));
  assert.notEqual(key, signInClientKey(new Headers({ 'x-vercel-forwarded-for': '203.0.113.2' }), true, true, 'test-secret'));
  assert.equal(signInClientKey(new Headers({ 'x-vercel-forwarded-for': '203.0.113.1, 198.51.100.1' }), true, true, 'test-secret'), null);
  assert.equal(signInClientKey(new Headers(), true, true, 'test-secret'), null);
  assert.equal(signInClientKey(headers, false, true, 'test-secret'), null);
  assert.equal(signInClientKey(headers, true, true, undefined), null);
  assert.equal(
    signInClientKey(new Headers({ 'x-vercel-forwarded-for': '2001:0db8::1' }), true, true, 'test-secret'),
    signInClientKey(new Headers({ 'x-vercel-forwarded-for': '2001:db8:0:0:0:0:0:1' }), true, true, 'test-secret')
  );
});

test('sign-in limiter rejects malformed database responses', () => {
  assert.deepEqual(parseSignInLimit({ allowed: true, retry_after: 0 }), { allowed: true, retryAfter: 0 });
  assert.deepEqual(parseSignInLimit({ allowed: false, retry_after: 900 }), { allowed: false, retryAfter: 900 });
  for (const result of [null, {}, { allowed: true, retry_after: 1 }, { allowed: false, retry_after: 0 }, { allowed: false, retry_after: 901 }, { allowed: 'false', retry_after: 30 }]) {
    assert.equal(parseSignInLimit(result), null);
  }
});

test('sign-in request protection accepts same-origin JSON behind a proxy', () => {
  const request = new Request('http://localhost:3000/api/auth/signin', {
    method: 'POST',
    headers: {
      Host: 'erp.example.com',
      'X-Forwarded-Proto': 'https',
      Origin: 'https://erp.example.com',
      'Content-Type': 'application/json; charset=utf-8',
    },
    body: JSON.stringify({ username: 'admin', password: 'secret' }),
  });

  assert.equal(validateSameOriginJsonRequest(request), null);
});

test('sign-in request protection rejects missing and cross-origin origins', () => {
  const requests = [
    new Request('https://erp.example.com/api/auth/signin', {
      method: 'POST',
      headers: { Host: 'erp.example.com', 'Content-Type': 'application/json' },
      body: '{}',
    }),
    new Request('https://erp.example.com/api/auth/signin', {
      method: 'POST',
      headers: {
        Host: 'erp.example.com',
        Origin: 'https://attacker.example',
        'Content-Type': 'application/json',
      },
      body: '{}',
    }),
    new Request('https://erp.example.com/api/auth/signin', {
      method: 'POST',
      headers: {
        Origin: 'https://erp.example.com',
        'Content-Type': 'application/json',
      },
      body: '{}',
    }),
    new Request('https://erp.example.com/api/auth/signin', {
      method: 'POST',
      headers: {
        Host: 'erp.example.com',
        Origin: 'https://erp.example.com',
        'X-Forwarded-Proto': 'invalid',
        'Content-Type': 'application/json',
      },
      body: '{}',
    }),
  ];

  for (const request of requests) {
    const response = validateSameOriginJsonRequest(request);
    assert.equal(response?.status, 403);
  }
});

test('sign-in request protection rejects form content types', () => {
  const request = new Request('https://erp.example.com/api/auth/signin', {
    method: 'POST',
    headers: {
      Host: 'erp.example.com',
      Origin: 'https://erp.example.com',
      'Content-Type': 'text/plain',
    },
    body: '{"username":"admin","password":"secret"}',
  });

  const response = validateSameOriginJsonRequest(request);
  assert.equal(response?.status, 415);
});

test('sign-in keeps tokens out of JSON and sets both HttpOnly cookies', async () => {
  const response = createSignInResponse({
    access_token: 'test-access-token',
    refresh_token: 'test-refresh-token',
    expires_in: 3600,
  });

  assert.deepEqual(await response.json(), { authenticated: true });

  const accessCookie = response.cookies.get(ACCESS_TOKEN_COOKIE);
  const refreshCookie = response.cookies.get(REFRESH_TOKEN_COOKIE);
  assert.equal(accessCookie?.value, 'test-access-token');
  assert.equal(accessCookie?.httpOnly, true);
  assert.equal(accessCookie?.maxAge, 3600);
  assert.equal(refreshCookie?.value, 'test-refresh-token');
  assert.equal(refreshCookie?.httpOnly, true);
  assert.ok((refreshCookie?.maxAge ?? 0) > (accessCookie?.maxAge ?? 0));
});

test('sign-out clears both session cookies', () => {
  const response = clearAuthCookies(NextResponse.json({ success: true }));

  assert.equal(response.cookies.get(ACCESS_TOKEN_COOKIE)?.maxAge, 0);
  assert.equal(response.cookies.get(REFRESH_TOKEN_COOKIE)?.maxAge, 0);
  assert.equal(response.cookies.get(MFA_PENDING_COOKIE)?.maxAge, 0);
});
