'use client';

import { FormEvent, useEffect, useState } from 'react';
import Link from 'next/link';
import { useToast } from '@/components/notifications/ToastProvider';
import { fetchJson } from '@/lib/utils/fetchJson';

interface CajaAbierta {
  id: string;
  opening_balance: number | string;
  opened_at: string;
  status: string;
}

export default function POSCajaPage() {
  const { showToast } = useToast();
  const [caja, setCaja] = useState<CajaAbierta | null>(null);
  const [loading, setLoading] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saldoInicial, setSaldoInicial] = useState('0');
  const [saldoFinal, setSaldoFinal] = useState('0');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetchJson<CajaAbierta | null>('/api/pos/register', 'Error al cargar la caja.')
      .then((register) => {
        if (active) {
          setCaja(register);
          if (register) setSaldoFinal(String(register.opening_balance));
          setLoaded(true);
        }
      })
      .catch((loadError: unknown) => {
        if (active) setError(loadError instanceof Error ? loadError.message : 'Error al cargar la caja.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  const guardarCaja = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setSaving(true);
    const closing = Boolean(caja);
    try {
      const register = await fetchJson<CajaAbierta>(
        '/api/pos/register',
        closing ? 'No se pudo cerrar la caja.' : 'No se pudo abrir la caja.',
        {
          method: closing ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(closing
            ? { closing_balance: Number(saldoFinal) }
            : { opening_balance: Number(saldoInicial) }),
        }
      );
      setCaja(closing ? null : register);
      if (!closing) setSaldoFinal(String(register.opening_balance));
      showToast(closing ? 'Caja cerrada correctamente.' : 'Caja abierta correctamente.', 'success');
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : 'No se pudo guardar la caja.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Caja del punto de venta</h1>
          <p className="mt-1 text-gray-600">Abre o cierra la caja para registrar ventas.</p>
        </div>
        <Link href="/dashboard/pos" className="rounded-lg border border-gray-200 bg-white px-4 py-2 text-sm font-medium hover:bg-gray-50">
          Volver a la venta
        </Link>
      </div>

      {error && <div role="alert" className="rounded border border-red-200 bg-red-50 px-4 py-3 text-red-700">{error}</div>}
      {loading && <p>Cargando caja...</p>}
      {loaded && (
        <section className="rounded-lg bg-white p-5 shadow">
          <h2 className="mb-3 text-xl font-semibold">Caja</h2>
          <form onSubmit={guardarCaja} className="flex flex-wrap items-end gap-3">
            <div className="mr-auto">
              {caja ? (
                <>
                  <p className="font-medium text-green-700">Caja abierta</p>
                  <p className="text-sm text-gray-600">
                    Apertura: {new Date(caja.opened_at).toLocaleString()} · Saldo inicial: ${Number(caja.opening_balance).toFixed(2)}
                  </p>
                </>
              ) : (
                <>
                  <p className="font-medium text-amber-700">No hay una caja abierta</p>
                  <p className="text-sm text-gray-600">Es necesario abrir caja para registrar ventas.</p>
                </>
              )}
            </div>
            <label className="text-sm">
              {caja ? 'Efectivo contado al cierre' : 'Saldo inicial'}
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={caja ? saldoFinal : saldoInicial}
                onChange={(event) => caja ? setSaldoFinal(event.target.value) : setSaldoInicial(event.target.value)}
                className="mt-1 block rounded border px-3 py-2"
              />
            </label>
            <button type="submit" disabled={saving} className="rounded bg-gray-700 px-4 py-2 text-white disabled:opacity-50">
              {caja ? 'Cerrar caja' : 'Abrir caja'}
            </button>
          </form>
        </section>
      )}
    </div>
  );
}
