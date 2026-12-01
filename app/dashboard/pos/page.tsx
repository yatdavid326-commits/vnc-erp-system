'use client';

import { FormEvent, useCallback, useEffect, useState } from 'react';
import {
  ChevronDown,
  EllipsisVertical,
  Minus,
  Plus,
  Search,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import PaginationControls from '@/components/common/PaginationControls';
import { DEFAULT_PAGE_SIZE } from '@/lib/utils/pagination';
import { useToast } from '@/components/notifications/ToastProvider';

const PAGE_SIZE = DEFAULT_PAGE_SIZE;

interface Venta {
  id: string;
  numero_transaccion: string;
  cliente_id: string | null;
  monto_total: number | string;
  metodo_pago: string;
  estado: string;
  created_at: string;
}

interface ProductoPOS {
  inventory_id: string;
  product_id: string;
  product_code: string;
  name: string;
  selling_price: number;
  available_quantity: number;
}

interface CajaAbierta {
  id: string;
  opening_balance: number | string;
  opened_at: string;
  status: string;
}

interface ClientePOS {
  id?: string;
  nombre: string;
  telefono?: string;
  email: string;
}

interface CarritoItem extends ProductoPOS {
  quantity: number;
}

async function readJson<T>(response: Response): Promise<T> {
  const payload: unknown = await response.json();
  if (!response.ok) {
    const message =
      typeof payload === 'object' &&
      payload !== null &&
      'error' in payload &&
      typeof payload.error === 'string'
        ? payload.error
        : 'No se pudo completar la solicitud.';
    throw new Error(message);
  }
  return payload as T;
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  return readJson<T>(await fetch(url, init));
}

function moneda(value: number | string) {
  return `$${Number(value).toFixed(2)}`;
}

export default function POSPage() {
  const { showToast } = useToast();
  const [ventas, setVentas] = useState<Venta[]>([]);
  const [productos, setProductos] = useState<ProductoPOS[]>([]);
  const [caja, setCaja] = useState<CajaAbierta | null>(null);
  const [carrito, setCarrito] = useState<CarritoItem[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [salesSearch, setSalesSearch] = useState('');
  const [salesStatus, setSalesStatus] = useState('');
  const [salesPage, setSalesPage] = useState(1);
  const [salesTotal, setSalesTotal] = useState(0);
  const [clienteId, setClienteId] = useState('');
  const [clienteNombre, setClienteNombre] = useState('');
  const [clientes, setClientes] = useState<ClientePOS[]>([]);
  const [clienteSearchOpen, setClienteSearchOpen] = useState(false);
  const [clienteLoading, setClienteLoading] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [metodoPago, setMetodoPago] = useState<'efectivo' | 'tarjeta' | 'cheque'>(
    'efectivo'
  );
  const [efectivoRecibido, setEfectivoRecibido] = useState('0');
  const [saldoInicial, setSaldoInicial] = useState('0');
  const [saldoFinal, setSaldoFinal] = useState('0');
  const [loading, setLoading] = useState(true);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [savingRegister, setSavingRegister] = useState(false);
  const [savingSale, setSavingSale] = useState(false);
  const [error, setError] = useState('');

  const cargarVentas = useCallback(async (signal?: AbortSignal) => {
    const params = new URLSearchParams({ page: String(salesPage), limit: String(PAGE_SIZE) });
    if (salesSearch.trim()) params.set('search', salesSearch.trim());
    if (salesStatus) params.set('status', salesStatus);
    const response = await fetch(`/api/pos?${params}`, signal ? { signal } : undefined);
    const data = await readJson<Venta[]>(response);
    const totalHeader = response.headers.get('X-Total-Count');
    if (totalHeader === null) {
      throw new Error('La respuesta de ventas no incluye el total de registros.');
    }
    const total = Number(totalHeader);
    if (!Number.isSafeInteger(total) || total < data.length) {
      throw new Error('La respuesta de ventas contiene un total no válido.');
    }

    setSalesTotal(total);
    const lastPage = Math.max(1, Math.ceil(total / PAGE_SIZE));
    if (salesPage > lastPage) {
      setSalesPage(lastPage);
      return;
    }
    setVentas(data);
  }, [salesPage, salesSearch, salesStatus]);

  const cargarCaja = useCallback(async () => {
    const register = await requestJson<CajaAbierta | null>('/api/pos/register');
    setCaja(register);
    if (register) setSaldoFinal(String(register.opening_balance));
  }, []);

  const cargarCatalogo = useCallback(
    async (page: number, search: string, append: boolean) => {
      setCatalogLoading(true);
      try {
        const query = new URLSearchParams({
          page: String(page),
          limit: '100',
          search,
        });
        const response = await fetch(`/api/pos/catalog?${query}`);
        const data = await readJson<ProductoPOS[]>(response);
        setProductos((current) => (append ? [...current, ...data] : data));
      } catch (loadError) {
        setError(loadError instanceof Error ? loadError.message : 'Error de catálogo.');
      } finally {
        setCatalogLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    let active = true;
    requestJson<CajaAbierta | null>('/api/pos/register')
      .then((register) => {
        if (active) {
          setCaja(register);
          if (register) setSaldoFinal(String(register.opening_balance));
        }
      })
      .catch((loadError: unknown) => {
        if (active) {
          setError(loadError instanceof Error ? loadError.message : 'Error al cargar la caja.');
        }
      })
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    let active = true;
    const controller = new AbortController();
    const timeout = window.setTimeout(() => {
      setLoading(true);
      cargarVentas(controller.signal)
        .catch((loadError: unknown) => {
          if (!controller.signal.aborted) {
            setError(loadError instanceof Error ? loadError.message : 'Error al cargar ventas.');
          }
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 250);
    return () => {
      active = false;
      window.clearTimeout(timeout);
      controller.abort();
    };
  }, [cargarVentas]);

  useEffect(() => {
    const timeout = window.setTimeout(() => {
      void cargarCatalogo(1, busqueda, false);
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [busqueda, cargarCatalogo]);

  useEffect(() => {
    if (!clienteSearchOpen) return;
    const timeout = window.setTimeout(() => {
      setClienteLoading(true);
      const params = new URLSearchParams({
        page: '1',
        limit: '8',
        search: clienteNombre.trim(),
      });
      void fetch(`/api/clientes?${params}`)
        .then((response) => readJson<ClientePOS[]>(response))
        .then((data) => setClientes(data))
        .catch(() => setClientes([]))
        .finally(() => setClienteLoading(false));
    }, 250);
    return () => window.clearTimeout(timeout);
  }, [clienteNombre, clienteSearchOpen]);

  const total = carrito.reduce(
    (sum, item) => sum + item.selling_price * item.quantity,
    0
  );
  const recibido = Number(efectivoRecibido);

  const agregarProducto = (producto: ProductoPOS) => {
    if (producto.available_quantity < 1) return;
    setCarrito((current) => {
      const existing = current.find(
        (item) => item.inventory_id === producto.inventory_id
      );
      if (existing) {
        return current.map((item) =>
          item.inventory_id === producto.inventory_id
            ? {
                ...item,
                quantity: Math.min(
                  item.quantity + 1,
                  producto.available_quantity
                ),
              }
            : item
        );
      }
      return [...current, { ...producto, quantity: 1 }];
    });
  };

  const actualizarCantidad = (inventoryId: string, quantity: number) => {
    setCarrito((current) =>
      current.map((item) =>
        item.inventory_id === inventoryId
          ? {
              ...item,
              quantity: Math.max(
                1,
                Math.min(quantity, item.available_quantity)
              ),
            }
          : item
      )
    );
  };

  const abrirCaja = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setSavingRegister(true);
    try {
      const register = await requestJson<CajaAbierta>('/api/pos/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ opening_balance: Number(saldoInicial) }),
      });
      setCaja(register);
      setSaldoFinal(String(register.opening_balance));
      showToast('Caja abierta correctamente.', 'success');
    } catch (openError) {
      setError(openError instanceof Error ? openError.message : 'No se pudo abrir la caja.');
    } finally {
      setSavingRegister(false);
    }
  };

  const cerrarCaja = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setSavingRegister(true);
    try {
      await requestJson<CajaAbierta>('/api/pos/register', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ closing_balance: Number(saldoFinal) }),
      });
      setCaja(null);
      showToast('Caja cerrada correctamente.', 'success');
    } catch (closeError) {
      setError(closeError instanceof Error ? closeError.message : 'No se pudo cerrar la caja.');
    } finally {
      setSavingRegister(false);
    }
  };

  const procesarVenta = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    if (!caja) {
      setError('Abre una caja antes de procesar ventas.');
      return;
    }
    if (carrito.length === 0) {
      setError('Agrega al menos un producto al carrito.');
      return;
    }
    if (
      metodoPago === 'efectivo' &&
      (!Number.isFinite(recibido) || recibido < total)
    ) {
      setError('El efectivo recibido debe cubrir el total de la venta.');
      return;
    }

    setSavingSale(true);
    let sale: Venta;
    try {
      sale = await requestJson<Venta>('/api/pos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_id: clienteId.trim() || null,
          payment_method: metodoPago,
          amount_paid: metodoPago === 'efectivo' ? recibido : 0,
          items: carrito.map((item) => ({
            inventory_id: item.inventory_id,
            quantity: item.quantity,
          })),
        }),
      });
    } catch (saleError) {
      setError(
        saleError instanceof Error
          ? saleError.message
          : 'No se pudo procesar la venta.'
      );
      setSavingSale(false);
      return;
    }

    setCarrito([]);
    setClienteId('');
    setClienteNombre('');
    setClientes([]);
    setClienteSearchOpen(false);
    setEfectivoRecibido('0');
    setSalesPage(1);
    showToast(`Venta ${sale.numero_transaccion} registrada correctamente.`, 'success');
    try {
      await Promise.all([
        cargarCaja(),
        cargarCatalogo(1, busqueda, false),
      ]);
      if (salesPage === 1) await cargarVentas();
    } catch (refreshError) {
      setError(
        `La venta se registró, pero no se pudo actualizar la pantalla: ${
          refreshError instanceof Error
            ? refreshError.message
            : 'Error de actualización.'
        }`
      );
    } finally {
      setSavingSale(false);
    }
  };

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-3xl font-bold">Punto de Venta</h1>
          <p className="mt-1 text-gray-600">
            Busca por nombre o código y agrega productos a la venta.
          </p>
        </div>
        <div className="relative">
          <button
            type="button"
            aria-label="Opciones de venta"
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
            className="flex h-11 w-11 items-center justify-center rounded-full border border-gray-200 bg-white shadow-sm hover:bg-gray-50"
          >
            <EllipsisVertical size={22} />
          </button>
          {menuOpen && (
            <div className="absolute right-0 z-20 mt-2 w-52 overflow-hidden rounded-lg border border-gray-200 bg-white py-1 shadow-lg">
              <button type="button" onClick={() => { setMenuOpen(false); document.getElementById('pos-caja')?.scrollIntoView({ behavior: 'smooth' }); }} className="block w-full px-4 py-2 text-left text-sm hover:bg-gray-50">Gestionar caja</button>
              <button type="button" onClick={() => { setMenuOpen(false); document.getElementById('pos-venta')?.scrollIntoView({ behavior: 'smooth' }); }} className="block w-full px-4 py-2 text-left text-sm hover:bg-gray-50">Venta actual</button>
              <button type="button" onClick={() => { setMenuOpen(false); document.getElementById('pos-ventas-recientes')?.scrollIntoView({ behavior: 'smooth' }); }} className="block w-full px-4 py-2 text-left text-sm hover:bg-gray-50">Ventas recientes</button>
              <button type="button" onClick={() => { setMenuOpen(false); setCarrito([]); setClienteId(''); setClienteNombre(''); }} className="block w-full px-4 py-2 text-left text-sm text-red-600 hover:bg-red-50">Limpiar venta</button>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded border border-red-200 bg-red-50 px-4 py-3 text-red-700">
          {error}
        </div>
      )}

      <section id="pos-caja" className="rounded-lg bg-white p-5 shadow">
        <h2 className="mb-3 text-xl font-semibold">Caja</h2>
        {caja ? (
          <div className="flex flex-wrap items-end gap-4">
            <div className="mr-auto">
              <p className="font-medium text-green-700">Caja abierta</p>
              <p className="text-sm text-gray-600">
                Apertura: {new Date(caja.opened_at).toLocaleString()} · Saldo inicial:{' '}
                {moneda(caja.opening_balance)}
              </p>
            </div>
            <form onSubmit={cerrarCaja} className="flex flex-wrap items-end gap-2">
              <label className="text-sm">
                Efectivo contado al cierre
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  required
                  value={saldoFinal}
                  onChange={(event) => setSaldoFinal(event.target.value)}
                  className="mt-1 block rounded border px-3 py-2"
                />
              </label>
              <button
                type="submit"
                disabled={savingRegister}
                className="rounded bg-gray-700 px-4 py-2 text-white disabled:opacity-50"
              >
                Cerrar caja
              </button>
            </form>
          </div>
        ) : (
          <form onSubmit={abrirCaja} className="flex flex-wrap items-end gap-3">
            <div className="mr-auto">
              <p className="font-medium text-amber-700">No hay una caja abierta</p>
              <p className="text-sm text-gray-600">
                Es necesario abrir caja para registrar ventas.
              </p>
            </div>
            <label className="text-sm">
              Saldo inicial
              <input
                type="number"
                min="0"
                step="0.01"
                required
                value={saldoInicial}
                onChange={(event) => setSaldoInicial(event.target.value)}
                className="mt-1 block rounded border px-3 py-2"
              />
            </label>
            <button
              type="submit"
              disabled={savingRegister}
              className="rounded bg-blue-600 px-4 py-2 text-white disabled:opacity-50"
            >
              Abrir caja
            </button>
          </form>
        )}
      </section>

      <div id="pos-venta" className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
        <section className="rounded-xl border border-gray-100 bg-white p-5 shadow-sm">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={19} />
            <input
              type="search"
              value={busqueda}
              onChange={(event) => setBusqueda(event.target.value)}
              placeholder="Buscar producto por nombre o código"
              className="h-12 w-full rounded-lg border border-gray-200 pl-11 pr-10 text-base outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
            {busqueda && (
              <button type="button" aria-label="Limpiar búsqueda" onClick={() => setBusqueda('')} className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-700">
                <X size={18} />
              </button>
            )}
          </div>

          {busqueda && (
            <div className="mt-3 rounded-lg border border-gray-100">
              {catalogLoading ? (
                <p className="px-4 py-3 text-sm text-gray-500">Buscando productos...</p>
              ) : productos.length === 0 ? (
                <p className="px-4 py-3 text-sm text-gray-500">No se encontraron productos.</p>
              ) : (
                <div className="divide-y">
                  {productos.slice(0, 8).map((producto) => (
                    <button
                      key={producto.inventory_id}
                      type="button"
                      onClick={() => agregarProducto(producto)}
                      disabled={producto.available_quantity < 1 || !caja}
                      className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-medium">{producto.name}</p>
                        <p className="text-xs text-gray-500">{producto.product_code} · {producto.available_quantity} disponibles</p>
                      </div>
                      <span className="font-semibold text-blue-700">{moneda(producto.selling_price)}</span>
                      <Plus size={18} className="text-blue-600" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}

          <div className="mt-5">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="font-semibold text-gray-900">Productos de la venta</h2>
              {carrito.length > 0 && <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-semibold text-blue-700">{carrito.length} producto(s)</span>}
            </div>
            {carrito.length === 0 ? (
              <div className="rounded-lg border border-dashed border-gray-200 px-4 py-10 text-center text-sm text-gray-500">
                Los productos seleccionados aparecerán aquí.
              </div>
            ) : (
              <ul className="divide-y rounded-lg border border-gray-100">
                {carrito.map((item) => (
                  <li key={item.inventory_id} className="flex items-center gap-3 px-3 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium">{item.name}</p>
                      <p className="text-xs text-gray-500">{item.product_code} · {moneda(item.selling_price)} c/u</p>
                    </div>
                    <div className="flex items-center rounded-md border border-gray-200">
                      <button type="button" aria-label={`Disminuir ${item.name}`} onClick={() => actualizarCantidad(item.inventory_id, item.quantity - 1)} className="p-2 text-gray-600"><Minus size={14} /></button>
                      <input aria-label={`Cantidad de ${item.name}`} type="number" min="1" max={item.available_quantity} value={item.quantity} onChange={(event) => actualizarCantidad(item.inventory_id, Number(event.target.value))} className="w-12 border-x py-1 text-center text-sm" />
                      <button type="button" aria-label={`Aumentar ${item.name}`} onClick={() => actualizarCantidad(item.inventory_id, item.quantity + 1)} className="p-2 text-gray-600"><Plus size={14} /></button>
                    </div>
                    <button type="button" aria-label={`Quitar ${item.name}`} onClick={() => setCarrito((current) => current.filter((currentItem) => currentItem.inventory_id !== item.inventory_id))} className="rounded p-2 text-red-500 hover:bg-red-50"><Trash2 size={17} /></button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <section className="h-fit rounded-xl border border-gray-100 bg-white p-5 shadow-sm">
          <h2 className="mb-4 text-xl font-semibold">Venta actual</h2>
          <form onSubmit={procesarVenta} className="space-y-4">
            <div className="relative">
              <label className="mb-1 block text-sm font-medium">Cliente <span className="font-normal text-gray-400">(opcional)</span></label>
              <div className="relative">
                <UserRound className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={17} />
                <input
                  type="text"
                  value={clienteNombre}
                  onFocus={() => setClienteSearchOpen(true)}
                  onChange={(event) => { setClienteNombre(event.target.value); setClienteId(''); setClienteSearchOpen(true); }}
                  placeholder="Buscar cliente"
                  className="h-11 w-full rounded-lg border border-gray-200 pl-10 pr-9 text-sm outline-none focus:border-blue-500"
                />
                <ChevronDown className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
              </div>
              {clienteSearchOpen && (
                <div className="absolute z-10 mt-1 max-h-56 w-full overflow-y-auto rounded-lg border border-gray-200 bg-white shadow-lg">
                  {clienteLoading ? (
                    <p className="px-3 py-2 text-sm text-gray-500">Buscando clientes...</p>
                  ) : clientes.length === 0 ? (
                    <p className="px-3 py-2 text-sm text-gray-500">No hay coincidencias.</p>
                  ) : (
                    clientes.map((cliente) => (
                      <button key={cliente.id} type="button" onClick={() => { setClienteId(cliente.id ?? ''); setClienteNombre(cliente.nombre); setClienteSearchOpen(false); }} className="block w-full px-3 py-2 text-left text-sm hover:bg-gray-50">
                        <span className="block font-medium">{cliente.nombre}</span>
                        <span className="text-xs text-gray-500">{cliente.telefono || cliente.email}</span>
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>

            <div className="rounded-lg bg-slate-900 px-4 py-5 text-white">
              <p className="text-sm text-slate-300">Total estimado</p>
              <p className="mt-1 text-3xl font-bold">{moneda(total)}</p>
            </div>

            <label className="block text-sm font-medium">
              Método de pago
              <select value={metodoPago} onChange={(event) => setMetodoPago(event.target.value as typeof metodoPago)} className="mt-1 h-11 w-full rounded-lg border border-gray-200 px-3">
                <option value="efectivo">Efectivo</option>
                <option value="tarjeta">Tarjeta</option>
                <option value="cheque">Cheque</option>
              </select>
            </label>

            {metodoPago === 'efectivo' && (
              <>
                <label className="block text-sm font-medium">
                  Efectivo recibido
                  <input type="number" min={total} step="0.01" required value={efectivoRecibido} onChange={(event) => setEfectivoRecibido(event.target.value)} className="mt-1 h-11 w-full rounded-lg border border-gray-200 px-3" />
                </label>
                <p className="flex justify-between rounded-lg bg-gray-50 px-3 py-2 text-sm">
                  <span>Cambio estimado</span>
                  <span className="font-semibold">{moneda(Math.max(0, recibido - total))}</span>
                </p>
              </>
            )}

            <button type="submit" disabled={!caja || carrito.length === 0 || savingSale} className="h-12 w-full rounded-lg bg-green-600 px-4 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50">
              {savingSale ? 'Procesando...' : 'Procesar venta'}
            </button>
          </form>
        </section>
      </div>

      <section id="pos-ventas-recientes" className="overflow-hidden rounded-lg bg-white shadow">
        <div className="flex flex-col gap-3 px-5 py-4 sm:flex-row sm:items-end sm:justify-between">
          <h2 className="text-xl font-semibold">Ventas recientes</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-medium">
              Buscar transacciones
              <input
                type="search"
                value={salesSearch}
                onChange={(event) => {
                  setSalesSearch(event.target.value);
                  setSalesPage(1);
                }}
                placeholder="Número o método de pago"
                className="mt-1 w-full rounded-md border px-3 py-2"
              />
            </label>
            <label className="text-sm font-medium">
              Estado
              <select
                value={salesStatus}
                onChange={(event) => {
                  setSalesStatus(event.target.value);
                  setSalesPage(1);
                }}
                className="mt-1 w-full rounded-md border px-3 py-2"
              >
                <option value="">Todos los estados</option>
                <option value="completada">Completada</option>
              </select>
            </label>
          </div>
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
                </tr>
              </thead>
              <tbody>
                {ventas.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-5 py-6 text-center text-gray-500">
                      No hay ventas registradas.
                    </td>
                  </tr>
                ) : (
                  ventas.map((venta) => (
                    <tr key={venta.id} className="border-t">
                      <td className="px-5 py-3">{venta.numero_transaccion}</td>
                      <td className="px-5 py-3">
                        {venta.cliente_id ?? 'Público general'}
                      </td>
                      <td className="px-5 py-3">{moneda(venta.monto_total)}</td>
                      <td className="px-5 py-3">{venta.metodo_pago}</td>
                      <td className="px-5 py-3">{venta.estado}</td>
                      <td className="px-5 py-3">
                        {new Date(venta.created_at).toLocaleString()}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
        {!loading && (
          <div className="mt-4">
            <PaginationControls
              page={salesPage}
              pageSize={PAGE_SIZE}
              total={salesTotal}
              itemLabel="ventas"
              disabled={loading}
              onPageChange={setSalesPage}
            />
          </div>
        )}
      </section>
    </div>
  );
}
