import { createServer, type Server } from 'node:http';
import { expect, test } from '@playwright/test';

const factorId = 'ed8c4009-88bf-4aeb-a0a8-6e63841f3d09';
const factor = { id: factorId, factor_type: 'totp', status: 'verified' };
const password = 'ExamplePassword123!';
let server: Server;
let verifyCount = 0;
let updateCount = 0;
let failUpdateOnce = false;

function session(aal: 'aal1' | 'aal2', hasFactor: boolean) {
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const user = { id: '550e8400-e29b-41d4-a716-446655440004', factors: hasFactor ? [factor] : [] };
  return {
    access_token: `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ exp: Math.floor(Date.now() / 1000) + 3600, aal, hasFactor })}.c2ln`,
    refresh_token: 'fake-refresh',
    expires_in: 3600,
    token_type: 'bearer',
    user,
  };
}

test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
    const send = (status: number, data: object) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    const path = req.url?.split('?')[0];
    if (path === '/auth/v1/verify' && req.method === 'POST') {
      verifyCount++;
      if (verifyCount > 1) return send(403, { code: 'otp_expired', msg: 'Expired' });
      return send(200, session('aal1', body.token_hash.startsWith('mfa')));
    }
    if (path === '/auth/v1/user' && req.method === 'GET') {
      const token = req.headers.authorization?.replace('Bearer ', '') ?? '';
      const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
      return send(200, session('aal1', claims.hasFactor).user);
    }
    if (path === `/auth/v1/factors/${factorId}/challenge`) {
      return send(200, { id: 'challenge', type: 'totp' });
    }
    if (path === `/auth/v1/factors/${factorId}/verify`) {
      if (body.code !== '123456') return send(400, { code: 'mfa_verification_failed', msg: 'Invalid code' });
      return send(200, session('aal2', true));
    }
    if (path === '/auth/v1/user' && req.method === 'PUT') {
      updateCount++;
      if (failUpdateOnce) {
        failUpdateOnce = false;
        return send(500, { code: 'unexpected_failure', msg: 'Temporary failure' });
      }
      const token = req.headers.authorization?.replace('Bearer ', '') ?? '';
      const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString());
      if (claims.hasFactor && claims.aal !== 'aal2') {
        return send(401, { code: 'insufficient_aal', msg: 'AAL2 required' });
      }
      return send(200, session('aal1', claims.hasFactor).user);
    }
    return send(404, { msg: 'Unexpected test request' });
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(54321, '127.0.0.1', resolve);
  });
});

test.afterAll(async () => {
  await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
});

test.beforeEach(() => {
  verifyCount = 0;
  updateCount = 0;
  failUpdateOnce = false;
});

test('recovery requires MFA, permits a retry, and consumes the email token only once', async ({ request }) => {
  const headers = { Origin: 'http://127.0.0.1:3000' };
  const first = await request.post('/api/auth/recovery/reset', {
    headers,
    data: { token_hash: `mfa${'a'.repeat(32)}`, password },
  });
  expect(first.status()).toBe(200);
  expect(await first.json()).toEqual({ mfaRequired: true, recoveryPending: true });
  expect(updateCount).toBe(0);

  const incorrect = await request.post('/api/auth/recovery/reset', {
    headers,
    data: { resume: true, mfa_code: '000000', password },
  });
  expect(incorrect.status()).toBe(401);
  expect((await incorrect.json()).mfaRequired).toBe(true);
  expect(updateCount).toBe(0);

  const success = await request.post('/api/auth/recovery/reset', {
    headers,
    data: { resume: true, mfa_code: '123456', password },
  });
  expect(success.status()).toBe(200);
  expect(await success.json()).toEqual({ authenticated: true, message: 'Contraseña actualizada.' });
  expect(verifyCount).toBe(1);
  expect(updateCount).toBe(1);

  const repeated = await request.post('/api/auth/recovery/reset', {
    headers,
    data: { resume: true, mfa_code: '123456', password },
  });
  expect(repeated.status()).toBe(401);
});

test('recovery without MFA still updates the password', async ({ request }) => {
  const response = await request.post('/api/auth/recovery/reset', {
    headers: { Origin: 'http://127.0.0.1:3000' },
    data: { token_hash: `plain${'a'.repeat(32)}`, password },
  });
  expect(response.status()).toBe(200);
  expect((await response.json()).authenticated).toBe(true);
  expect(updateCount).toBe(1);
});

test('resuming recovery without a recovery session is rejected', async ({ request }) => {
  const response = await request.post('/api/auth/recovery/reset', {
    headers: { Origin: 'http://127.0.0.1:3000' },
    data: { resume: true, mfa_code: '123456', password },
  });
  expect(response.status()).toBe(401);
  expect(verifyCount).toBe(0);
  expect(updateCount).toBe(0);
});

test('a failed password update can be retried after MFA without reusing the email token', async ({ request }) => {
  const headers = { Origin: 'http://127.0.0.1:3000' };
  await request.post('/api/auth/recovery/reset', {
    headers,
    data: { token_hash: `mfa${'a'.repeat(32)}`, password },
  });
  failUpdateOnce = true;
  const failed = await request.post('/api/auth/recovery/reset', {
    headers,
    data: { resume: true, mfa_code: '123456', password },
  });
  expect(failed.status()).toBe(503);
  expect((await failed.json()).recoveryPending).toBe(true);

  const retry = await request.post('/api/auth/recovery/reset', {
    headers,
    data: { resume: true, password },
  });
  expect(retry.status()).toBe(200);
  expect(verifyCount).toBe(1);
  expect(updateCount).toBe(2);
});
