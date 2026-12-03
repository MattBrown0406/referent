import { useEffect, useState } from 'react';
import { supabase } from './supabase';
import { fetchAllPages } from './paging';

export type Engagement = {
  id: string;
  case_id: string;
  kind: 'Coaching' | 'Intervention';
  goal: string;
  purchased: number;
  used: number;
  next_session: string | null;
  finished: boolean;
  version: number;
};
export type Admission = {
  case_id: string;
  program: string;
  confirmed_by: string;
  confirmed_at: string;
  hold_until: string | null;
  arrival_by: string | null;
  zone: string;
  transport: string;
  fallback_call: string;
  version: number;
};
export type Receipt = {
  case_id: string;
  receipt: string;
  occurred_at: string;
  cents: number;
  currency: string;
  engagement_id: string | null;
  cash_state: 'counted' | 'duplicate' | 'review';
};
export type Decision = {
  case_id: string;
  decision: string;
  amount_cents: number;
};

export async function readEngagements(caseId?: string) {
  return fetchAllPages<Engagement>((a, b) => {
    let query = supabase.from('case_engagements').select('*').order('id');
    if (caseId) query = query.eq('case_id', caseId);
    return query.range(a, b);
  });
}
export async function readReceipts(caseId?: string) {
  return fetchAllPages<Receipt>(
    (a, b) => {
      let query = supabase
        .rpc('practice_receipts')
        .select('*')
        .order('receipt');
      if (caseId) query = query.eq('case_id', caseId);
      return query.range(a, b);
    },
    { keyOf: (r) => r.receipt },
  );
}
export function readDueCoaching() {
  return fetchAllPages<Pick<Engagement, 'id' | 'case_id' | 'goal'>>((a, b) =>
    supabase.rpc('practice_coaching_due').select('*').order('id').range(a, b),
  );
}
export async function readAdmission(caseId: string) {
  const { data, error } = await supabase
    .from('case_admission_plans')
    .select('*')
    .eq('case_id', caseId)
    .maybeSingle();
  if (error) throw error;
  return data as Admission | null;
}
export function usePracticeRead<T>(
  load: () => Promise<T>,
  deps: readonly unknown[],
  options: { keepWhileLoading?: boolean } = {},
) {
  const [state, setState] = useState<{ data?: T; error?: string; account?: unknown }>({});
  const [refresh, setRefresh] = useState(0);
  // The first dependency is the account: what was read for another one is never kept.
  const account = deps[0];
  useEffect(() => {
    let current = true;
    // keepWhileLoading: what is on screen stays until the new answer comes,
    // for the same account only.
    setState((previous) => (options.keepWhileLoading && previous.account === account ? { data: previous.data, account } : { account }));
    load().then(
      (data) => {
        if (current) setState({ data, account });
      },
      (e) => {
        if (current) setState({ error: e?.message || 'Unable to load.', account });
      },
    );
    return () => {
      current = false;
    };
  }, [...deps, refresh]);
  return { ...state, reload: () => setRefresh((n) => n + 1) };
}
export function money(cents: number, currency = 'USD') {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency }).format(
    cents / 100,
  );
}
export function dated(value: string | null, zone?: string) {
  return value
    ? new Date(value).toLocaleString('en-US', {
        timeZone: zone,
        month: 'short',
        day: 'numeric',
        hour: 'numeric',
        minute: '2-digit',
        timeZoneName: 'short',
      })
    : 'Unconfirmed';
}
export function sums(rows: Receipt[]) {
  const currencies = new Map<string, number>();
  rows
    .filter((r) => r.cash_state === 'counted')
    .forEach((r) =>
      currencies.set(
        r.currency,
        (currencies.get(r.currency) || 0) + Number(r.cents),
      ),
    );
  return (
    [...currencies]
      .map(([currency, cents]) => money(cents, currency))
      .join(' + ') || money(0)
  );
}
export function wallTime(value: string | null, zone: string) {
  if (!value) return '';
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(value));
  const field = (type: Intl.DateTimeFormatPartTypes) =>
    parts.find((p) => p.type === type)?.value;
  return (
    [field('year'), field('month'), field('day')].join('-') +
    ' ' +
    field('hour') +
    ':' +
    field('minute')
  );
}
export function parseWall(value: string, zone: string) {
  if (!value.trim()) return null;
  const input = value.trim();
  if (!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(input))
    throw Error('Use YYYY-MM-DD HH:MM, for example 2026-12-08 16:30.');
  const guess = Date.parse(input.replace(' ', 'T') + ':00Z');
  if (!Number.isFinite(guess)) throw Error('Enter a valid date.');
  const offsets = new Set<number>();
  for (const offset of [-86400000, 0, 86400000]) {
    const at = guess + offset;
    offsets.add(
      Date.parse(
        wallTime(new Date(at).toISOString(), zone).replace(' ', 'T') + 'Z',
      ) - at,
    );
  }
  const matches = [...offsets]
    .map((n) => new Date(guess - n).toISOString())
    .filter((iso) => wallTime(iso, zone) === input);
  if (matches.length !== 1)
    throw Error(
      'That local time is invalid or ambiguous. Choose another time or enter the equivalent in UTC.',
    );
  return matches[0];
}
