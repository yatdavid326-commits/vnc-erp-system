'use client';

import { useCallback, useEffect, useState } from 'react';

interface Account {
  id: string;
  username: string;
  full_name: string;
  is_active: boolean;
  can_change_own_password: boolean;
}

interface Match {
  id: string;
  username: string;
  full_name: string;
}

export default function EmployeeAccountManager({ employeeId }: { employeeId: string }) {
  const [account, setAccount] = useState<Account | null>(null);
  const [match, setMatch] = useState<Match | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [busy, setBusy] = useState(false);
  const [loadingAccount, setLoadingAccount] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const load = useCallback(async (search = '') => {
    const params = new URLSearchParams({ employeeId });
    if (search) params.set('username', search);
    const response = await fetch(`/api/admin/employee-account?${params}`, { cache: 'no-store' });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error || 'No se pudo cargar la cuenta.');
    setAccount(data.account);
    setMatch(data.match);
    if (search && !data.match) setMessage('No se encontró una cuenta activa con ese usuario.');
  }, [employeeId]);

  useEffect(() => {
    let active = true;
    fetch(`/api/admin/employee-account?${new URLSearchParams({ employeeId })}`, { cache: 'no-store' })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || 'No se pudo cargar la cuenta.');
        if (active) setAccount(data.account);
      })
      .catch((cause) => {
        if (active) {
          setLoadFailed(true);
          setError(cause instanceof Error ? cause.message : 'No se pudo cargar la cuenta.');
        }
      })
      .finally(() => { if (active) setLoadingAccount(false); });
    return () => { active = false; };
  }, [employeeId]);

  const execute = async (url: string, body: object, success: string) => {
    setBusy(true);
    setError('');
    setMessage('');
    try {
      const response = await fetch(url, {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo guardar el cambio.');
      setPassword('');
      setConfirmation('');
      await load();
      setMessage(success);
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo guardar el cambio.');
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="mt-6 border-t pt-6 space-y-4">
      <h3 className="text-lg font-semibold">Cuenta de acceso</h3>
      {error && <p role="alert" className="text-red-700">{error}</p>}
      {message && <p role="status" className="text-green-700">{message}</p>}
      {loadingAccount ? <p>Cargando cuenta...</p> : loadFailed ? null : account ? (
        <>
          <p>Cuenta vinculada: <strong>{account.full_name} ({account.username})</strong>{!account.is_active && ' — inactiva'}</p>
          <button type="button" disabled={busy} className="text-red-700 underline"
            onClick={() => void execute('/api/admin/employee-account', { employeeId, profileId: null }, 'Cuenta desvinculada.')}>
            Desvincular cuenta
          </button>
          {account.is_active && (
            <>
              <label className="flex items-center gap-2">
                <input type="checkbox" checked={account.can_change_own_password} disabled={busy}
                  onChange={(event) => {
                    const checked = event.target.checked;
                    setAccount({ ...account, can_change_own_password: checked });
                    void execute('/api/admin/employee-account/permission',
                      { employeeId, profileId: account.id, canChangeOwnPassword: checked }, 'Permiso actualizado.')
                      .then((saved) => {
                        if (!saved) void load().catch(() => {
                          setAccount(account);
                          setError('No se pudo confirmar el estado del permiso. Actualiza la página.');
                        });
                      });
                  }} />
                Permitir que cambie su contraseña desde su perfil
              </label>
              <form className="space-y-3" onSubmit={(event) => {
                event.preventDefault();
                if (password !== confirmation) { setError('Las contraseñas no coinciden.'); return; }
                void execute('/api/admin/employee-account/password', { employeeId, profileId: account.id, password }, 'Contraseña actualizada.');
              }}>
                <label className="block">Nueva contraseña
                  <input type="password" autoComplete="new-password" value={password} required minLength={12}
                    onChange={(event) => setPassword(event.target.value)} className="block w-full border rounded px-3 py-2" />
                </label>
                <label className="block">Confirmar contraseña
                  <input type="password" autoComplete="new-password" value={confirmation} required minLength={12}
                    onChange={(event) => setConfirmation(event.target.value)} className="block w-full border rounded px-3 py-2" />
                </label>
                <p className="text-sm text-gray-600">Mínimo 12 caracteres, con mayúscula, minúscula, número y símbolo.</p>
                <button disabled={busy} className="rounded bg-blue-600 px-4 py-2 text-white disabled:bg-gray-400">
                  Cambiar contraseña
                </button>
              </form>
            </>
          )}
        </>
      ) : (
        <>
          <p>Este empleado aún no tiene una cuenta vinculada.</p>
          <form className="flex gap-2" onSubmit={(event) => {
            event.preventDefault(); setError(''); setMessage(''); setMatch(null); setBusy(true);
            void load(username.trim()).catch((cause) => setError(cause instanceof Error ? cause.message : 'No se pudo buscar.'))
              .finally(() => setBusy(false));
          }}>
            <label className="flex-1">Usuario existente
              <input value={username} required onChange={(event) => { setUsername(event.target.value); setMatch(null); }}
                className="block w-full border rounded px-3 py-2" />
            </label>
            <button disabled={busy} className="self-end rounded bg-gray-700 px-4 py-2 text-white disabled:bg-gray-400">Buscar</button>
          </form>
          {match && (
            <div className="flex items-center gap-3">
              <span>{match.full_name} ({match.username})</span>
              <button type="button" disabled={busy} className="rounded bg-blue-600 px-4 py-2 text-white disabled:bg-gray-400"
                onClick={() => void execute('/api/admin/employee-account', { employeeId, profileId: match.id }, 'Cuenta vinculada.')}>
                Vincular esta cuenta
              </button>
            </div>
          )}
        </>
      )}
    </section>
  );
}
