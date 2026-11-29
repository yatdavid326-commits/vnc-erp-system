import { createClient } from '@supabase/supabase-js';
import { NextRequest, NextResponse } from 'next/server';
import { AuthenticatedProfileError, getAuthenticatedProfileIdentity } from '@/lib/auth/getAuthenticatedProfileId';
import { clearAuthCookies } from '@/lib/auth/sessionCookies';
import { parseSignInLimit, signInClientKey } from '@/lib/auth/signInRateLimit';
import { validateSameOriginJsonRequest } from '@/lib/auth/validateSameOriginJsonRequest';
import { supabaseAdmin } from '@/lib/db/supabase';
import { writeAuditEvent } from '@/lib/services/audit/auditService';
import { validateRequestBody } from '@/lib/validation/requestBody';
import { changeOwnPasswordSchema } from '@/lib/validation/requestSchemas';

export async function PUT(request: NextRequest) {
  const invalid = validateSameOriginJsonRequest(request);
  if (invalid) return invalid;
  const parsed = await validateRequestBody(request, changeOwnPasswordSchema);
  if (!parsed.success) return parsed.response;
  try {
    const actor = await getAuthenticatedProfileIdentity(request);
    if (!supabaseAdmin) throw new Error('Admin client unavailable');
    const profile = await supabaseAdmin.from('user_profiles')
      .select('role, is_active')
      .eq('id', actor.id).maybeSingle();
    if (profile.error) throw profile.error;
    const permission = await supabaseAdmin.from('user_password_permissions')
      .select('can_change_own_password').eq('profile_id', actor.id).maybeSingle();
    if (permission.error) throw permission.error;
    if (!profile.data || !profile.data.is_active ||
        (profile.data.role !== 'admin' && permission.data?.can_change_own_password !== true)) {
      return NextResponse.json({ error: 'No tienes permiso para cambiar tu contraseña.' }, { status: 403 });
    }
    if (!actor.email) return NextResponse.json({ error: 'La cuenta no tiene correo de acceso.' }, { status: 409 });
    const key = signInClientKey(request.headers, process.env.VERCEL === '1',
      process.env.NODE_ENV === 'production', process.env.SUPABASE_SERVICE_ROLE_KEY);
    if (!key) throw new Error('Password verification rate limiter unavailable');
    const rateResult = await supabaseAdmin.rpc('consume_signin_attempt', { p_client_key: key });
    const rate = parseSignInLimit(rateResult.data);
    if (rateResult.error || !rate) throw new Error('Password verification rate limit failed');
    if (!rate.allowed) {
      return NextResponse.json({ error: 'Demasiados intentos. Intenta más tarde.' },
        { status: 429, headers: { 'Retry-After': String(rate.retryAfter) } });
    }
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
    const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
    if (!url || !anonKey) throw new Error('Supabase authentication is not configured');
    const client = createClient(url, anonKey, {
      auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
    });
    const verified = await client.auth.signInWithPassword({ email: actor.email, password: parsed.data.currentPassword });
    if (verified.error) {
      if (verified.error.status === 429 || (verified.error.status ?? 500) >= 500) {
        return NextResponse.json({ error: 'No se pudo verificar la contraseña. Intenta más tarde.' }, { status: 503 });
      }
      return NextResponse.json({ error: 'La contraseña actual no es correcta.' }, { status: 401 });
    }
    try {
      if (!verified.data.session || verified.data.user?.id !== actor.authId) {
        return NextResponse.json({ error: 'La contraseña actual no es correcta.' }, { status: 401 });
      }
      await writeAuditEvent(actor.id, {
        action: 'SELF_PASSWORD_CHANGE_REQUEST', tableName: 'user_profiles', recordId: actor.id,
      });
      const result = await client.auth.updateUser({
        password: parsed.data.newPassword, current_password: parsed.data.currentPassword,
      });
      if (result.error) {
        console.error('Self-service password update failed:', result.error.code);
        const status = result.error.status === 429 ? 429 : (result.error.status ?? 500) >= 500 ? 503 : 400;
        return NextResponse.json({ error: 'No se pudo cambiar la contraseña.' }, { status });
      }
    } finally {
      const signout = await client.auth.signOut({ scope: 'local' });
      if (signout.error) console.error('Temporary password verification session signout failed:', signout.error.code);
    }
    try {
      await writeAuditEvent(actor.id, { action: 'SELF_PASSWORD_CHANGE', tableName: 'user_profiles', recordId: actor.id });
    } catch (error) {
      console.error('Self-service password change audit failed:', error);
      return clearAuthCookies(NextResponse.json({
        error: 'La contraseña cambió, pero falló su registro de auditoría. Inicia sesión nuevamente.',
      }, { status: 500 }));
    }
    return clearAuthCookies(NextResponse.json({ success: true }));
  } catch (error) {
    if (error instanceof AuthenticatedProfileError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    console.error('Error changing own password:', error);
    return NextResponse.json({ error: 'No se pudo cambiar la contraseña.' }, { status: 500 });
  }
}
