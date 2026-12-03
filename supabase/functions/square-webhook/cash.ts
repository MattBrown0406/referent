// The cash row a completed Square payment or refund adds to
// practice_square_cash: money actually received (or returned), dated when it
// moved. Pure, so it is tested without Square or a database.

type Json = Record<string, unknown>;

export type CashRow = {
  owner_id: string;
  type: 'payment' | 'refund';
  external_id: string;
  order_id: string | null;
  payment_id: string | null;
  occurred_at: string;
  cents: number;
  currency: string;
};

function objectValue(value: unknown): Json {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Json : {};
}

function money(value: unknown): { cents: number; currency: string } | null {
  const item = objectValue(value);
  const amount = item.amount;
  if (typeof amount !== 'number' || !Number.isSafeInteger(amount) || amount < 0) return null;
  if (typeof item.currency !== 'string' || !item.currency) return null;
  return { cents: amount, currency: item.currency.toUpperCase() };
}

// A payment's total_money includes the tip (amount_money does not), and a
// refund's amount_money is everything returned, tip included. Older payment
// payloads without total_money fall back to amount_money.
export function cashMoney(type: 'payment' | 'refund', candidate: Json): { cents: number; currency: string } | null {
  return type === 'payment'
    ? money(candidate.total_money) ?? money(candidate.amount_money)
    : money(candidate.amount_money);
}

/**
 * The row for a completed payment or refund, or null when the object is not
 * one (another type, not completed, no id or no money). Throws when a
 * completed one carries no usable date.
 */
export function squareCashRow(params: {
  ownerId: string;
  type: string;
  externalId: string;
  status: string;
  candidate: Json;
  payloadCreatedAt?: unknown;
}): CashRow | null {
  const { ownerId, type, externalId, status, candidate } = params;
  if (!externalId || (type !== 'payment' && type !== 'refund') || status !== 'completed') return null;
  const cash = cashMoney(type, candidate);
  if (!cash) return null;
  const timeline = objectValue(objectValue(candidate.card_details).card_payment_timeline);
  const occurred = (type === 'payment' && timeline.captured_at) || candidate.updated_at || params.payloadCreatedAt || candidate.created_at;
  if (typeof occurred !== 'string' || !Number.isFinite(Date.parse(occurred))) throw new Error('Square transaction date missing');
  return {
    owner_id: ownerId,
    type,
    external_id: externalId,
    order_id: typeof candidate.order_id === 'string' && candidate.order_id ? candidate.order_id : null,
    payment_id: typeof candidate.payment_id === 'string' && candidate.payment_id ? candidate.payment_id : null,
    occurred_at: occurred,
    cents: cash.cents,
    currency: cash.currency,
  };
}
