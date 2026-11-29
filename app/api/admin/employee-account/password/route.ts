import { NextRequest, NextResponse } from 'next/server';
import { AuthenticatedProfileError } from '@/lib/auth/getAuthenticatedProfileId';
import { getEmployeeAccount, requireAccountAdmin } from '@/lib/auth/employeeAccount';
import { validateSameOriginJsonRequest } from '@/lib/auth/validateSameOriginJsonRequest';
import { supabaseAdmin } from '@/lib/db/supabase';
import { writeAuditEvent } from '@/lib/services/audit/auditService';
import { validateRequestBody } from '@/lib/validation/requestBody';
import { adminAccountPasswordSchema } from '@/lib/validation/requestSchemas';

export async function PUT(request: NextRequest) {
  const invalid = validateSameOriginJsonRequest(request);
  if (invalid) return invalid;
  const parsed = await validateRequestBody(request, adminAccountPasswordSchema);
  if (!parsed.success) return parsed.response;
  try {
    const actor = await requireAccountAdmin(request);
    if (!supabaseAdmin) throw new Error('Admin client unavailable');
    const account = await getEmployeeAccount(parsed.data.employeeId);
    if (!account || !account.is_active || !account.auth_id) {
      return NextResponse.json({ error: 'El empleado no tiene una cuenta activa vinculada.' }, { status: 409 });
    }
    if (account.id !== parsed.data.profileId) {
      return NextResponse.json({ error: 'La cuenta vinculada cambió. Actualiza la pantalla.' }, { status: 409 });
    }
    await writeAuditEvent(actor.id, {
      action: 'ADMIN_PASSWORD_CHANGE_REQUEST', tableName: 'user_profiles', recordId: account.id,
    });
    const result = await supabaseAdmin.auth.admin.updateUserById(account.auth_id, { password: parsed.data.password });
    if (result.error) {
      console.error('Admin password update failed:', result.error.code);
      return NextResponse.json({ error: 'No se pudo cambiar la contraseña.' }, { status: 502 });
    }
    try {
      await writeAuditEvent(actor.id, {
        action: 'ADMIN_PASSWORD_CHANGE', tableName: 'user_profiles', recordId: account.id,
      });
    } catch (error) {
      console.error('Password change audit failed:', error);
      return NextResponse.json({ error: 'La contraseña cambió, pero falló su registro de auditoría.' }, { status: 500 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthenticatedProfileError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Error changing employee password:', error);
    return NextResponse.json({ error: 'No se pudo cambiar la contraseña.' }, { status: 500 });
  }
}
