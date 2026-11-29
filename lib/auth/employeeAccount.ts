import { NextRequest } from 'next/server';
import { supabaseAdmin } from '@/lib/db/supabase';
import { AuthenticatedProfileError, getAuthenticatedProfileIdentity } from '@/lib/auth/getAuthenticatedProfileId';

export async function requireAccountAdmin(request: NextRequest) {
  const actor = await getAuthenticatedProfileIdentity(request);
  if (!supabaseAdmin) throw new AuthenticatedProfileError('Server configuration error', 500);
  const { data, error } = await supabaseAdmin.from('user_profiles')
    .select('role, is_active').eq('id', actor.id).maybeSingle();
  if (error) throw error;
  if (!data || data.role !== 'admin' || data.is_active !== true) {
    throw new AuthenticatedProfileError('Solo un administrador activo puede gestionar cuentas.', 403);
  }
  return actor;
}

export async function getEmployeeAccount(employeeId: string) {
  if (!supabaseAdmin) throw new AuthenticatedProfileError('Server configuration error', 500);
  const { data, error } = await supabaseAdmin.from('empleados')
    .select('id, account_profile_id').eq('id', employeeId).maybeSingle();
  if (error) throw error;
  if (!data) throw new AuthenticatedProfileError('Empleado no encontrado.', 404);
  if (!data.account_profile_id) return null;
  const result = await supabaseAdmin.from('user_profiles')
    .select('id, auth_id, username, full_name, is_active')
    .eq('id', data.account_profile_id).maybeSingle();
  if (result.error) throw result.error;
  if (!result.data) throw new AuthenticatedProfileError('Cuenta vinculada no encontrada.', 404);
  const permission = await supabaseAdmin.from('user_password_permissions')
    .select('can_change_own_password').eq('profile_id', result.data.id).maybeSingle();
  if (permission.error) throw permission.error;
  return { ...result.data, can_change_own_password: permission.data?.can_change_own_password === true };
}
