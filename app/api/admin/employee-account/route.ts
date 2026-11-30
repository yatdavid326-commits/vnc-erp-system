import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { AuthenticatedProfileError } from '@/lib/auth/getAuthenticatedProfileId';
import { getEmployeeAccount, requireAccountAdmin } from '@/lib/auth/employeeAccount';
import { validateSameOriginJsonRequest } from '@/lib/auth/validateSameOriginJsonRequest';
import { supabaseAdmin } from '@/lib/db/supabase';
import { writeAuditEvent } from '@/lib/services/audit/auditService';
import { validateRequestBody } from '@/lib/validation/requestBody';
import { employeeAccountLinkSchema } from '@/lib/validation/requestSchemas';
import { displayAccountEmail } from '@/lib/auth/accountEmail';

function failure(error: unknown) {
  if (error instanceof AuthenticatedProfileError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error('Error managing employee account:', error);
  return NextResponse.json({ error: 'No se pudo gestionar la cuenta.' }, { status: 500 });
}

export async function GET(request: NextRequest) {
  try {
    await requireAccountAdmin(request);
    if (!supabaseAdmin) throw new Error('Admin client unavailable');
    const employeeId = z.string().uuid().safeParse(request.nextUrl.searchParams.get('employeeId'));
    if (!employeeId.success) return NextResponse.json({ error: 'Empleado no válido.' }, { status: 400 });
    const account = await getEmployeeAccount(employeeId.data);
    const email = request.nextUrl.searchParams.get('email')?.trim();
    const username = request.nextUrl.searchParams.get('username')?.trim();
    let match = null;
    if (email || username) {
      if ((email && !z.string().email().max(254).safeParse(email).success) ||
          (username && !z.string().min(1).max(64).regex(/^[a-z0-9._-]+$/).safeParse(username).success)) {
        return NextResponse.json({ error: 'Usuario o correo no válido.' }, { status: 400 });
      }
      const query = supabaseAdmin.from('user_profiles')
        .select('id, email, username, full_name, is_active').eq('is_active', true);
      const result = await (email
        ? query.ilike('email', email.replace(/[%_\\]/g, '\\$&'))
        : query.eq('username', username)).maybeSingle();
      if (result.error) throw result.error;
      match = result.data && { ...result.data, email: displayAccountEmail(result.data.email) };
    }
    return NextResponse.json({
      account: account && {
        id: account.id, email: displayAccountEmail(account.email), username: account.username, full_name: account.full_name,
        is_active: account.is_active, can_change_own_password: account.can_change_own_password,
      },
      match,
    }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return failure(error);
  }
}

export async function PUT(request: NextRequest) {
  const invalid = validateSameOriginJsonRequest(request);
  if (invalid) return invalid;
  const parsed = await validateRequestBody(request, employeeAccountLinkSchema);
  if (!parsed.success) return parsed.response;
  try {
    const actor = await requireAccountAdmin(request);
    if (!supabaseAdmin) throw new Error('Admin client unavailable');
    const previous = await getEmployeeAccount(parsed.data.employeeId);
    if (parsed.data.profileId) {
      const profile = await supabaseAdmin.from('user_profiles').select('id')
        .eq('id', parsed.data.profileId).eq('is_active', true).maybeSingle();
      if (profile.error) throw profile.error;
      if (!profile.data) return NextResponse.json({ error: 'Cuenta activa no encontrada.' }, { status: 404 });
    }
    const result = await supabaseAdmin.from('empleados')
      .update({ account_profile_id: parsed.data.profileId })
      .eq('id', parsed.data.employeeId).select('id').maybeSingle();
    if (result.error?.code === '23505') {
      return NextResponse.json({ error: 'La cuenta ya está vinculada a otro empleado.' }, { status: 409 });
    }
    if (result.error) throw result.error;
    if (!result.data) return NextResponse.json({ error: 'Empleado no encontrado.' }, { status: 404 });
    try {
      await writeAuditEvent(actor.id, {
        action: 'LINK_EMPLOYEE_ACCOUNT', tableName: 'empleados', recordId: parsed.data.employeeId,
        oldValues: { account_profile_id: previous?.id ?? null },
        newValues: { account_profile_id: parsed.data.profileId },
      });
    } catch (error) {
      console.error('Employee account link audit failed:', error);
      return NextResponse.json({ error: 'La vinculación se guardó, pero falló su registro de auditoría.' }, { status: 500 });
    }
    return NextResponse.json({ success: true });
  } catch (error) {
    return failure(error);
  }
}
