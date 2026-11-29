import { expect, test } from '@playwright/test';

test('password recovery is unavailable through the ERP', async ({ page, request }) => {
  await page.goto('/login');
  await expect(page.getByRole('link', { name: /olvidaste tu contraseña/i })).toHaveCount(0);
  for (const path of ['/forgot-password', '/reset-password?token_hash=old']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/login$/);
  }
  for (const path of ['/api/auth/recovery/request', '/api/auth/recovery/reset']) {
    const response = await request.post(path, { data: {} });
    expect(response.status()).toBe(410);
    expect((await response.json()).error).toMatch(/administrador/i);
  }
});
