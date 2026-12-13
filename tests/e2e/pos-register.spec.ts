import { expect, test, type Page } from '@playwright/test';

const profile = {
  id: '550e8400-e29b-41d4-a716-446655440003',
  auth_id: '550e8400-e29b-41d4-a716-446655440004',
  email: 'test@example.invalid',
  full_name: 'Prueba',
  role: 'user',
  is_active: true,
};
const posModule = { id: 'pos', name: 'pos', display_name: 'Punto de Venta', is_active: true, order_index: 1 };
const register = { id: 'register-1', opening_balance: 10, opened_at: '2026-12-01T10:00:00Z', status: 'open' };

async function mockSession(page: Page) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    if (url.pathname === '/api/auth/restore') return route.fulfill({ json: { authenticated: true, user: { id: profile.auth_id }, profile } });
    if (url.pathname === '/api/modules/all') return route.fulfill({ json: [posModule] });
    if (url.pathname === '/api/modules/user') return route.fulfill({ json: [{
      id: posModule.id, user_id: profile.id, module_id: posModule.id, module: posModule,
      can_view: true, can_create: true, can_edit: true, can_delete: false,
    }] });
    if (url.pathname === '/api/user/profile') return route.fulfill({ json: profile });
    if (url.pathname === '/api/notifications') return route.fulfill({ json: { notifications: [], unreadCount: 0 } });
    if (url.pathname === '/api/pos/catalog') return route.fulfill({ json: [] });
    return route.fulfill({ status: 500, json: { error: `Unexpected API ${url.pathname}` } });
  });
}

test('gestiona la caja en su propia ruta y conserva el aviso en venta', async ({ page }) => {
  await mockSession(page);
  let open = false;
  const operations: { method: string; body: unknown }[] = [];
  await page.route('**/api/pos/register', async (route) => {
    const request = route.request();
    if (request.method() === 'GET') return route.fulfill({ json: open ? register : null });
    operations.push({ method: request.method(), body: request.postDataJSON() });
    open = request.method() === 'POST';
    return route.fulfill({ json: register });
  });

  await page.goto('/dashboard/pos');
  await expect(page.getByText('No hay una caja abierta. Abre una caja')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Abrir caja' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cerrar caja' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Opciones de venta' }).click();
  await page.getByRole('button', { name: 'Gestionar caja' }).click();
  await expect(page).toHaveURL(/\/dashboard\/pos\/caja$/);
  await page.getByLabel('Saldo inicial').fill('10');
  await page.getByRole('button', { name: 'Abrir caja' }).click();
  await expect(page.getByText('Caja abierta', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'Volver a la venta' }).click();
  await expect(page).toHaveURL(/\/dashboard\/pos$/);
  await expect(page.getByRole('button', { name: 'Cerrar caja' })).toHaveCount(0);
  await expect(page.getByText('No hay una caja abierta. Abre una caja')).toHaveCount(0);
  await page.getByRole('button', { name: 'Opciones de venta' }).click();
  await page.getByRole('button', { name: 'Gestionar caja' }).click();
  await page.getByLabel('Efectivo contado al cierre').fill('15');
  await page.getByRole('button', { name: 'Cerrar caja' }).click();
  await expect(page.getByText('No hay una caja abierta', { exact: true })).toBeVisible();
  expect(operations).toEqual([
    { method: 'POST', body: { opening_balance: 10 } },
    { method: 'PATCH', body: { closing_balance: 15 } },
  ]);
});

test('muestra errores de carga sin permitir abrir ni cerrar caja', async ({ page }) => {
  await mockSession(page);
  await page.route('**/api/pos/register', (route) => route.fulfill({ status: 500, json: { error: 'Error de caja' } }));
  await page.goto('/dashboard/pos/caja');
  await expect(page.getByRole('alert').filter({ hasText: 'Error de caja' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Abrir caja' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Cerrar caja' })).toHaveCount(0);
});
