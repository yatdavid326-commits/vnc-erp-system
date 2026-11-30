import { randomBytes, randomUUID } from 'node:crypto';
import { NextRequest, NextResponse } from 'next/server';
import { requireAccountAdmin } from '@/lib/auth/employeeAccount';
import { AuthenticatedProfileError } from '@/lib/auth/getAuthenticatedProfileId';
import { validateSameOriginJsonRequest } from '@/lib/auth/validateSameOriginJsonRequest';
import { supabaseAdmin } from '@/lib/db/supabase';
import { validateRequestBody } from '@/lib/validation/requestBody';
import { employeeWithAccountSchema } from '@/lib/validation/requestSchemas';

function failure(error: unknown) {
  if (error instanceof AuthenticatedProfileError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  console.error('Employee account creation failed:', error);
  return NextResponse.json({ error: 'No se pudo crear el empleado y su cuenta.' }, { status: 500 });
}

export async function GET(request: NextRequest) {
  try {
    await requireAccountAdmin(request);
    if (!supabaseAdmin) throw new Error('Admin client unavailable');
    const result = await supabaseAdmin.from('modules')
      .select('id, display_name').eq('is_active', true).order('order_index');
    if (result.error) throw result.error;
    return NextResponse.json({ modules: result.data }, { headers: { 'Cache-Control': 'no-store' } });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: NextRequest) {
  const invalid = validateSameOriginJsonRequest(request);
  if (invalid) return invalid;
  try {
    const actor = await requireAccountAdmin(request);
    const parsed = await validateRequestBody(request, employeeWithAccountSchema);
    if (!parsed.success) return parsed.response;
    if (!supabaseAdmin) throw new Error('Admin client unavailable');
    const { username, password, permissions, ...employee } = parsed.data;
    const email = employee.email.toLowerCase() || `${randomUUID()}@accounts.vnc.invalid`;
    const temporaryPassword = `${randomBytes(32).toString('base64url')}Aa1!`;
    const created = await supabaseAdmin.auth.admin.createUser({
      email, password: temporaryPassword, email_confirm: false,
    });
    if (created.error || !created.data.user) {
      console.error('Auth account creation failed:', created.error?.code);
      const uncertain = !created.error?.status || created.error.status >= 500;
      return NextResponse.json({
        error: uncertain
          ? 'No se pudo confirmar la creación de la cuenta. Verifica antes de reintentar.'
          : 'No se pudo crear la cuenta. Comprueba que el correo no esté en uso.',
      }, { status: uncertain ? 503 : 409 });
    }

    const authId = created.data.user.id;
    let result;
    try {
      result = await supabaseAdmin.rpc('create_employee_account', {
        p_actor_id: actor.id, p_auth_id: authId, p_auth_email: email,
        p_employee: employee, p_username: username, p_permissions: permissions,
      });
    } catch (error) {
      console.error('Employee account transaction outcome uncertain:', authId, error);
      return NextResponse.json({ error: 'No se pudo confirmar el alta. Verifica el empleado y la cuenta antes de reintentar.' }, { status: 503 });
    }
    if (result.error) {
      // Only a database error proves that the transaction rolled back.
      if (/^[0-9A-Z]{5}$/.test(result.error.code ?? '') && !result.error.code.startsWith('PGRST')) {
        try {
          const cleanup = await supabaseAdmin.auth.admin.deleteUser(authId);
          if (cleanup.error) throw cleanup.error;
        } catch (error) {
          console.error('Auth account cleanup failed:', authId, error);
          return NextResponse.json({ error: 'Falló el alta y no se pudo eliminar la cuenta parcial. Contacta al administrador antes de reintentar.' }, { status: 500 });
        }
        if (result.error.code === '23505') {
          return NextResponse.json({ error: 'El usuario o correo ya existe.' }, { status: 409 });
        }
        console.error('Employee account transaction failed:', result.error.code);
        return NextResponse.json({ error: 'No se pudo guardar el empleado y sus permisos. No se creó la cuenta.' }, { status: 500 });
      }
      console.error('Employee account transaction outcome uncertain:', authId, result.error);
      return NextResponse.json({ error: 'No se pudo confirmar el alta. Verifica el empleado y la cuenta antes de reintentar.' }, { status: 503 });
    }
    try {
      const activated = await supabaseAdmin.auth.admin.updateUserById(authId, {
        password, email_confirm: true,
      });
      if (activated.error) throw activated.error;
      if (activated.data.user?.id !== authId) throw new Error('Unexpected activation response');
    } catch (error) {
      console.error('Employee account activation failed:', authId, error);
      return NextResponse.json({
        error: 'El empleado se guardó, pero no se pudo confirmar la activación de su cuenta. Contacta al administrador antes de reintentar.',
      }, { status: 503 });
    }
    return NextResponse.json(result.data, { status: 201 });
  } catch (error) {
    return failure(error);
  }
}
