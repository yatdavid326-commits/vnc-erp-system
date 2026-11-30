import { createServer, type Server } from 'node:http';
import { expect, test } from '@playwright/test';

const authId = '550e8400-e29b-41d4-a716-446655440004';
const profileId = '550e8400-e29b-41d4-a716-446655440003';
const employeeId = '550e8400-e29b-41d4-a716-446655440002';
const factorId = 'ed8c4009-88bf-4aeb-a0a8-6e63841f3d09';
const factor = { id: factorId, factor_type: 'totp', status: 'verified' };
const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
const token = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: authId, exp: Math.floor(Date.now() / 1000) + 3600, aal: 'aal1' })}.c2ln`;
const user = { id: authId, email: 'user@example.invalid', factors: [] };
let server: Server;
let admin = false;
let allowSelf = false;
let hasFactor = false;
let factorDeleteFails = false;
let signInCount = 0;
let passwordUpdates = 0;
let permissionUpdates = 0;
let accountLinks = 0;
let auditFails = false;
let signOutCount = 0;
const newAuthId = '550e8400-e29b-41d4-a716-446655440006';
let createdAuth: { email: string; password: string; email_confirm: boolean } | null = null;
let createdRecords: Record<string, unknown> | null = null;
let deletedAuth = false;
let transactionError: 'duplicate' | 'uncertain' | null = null;
let deleteFails = false;
let activateFails = false;
let activatedAuth: { password: string; email_confirm: boolean } | null = null;

test.beforeAll(async () => {
  server = createServer(async (req, res) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(Buffer.from(chunk));
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : {};
    const url = new URL(req.url ?? '/', 'http://127.0.0.1:54321');
    const send = (status: number, data: object | object[]) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    if (url.pathname === '/auth/v1/user' && req.method === 'GET') return send(200, user);
    if (url.pathname === '/auth/v1/token' && req.method === 'POST') {
      signInCount++;
      if (body.password !== 'OldPassword123!') return send(400, { code: 'invalid_credentials', msg: 'Invalid credentials' });
      return send(200, { access_token: token, refresh_token: 'fake-refresh', expires_in: 3600, token_type: 'bearer', user });
    }
    if (url.pathname === '/auth/v1/user' && req.method === 'PUT') {
      passwordUpdates++;
      return send(200, user);
    }
    if (url.pathname === '/auth/v1/logout') { signOutCount++; return send(204, {}); }
    if (url.pathname === '/auth/v1/admin/users' && req.method === 'POST') {
      createdAuth = body;
      return send(200, { id: newAuthId, email: body.email });
    }
    if (url.pathname === `/auth/v1/admin/users/${newAuthId}` && req.method === 'GET') {
      return send(200, { id: newAuthId, email: createdAuth?.email });
    }
    if (url.pathname === `/auth/v1/admin/users/${newAuthId}` && req.method === 'PUT') {
      activatedAuth = body;
      if (activateFails) return send(500, { code: 'unexpected_failure', msg: 'failed' });
      return send(200, { id: newAuthId, email: createdAuth?.email });
    }
    if (url.pathname === `/auth/v1/admin/users/${newAuthId}` && req.method === 'DELETE') {
      if (deleteFails) return send(500, { code: 'unexpected_failure', msg: 'failed' });
      deletedAuth = true;
      return send(200, { id: newAuthId });
    }
    if (url.pathname === `/auth/v1/admin/users/${authId}` && req.method === 'PUT') {
      passwordUpdates++;
      return send(200, user);
    }
    if (url.pathname === `/auth/v1/admin/users/${authId}/factors` && req.method === 'GET') {
      return send(200, hasFactor ? [factor] : []);
    }
    if (url.pathname === `/auth/v1/admin/users/${authId}/factors/${factorId}` && req.method === 'DELETE') {
      if (factorDeleteFails) return send(500, { code: 'unexpected_failure', msg: 'failed' });
      hasFactor = false;
      return send(200, { id: factorId });
    }
    if (url.pathname === '/rest/v1/rpc/consume_signin_attempt') return send(200, { allowed: true, retry_after: 0 });
    if (url.pathname === '/rest/v1/rpc/write_audit_log') {
      return auditFails ? send(500, { message: 'audit unavailable' }) : send(200, {});
    }
    if (url.pathname === '/rest/v1/rpc/create_employee_account') {
      createdRecords = body;
      if (transactionError === 'duplicate') return send(409, { code: '23505', message: 'duplicate' });
      if (transactionError === 'uncertain') return send(503, { code: 'PGRST002', message: 'unavailable' });
      return send(200, { employee_id: employeeId, profile_id: profileId });
    }
    if (url.pathname === '/rest/v1/user_profiles') {
      const profile = {
        id: profileId, auth_id: authId, email: user.email, username: 'test',
        full_name: 'Test', role: admin ? 'admin' : 'user', is_active: true,
        can_change_own_password: allowSelf,
      };
      return send(200, profile);
    }
    if (url.pathname === '/rest/v1/user_password_permissions') {
      if (req.method === 'POST') { permissionUpdates++; return send(201, {}); }
      return send(200, { profile_id: profileId, can_change_own_password: allowSelf });
    }
    if (url.pathname === '/rest/v1/empleados') {
      if (req.method === 'PATCH') { accountLinks++; return send(200, { id: employeeId }); }
      return send(200, { id: employeeId, account_profile_id: profileId });
    }
    return send(404, { message: `Unexpected test request: ${req.method} ${url.pathname}` });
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
  admin = false; allowSelf = false; hasFactor = false; factorDeleteFails = false;
  signInCount = 0; passwordUpdates = 0; permissionUpdates = 0; accountLinks = 0;
  auditFails = false; signOutCount = 0;
  createdAuth = null; createdRecords = null; deletedAuth = false;
  transactionError = null; deleteFails = false; activateFails = false; activatedAuth = null;
});

const headers = { Authorization: `Bearer ${token}`, Origin: 'http://127.0.0.1:3000' };

test('employee account creation is restricted and provisions the requested permissions', async ({ request }) => {
  const module_id = '550e8400-e29b-41d4-a716-446655440005';
  const body = { nombre: 'Empleado prueba', email: '', salario: 0, username: 'empleado',
    password: 'StrongPassword1!', permissions: [
      { module_id, can_view: true, can_create: false, can_edit: true, can_delete: false },
    ] };
  const denied = await request.post('/api/admin/employee-create', { headers, data: body });
  expect(denied.status()).toBe(403);
  expect(createdAuth).toBeNull();
  admin = true;
  const wrongOrigin = await request.post('/api/admin/employee-create', {
    headers: { ...headers, Origin: 'https://other.invalid' }, data: body,
  });
  expect(wrongOrigin.status()).toBe(403);
  expect(createdAuth).toBeNull();
  const response = await request.post('/api/admin/employee-create', { headers, data: body });
  expect(response.status()).toBe(201);
  expect(createdAuth).toMatchObject({ email_confirm: false });
  expect(createdAuth?.password).not.toBe(body.password);
  expect(createdAuth?.email).toMatch(/^[a-f0-9-]+@accounts\.vnc\.invalid$/);
  expect(createdRecords).toMatchObject({ p_auth_id: newAuthId, p_username: body.username,
    p_employee: { nombre: body.nombre, email: '' }, p_permissions: body.permissions });
  expect(deletedAuth).toBe(false);
  expect(activatedAuth).toEqual({ email_confirm: true, password: body.password });
});

test('employee creation compensates known rollback and preserves uncertain outcomes', async ({ request }) => {
  admin = true;
  const data = { nombre: 'Empleado prueba', email: '', salario: 0, username: 'empleado',
    password: 'StrongPassword1!', permissions: [] };
  transactionError = 'duplicate';
  const duplicate = await request.post('/api/admin/employee-create', { headers, data });
  expect(duplicate.status()).toBe(409);
  expect(deletedAuth).toBe(true);
  deletedAuth = false;
  deleteFails = true;
  const cleanupFailure = await request.post('/api/admin/employee-create', { headers, data });
  expect(cleanupFailure.status()).toBe(500);
  expect((await cleanupFailure.json()).error).toMatch(/cuenta parcial/);
  expect(deletedAuth).toBe(false);
  expect(activatedAuth).toBeNull();
  transactionError = 'uncertain';
  deleteFails = false;
  const uncertain = await request.post('/api/admin/employee-create', { headers, data });
  expect(uncertain.status()).toBe(503);
  expect(deletedAuth).toBe(false);
  expect(activatedAuth).toBeNull();
  transactionError = null;
  activateFails = true;
  const activationFailure = await request.post('/api/admin/employee-create', { headers, data });
  expect(activationFailure.status()).toBe(503);
  expect((await activationFailure.json()).error).toMatch(/empleado se guardó/i);
  expect(deletedAuth).toBe(false);
});

test('only an active administrator can change a linked employee password', async ({ request }) => {
  const body = { employeeId, profileId, password: 'NewPassword123!' };
  const forbidden = await request.put('/api/admin/employee-account/password', { headers, data: body });
  expect(forbidden.status()).toBe(403);
  expect(passwordUpdates).toBe(0);
  admin = true;
  const stale = await request.put('/api/admin/employee-account/password', {
    headers, data: { ...body, profileId: '550e8400-e29b-41d4-a716-446655440001' },
  });
  expect(stale.status()).toBe(409);
  expect(passwordUpdates).toBe(0);
  const allowed = await request.put('/api/admin/employee-account/password', { headers, data: body });
  expect(allowed.status()).toBe(200);
  expect(passwordUpdates).toBe(1);
});

test('self-service requires the administrator permission and the current password', async ({ request }) => {
  const body = { currentPassword: 'OldPassword123!', newPassword: 'NewPassword123!' };
  const denied = await request.put('/api/user/password', { headers, data: body });
  expect(denied.status()).toBe(403);
  expect(signInCount).toBe(0);
  allowSelf = true;
  const wrong = await request.put('/api/user/password', { headers, data: { ...body, currentPassword: 'wrong' } });
  expect(wrong.status()).toBe(401);
  expect(passwordUpdates).toBe(0);
  const allowed = await request.put('/api/user/password', { headers, data: body });
  expect(allowed.status()).toBe(200);
  expect(passwordUpdates).toBe(1);
});

test('closes the temporary session when pre-change audit fails', async ({ request }) => {
  allowSelf = true;
  auditFails = true;
  const response = await request.put('/api/user/password', {
    headers, data: { currentPassword: 'OldPassword123!', newPassword: 'NewPassword123!' },
  });
  expect(response.status()).toBe(500);
  expect(passwordUpdates).toBe(0);
  expect(signOutCount).toBe(1);
});

test('only an administrator can link an account and grant self-service', async ({ request }) => {
  const link = { employeeId, profileId };
  const permission = { employeeId, profileId, canChangeOwnPassword: true };
  for (const [path, data] of [
    ['/api/admin/employee-account', link],
    ['/api/admin/employee-account/permission', permission],
  ] as const) {
    const denied = await request.put(path, { headers, data });
    expect(denied.status()).toBe(403);
  }
  expect(accountLinks).toBe(0);
  expect(permissionUpdates).toBe(0);
  admin = true;
  const search = await request.get(`/api/admin/employee-account?employeeId=${employeeId}&email=user%40example.invalid`, { headers });
  expect(search.status()).toBe(200);
  expect((await search.json()).match.email).toBe(user.email);
  expect((await request.put('/api/admin/employee-account', { headers, data: link })).status()).toBe(200);
  expect((await request.put('/api/admin/employee-account/permission', { headers, data: permission })).status()).toBe(200);
  expect(accountLinks).toBe(1);
  expect(permissionUpdates).toBe(1);
});

test('disabled MFA removes the factor and creates a fresh session', async ({ request }) => {
  hasFactor = true;
  const response = await request.post('/api/auth/signin', {
    headers: { Origin: 'http://127.0.0.1:3000' },
    data: { username: 'user@example.invalid', password: 'OldPassword123!' },
  });
  expect(response.status()).toBe(200);
  expect((await response.json()).authenticated).toBe(true);
  expect(hasFactor).toBe(false);
  expect(signInCount).toBe(2);
});

test('MFA removal failure does not issue login cookies', async ({ request }) => {
  hasFactor = true; factorDeleteFails = true;
  const response = await request.post('/api/auth/signin', {
    headers: { Origin: 'http://127.0.0.1:3000' },
    data: { username: 'user@example.invalid', password: 'OldPassword123!' },
  });
  expect(response.status()).toBe(503);
  expect(response.headers()['set-cookie']).toBeUndefined();
  expect(hasFactor).toBe(true);
});
