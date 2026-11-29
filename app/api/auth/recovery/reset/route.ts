import { NextRequest, NextResponse } from 'next/server';
import { createClient } from '@supabase/supabase-js';
import { validateSameOriginJsonRequest } from '@/lib/auth/validateSameOriginJsonRequest';
import {
  clearRecoveryCookies,
  RECOVERY_ACCESS_COOKIE,
  RECOVERY_REFRESH_COOKIE,
  setAuthCookies,
  setRecoveryCookies,
} from '@/lib/auth/sessionCookies';
import { validateRequestBody } from '@/lib/validation/requestBody';
import { passwordRecoveryResetSchema } from '@/lib/validation/requestSchemas';

export async function POST(request: NextRequest) {
  const invalidRequest = validateSameOriginJsonRequest(request);
  if (invalidRequest) return invalidRequest;

  const parsed = await validateRequestBody(request, passwordRecoveryResetSchema);
  if (!parsed.success) return parsed.response;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) {
    return NextResponse.json(
      { error: 'Server configuration error' },
      { status: 500 }
    );
  }

  const client = createClient(url, key, {
    auth: { autoRefreshToken: false, detectSessionInUrl: false, persistSession: false },
  });
  const { code, token_hash: tokenHash, resume, mfa_code: mfaCode, password } = parsed.data;
  const accessToken = request.cookies.get(RECOVERY_ACCESS_COOKIE)?.value;
  const refreshToken = request.cookies.get(RECOVERY_REFRESH_COOKIE)?.value;
  if (resume && (!accessToken || !refreshToken)) {
    return clearRecoveryCookies(NextResponse.json(
      { error: 'La sesión de recuperación terminó. Solicita un enlace nuevo.' },
      { status: 401 }
    ));
  }
  const recoverySession = resume
    ? await client.auth.setSession({ access_token: accessToken!, refresh_token: refreshToken! })
    : code
      ? await client.auth.exchangeCodeForSession(code)
      : await client.auth.verifyOtp({ token_hash: tokenHash!, type: 'recovery' });
  if (recoverySession.error || !recoverySession.data.session) {
    return clearRecoveryCookies(NextResponse.json(
      { error: 'El enlace de recuperación es inválido o ha expirado.' },
      { status: 400 }
    ));
  }

  let session = recoverySession.data.session;
  const pending = (body: object, status = 200) =>
    setRecoveryCookies(NextResponse.json({ ...body, recoveryPending: true }, { status }), session);
  const factors = await client.auth.mfa.listFactors();
  if (factors.error) {
    console.error('Unable to list recovery MFA factors:', factors.error.code);
    return pending({ error: 'No se pudo consultar la verificación adicional. Intenta nuevamente.' }, 503);
  }
  const factor = factors.data.totp.find((item) => item.status === 'verified');
  if (factor) {
    const assurance = await client.auth.mfa.getAuthenticatorAssuranceLevel();
    if (assurance.error || !assurance.data) {
      console.error('Unable to check recovery MFA assurance:', assurance.error?.code);
      return pending({ error: 'No se pudo consultar la verificación adicional. Intenta nuevamente.' }, 503);
    }
    if (assurance.data.currentLevel !== 'aal2') {
      if (!mfaCode) {
        return pending({ mfaRequired: true });
      }
      const challenge = await client.auth.mfa.challenge({ factorId: factor.id });
      if (challenge.error) {
        console.error('Unable to create recovery MFA challenge:', challenge.error.code);
        return pending({ error: 'No se pudo iniciar la verificación adicional.', mfaRequired: true }, 503);
      }
      const verified = await client.auth.mfa.verify({
        factorId: factor.id,
        challengeId: challenge.data.id,
        code: mfaCode,
      });
      if (verified.error) {
        if (verified.error.status === 429 || (verified.error.status ?? 500) >= 500) {
          console.error('Recovery MFA verification unavailable:', verified.error.code);
          return pending({ error: 'La verificación adicional no está disponible. Intenta más tarde.', mfaRequired: true }, 503);
        }
        return pending({ error: 'Código de autenticador inválido.', mfaRequired: true }, 401);
      }
      session = { ...session, ...verified.data };
    }
  }

  const updated = await client.auth.updateUser({ password });
  if (updated.error) {
    console.error('Unable to update recovered password:', updated.error.code);
    const status = (updated.error.status ?? 500) >= 500 ? 503 : 400;
    return pending({ error: 'No se pudo actualizar la contraseña. Intenta nuevamente.' }, status);
  }

  const response = NextResponse.json({
    authenticated: true,
    message: 'Contraseña actualizada.',
  });
  return clearRecoveryCookies(setAuthCookies(response, session));
}
