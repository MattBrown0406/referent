// The three things typed straight into a case file: the summary, the quote
// and the amount paid. Each is kept as typed until its field is left; then
// every one that changed is saved, in this order, one timeline entry per
// changed amount. Plain logic only (the saves are in src/app/model/cases.ts).

/** What is still being typed, as text. A field not touched is absent. */
export type PendingCaseFields = { summary?: string; quoted?: string; paid?: string };

/** What these helpers read of a case. */
export type CaseFieldValues = { summary: string; quotedAmount: number | null; paidAmount: number; paymentStatus: string };

/** One change to save. */
export type CaseFieldEdit =
  | { field: 'summary'; summary: string }
  | { field: 'quoted'; quotedAmount: number | null }
  | { field: 'paid'; paidAmount: number };

export const CASE_FIELD_ORDER = ['summary', 'quoted', 'paid'] as const;

/**
 * Every pending field that differs from the case, in save order (summary,
 * quoted, paid): all of them, never only the first. `problems` are the
 * amounts that could not be read (they are not saved; the caller says so).
 * `parse`: whole dollars; blank is null, unreadable is undefined
 * (parseWholeDollars in business.ts).
 */
export function pendingCaseEdits(
  record: CaseFieldValues,
  pending: PendingCaseFields,
  parse: (text: string) => number | null | undefined,
): { edits: CaseFieldEdit[]; problems: ('quoted' | 'paid')[] } {
  const edits: CaseFieldEdit[] = [];
  const problems: ('quoted' | 'paid')[] = [];
  if (pending.summary !== undefined && pending.summary.trim() !== record.summary) {
    edits.push({ field: 'summary', summary: pending.summary.trim() });
  }
  if (pending.quoted !== undefined) {
    const amount = parse(pending.quoted);
    if (amount === undefined) problems.push('quoted');
    else if (amount !== record.quotedAmount) edits.push({ field: 'quoted', quotedAmount: amount });
  }
  if (pending.paid !== undefined) {
    const parsed = parse(pending.paid);
    if (parsed === undefined) problems.push('paid');
    else if ((parsed ?? 0) !== record.paidAmount) edits.push({ field: 'paid', paidAmount: parsed ?? 0 });
  }
  return { edits, problems };
}

/**
 * The payment status a quote or a paid amount leaves the case in: nothing
 * paid is "none" or "quoted"; paid in full is "paid"; anything else "partial".
 */
export function paymentStatusAfter(
  record: Pick<CaseFieldValues, 'quotedAmount' | 'paidAmount'>,
  patch: { quotedAmount?: number | null; paidAmount?: number },
): 'none' | 'quoted' | 'paid' | 'partial' {
  const paid = patch.paidAmount ?? record.paidAmount;
  const quoted = patch.quotedAmount !== undefined ? patch.quotedAmount : record.quotedAmount;
  if (paid === 0) return quoted == null ? 'none' : 'quoted';
  return quoted != null && paid >= quoted ? 'paid' : 'partial';
}
