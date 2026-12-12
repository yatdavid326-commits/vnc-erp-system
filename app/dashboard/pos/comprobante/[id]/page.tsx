'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import type { SaleReceipt } from '@/lib/services/pos/receipt';

function moneda(value: number | string) {
  return `$${Number(value).toFixed(2)}`;
}

export default function ComprobantePage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [comprobante, setComprobante] = useState<SaleReceipt | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    const load = async () => {
      setLoading(true);
      setError('');
      setComprobante(null);
      try {
        const response = await fetch(`/api/pos/${encodeURIComponent(params.id)}`, { cache: 'no-store' });
        const data: unknown = await response.json();
        if (!response.ok) {
          const message = typeof data === 'object' && data !== null &&
            'error' in data && typeof data.error === 'string'
            ? data.error
            : 'No se pudo cargar el comprobante.';
          throw new Error(message);
        }
        if (active) setComprobante(data as SaleReceipt);
      } catch (loadError) {
        if (active) setError(loadError instanceof Error ? loadError.message : 'No se pudo cargar el comprobante.');
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [params.id]);

  if (loading) {
    return <p className="p-6 text-gray-500">Cargando comprobante...</p>;
  }

  if (!comprobante) {
    return (
      <div className="p-6">
        <div className="rounded-lg border border-amber-200 bg-amber-50 p-5 text-amber-800">
          {error || 'No se pudo cargar el comprobante.'}
        </div>
        <button
          type="button"
          onClick={() => router.push('/dashboard/pos')}
          className="mt-4 rounded-lg bg-blue-600 px-4 py-2 text-white"
        >
          Volver a Venta actual
        </button>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-100 p-4 print:bg-white print:p-0 sm:p-8">
      <div className="mx-auto max-w-md rounded-lg bg-white p-6 shadow print:max-w-none print:p-4 print:shadow-none">
        <div className="text-center">
          <h1 className="text-2xl font-bold">VNC Systems</h1>
          <p className="text-sm text-gray-500">Comprobante de venta</p>
          <p className="mt-2 font-semibold">{comprobante.transaction.numero_transaccion}</p>
          <p className="text-xs text-gray-500">
            {new Date(comprobante.transaction.created_at).toLocaleString()}
          </p>
        </div>

        <div className="mt-5 border-t border-dashed pt-4 text-sm">
          <p><span className="text-gray-500">Cliente:</span> {comprobante.customerName}</p>
        </div>

        <table className="mt-4 w-full text-sm">
          <thead>
            <tr className="border-y">
              <th className="py-2 text-left">Producto</th>
              <th className="py-2 text-right">Cant.</th>
              <th className="py-2 text-right">Total</th>
            </tr>
          </thead>
          <tbody>
            {comprobante.items.map((item) => (
              <tr key={item.id} className="border-b">
                <td className="py-2">
                  <p className="font-medium">{item.name}</p>
                  <p className="text-xs text-gray-500">{item.code}</p>
                </td>
                <td className="py-2 text-right">{item.quantity}</td>
                <td className="py-2 text-right">{moneda(item.subtotal)}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="mt-4 space-y-2 border-t pt-4 text-sm">
          <p className="flex justify-between">
            <span>Método de pago</span>
            <strong>{comprobante.paymentMethod}</strong>
          </p>
          {comprobante.paymentMethod === 'efectivo' && (
            <>
              <p className="flex justify-between">
                <span>Recibido</span>
                <strong>{moneda(comprobante.amountPaid)}</strong>
              </p>
              <p className="flex justify-between">
                <span>Cambio</span>
                <strong>{moneda(comprobante.change)}</strong>
              </p>
            </>
          )}
          <p className="flex justify-between text-lg">
            <strong>Total</strong>
            <strong>{moneda(comprobante.transaction.monto_total)}</strong>
          </p>
        </div>

        <div className="pos-receipt-hide mt-6 flex flex-wrap gap-2 print:hidden">
          <button
            type="button"
            onClick={() => window.print()}
            className="flex-1 rounded-lg bg-green-600 px-4 py-2.5 font-medium text-white"
          >
            Imprimir comprobante
          </button>
          <button
            type="button"
            onClick={() => router.push('/dashboard/pos')}
            className="flex-1 rounded-lg border border-gray-300 px-4 py-2.5 font-medium"
          >
            Nueva venta
          </button>
          <button
            type="button"
            onClick={() => router.push('/dashboard/pos/ventas')}
            className="w-full rounded-lg border border-gray-300 px-4 py-2.5 font-medium"
          >
            Ver ventas recientes
          </button>
        </div>
      </div>
    </div>
  );
}
