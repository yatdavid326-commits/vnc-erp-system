import { NextRequest, NextResponse } from 'next/server';
import { AuthenticatedProfileError } from '@/lib/auth/getAuthenticatedProfileId';
import { getEmployeeAccount, requireAccountAdmin } from '@/lib/auth/employeeAccount';
import { validateSameOriginJsonRequest } from '@/lib/auth/validateSameOriginJsonRequest';
import { supabaseAdmin } from '@/lib/db/supabase';
import { writeAuditEvent } from '@/lib/services/audit/auditService';
import { validateRequestBody } from '@/lib/validation/requestBody';
import { employeeAccountPermissionSchema } from '@/lib/validation/requestSchemas';

export async function PUT(request: NextRequest) {
  const invalid = validateSameOriginJsonRequest(request);
  if (invalid) return invalid;
  const parsed = await validateRequestBody(request, employeeAccountPermissionSchema);
  if (!parsed.success) return parsed.response;
  try {
    const actor = await requireAccountAdmin(request);
    if (!supabaseAdmin) throw new Error('Admin client unavailable');
    const account = await getEmployeeAccount(parsed.data.employeeId);
    if (!account || !account.is_active) {
      return NextResponse.json({ error: 'El empleado no tiene una cuenta activa vinculada.' }, { status: 409 });
    }
    if (account.id !== parsed.data.profileId) {
      return NextResponse.json({ error: 'La cuenta vinculada cambió. Actualiza la pantalla.' }, { status: 409 });
    }
    const { error } = await supabaseAdmin.from('user_password_permissions')
      .upsert({ profile_id: account.id, can_change_own_password: parsed.data.canChangeOwnPassword });
    if (error) throw error;
    try {
      await writeAuditEvent(actor.id, {
        action: 'SET_SELF_PASSWORD_PERMISSION', tableName: 'user_password_permissions', recordId: account.id,
        oldValues: { can_change_own_password: account.can_change_own_password },
        newValues: { can_change_own_password: parsed.data.canChangeOwnPassword },
      });
    } catch (error) {
      console.error('Password permission audit failed:', error);
      return NextResponse.json({ error: 'El permiso se guardó, pero falló su registro de auditoría.' }, { status: 500 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    if (error instanceof AuthenticatedProfileError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Error setting password permission:', error);
    return NextResponse.json({ error: 'No se pudo cambiar el permiso.' }, { status: 500 });
  }
}
