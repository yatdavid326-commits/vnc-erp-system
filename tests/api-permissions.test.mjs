import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canAccessAdminApi,
  getRequiredApiPermission,
  getRequiredApiPermissions,
  isAdminApiPath,
  selfServiceApiPaths,
} from '../lib/auth/apiPermissions.ts';
import { sanitizeAuditValues } from '../lib/services/audit/auditSanitize.ts';

test('notification routes are authenticated self-service API routes', () => {
  assert.equal(
    selfServiceApiPaths.has('/api/notifications/preferences'),
    true
  );
  assert.equal(selfServiceApiPaths.has('/api/notifications'), true);
});

test('sending a report by email requires report view permission', () => {
  assert.deepEqual(
    getRequiredApiPermission('/api/reportes/email', 'POST'),
    { moduleName: 'reports', permission: 'can_view' }
  );
});

test('dashboard metrics require dashboard view permission', () => {
  assert.deepEqual(
    getRequiredApiPermission('/api/dashboard/metrics', 'GET'),
    { moduleName: 'dashboard', permission: 'can_view' }
  );
});

test('sale receipts require POS view permission', () => {
  assert.deepEqual(
    getRequiredApiPermission('/api/pos/550e8400-e29b-41d4-a716-446655440000', 'GET'),
    { moduleName: 'pos', permission: 'can_view' }
  );
});

test('manual inventory movements require edit permission', () => {
  assert.deepEqual(
    getRequiredApiPermission('/api/inventario/550e8400-e29b-41d4-a716-446655440000/movimientos', 'POST'),
    { moduleName: 'inventory', permission: 'can_edit' }
  );
});

test('purchase receipts require edit access to purchases and inventory', () => {
  for (const action of ['recepcion', 'recepcion-parcial']) {
    const path = `/api/compras/550e8400-e29b-41d4-a716-446655440000/${action}`;
    assert.deepEqual(getRequiredApiPermissions(path, 'POST'), [
      { moduleName: 'purchases', permission: 'can_edit' },
      { moduleName: 'inventory', permission: 'can_edit' },
    ]);
  }
});

test('purchase cancellation and details require purchase edit access only', () => {
  for (const action of ['anulacion', 'detalles']) {
    assert.deepEqual(
      getRequiredApiPermissions(`/api/compras/550e8400-e29b-41d4-a716-446655440000/${action}`, 'POST'),
      [{ moduleName: 'purchases', permission: 'can_edit' }]
    );
  }
});

test('module API methods map to their required permissions', () => {
  const operations = [
    ['GET', 'can_view'],
    ['HEAD', 'can_view'],
    ['POST', 'can_create'],
    ['PUT', 'can_edit'],
    ['PATCH', 'can_edit'],
    ['DELETE', 'can_delete'],
  ];

  for (const [method, permission] of operations) {
    assert.deepEqual(
      getRequiredApiPermission('/api/clientes', method),
      { moduleName: 'clients', permission }
    );
  }
});

test('unmapped routes and unsupported methods require no module permission', () => {
  assert.equal(getRequiredApiPermission('/api/unknown', 'GET'), null);
  assert.equal(getRequiredApiPermission('/api/clientes', 'OPTIONS'), null);
  assert.equal(getRequiredApiPermission('/api/clientes-archive', 'GET'), null);
});

test('customer credit changes require edit permission', () => {
  assert.deepEqual(
    getRequiredApiPermission(
      '/api/clientes/550e8400-e29b-41d4-a716-446655440000/credit',
      'POST'
    ),
    { moduleName: 'clients', permission: 'can_edit' }
  );
  assert.deepEqual(
    getRequiredApiPermission('/api/clientes/550e8400-e29b-41d4-a716-446655440000/transactions', 'POST'),
    { moduleName: 'clients', permission: 'can_edit' }
  );
});

test('admin endpoints require an active administrator profile', () => {
  const path = '/api/admin/permissions';

  assert.equal(
    canAccessAdminApi(path, { role: 'admin', is_active: true }),
    true
  );
  assert.equal(
    canAccessAdminApi(path, { role: 'admin', is_active: false }),
    false
  );
  assert.equal(
    canAccessAdminApi(path, { role: 'manager', is_active: true }),
    false
  );
  assert.equal(canAccessAdminApi('/api/admin/other', { role: 'admin', is_active: true }), false);
});

test('employee account creation requires an active administrator', () => {
  const path = '/api/admin/employee-create';
  assert.equal(isAdminApiPath(path), true);
  assert.equal(canAccessAdminApi(path, { role: 'user', is_active: true }), false);
  assert.equal(canAccessAdminApi(path, { role: 'admin', is_active: false }), false);
  assert.equal(canAccessAdminApi(path, { role: 'admin', is_active: true }), true);
});

test('audit values redact sensitive fields', () => {
  assert.deepEqual(
    sanitizeAuditValues({
      user_id: 'user-1',
      password: 'secret',
      refresh_token: 'refresh',
      can_edit: true,
    }),
    {
      user_id: 'user-1',
      password: '[REDACTED]',
      refresh_token: '[REDACTED]',
      can_edit: true,
    }
  );
});

test('audit API is restricted to active administrators', () => {
  assert.equal(
    canAccessAdminApi('/api/admin/audit', { role: 'admin', is_active: true }),
    true
  );
  assert.equal(
    canAccessAdminApi('/api/admin/audit', { role: 'user', is_active: true }),
    false
  );
});
