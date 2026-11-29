'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import DashboardLayout from '@/components/layout/DashboardLayout';
import { useAuthStore } from '@/hooks';
import { clearClientCache } from '@/lib/utils/clientCache';

export default function ProfilePage() {
  const router = useRouter();
  const { user, setUser } = useAuthStore();
  const [allowed, setAllowed] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    if (!user) return;
    fetch('/api/user/profile', { cache: 'no-store' }).then(async (response) => {
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo consultar el perfil.');
      if (active) setAllowed(data.role === 'admin' || data.can_change_own_password === true);
    }).catch((cause) => {
      if (active) setError(cause instanceof Error ? cause.message : 'No se pudo consultar el perfil.');
    });
    return () => { active = false; };
  }, [user]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (newPassword !== confirmation) { setError('Las contraseñas no coinciden.'); return; }
    setLoading(true);
    try {
      const response = await fetch('/api/user/password', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || 'No se pudo cambiar la contraseña.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmation('');
      clearClientCache();
      setUser(null);
      router.replace('/login');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo cambiar la contraseña.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <DashboardLayout>
      <div className="max-w-xl space-y-5">
        <h1 className="text-2xl font-bold">Mi perfil</h1>
        <p>{user?.full_name} — {user?.username}</p>
        {error && <p role="alert" className="text-red-700">{error}</p>}
        {allowed ? (
          <form onSubmit={submit} className="space-y-4 rounded bg-white p-5 shadow">
            <h2 className="font-semibold">Cambiar contraseña</h2>
            <label className="block">Contraseña actual
              <input type="password" autoComplete="current-password" required value={currentPassword}
                onChange={(event) => setCurrentPassword(event.target.value)} className="block w-full border rounded px-3 py-2" />
            </label>
            <label className="block">Nueva contraseña
              <input type="password" autoComplete="new-password" required minLength={12} value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)} className="block w-full border rounded px-3 py-2" />
            </label>
            <label className="block">Confirmar nueva contraseña
              <input type="password" autoComplete="new-password" required minLength={12} value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)} className="block w-full border rounded px-3 py-2" />
            </label>
            <p className="text-sm text-gray-600">Mínimo 12 caracteres, con mayúscula, minúscula, número y símbolo. Después tendrás que iniciar sesión nuevamente.</p>
            <button disabled={loading} className="rounded bg-blue-600 px-4 py-2 text-white disabled:bg-gray-400">
              Cambiar contraseña
            </button>
          </form>
        ) : <p>Para cambiar tu contraseña, solicita permiso a un administrador.</p>}
      </div>
    </DashboardLayout>
  );
}
