import type { Referral } from '../data';
import type { CaseRecord, CaseStatus } from './cases';
import { StoreError } from './errors';
import { currentAuthSessionIdentity } from './auth-session';
import { type OutcomeSummary, summarizeOutcomes } from './outcomes';
import { type VobTiming, type VobTurnaroundMetric, summarizeVobTurnaround } from './insurance';
import { fetchAllPages } from './paging';
import { supabase } from './supabase';

export const LEAD_SOURCES = [
  'Unspecified',
  'Professional referral',
  'Former client or family',
  'Website',
  'Inbound call',
  'Social media',
  'Community event',
  'Other',
] as const;

export type LeadSource = (typeof LEAD_SOURCES)[number] | string;
export type BusinessPeriod = 30 | 90 | 365 | 'all';
export type IntegrationProvider = 'square' | 'pandadoc';
export type IntegrationRecordType = 'customer' | 'invoice' | 'payment' | 'refund' | 'document';

export type CaseStageHistory = {
  id: string;
  caseId: string;
  status: CaseStatus;
  enteredAt: string;
  exitedAt?: string;
};

export type CaseIntegration = {
  id: string;
  caseId: string;
  provider: IntegrationProvider;
  recordType: IntegrationRecordType;
  externalId: string;
  status: string;
  amountCents: number | null;
  paidAmountCents: number | null;
  currency: string;
  dueOn?: string;
  completedAt?: string;
  externalUrl: string;
  metadata: Record<string, unknown>;
  lastSyncedAt?: string;
  updatedAt: string;
};

export type BusinessData = {
  stages: CaseStageHistory[];
  integrations: CaseIntegration[];
  // Insurance workflow: when each VOB request was made and answered. Only
  // the two timestamps leave the case file; no program, plan or person.
  vobs?: VobTiming[];
};

export type LeadSourceMetric = {
  source: string;
  cases: number;
  placed: number;
  quoted: number;
  collected: number;
  // Speed to lead, per source: leads captured (quick-add or intake link),
  // how many were answered within the first-call target.
  leads: number;
  leadsWithinTarget: number;
};

export const DEFAULT_LEAD_RESPONSE_TARGET_MINUTES = 15;

// Speed to lead for a period. A lead is a case with leadCapturedAt (the
// New lead quick-add or the intake link); its clock runs from capture to
// firstTouchAt, the server-stamped first logged call/text/email/meeting.
// withinTargetRate counts every lead in the period, answered or not, so an
// unanswered lead pulls the rate down rather than disappearing from it.
// Mirrors lead_capture_metrics() in the migration; keep the two in step.
export type SpeedToLeadMetric = {
  leads: number;
  answered: number;
  medianMinutes: number | null;
  withinTarget: number;
  withinTargetRate: number | null;
  targetMinutes: number;
};

type LeadTiming = Pick<CaseRecord, 'leadCapturedAt' | 'firstTouchAt' | 'leadSource'>;

function leadResponseMinutes(record: LeadTiming): number | null {
  if (!record.leadCapturedAt || !record.firstTouchAt) return null;
  const minutes = (new Date(record.firstTouchAt).getTime() - new Date(record.leadCapturedAt).getTime()) / 60000;
  return Number.isFinite(minutes) && minutes >= 0 ? minutes : null;
}

export function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

export function computeSpeedToLead(
  cases: LeadTiming[],
  period: BusinessPeriod,
  targetMinutes = DEFAULT_LEAD_RESPONSE_TARGET_MINUTES,
  now = new Date(),
): SpeedToLeadMetric {
  const start = periodStart(period, now);
  const leads = cases.filter((record) => record.leadCapturedAt && new Date(record.leadCapturedAt).getTime() >= start);
  const responses = leads.map(leadResponseMinutes).filter((value): value is number => value != null);
  const withinTarget = responses.filter((minutes) => minutes <= targetMinutes).length;
  const medianValue = median(responses);
  return {
    leads: leads.length,
    answered: responses.length,
    medianMinutes: medianValue == null ? null : Math.round(medianValue * 10) / 10,
    withinTarget,
    withinTargetRate: leads.length ? withinTarget / leads.length : null,
    targetMinutes,
  };
}

export type FunnelMetric = {
  key: 'inquiry' | 'consult' | 'engaged' | 'placed';
  label: string;
  value: number;
  rate: number;
};

export type BusinessDashboardMetrics = {
  casesCreated: number;
  activeCases: number;
  quotedRevenue: number;
  collectedRevenue: number;
  outstandingRevenue: number;
  // Synced invoices partially refunded: the refund amount is not on the
  // invoice, so collected counts what was paid before the refund.
  refundsNotTracked: number;
  placedCases: number;
  lostCases: number;
  placementRate: number;
  outboundReferrals: number;
  outboundPlaced: number;
  referralPlacementRate: number;
  averageDaysToEngaged: number | null;
  funnel: FunnelMetric[];
  sources: LeadSourceMetric[];
  speedToLead: SpeedToLeadMetric;
  pendingContracts: number;
  pendingContractRevenue: number;
  openInvoices: number;
  overdueInvoices: number;
  // Outcomes loop: outbound referrals in the period (by referral date),
  // summarised the way partner_scorecard does it (src/lib/outcomes.ts).
  outcomes: OutcomeSummary;
  // Insurance workflow: VOB requests made in the period and the median days
  // until the program answered (src/lib/insurance.ts). Mirrors
  // vob_turnaround_stats() in the migration; keep the two in step.
  vob: VobTurnaroundMetric;
};

export function parseOptionalPositiveUsdCents(input: string): number | null | undefined {
  const value = input.trim();
  if (!value) return null;
  // Accept plain US currency or correctly grouped thousands. Reject ambiguous
  // decimal commas instead of silently turning "1500,50" into "150050".
  if (!/^\$?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{1,2})?$/.test(value)) return undefined;
  const dollars = Number(value.replace(/[$,]/g, ''));
  if (!Number.isFinite(dollars) || dollars <= 0) return undefined;
  return Math.round(dollars * 100);
}

// Whole-dollar money fields (quotes, payments, costs, budgets): "$1,500",
// "1500", or "1,500.00" → 1500; blank → null; "0" → 0. Anything else
// (decimal commas, cents, words) → undefined so the caller can say so,
// instead of "1500.00" silently becoming 150000 or "4,500" becoming 0.
export function parseWholeDollars(input: string): number | null | undefined {
  const value = input.trim();
  if (!value) return null;
  if (/^\$?0+(?:\.0{1,2})?$/.test(value)) return 0;
  const cents = parseOptionalPositiveUsdCents(value);
  if (typeof cents !== 'number' || cents % 100 !== 0) return undefined;
  return cents / 100;
}

export const WHOLE_DOLLARS_HINT = 'Enter whole dollars, like 1500 or $1,500.';

type StageRow = {
  id: string;
  case_id: string;
  status: CaseStatus;
  entered_at: string;
  exited_at: string | null;
};

type VobTimingRow = { id: string; case_id?: string | null; requested_at: string; answered_at: string | null };

type IntegrationRow = {
  id: string;
  case_id: string;
  provider: IntegrationProvider;
  record_type: IntegrationRecordType;
  external_id: string;
  status: string;
  amount_cents: number | string | null;
  paid_amount_cents: number | string | null;
  currency: string;
  due_on: string | null;
  completed_at: string | null;
  external_url: string;
  metadata: Record<string, unknown> | null;
  last_synced_at: string | null;
  updated_at: string;
};

function mapStage(row: StageRow): CaseStageHistory {
  return {
    id: row.id,
    caseId: row.case_id,
    status: row.status,
    enteredAt: row.entered_at,
    exitedAt: row.exited_at || undefined,
  };
}

function mapIntegration(row: IntegrationRow): CaseIntegration {
  return {
    id: row.id,
    caseId: row.case_id,
    provider: row.provider,
    recordType: row.record_type,
    externalId: row.external_id,
    status: row.status || 'linked',
    amountCents: row.amount_cents == null ? null : Number(row.amount_cents),
    paidAmountCents: row.paid_amount_cents == null ? null : Number(row.paid_amount_cents),
    currency: row.currency || 'USD',
    dueOn: row.due_on || undefined,
    completedAt: row.completed_at || undefined,
    externalUrl: row.external_url || '',
    metadata: row.metadata || {},
    lastSyncedAt: row.last_synced_at || undefined,
    updatedAt: row.updated_at,
  };
}

type BusinessAccount = { userId: string; orgId: string };

// Business data (stage history, external record links) is workspace-wide:
// reads and deletes scope by org_id; owner_id is only stamped on new rows.
async function currentAccount(): Promise<BusinessAccount> {
  const identity = await currentAuthSessionIdentity();
  if (!identity) throw new StoreError('Sign in before loading business data.', false);
  const { data: orgId, error } = await supabase.rpc('current_org_id');
  if (error) throw new StoreError(error.message || 'The active workspace could not be verified.', false);
  if (typeof orgId !== 'string' || !orgId) throw new StoreError('No active workspace is available.', false);
  return { userId: identity.userId, orgId: orgId.toLowerCase() };
}

// Stage history is one row per status change per case and feeds the funnel
// and revenue dashboards, so it loads in full — paged, never truncated.
// Integrations page on the immutable created_at (webhooks bump updated_at
// mid-fetch) and are re-sorted to the updated_at order the panel shows.
export async function fetchBusinessData(): Promise<BusinessData> {
  const { orgId } = await currentAccount();
  let stageRows: StageRow[];
  let integrationRows: IntegrationRow[];
  let vobRows: VobTimingRow[];
  try {
    [stageRows, integrationRows, vobRows] = await Promise.all([
      fetchAllPages<StageRow>((from, to) => supabase.from('case_stage_history').select('*').eq('org_id', orgId).order('entered_at', { ascending: true }).order('id').range(from, to)),
      fetchAllPages<IntegrationRow>((from, to) => supabase.from('case_integrations').select('*').eq('org_id', orgId).order('created_at', { ascending: false }).order('id').range(from, to)),
      fetchAllPages<VobTimingRow>((from, to) => supabase.from('vob_requests').select('id, case_id, requested_at, answered_at').eq('org_id', orgId).order('requested_at', { ascending: false }).order('id').range(from, to)),
    ]);
  } catch (error) {
    if (error instanceof StoreError) throw error;
    throw new StoreError((error as { message?: string })?.message || 'Business data could not be loaded.', false);
  }
  return {
    stages: stageRows.map(mapStage),
    integrations: integrationRows.sort((a, b) => b.updated_at.localeCompare(a.updated_at)).map(mapIntegration),
    vobs: vobRows.map((row) => ({ requestedAt: row.requested_at, answeredAt: row.answered_at || undefined, caseId: row.case_id || undefined })),
  };
}

export type IntegrationInput = Omit<CaseIntegration, 'id' | 'updatedAt' | 'metadata' | 'paidAmountCents'> & {
  id?: string;
  metadata?: Record<string, unknown>;
  paidAmountCents?: number | null;
};

export async function saveCaseIntegration(input: IntegrationInput): Promise<CaseIntegration> {
  const { userId, orgId } = await currentAccount();
  const patch = {
    case_id: input.caseId,
    provider: input.provider,
    record_type: input.recordType,
    external_id: input.externalId.trim(),
    status: input.status.trim() || 'linked',
    amount_cents: input.amountCents,
    currency: input.currency.trim().toUpperCase() || 'USD',
    due_on: input.dueOn || null,
    external_url: input.externalUrl.trim(),
    ...(input.paidAmountCents !== undefined ? { paid_amount_cents: input.paidAmountCents } : {}),
    ...(input.completedAt !== undefined ? { completed_at: input.completedAt || null } : {}),
    ...(input.metadata !== undefined ? { metadata: input.metadata } : {}),
  };
  // Editing an existing link updates it in place for any teammate. Only a new
  // link goes through the (owner, provider, record_type, external_id) upsert
  // the webhook edge functions share; attribution cannot change on update.
  const { data, error } = input.id
    ? await supabase
      .from('case_integrations')
      .update(patch)
      .eq('id', input.id)
      .eq('org_id', orgId)
      .select('*')
      .single()
    : await supabase
      .from('case_integrations')
      .upsert({ ...patch, owner_id: userId }, { onConflict: 'owner_id,provider,record_type,external_id' })
      .select('*')
      .single();
  if (error || !data) throw new StoreError(error?.message || 'The external record could not be linked.', false);
  return mapIntegration(data as IntegrationRow);
}

export async function deleteCaseIntegration(id: string): Promise<void> {
  const { orgId } = await currentAccount();
  const { error } = await supabase.from('case_integrations').delete().eq('id', id).eq('org_id', orgId);
  if (error) throw new StoreError(error.message, false);
}

function periodStart(period: BusinessPeriod, now: Date): number {
  if (period === 'all') return Number.NEGATIVE_INFINITY;
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - (period - 1));
  return start.getTime();
}

const terminalDocumentStatuses = new Set([
  'document.completed', 'document.paid', 'document.declined', 'document.voided',
  'completed', 'paid', 'declined', 'voided',
]);
// ─── Square invoice statuses ────────────────────────────────────────────────
// What the square-webhook stores (Square's invoice status, lowercased) and
// what the case panel offers when an invoice is linked by hand.
export const SQUARE_INVOICE_STATUSES: { value: string; label: string }[] = [
  { value: 'unpaid', label: 'Unpaid' },
  { value: 'partially_paid', label: 'Partially paid' },
  { value: 'paid', label: 'Paid' },
  { value: 'partially_refunded', label: 'Partially refunded' },
  { value: 'refunded', label: 'Refunded' },
  { value: 'canceled', label: 'Canceled' },
  { value: 'draft', label: 'Draft' },
];

// "PAID", "Partially paid", "cancelled" → the webhook's spelling. A legacy
// hand-typed "completed" meant paid.
export function normalizeInvoiceStatus(status: string): string {
  const value = (status || '').trim().toLowerCase().replace(/[\s-]+/g, '_');
  if (value === 'completed') return 'paid';
  if (value === 'cancelled') return 'canceled';
  return value;
}

// Finished: nothing more is expected on it. A partial refund comes after
// payment, so it is finished too (never open or overdue).
const finishedInvoiceStatuses = new Set(['paid', 'canceled', 'refunded', 'partially_refunded']);

// Open: issued and still waiting on money. A draft has not been sent yet.
export function invoiceIsOpen(status: string): boolean {
  const value = normalizeInvoiceStatus(status);
  return value !== 'draft' && !finishedInvoiceStatuses.has(value);
}

// A partial refund's amount is not on the invoice record, so it is not
// tracked: collected shows what was paid before the refund.
export function invoiceRefundUntracked(status: string): boolean {
  return normalizeInvoiceStatus(status) === 'partially_refunded';
}

type CaseRevenue = { quoted: number; collected: number; outstanding: number; refundsUntracked: number };

// case_integrations is unique on (owner_id, provider, record_type,
// external_id), so two teammates can each link the same Square invoice or
// PandaDoc document to one case. Counted twice, that doubles quoted,
// collected and outstanding revenue and the open-invoice, overdue and
// pending-contract figures. The dashboard counts one row per (case,
// provider, record type, external id); the rows themselves stay as they are
// so each teammate can still see and remove their own link.
export function integrationRecordKey(item: Pick<CaseIntegration, 'caseId' | 'provider' | 'recordType' | 'externalId'>): string {
  return JSON.stringify([item.caseId, item.provider, item.recordType, item.externalId.trim()]);
}

function timestamp(value: string | undefined): number {
  const time = value ? Date.parse(value) : Number.NaN;
  return Number.isFinite(time) ? time : Number.NEGATIVE_INFINITY;
}

// Which copy speaks for the record: the one the provider synced most
// recently (webhooks update only the connecting owner's row, so a teammate's
// copy goes stale), then one that carries an amount, then the most recently
// edited, then the lower id so the choice is stable.
function preferredIntegration(a: CaseIntegration, b: CaseIntegration): CaseIntegration {
  const synced = timestamp(a.lastSyncedAt) - timestamp(b.lastSyncedAt);
  if (synced) return synced > 0 ? a : b;
  const amount = Number(a.amountCents != null) - Number(b.amountCents != null);
  if (amount) return amount > 0 ? a : b;
  const updated = timestamp(a.updatedAt) - timestamp(b.updatedAt);
  if (updated) return updated > 0 ? a : b;
  return a.id <= b.id ? a : b;
}

export function uniqueIntegrations(integrations: CaseIntegration[]): CaseIntegration[] {
  const kept = new Map<string, CaseIntegration>();
  for (const item of integrations) {
    const key = integrationRecordKey(item);
    const current = kept.get(key);
    kept.set(key, current ? preferredIntegration(current, item) : item);
  }
  return [...kept.values()];
}

// A case's money: its own quote and recorded payments, unless Square has
// synced an invoice for it (the webhook stamps last_synced_at). An invoice
// linked by hand never overrides what the case records: its status and
// amounts are typed, not reported by Square. A lost case owes nothing
// (outstanding 0); what it was quoted stays in Quoted.
export function revenueForCase(record: CaseRecord, integrations: CaseIntegration[]): CaseRevenue {
  const lost = record.status === 'lost';
  const squareInvoices = integrations.filter((item) => item.caseId === record.id
    && item.provider === 'square' && item.recordType === 'invoice' && item.amountCents != null
    && Boolean(item.lastSyncedAt));
  if (!squareInvoices.length) {
    const quoted = record.quotedAmount || 0;
    return {
      quoted,
      collected: record.paidAmount,
      outstanding: lost ? 0 : Math.max(quoted - record.paidAmount, 0),
      refundsUntracked: 0,
    };
  }

  return squareInvoices.reduce<CaseRevenue>((totals, invoice) => {
    const status = normalizeInvoiceStatus(invoice.status);
    // A canceled invoice was withdrawn before it was paid: it is not a quote
    // any more. Counted, a corrected reissue doubled the case's quoted revenue.
    // A draft has not been sent: not quoted, not owed.
    if (status === 'canceled' || status === 'draft') return totals;
    const quoted = (invoice.amountCents || 0) / 100;
    const reversed = status === 'refunded';
    const paidInFull = status === 'paid' || status === 'partially_refunded';
    const collected = reversed ? 0 : (invoice.paidAmountCents == null
      ? (paidInFull ? quoted : 0)
      : Math.min(invoice.paidAmountCents / 100, quoted));
    totals.quoted += quoted;
    totals.collected += collected;
    totals.outstanding += lost || finishedInvoiceStatuses.has(status) ? 0 : Math.max(quoted - collected, 0);
    if (invoiceRefundUntracked(status)) totals.refundsUntracked += 1;
    return totals;
  }, { quoted: 0, collected: 0, outstanding: 0, refundsUntracked: 0 });
}

// `stages` is this case's own history (groupByCase): looking each case's
// rows up once, instead of filtering the whole workspace history per case per
// question, is what keeps "All time" quick for a large practice.
function hasReached(
  record: CaseRecord,
  stages: CaseStageHistory[],
  target: 'consult' | 'engaged' | 'placed',
): boolean {
  const reached = new Set(stages.map((item) => item.status));
  reached.add(record.status);
  if (target === 'consult') {
    return [...reached].some((status) => ['consult', 'deciding', 'engaged', 'intervention', 'placed', 'aftercare'].includes(status));
  }
  if (target === 'engaged') {
    return [...reached].some((status) => ['engaged', 'intervention', 'placed', 'aftercare'].includes(status));
  }
  return reached.has('placed') || reached.has('aftercare');
}

function groupByCase<T extends { caseId: string }>(rows: T[]): Map<string, T[]> {
  const byCase = new Map<string, T[]>();
  for (const row of rows) {
    const list = byCase.get(row.caseId);
    if (list) list.push(row);
    else byCase.set(row.caseId, [row]);
  }
  return byCase;
}

function localDateStamp(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Sample rows (docs/SAMPLE_WORKSPACE.md) count in none of it: sample cases
// and referrals are dropped here, and with them their stage history, linked
// records and benefits checks.
export function computeBusinessDashboard(
  allCases: CaseRecord[],
  allReferrals: Referral[],
  data: BusinessData,
  period: BusinessPeriod,
  now = new Date(),
  leadResponseTargetMinutes = DEFAULT_LEAD_RESPONSE_TARGET_MINUTES,
): BusinessDashboardMetrics {
  const sampleCaseIds = new Set(allCases.filter((record) => record.isSample === true).map((record) => record.id));
  const cases = allCases.filter((record) => record.isSample !== true);
  const referrals = allReferrals.filter((referral) => referral.isSample !== true && !(referral.caseId && sampleCaseIds.has(referral.caseId)));
  const start = periodStart(period, now);
  const scopedCases = cases.filter((record) => new Date(record.createdAt).getTime() >= start);
  const scopedIds = new Set(scopedCases.map((record) => record.id));
  const stagesByCase = groupByCase(data.stages.filter((item) => scopedIds.has(item.caseId)));
  const stagesOf = (record: CaseRecord) => stagesByCase.get(record.id) ?? [];
  const consulted = scopedCases.filter((record) => hasReached(record, stagesOf(record), 'consult')).length;
  const engaged = scopedCases.filter((record) => hasReached(record, stagesOf(record), 'engaged')).length;
  const placed = scopedCases.filter((record) => hasReached(record, stagesOf(record), 'placed')).length;
  const base = scopedCases.length || 1;
  // One row per linked record per case, whoever linked it (uniqueIntegrations).
  const scopedIntegrations = uniqueIntegrations(data.integrations.filter((item) => scopedIds.has(item.caseId)));
  const integrationsByCase = groupByCase(scopedIntegrations);
  const revenueByCase = new Map(scopedCases.map((record) => [record.id, revenueForCase(record, integrationsByCase.get(record.id) ?? [])]));

  const sourceMap = new Map<string, LeadSourceMetric>();
  for (const record of scopedCases) {
    const source = record.leadSource?.trim() || 'Unspecified';
    const metric = sourceMap.get(source) || { source, cases: 0, placed: 0, quoted: 0, collected: 0, leads: 0, leadsWithinTarget: 0 };
    const revenue = revenueByCase.get(record.id) || { quoted: 0, collected: 0, outstanding: 0, refundsUntracked: 0 };
    metric.cases += 1;
    metric.quoted += revenue.quoted;
    metric.collected += revenue.collected;
    if (hasReached(record, stagesOf(record), 'placed')) metric.placed += 1;
    if (record.leadCapturedAt) {
      metric.leads += 1;
      const minutes = leadResponseMinutes(record);
      if (minutes != null && minutes <= leadResponseTargetMinutes) metric.leadsWithinTarget += 1;
    }
    sourceMap.set(source, metric);
  }

  const engagedDurations = scopedCases.flatMap((record) => {
    const firstEngaged = stagesOf(record)
      .filter((item) => ['engaged', 'intervention', 'placed', 'aftercare'].includes(item.status))
      .sort((a, b) => a.enteredAt.localeCompare(b.enteredAt))[0];
    if (!firstEngaged) return [];
    const duration = new Date(firstEngaged.enteredAt).getTime() - new Date(record.createdAt).getTime();
    return Number.isFinite(duration) && duration >= 0 ? [duration / 86400000] : [];
  });

  const startStamp = period === 'all' ? '' : localDateStamp(new Date(start));
  const scopedReferrals = referrals.filter((referral) => !startStamp || referral.date >= startStamp);
  const outboundReferrals = scopedReferrals.filter((referral) => referral.direction === 'Outbound');
  const outboundPlaced = outboundReferrals.filter((referral) => referral.outcome === 'Placed').length;
  const today = localDateStamp(now);
  const squareInvoices = scopedIntegrations.filter((item) => item.provider === 'square' && item.recordType === 'invoice');
  const openInvoices = squareInvoices.filter((item) => invoiceIsOpen(item.status));
  const pendingContractsByCase = new Map<string, CaseIntegration>();
  scopedIntegrations
    .filter((item) => item.provider === 'pandadoc'
      && item.recordType === 'document' && !terminalDocumentStatuses.has(item.status.toLowerCase()))
    .forEach((item) => {
      const current = pendingContractsByCase.get(item.caseId);
      if (!current || item.updatedAt.localeCompare(current.updatedAt) > 0) pendingContractsByCase.set(item.caseId, item);
    });
  // A reissued proposal replaces an older still-open PandaDoc document for the
  // same case, so pending revenue reflects one current proposal per case.
  const pendingContractRecords = [...pendingContractsByCase.values()];

  return {
    casesCreated: scopedCases.length,
    activeCases: scopedCases.filter((record) => !['closed', 'lost'].includes(record.status)).length,
    quotedRevenue: [...revenueByCase.values()].reduce((sum, revenue) => sum + revenue.quoted, 0),
    collectedRevenue: [...revenueByCase.values()].reduce((sum, revenue) => sum + revenue.collected, 0),
    outstandingRevenue: [...revenueByCase.values()].reduce((sum, revenue) => sum + revenue.outstanding, 0),
    refundsNotTracked: [...revenueByCase.values()].reduce((sum, revenue) => sum + revenue.refundsUntracked, 0),
    placedCases: placed,
    lostCases: scopedCases.filter((record) => record.status === 'lost').length,
    placementRate: scopedCases.length ? placed / scopedCases.length : 0,
    outboundReferrals: outboundReferrals.length,
    outboundPlaced,
    referralPlacementRate: outboundReferrals.length ? outboundPlaced / outboundReferrals.length : 0,
    averageDaysToEngaged: engagedDurations.length
      ? engagedDurations.reduce((sum, value) => sum + value, 0) / engagedDurations.length
      : null,
    funnel: [
      { key: 'inquiry', label: 'Inquiries', value: scopedCases.length, rate: scopedCases.length ? 1 : 0 },
      { key: 'consult', label: 'Consulted', value: consulted, rate: consulted / base },
      { key: 'engaged', label: 'Engaged', value: engaged, rate: engaged / base },
      { key: 'placed', label: 'Placed', value: placed, rate: placed / base },
    ],
    sources: [...sourceMap.values()].sort((a, b) => b.cases - a.cases || b.collected - a.collected),
    speedToLead: computeSpeedToLead(scopedCases, period, leadResponseTargetMinutes, now),
    pendingContracts: pendingContractRecords.length,
    pendingContractRevenue: pendingContractRecords.reduce(
      (sum, contract) => sum + (contract.amountCents == null ? 0 : contract.amountCents / 100),
      0,
    ),
    openInvoices: openInvoices.length,
    overdueInvoices: openInvoices.filter((item) => Boolean(item.dueOn && item.dueOn < today)).length,
    outcomes: summarizeOutcomes(outboundReferrals),
    vob: summarizeVobTurnaround((data.vobs || []).filter((item) => !(item.caseId && sampleCaseIds.has(item.caseId))), start),
  };
}
