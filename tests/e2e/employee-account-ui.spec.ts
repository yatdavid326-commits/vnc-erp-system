import { expect, test } from '@playwright/test';

const employeeId = '550e8400-e29b-41d4-a716-446655440002';
const profileId = '550e8400-e29b-41d4-a716-446655440003';
const authId = '550e8400-e29b-41d4-a716-446655440004';

test('administrator links an account and enables its password permission', async ({ page }) => {
  let linked = false;
  let permitted = false;
  const account = { id: profileId, email: 'test@example.invalid', full_name: 'Usuario Test', is_active: true };
  await page.route('**/api/auth/restore', (route) => route.fulfill({ json: {
    authenticated: true, user: { id: authId }, profile: {
      id: profileId, auth_id: authId, username: 'admin', full_name: 'Admin', role: 'admin', is_active: true,
    },
  } }));
  await page.route('**/api/user/profile', (route) => route.fulfill({ json: { role: 'admin' } }));
  await page.route('**/api/modules/**', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/empleados?*', (route) => route.fulfill({
    json: [{ id: employeeId, nombre: 'Empleado Test', email: 'test@example.invalid',
      telefono: '', cargo: '', departamento: '', salario: 0, estado: 'activo' }],
    headers: { 'X-Total-Count': '1', 'X-Page': '1', 'X-Limit': '20' },
  }));
  await page.route('**/api/admin/employee-account**', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (request.method() === 'GET') {
      return route.fulfill({ json: {
        account: linked ? { ...account, can_change_own_password: permitted } : null,
        match: url.searchParams.get('email') === 'test@example.invalid' ? account : null,
      } });
    }
    if (url.pathname.endsWith('/permission')) permitted = request.postDataJSON().canChangeOwnPassword;
    else if (!url.pathname.endsWith('/password')) linked = request.postDataJSON().profileId !== null;
    return route.fulfill({ json: { success: true } });
  });
  await page.goto('/dashboard/empleados');
  await page.getByRole('button', { name: 'Editar empleado' }).click();
  await page.getByLabel('Usuario o correo de acceso existente').fill('test@example.invalid');
  await page.getByRole('button', { name: 'Buscar', exact: true }).click();
  await page.getByRole('button', { name: 'Vincular esta cuenta' }).click();
  await expect(page.getByText('Cuenta vinculada:')).toBeVisible();
  await page.getByRole('checkbox', { name: /permitir que cambie su contraseña/i }).check();
  await expect(page.getByRole('checkbox', { name: /permitir que cambie su contraseña/i })).toBeChecked();
});

  test('new employee opens a separate form with access disabled until selected', async ({ page }) => {
    const moduleId = '550e8400-e29b-41d4-a716-446655440005';
    let submitted: Record<string, unknown> | null = null;
    await page.route('**/api/auth/restore', (route) => route.fulfill({ json: {
      authenticated: true, user: { id: authId }, profile: {
        id: profileId, auth_id: authId, username: 'admin', full_name: 'Admin', role: 'admin', is_active: true,
      },
    } }));
    await page.route('**/api/user/profile', (route) => route.fulfill({ json: { role: 'admin' } }));
    await page.route('**/api/modules/**', (route) => route.fulfill({ json: [] }));
    await page.route('**/api/empleados?*', (route) => route.fulfill({
      json: [], headers: { 'X-Total-Count': '0', 'X-Page': '1', 'X-Limit': '20' },
    }));
    await page.route('**/api/admin/employee-create', async (route) => {
      if (route.request().method() === 'GET') return route.fulfill({ json: { modules: [{ id: moduleId, display_name: 'Inventario' }] } });
      submitted = route.request().postDataJSON();
      return route.fulfill({ status: 201, json: { employee_id: employeeId } });
    });
    await page.goto('/dashboard/empleados');
    await page.getByRole('link', { name: 'Nuevo Empleado' }).click();
    await expect(page).toHaveURL(/\/dashboard\/empleados\/nuevo$/);
    const section = page.getByRole('group', { name: 'Inventario' });
    await expect(section.getByLabel('Ver')).not.toBeChecked();
    await section.getByLabel('Editar').check();
    await expect(section.getByLabel('Ver')).toBeChecked();
    await page.getByLabel('Nombre', { exact: true }).fill('Empleado prueba');
    await page.getByLabel('Usuario', { exact: true }).fill('prueba');
    await page.getByLabel('Contraseña', { exact: true }).fill('StrongPassword1!');
    await page.getByLabel('Confirmar contraseña').fill('StrongPassword1!');
    await page.getByRole('button', { name: 'Crear empleado y cuenta' }).click();
    await expect(page).toHaveURL(/\/dashboard\/empleados$/);
    expect(submitted).toMatchObject({ email: '', username: 'prueba',
      permissions: [{ module_id: moduleId, can_view: true, can_create: false, can_edit: true, can_delete: false }] });
  });
