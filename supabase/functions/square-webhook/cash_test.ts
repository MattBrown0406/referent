import { assertEquals, assertThrows } from 'jsr:@std/assert@1';

import { squareCashRow } from './cash.ts';

const owner = '00000000-0000-4000-8000-000000000001';

Deno.test('a completed payment records its total, tip included, on its capture date', () => {
  const row = squareCashRow({
    ownerId: owner, type: 'payment', externalId: 'pay-1', status: 'completed',
    candidate: {
      amount_money: { amount: 50000, currency: 'usd' },
      tip_money: { amount: 5000, currency: 'USD' },
      total_money: { amount: 55000, currency: 'USD' },
      order_id: 'order-1',
      updated_at: '2026-12-03T18:00:00Z',
      card_details: { card_payment_timeline: { captured_at: '2026-12-02T17:00:00Z' } },
    },
  });
  assertEquals(row, {
    owner_id: owner, type: 'payment', external_id: 'pay-1', order_id: 'order-1', payment_id: null,
    occurred_at: '2026-12-02T17:00:00Z', cents: 55000, currency: 'USD',
  });
});

Deno.test('a payment without total_money falls back to amount_money', () => {
  const row = squareCashRow({
    ownerId: owner, type: 'payment', externalId: 'pay-2', status: 'completed',
    candidate: { amount_money: { amount: 12500, currency: 'USD' }, updated_at: '2026-12-03T18:00:00Z' },
  });
  assertEquals(row?.cents, 12500);
  assertEquals(row?.occurred_at, '2026-12-03T18:00:00Z');
});

Deno.test('a refund records everything returned, linked to its payment', () => {
  const row = squareCashRow({
    ownerId: owner, type: 'refund', externalId: 'ref-1', status: 'completed',
    candidate: {
      amount_money: { amount: 55000, currency: 'USD' },
      total_money: { amount: 1, currency: 'USD' },
      payment_id: 'pay-1',
      updated_at: '2026-12-04T10:00:00Z',
    },
  });
  assertEquals(row?.cents, 55000);
  assertEquals(row?.payment_id, 'pay-1');
  assertEquals(row?.order_id, null);
});

Deno.test('nothing is recorded for an invoice, an unfinished payment, or one without money', () => {
  const candidate = { total_money: { amount: 100, currency: 'USD' }, updated_at: '2026-12-03T18:00:00Z' };
  assertEquals(squareCashRow({ ownerId: owner, type: 'invoice', externalId: 'inv', status: 'paid', candidate }), null);
  assertEquals(squareCashRow({ ownerId: owner, type: 'payment', externalId: 'pay', status: 'approved', candidate }), null);
  assertEquals(squareCashRow({ ownerId: owner, type: 'payment', externalId: '', status: 'completed', candidate }), null);
  assertEquals(squareCashRow({ ownerId: owner, type: 'payment', externalId: 'pay', status: 'completed', candidate: { updated_at: '2026-12-03T18:00:00Z' } }), null);
  assertEquals(squareCashRow({
    ownerId: owner, type: 'payment', externalId: 'pay', status: 'completed',
    candidate: { total_money: { amount: -5, currency: 'USD' }, updated_at: '2026-12-03T18:00:00Z' },
  }), null);
});

Deno.test('a completed payment with no usable date is an error', () => {
  assertThrows(() => squareCashRow({
    ownerId: owner, type: 'payment', externalId: 'pay', status: 'completed',
    candidate: { total_money: { amount: 100, currency: 'USD' }, updated_at: 'not a date' },
  }), Error, 'Square transaction date missing');
});
