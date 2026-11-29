// Usage counts as ReferralFit staff read them (docs/USAGE_COUNTS.md):
// per practice and overall, from public.usage_by_practice and
// public.usage_totals (migration 20261128120000). Both refuse anyone who is
// not a platform admin, on the server, whatever the app shows.
//
// What comes back is a practice's name and numbers per feature per day.
// There is nothing else on the server to send.
//
// The mapping is dependency-free so scripts/usage-test.mjs can check it; the
// two fetch functions take the Supabase client's rpc as an argument for the
// same reason (src/lib/UsagePanel.tsx passes the real one).

import { usageFeatureLabel } from './usage-features';

export type UsageRangeDays = 7 | 30;

export type FeatureUse = { feature: string; label: string; uses: number };

export type PracticeUsage = {
  practiceId: string;
  practiceName: string;
  /** The last day (UTC) with any count on file, "2026-11-28". */
  lastActiveDay: string;
  /** Days with any count, within the range asked for. */
  activeDays: number;
  totalUses: number;
  /** Most used first. */
  features: FeatureUse[];
};

export type UsageTotals = {
  from: string;
  to: string;
  activePractices: number;
  byDay: { day: string; practices: number }[];
  byWeek: { week: string; practices: number }[];
  /** Most used first. */
  byFeature: (FeatureUse & { practices: number })[];
};

type Row = Record<string, unknown>;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const text = (value: unknown): string => (typeof value === 'string' ? value : '');
const day = (value: unknown): string => (typeof value === 'string' && DAY_RE.test(value.slice(0, 10)) ? value.slice(0, 10) : '');
const count = (value: unknown): number => {
  const n = typeof value === 'number' ? value : typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
};
const isRow = (value: unknown): value is Row => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

function byUses<T extends FeatureUse>(a: T, b: T): number {
  return b.uses - a.uses || a.label.localeCompare(b.label);
}

export function mapPracticeUsage(row: Row): PracticeUsage {
  const counts = isRow(row.feature_counts) ? row.feature_counts : {};
  const features = Object.entries(counts)
    .map(([feature, uses]) => ({ feature, label: usageFeatureLabel(feature), uses: count(uses) }))
    .filter((item) => item.uses > 0)
    .sort(byUses);
  return {
    practiceId: text(row.practice_id),
    practiceName: text(row.practice_name).trim() || 'A practice',
    lastActiveDay: day(row.last_active_day),
    activeDays: count(row.active_days),
    totalUses: count(row.total_uses),
    features,
  };
}

export function mapUsageTotals(value: unknown): UsageTotals {
  const data = isRow(value) ? value : {};
  const list = (raw: unknown): Row[] => (Array.isArray(raw) ? raw.filter(isRow) : []);
  const byFeature = Object.entries(isRow(data.by_feature) ? data.by_feature : {})
    .map(([feature, item]) => ({
      feature,
      label: usageFeatureLabel(feature),
      uses: count(isRow(item) ? item.uses : 0),
      practices: count(isRow(item) ? item.practices : 0),
    }))
    .filter((item) => item.uses > 0)
    .sort(byUses);
  return {
    from: day(data.from),
    to: day(data.to),
    activePractices: count(data.active_practices),
    byDay: list(data.by_day).map((item) => ({ day: day(item.day), practices: count(item.practices) })).filter((item) => item.day),
    byWeek: list(data.by_week).map((item) => ({ week: day(item.week), practices: count(item.practices) })).filter((item) => item.week),
    byFeature,
  };
}

/** The first day of a range that ends today (UTC, the server's day): 7 days is today and the six before. */
export function usageRangeStart(days: UsageRangeDays, now = new Date()): string {
  return new Date(now.getTime() - (days - 1) * 86_400_000).toISOString().slice(0, 10);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Nov 28" (with the year when it is not this one) from "2026-11-28"; '' for anything else. */
export function usageDayLabel(stamp: string, now = new Date()): string {
  if (!DAY_RE.test(stamp)) return '';
  const [year, month, date] = stamp.split('-').map(Number);
  if (month < 1 || month > 12) return '';
  const label = `${MONTHS[month - 1]} ${date}`;
  return year === now.getUTCFullYear() ? label : `${label}, ${year}`;
}

/** "Today", "Yesterday", "5 days ago", then the date. Days are the server's (UTC). */
export function lastActiveLabel(stamp: string, now = new Date()): string {
  if (!DAY_RE.test(stamp)) return 'Never';
  const today = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  const then = Date.parse(`${stamp}T00:00:00Z`);
  if (!Number.isFinite(then)) return 'Never';
  const days = Math.round((today - then) / 86_400_000);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days < 14) return `${days} days ago`;
  return usageDayLabel(stamp, now);
}

/** "1 use", "12 uses", "1,204 uses". */
export function usesLabel(uses: number): string {
  return `${uses.toLocaleString('en-US')} ${uses === 1 ? 'use' : 'uses'}`;
}

/** The server does not have the usage migration yet. */
export function isMissingUsage(error: { code?: unknown } | null | undefined): boolean {
  const code = error?.code;
  return code === 'PGRST202' || code === '42883' || code === '42P01';
}

type RpcResult = { data: unknown; error: { code?: string; message?: string } | null };
export type UsageRpc = (name: string, args: Record<string, unknown>) => PromiseLike<RpcResult>;

export class UsageReportError extends Error {
  code: string;

  constructor(message: string, code: string) {
    super(message);
    this.name = 'UsageReportError';
    this.code = code;
  }
}

function failure(error: { code?: string; message?: string }): UsageReportError {
  if (error.code === '42501') return new UsageReportError('Only ReferralFit staff can see usage.', '42501');
  return new UsageReportError(error.message || 'Usage could not be loaded.', error.code || '');
}

/** Each practice with a count on file, most recently active first; null on a server without the feature. */
export async function fetchUsageByPractice(rpc: UsageRpc, days: UsageRangeDays, now = new Date()): Promise<PracticeUsage[] | null> {
  const { data, error } = await rpc('usage_by_practice', { p_from: usageRangeStart(days, now), p_to: null });
  if (isMissingUsage(error)) return null;
  if (error) throw failure(error);
  return (Array.isArray(data) ? data : []).filter(isRow).map(mapPracticeUsage);
}

/** Every practice together; null on a server without the feature. */
export async function fetchUsageTotals(rpc: UsageRpc, days: UsageRangeDays, now = new Date()): Promise<UsageTotals | null> {
  const { data, error } = await rpc('usage_totals', { p_from: usageRangeStart(days, now), p_to: null });
  if (isMissingUsage(error)) return null;
  if (error) throw failure(error);
  return mapUsageTotals(data);
}
