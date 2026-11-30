'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuthStore } from '@/hooks';
import { useToast } from '@/components/notifications/ToastProvider';

type Permission = { can_view: boolean; can_create: boolean; can_edit: boolean; can_delete: boolean };
type Module = { id: string; display_name: string };
const emptyPermission: Permission = { can_view: false, can_create: false, can_edit: false, can_delete: false };
const fields: { key: keyof Permission; label: string }[] = [
  { key: 'can_view', label: 'Ver' }, { key: 'can_create', label: 'Crear' },
  { key: 'can_edit', label: 'Editar' }, { key: 'can_delete', label: 'Eliminar' },
];

export default function NewEmployeePage() {
  const router = useRouter();
  const { user, isLoading } = useAuthStore();
  const { showToast } = useToast();
  const [modules, setModules] = useState<Module[]>([]);
  const [permissions, setPermissions] = useState<Record<string, Permission>>({});
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uncertain, setUncertain] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    nombre: '', email: '', telefono: '', cargo: '', departamento: '', salario: 0,
    username: '', password: '', confirmation: '',
  });

  useEffect(() => {
    if (user?.role !== 'admin') return;
    let active = true;
    fetch('/api/admin/employee-create', { cache: 'no-store' }).then(async (response) => {
      const result = await response.json();
      if (!response.ok) throw new Error(result.error || 'No se pudieron cargar los módulos.');
      if (active) { setModules(result.modules); setLoaded(true); }
    }).catch((cause) => { if (active) setError(cause instanceof Error ? cause.message : 'Error al cargar módulos.'); });
    return () => { active = false; };
  }, [user?.role]);

  function changePermission(id: string, key: keyof Permission, checked: boolean) {
    setPermissions((current) => {
      const next = { ...(current[id] ?? emptyPermission), [key]: checked };
      if (key === 'can_view' && !checked) {
        next.can_create = false; next.can_edit = false; next.can_delete = false;
      } else if (checked) next.can_view = true;
      return { ...current, [id]: next };
    });
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    if (form.password !== form.confirmation) { setError('Las contraseñas no coinciden.'); return; }
    setBusy(true); setError('');
    let retrySafe = false;
    try {
      const response = await fetch('/api/admin/employee-create', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre: form.nombre, email: form.email, telefono: form.telefono,
          cargo: form.cargo, departamento: form.departamento, salario: form.salario,
          username: form.username, password: form.password, permissions: modules.map((module) => ({
          module_id: module.id, ...(permissions[module.id] ?? emptyPermission),
        })) }),
      });
      const result = await response.json();
      if (!response.ok) {
        retrySafe = response.status >= 400 && response.status < 500;
        const detail = Array.isArray(result.details) ? result.details[0]?.message : '';
        throw new Error(detail || result.error || 'No se pudo crear el empleado.');
      }
      showToast('Empleado y cuenta creados correctamente.', 'success');
      router.push('/dashboard/empleados');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'No se pudo crear el empleado.');
      if (!retrySafe) setUncertain(true);
      setBusy(false);
    }
  }

  if (isLoading) return <div className="p-6">Cargando...</div>;
  if (user?.role !== 'admin') return <div className="p-6">Solo un administrador puede crear empleados con cuenta.</div>;
  const inputClass = 'mt-1 block w-full rounded-md border px-3 py-2';
  return (
    <div className="p-6 max-w-5xl">
      <Link href="/dashboard/empleados" className="text-blue-700 underline">Volver a empleados</Link>
      <h1 className="my-4 text-3xl font-bold">Nuevo empleado</h1>
      {error && <p role="alert" className="mb-4 rounded border border-red-200 bg-red-50 p-3 text-red-700">{error}</p>}
      <form onSubmit={submit} className="space-y-6">
        <section className="rounded-lg bg-white p-6 shadow">
          <h2 className="mb-4 text-xl font-semibold">Datos del empleado</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label>Nombre <input className={inputClass} required maxLength={150} value={form.nombre} onChange={(e) => setForm({ ...form, nombre: e.target.value })} /></label>
            <label>Correo (opcional) <input className={inputClass} type="email" maxLength={254} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
            <label>Teléfono <input className={inputClass} type="tel" maxLength={50} value={form.telefono} onChange={(e) => setForm({ ...form, telefono: e.target.value })} /></label>
            <label>Cargo <input className={inputClass} maxLength={120} value={form.cargo} onChange={(e) => setForm({ ...form, cargo: e.target.value })} /></label>
            <label>Departamento <input className={inputClass} maxLength={120} value={form.departamento} onChange={(e) => setForm({ ...form, departamento: e.target.value })} /></label>
            <label>Salario <input className={inputClass} type="number" min="0" step="0.01" required value={form.salario} onChange={(e) => setForm({ ...form, salario: e.target.valueAsNumber })} /></label>
          </div>
        </section>
        <section className="rounded-lg bg-white p-6 shadow">
          <h2 className="mb-4 text-xl font-semibold">Acceso al sistema</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <label>Usuario <input className={inputClass} required minLength={3} maxLength={64} pattern="[a-z0-9._-]+" autoComplete="off" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value })} /></label>
            <p className="self-end text-sm text-gray-600">Usa minúsculas, números, punto, guion o guion bajo.</p>
            <label>Contraseña <input className={inputClass} type="password" autoComplete="new-password" required minLength={12} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} /></label>
            <label>Confirmar contraseña <input className={inputClass} type="password" autoComplete="new-password" required minLength={12} value={form.confirmation} onChange={(e) => setForm({ ...form, confirmation: e.target.value })} /></label>
          </div>
          <p className="mt-3 text-sm text-gray-600">Mínimo 12 caracteres, con mayúscula, minúscula, número y símbolo.</p>
        </section>
        <section className="rounded-lg bg-white p-6 shadow">
          <h2 className="mb-2 text-xl font-semibold">Permisos por módulo</h2>
          <p className="mb-4 text-sm text-gray-600">Todos los accesos comienzan desactivados. Las acciones de escritura requieren permiso para ver.</p>
          {!loaded && !error && <p>Cargando módulos...</p>}
          {loaded && modules.length === 0 && <p>No hay módulos activos.</p>}
          <div className="space-y-3">
            {modules.map((module) => (
              <fieldset key={module.id} className="rounded border p-3">
                <legend className="font-medium">{module.display_name}</legend>
                <div className="flex flex-wrap gap-5">
                  {fields.map(({ key, label }) => (
                    <label key={key} className="flex items-center gap-2">
                      <input type="checkbox" checked={(permissions[module.id] ?? emptyPermission)[key]}
                        onChange={(e) => changePermission(module.id, key, e.target.checked)} />{label}
                    </label>
                  ))}
                </div>
              </fieldset>
            ))}
          </div>
        </section>
        {uncertain && <p className="text-red-700">Verifica el estado de la cuenta antes de volver a intentar.</p>}
        <button type="submit" disabled={busy || !loaded || uncertain} className="rounded-lg bg-blue-600 px-5 py-2 text-white disabled:bg-gray-400">
          {busy ? 'Creando...' : 'Crear empleado y cuenta'}
        </button>
      </form>
    </div>
  );
}
