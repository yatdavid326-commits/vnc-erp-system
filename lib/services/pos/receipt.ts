import { z } from 'zod';

const money = z.union([
  z.number(),
  z.string().regex(/^\d+(?:\.\d+)?$/),
]).transform(Number).pipe(z.number().finite().nonnegative());

const saleReceiptRow = z.object({
  id: z.string().uuid(),
  numero_transaccion: z.string(),
  monto_total: money,
  monto_pagado: money,
  cambio: money,
  metodo_pago: z.string(),
  created_at: z.string(),
  cliente_id: z.string().uuid().nullable(),
  customer: z.object({ name: z.string() }).nullable(),
  items: z.array(z.object({
    id: z.string().uuid(),
    quantity: z.number().int().positive(),
    unit_price: money,
    subtotal: money,
    inventory: z.object({
      products: z.object({
        product_code: z.string(),
        name: z.string(),
      }),
    }),
  })).min(1),
});

export function createSaleReceipt(row: unknown) {
  const sale = saleReceiptRow.parse(row);
  if (sale.cliente_id && !sale.customer) {
    throw new Error('Sale customer is missing');
  }

  return {
    transaction: {
      id: sale.id,
      numero_transaccion: sale.numero_transaccion,
      monto_total: sale.monto_total,
      metodo_pago: sale.metodo_pago,
      created_at: sale.created_at,
    },
    customerName: sale.customer?.name ?? 'Público general',
    paymentMethod: sale.metodo_pago,
    amountPaid: sale.monto_pagado,
    change: sale.cambio,
    items: sale.items.map((item) => ({
      id: item.id,
      name: item.inventory.products.name,
      code: item.inventory.products.product_code,
      quantity: item.quantity,
      unitPrice: item.unit_price,
      subtotal: item.subtotal,
    })),
  };
}

export type SaleReceipt = ReturnType<typeof createSaleReceipt>;
