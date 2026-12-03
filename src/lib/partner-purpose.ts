import type { FollowUp } from './store';

export type PurposeKind = 'partner_topic' | 'partner_promise';
export type PartnerPurposeDraft = { kind: PurposeKind; reason: string; date: string };

export function afterDays(days: number, now = new Date()): string {
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days, 12);
  return [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-');
}

export function emptyPartnerPurpose(cadenceDays?: number, now = new Date()): PartnerPurposeDraft {
  return { kind: 'partner_topic', reason: '', date: afterDays(cadenceDays && cadenceDays > 0 ? cadenceDays : 2, now) };
}

export function purposeError(draft: PartnerPurposeDraft, now = new Date()): string | null {
  if (!draft.reason.trim()) return null;
  if (Array.from(draft.reason.trim()).length > 180 || /[\u0000-\u001f\u007f]/.test(draft.reason)) return 'Use one sentence of 180 characters or less.';
  const [y, m, d] = draft.date.split('-').map(Number);
  const parsed = new Date(y, m - 1, d, 12);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(draft.date) || afterDays(0, parsed) !== draft.date || draft.date < afterDays(0, now)) return 'Choose today or a future date in YYYY-MM-DD format.';
  return null;
}

export function makePartnerPurpose(draft: PartnerPurposeDraft, partnerId: string, id: string, owner: string, now = new Date()): FollowUp | null {
  if (!draft.reason.trim()) return null;
  const error = purposeError(draft, now);
  if (error) throw new Error(error);
  return { id, partnerId, kind: draft.kind, title: draft.reason.trim(), dueOn: draft.date, assignedTo: owner, status: 'open', note: '' };
}

export function isPartnerPurpose(row: FollowUp): boolean {
  return !!row.partnerId && !row.caseId && !row.referralId && (row.kind === 'partner_topic' || row.kind === 'partner_promise');
}

export function partnerAgenda(rows: FollowUp[], partnerId: string, preferredId?: string, today = afterDays(0)): FollowUp[] {
  const rank = (r: FollowUp) => r.id === preferredId ? -1 : purposeDate(r) > today ? 2 : r.kind === 'partner_promise' ? 0 : 1;
  return rows.filter(r => r.partnerId === partnerId && r.status === 'open' && isPartnerPurpose(r))
    .sort((a, b) => rank(a) - rank(b) || purposeDate(a).localeCompare(purposeDate(b)) || Number(b.kind === 'partner_promise') - Number(a.kind === 'partner_promise') || a.id.localeCompare(b.id));
}

export function purposeLabel(row: FollowUp) { return row.kind === 'partner_promise' ? 'Promise to partner' : 'Ask about'; }
export function purposeDate(row: FollowUp) { return row.snoozedUntil || row.dueOn; }
