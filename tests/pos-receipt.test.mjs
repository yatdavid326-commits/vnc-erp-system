import assert from 'node:assert/strict';
import test from 'node:test';
import { createSaleReceipt } from '../lib/services/pos/receipt.ts';

const sale = {
  id: '550e8400-e29b-41d4-a716-446655440000',
  numero_transaccion: 'V-test',
  monto_total: '4.00',
  monto_pagado: '10.00',
  cambio: '6.00',
  metodo_pago: 'efectivo',
  created_at: '2026-12-05T17:00:00Z',
  cliente_id: null,
  customer: null,
  items: [{
    id: '550e8400-e29b-41d4-a716-446655440001',
    quantity: 2,
    unit_price: '2.00',
    subtotal: '4.00',
    inventory: { products: { product_code: 'TEST', name: 'Producto' } },
  }],
};

test('receipt uses saved amounts and item prices', () => {
  const receipt = createSaleReceipt(sale);
  assert.equal(receipt.customerName, 'Público general');
  assert.equal(receipt.transaction.monto_total, 4);
  assert.equal(receipt.amountPaid, 10);
  assert.equal(receipt.change, 6);
  assert.deepEqual(receipt.items, [{
    id: sale.items[0].id,
    name: 'Producto',
    code: 'TEST',
    quantity: 2,
    unitPrice: 2,
    subtotal: 4,
  }]);
});

test('receipt uses the linked customer name and rejects incomplete data', () => {
  const customerId = '550e8400-e29b-41d4-a716-446655440002';
  assert.equal(createSaleReceipt({ ...sale, cliente_id: customerId, customer: { name: 'Cliente' } }).customerName, 'Cliente');
  assert.throws(() => createSaleReceipt({ ...sale, cliente_id: customerId }));
  assert.throws(() => createSaleReceipt({ ...sale, items: [] }));
  assert.throws(() => createSaleReceipt({ ...sale, items: [{ ...sale.items[0], inventory: null }] }));
  assert.throws(() => createSaleReceipt({ ...sale, monto_pagado: null }));
});
