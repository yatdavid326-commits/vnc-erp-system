'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import PaginationControls from '@/components/common/PaginationControls';
import { DEFAULT_PAGE_SIZE } from '@/lib/utils/pagination';

interface Venta {
  id: string;
  numero_transaccion: string;
  cliente_id: string | null;
  monto_total: number | string;
  metodo_pago: string;
  estado: string;
  created_at: string;
}

async function readJson<T>(response: Response): Promise<T> {
  const payload: unknown = await response.json();
  if (!response.ok) throw new Error('No se pudieron cargar las ventas.');
  return payload as T;
}

function moneda(value: number | string) {
  return `$${Number(value).toFixed(2)}`;
}

export default function VentasPage() {
  const [ventas, setVentas] = useState<Venta[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const cargar = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({
        page: String(page),
        limit: String(DEFAULT_PAGE_SIZE),
      });
      if (search.trim()) params.set('search', search.trim());
      if (status) params.set('status', status);
      const response = await fetch(`/api/pos?${params}`);
      const data = await readJson<Venta[]>(response);
      const count = Number(response.headers.get('X-Total-Count') ?? 0);
      setVentas(data);
      setTotal(count);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : 'Error al cargar ventas.');
    } finally {
      setLoading(false);
    }
  }, [page, search, status]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void cargar(), 250);
    return () => window.clearTimeout(timeout);
  }, [cargar]);

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">Ventas recientes</h1>
          <p className="mt-1 text-gray-600">Historial y búsqueda de transacciones.</p>
        </div>
        <Link
          href="/dashboard/pos"
          className="rounded-lg bg-blue-600 px-4 py-2.5 font-medium text-white"
        >
          Nueva venta
        </Link>
      </div>

      {error && (
        <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-red-700">
          {error}
        </div>
      )}

      <section className="overflow-hidden rounded-lg bg-white shadow">
        <div className="grid gap-3 px-5 py-4 sm:grid-cols-2">
          <label className="text-sm font-medium">
            Buscar transacciones
            <input
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              placeholder="Número o método de pago"
              className="mt-1 w-full rounded-md border px-3 py-2"
            />
          </label>
          <label className="text-sm font-medium">
            Estado
            <select
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
              className="mt-1 w-full rounded-md border px-3 py-2"
            >
              <option value="">Todos los estados</option>
              <option value="completada">Completada</option>
            </select>
          </label>
        </div>
        {loading ? (
          <p className="px-5 py-8 text-center text-gray-500">Cargando ventas...</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left">
              <thead className="bg-gray-100">
                <tr>
                  <th className="px-5 py-3">Transacción</th>
                  <th className="px-5 py-3">Cliente</th>
                  <th className="px-5 py-3">Total</th>
                  <th className="px-5 py-3">Pago</th>
                  <th className="px-5 py-3">Estado</th>
                  <th className="px-5 py-3">Fecha</th>
                  <th className="px-5 py-3">Comprobante</th>
                </tr>
              </thead>
              <tbody>
                {ventas.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-5 py-6 text-center text-gray-500">
                      No hay ventas registradas.
                    </td>
                  </tr>
                ) : (
                  ventas.map((venta) => (
                    <tr key={venta.id} className="border-t">
                      <td className="px-5 py-3">{venta.numero_transaccion}</td>
                      <td className="px-5 py-3">{venta.cliente_id ?? 'Público general'}</td>
                      <td className="px-5 py-3">{moneda(venta.monto_total)}</td>
                      <td className="px-5 py-3">{venta.metodo_pago}</td>
                      <td className="px-5 py-3">{venta.estado}</td>
                      <td className="px-5 py-3">{new Date(venta.created_at).toLocaleString()}</td>
                      <td className="px-5 py-3">
                        <Link
                          href={`/dashboard/pos/comprobante/${venta.id}`}
                          className="font-medium text-blue-600 hover:underline"
                        >
                          Ver
                        </Link>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
        <div className="mt-4">
          <PaginationControls
            page={page}
            pageSize={DEFAULT_PAGE_SIZE}
            total={total}
            itemLabel="ventas"
            disabled={loading}
            onPageChange={setPage}
          />
        </div>
      </section>
    </div>
  );
}
