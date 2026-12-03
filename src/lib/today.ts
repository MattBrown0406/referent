import type { Partner } from '../data';
import type { CaseContact, CaseRecord } from './cases';
import type { FollowUp, FollowUpKind } from './store';

// ─── Today Command Center — pure engine ─────────────────────────────────────
// Everything here is dependency-free (no React/Supabase/AsyncStorage) so the
// section bucketing, date math, cadence computation, and partner-snooze
// pruning are unit-testable in plain node (scripts/today-test.mjs).

export type TodayContext = {
  caseTitle?: string;
  partnerName?: string;
  partnerPhone?: string;
  // Referral admit-check: an outbound referral with no admit decision yet
  // (sent by packet or by Assign & refer) — Done routes to the outcome
  // capture sheet.
  referralAwaitingAnswer?: boolean;
};

export type TodayCard = {
  // follow-up id, `cadence-{partnerId}` for virtual cadence cards, or
  // `next-step-{caseId}` for a case with no open step
  id: string;
  kind: FollowUpKind | 'cadence' | 'no_next_step';
  title: string;
  subtitle: string;
  daysOverdue: number; // 0 when due today / cadence crossed today
  dueTime?: string; // HH:MM 24h
  followUp?: FollowUp; // set for backed cards
  partnerId?: string;
  caseId?: string;
  referralId?: string;
  waitingOn?: string;
  context: TodayContext;
  virtual?: { partnerId: string; overdueBy: number }; // cadence cards only
  lead?: LeadCardInfo; // NEW LEADS cards only
};

// A lead waiting for its first touch. The card is backed by the first-call
// follow-up (so Done works like any other card) and carries what the clock
// and the one-tap call/text need.
export type LeadCardInfo = {
  arrivedAt: string; // ISO timestamptz (cases.lead_captured_at)
  targetMinutes: number;
  leadSource: string;
  immediateDanger: boolean;
  contactName: string;
};

export type TodaySections = {
  newLeads: TodayCard[];
  overdue: TodayCard[];
  // Open leads and cases with no open step at all (casesNeedingNextStep).
  needsNextStep: TodayCard[];
  today: TodayCard[];
  partnersDue: TodayCard[];
};

// ─── Date helpers ───────────────────────────────────────────────────────────

export function startOfDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function dateStamp(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

// Parse a YYYY-MM-DD stamp as a LOCAL date (no UTC shift).
export function parseStamp(stamp: string): Date {
  const [year, month, day] = stamp.split('-').map(Number);
  return new Date(year, (month || 1) - 1, day || 1);
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function daysOverdue(dueOn: string, today: Date): number {
  const diff = startOfDay(today).getTime() - startOfDay(parseStamp(dueOn)).getTime();
  return Math.max(0, Math.round(diff / 86400000));
}

// ─── Next-step date math ────────────────────────────────────────────────────

export type WhenChoice = 'today' | 'tomorrow' | 'in3days' | 'nextweek' | 'custom';

export function nextStepDate(choice: WhenChoice, today: Date, customStamp?: string): string {
  switch (choice) {
    case 'today': return dateStamp(today);
    case 'tomorrow': return dateStamp(addDays(today, 1));
    case 'in3days': return dateStamp(addDays(today, 3));
    // Next-week snooze/scheduling convention in this app: +7 days.
    case 'nextweek': return dateStamp(addDays(today, 7));
    // The date picker opens on tomorrow; an untouched picker means tomorrow.
    case 'custom': return customStamp || dateStamp(addDays(today, 1));
  }
}

export type SnoozeChoice = 'plus1' | 'plus2' | 'nextweek';

export function snoozeDate(choice: SnoozeChoice, today: Date): string {
  if (choice === 'plus1') return dateStamp(addDays(today, 1));
  if (choice === 'plus2') return dateStamp(addDays(today, 2));
  return dateStamp(addDays(today, 7));
}

// ─── Cadence (mirrors partnersGoingCold in notifications.ts) ────────────────

export function partnerDaysSinceContact(partner: Partner, today: Date): number {
  const basis = partner.lastContact || partner.createdAt || '';
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(basis);
  const parsed = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
    : new Date(basis);
  const basisDay = Number.isNaN(parsed.getTime())
    ? startOfDay(today)
    : startOfDay(parsed);
  return Math.max(0, Math.round((startOfDay(today).getTime() - basisDay.getTime()) / 86400000));
}

export type PartnerDue = { partnerId: string; name: string; organization: string; phone: string; daysSince: number; overdueBy: number };

// Partners at or past their stay-in-touch cadence (due today included —
// overdueBy === 0 means it crosses today). Local snoozes hide a partner until
// the snoozed date; a real touch resets the clock via lastContact.
export function partnersDueToday(partners: Partner[], today: Date, snoozes: Record<string, string> = {}): PartnerDue[] {
  const todayStamp = dateStamp(today);
  return partners
    .filter((partner) => partner.touchCadenceDays != null && partner.touchCadenceDays > 0)
    .map((partner) => {
      const daysSince = partnerDaysSinceContact(partner, today);
      const cadence = partner.touchCadenceDays as number;
      return { partner, daysSince, overdueBy: daysSince - cadence };
    })
    .filter((entry) => entry.overdueBy >= 0)
    .filter((entry) => {
      const snoozedUntil = snoozes[entry.partner.id];
      return !snoozedUntil || snoozedUntil <= todayStamp;
    })
    .sort((a, b) => b.overdueBy - a.overdueBy)
    .map((entry) => ({
      partnerId: entry.partner.id,
      name: entry.partner.name,
      organization: entry.partner.organization,
      phone: entry.partner.phone,
      daysSince: entry.daysSince,
      overdueBy: entry.overdueBy,
    }));
}

// Prune expired snoozes so the AsyncStorage map can't grow unboundedly.
export function prunePartnerSnoozes(snoozes: Record<string, string>, today: Date): Record<string, string> {
  const todayStamp = dateStamp(today);
  const next: Record<string, string> = {};
  for (const [partnerId, until] of Object.entries(snoozes)) {
    if (until >= todayStamp) next[partnerId] = until;
  }
  return next;
}

// ─── Card construction ──────────────────────────────────────────────────────

function formatDueTime(dueTime: string): string {
  const [hourRaw, minuteRaw] = dueTime.split(':');
  let hour = Number(hourRaw);
  const minute = String(minuteRaw || '00').padStart(2, '0');
  const suffix = hour >= 12 ? 'PM' : 'AM';
  hour = hour % 12;
  if (hour === 0) hour = 12;
  return `${hour}:${minute} ${suffix}`;
}

export function followUpToCard(
  followUp: FollowUp,
  today: Date,
  context: TodayContext = {},
): TodayCard {
  const kind = followUp.kind || 'follow_up';
  const overdue = daysOverdue(followUp.dueOn, today);
  const bits: string[] = [];
  if (context.caseTitle) bits.push(context.caseTitle);
  if (context.partnerName) bits.push(context.partnerName);
  if (kind === 'waiting_on' && followUp.waitingOn) bits.push(`Waiting on: ${followUp.waitingOn}`);
  if (kind === 'check_in') bits.push(followUp.checkInDays ? `${followUp.checkInDays}-day outcome check-in` : 'Outcome check-in');
  if (followUp.dueTime) bits.push(`due ${formatDueTime(followUp.dueTime)}`);
  return {
    id: followUp.id,
    kind,
    // An admit check names its program: one family, two referrals, two different rows.
    title: admitCheckTitle(followUp.title, followUp.referralId ? context.partnerName : undefined),
    subtitle: bits.join(' · '),
    daysOverdue: overdue,
    dueTime: followUp.dueTime,
    followUp,
    partnerId: followUp.partnerId,
    caseId: followUp.caseId,
    referralId: followUp.referralId,
    waitingOn: followUp.waitingOn,
    context,
  };
}

/** The admit check a referral gets, as it is saved. */
export const ADMIT_CHECK_TITLE = 'Check in — did they admit?';

/**
 * The admit check's title with its program in it. A family referred to two
 * programs has two of these, and "did they admit?" twice says nothing about
 * which is which. Any other title is returned as it is.
 */
export function admitCheckTitle(title: string, programName?: string | null): string {
  return title === ADMIT_CHECK_TITLE && programName ? `Check in — did they admit at ${programName}?` : title;
}

/**
 * The line under "Done — what's next?": what was done, and who or which case
 * it was for. A card that is titled by its case or its program (a case with
 * no next step, a program past its cadence) is not said twice.
 */
export function doneCardLine(title: string, about?: string | null): string {
  const who = (about || '').trim();
  return who && who.toLowerCase() !== title.trim().toLowerCase() ? `${title} — ${who}` : title;
}

export function partnerDueToCard(due: PartnerDue): TodayCard {
  return {
    id: `cadence-${due.partnerId}`,
    kind: 'cadence',
    title: due.organization,
    subtitle: due.overdueBy > 0
      ? `${due.name} · ${due.daysSince} days since contact · ${due.overdueBy} past cadence`
      : `${due.name} · cadence reached today (${due.daysSince} days)`,
    daysOverdue: 0, // cadence cards never join the OVERDUE section
    partnerId: due.partnerId,
    context: { partnerName: due.name, partnerPhone: due.phone },
    virtual: { partnerId: due.partnerId, overdueBy: due.overdueBy },
  };
}

// ─── NEW LEADS ──────────────────────────────────────────────────────────────
// A lead stays here until the practice touches it: it has lead_captured_at,
// no first_touch_at yet, is still open, and its first-call follow-up is
// still open. Logging a call or text (first_touch_at lands server-side and
// the client mirrors it) or completing the first call removes it.
// Immediate-danger leads first, then the longest-waiting.

export function minutesWaiting(arrivedAt: string, now: Date): number {
  const elapsed = now.getTime() - new Date(arrivedAt).getTime();
  return Number.isFinite(elapsed) ? Math.max(0, Math.floor(elapsed / 60000)) : 0;
}

// "4m", "1h 12m", "2d 3h" — compact enough for a badge, honest past a day.
export function formatWaiting(minutes: number): string {
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

type LeadCaseFields = Pick<CaseRecord, 'id' | 'title' | 'status' | 'leadSource' | 'leadCapturedAt' | 'firstTouchAt' | 'leadUrgency'>;
type LeadContactFields = Pick<CaseContact, 'caseId' | 'name' | 'relationship' | 'isPrimary'>;

export function newLeadCards(
  cases: LeadCaseFields[],
  contacts: LeadContactFields[],
  followUps: FollowUp[],
  targetMinutes: number,
  now: Date,
): TodayCard[] {
  const cards: TodayCard[] = [];
  const todayStamp = dateStamp(now);
  for (const record of cases) {
    if (!record.leadCapturedAt || record.firstTouchAt) continue;
    if (record.status === 'closed' || record.status === 'lost') continue;
    const firstCall = followUps.find((item) => item.caseId === record.id && item.kind === 'first_call' && item.status === 'open');
    if (!firstCall) continue;
    // Snoozed: off NEW LEADS (and off TODAY/OVERDUE, as buildTodaySections
    // hides any snoozed item) until the snooze date, then back here.
    if (firstCall.snoozedUntil && firstCall.snoozedUntil > todayStamp) continue;
    const caseContacts = contacts.filter((item) => item.caseId === record.id);
    const contact = caseContacts.find((item) => item.isPrimary) || caseContacts[0];
    const bits: string[] = [];
    if (contact?.relationship) bits.push(contact.relationship);
    if (contact?.name && record.title !== contact.name) {
      const prefix = contact.name + ' — ';
      bits.push(record.title.startsWith(prefix) ? record.title.slice(prefix.length) : record.title);
    }
    if (record.leadSource && record.leadSource !== 'Unspecified') bits.push(record.leadSource);
    cards.push({
      id: firstCall.id,
      kind: 'first_call',
      title: contact?.name || record.title,
      subtitle: bits.join(' · '),
      daysOverdue: 0,
      followUp: firstCall,
      caseId: record.id,
      context: { caseTitle: record.title },
      lead: {
        arrivedAt: record.leadCapturedAt,
        targetMinutes,
        leadSource: record.leadSource || 'Unspecified',
        immediateDanger: record.leadUrgency === 'immediate_danger',
        contactName: contact?.name || '',
      },
    });
  }
  return cards.sort((a, b) => {
    const dangerA = a.lead?.immediateDanger ? 1 : 0;
    const dangerB = b.lead?.immediateDanger ? 1 : 0;
    if (dangerA !== dangerB) return dangerB - dangerA;
    return (a.lead?.arrivedAt || '').localeCompare(b.lead?.arrivedAt || '') || a.title.localeCompare(b.title);
  });
}

// ─── Mine / Everyone ────────────────────────────────────────────────────────
// A practice with staff can narrow Today to its own work. "Mine" keeps a
// card when it is assigned to me OR to nobody: an unowned item must never
// disappear from everyone's list at once. A follow-up with no assignee of
// its own belongs to whoever its case is assigned to. Partner cadence cards
// are nobody's and always show. Solo workspaces default to Everyone and see
// no filter at all.

export type TodayScope = 'mine' | 'everyone';

export function defaultTodayScope(memberCount: number): TodayScope {
  return memberCount > 1 ? 'mine' : 'everyone';
}

export function cardAssignee(card: TodayCard, caseAssignee: (caseId: string) => string | undefined): string | undefined {
  // A case with no next step is its case's assignee's to fix (or anyone's).
  if (card.kind === 'no_next_step') return card.caseId ? caseAssignee(card.caseId)?.toLowerCase() : undefined;
  if (!card.followUp) return undefined;
  if (card.followUp.assignedTo) return card.followUp.assignedTo.toLowerCase();
  return card.caseId ? caseAssignee(card.caseId)?.toLowerCase() : undefined;
}

export function filterTodaySections(
  sections: TodaySections,
  scope: TodayScope,
  userId: string,
  caseAssignee: (caseId: string) => string | undefined,
): TodaySections {
  // Filter by assignee before replacing a routine cadence row with the person's visible reminder.
  const me = userId.toLowerCase();
  const keep = (card: TodayCard) => {
    const assignee = cardAssignee(card, caseAssignee);
    return !assignee || assignee === me;
  };
  const scoped = scope === 'everyone' ? sections : {
    newLeads: sections.newLeads.filter(keep),
    overdue: sections.overdue.filter(keep),
    needsNextStep: sections.needsNextStep.filter(keep),
    today: sections.today.filter(keep),
    partnersDue: sections.partnersDue,
  };
  const specific = new Set([...scoped.overdue, ...scoped.today].filter(c => c.kind === 'partner_promise' || c.kind === 'partner_topic').map(c => c.partnerId));
  return specific.size ? { ...scoped, partnersDue: scoped.partnersDue.filter(c => !specific.has(c.partnerId)) } : scoped;
}

export function countTodayActions(sections: TodaySections) {
  return { actions: sections.newLeads.length + sections.overdue.length + sections.needsNextStep.length + sections.today.length + sections.partnersDue.length, overdueCount: sections.overdue.length };
}

// ─── Section bucketing ──────────────────────────────────────────────────────
// OVERDUE: any backed card with daysOverdue > 0, most-overdue first (virtual
// partner cadence cards never go here — they live in PARTNERS DUE).
// TODAY: due today. Consults with a due_time first by time, then the rest
// ordered first_call → promised_call → waiting_on → consult → touch →
// follow_up; ties break on title for stability.
// PARTNERS DUE: virtual cadence cards, most-past-cadence first.

const TODAY_KIND_ORDER: Record<string, number> = {
  first_call: 0,
  promised_call: 1,
  waiting_on: 2,
  referral_handshake: 3, // a program is waiting on, or reporting, the family
  consult: 4,
  partner_promise: 1,
  partner_topic: 4,
  touch: 5,
  follow_up: 6,
  check_in: 7, // a scheduled outcome check-in; never more urgent than a call
};

// ─── Closed and lost cases ──────────────────────────────────────────────────
// When a case becomes closed or lost, the server skips the follow-ups open on
// it at that moment (trigger cases_skip_follow_ups_on_close); a placement
// check-in stays open, since a placement's outcome is still worth recording
// after the case itself is done. This is the same rule on this device,
// applied the moment the status changes (before the server answers, or while
// offline), so those steps leave Today and stop reminding at once.
//
// It is not a filter on the case's status: a step scheduled on the case
// AFTER it closed (a check-in's "Next step", a call back for a lost lead, one
// added with Schedule in the case file) is an ordinary open follow-up and
// shows on Today and reminds like any other. Filtering every open step of a
// closed or lost case hid exactly those, for good.
export function skipFollowUpsOnCaseClose(
  followUps: FollowUp[],
  caseId: string,
  previousStatus: string,
  nextStatus: string,
  at: string,
): FollowUp[] {
  if ((nextStatus !== 'closed' && nextStatus !== 'lost') || previousStatus === nextStatus) return followUps;
  let changed = false;
  const next = followUps.map((item) => {
    if (item.caseId !== caseId || item.status !== 'open' || item.kind === 'check_in') return item;
    changed = true;
    return { ...item, status: 'skipped' as const, completedAt: at, snoozedUntil: undefined };
  });
  return changed ? next : followUps;
}

export function buildTodaySections(
  followUps: FollowUp[],
  partnersDue: PartnerDue[],
  today: Date,
  contextFor: (followUp: FollowUp) => TodayContext,
  newLeads: TodayCard[] = [],
  needsNextStep: TodayCard[] = [],
): TodaySections {
  const todayStamp = dateStamp(today);
  const overdue: TodayCard[] = [];
  const dueToday: TodayCard[] = [];
  // A lead's first call is shown once, in NEW LEADS, not again below.
  const leadFollowUpIds = new Set(newLeads.map((card) => card.id));

  for (const followUp of followUps) {
    if (followUp.status !== 'open') continue;
    if (leadFollowUpIds.has(followUp.id)) continue;
    // Snooze mirrors the server view (today_actions uses
    // coalesce(snoozed_until, due_on) <= CURRENT_DATE).
    const effectiveDue = followUp.snoozedUntil || followUp.dueOn;
    if (effectiveDue > todayStamp) continue;
    const card = followUpToCard(followUp, today, contextFor(followUp));
    // Overdue is measured against the ORIGINAL due date (the view's
    // days_overdue), not the snooze date.
    if (card.daysOverdue > 0) overdue.push(card);
    else dueToday.push(card);
  }

  overdue.sort((a, b) => b.daysOverdue - a.daysOverdue || a.title.localeCompare(b.title));

  const timedConsults = dueToday
    .filter((card) => card.kind === 'consult' && card.dueTime)
    .sort((a, b) => (a.dueTime as string).localeCompare(b.dueTime as string));
  const rest = dueToday
    .filter((card) => !(card.kind === 'consult' && card.dueTime))
    .sort((a, b) => (TODAY_KIND_ORDER[a.kind] ?? 9) - (TODAY_KIND_ORDER[b.kind] ?? 9) || a.title.localeCompare(b.title));

  return { newLeads, overdue, needsNextStep, today: [...timedConsults, ...rest], partnersDue: partnersDue.filter(p => !followUps.some(f => f.status === 'open' && !f.caseId && !f.referralId && f.kind === 'touch' && f.partnerId === p.partnerId && (f.snoozedUntil || f.dueOn) <= todayStamp)).map(partnerDueToCard) };
}

// ─── No next step ───────────────────────────────────────────────────────────────────────
// Today is built from open steps, so a lead or case that is still open but
// has no open step at all would never show here again. The rule: an open
// case (any status but closed or lost) always has at least one open step.
// A snoozed step counts (it comes back on its day); done and skipped ones do
// not. The Done sheet will not complete a case's last open step without a
// next one or a close (leavesCaseWithoutNextStep), and anything that still
// ends up with none (an older record, a teammate's device, a step done on
// another path) is listed under NEEDS A NEXT STEP until one is set.

const CLOSED_STATUSES = new Set(['closed', 'lost']);

export function isCaseStatusOpen(status: string): boolean {
  return !CLOSED_STATUSES.has(status);
}

export function openStepCount(followUps: FollowUp[], caseId: string, exceptFollowUpId?: string): number {
  let count = 0;
  for (const item of followUps) {
    if (item.caseId === caseId && item.status === 'open' && item.id !== exceptFollowUpId) count += 1;
  }
  return count;
}

// true when completing (or skipping) this step and leaving the case at
// nextStatus would leave an open case with no open step.
export function leavesCaseWithoutNextStep(
  followUps: FollowUp[],
  followUpId: string,
  caseId: string | undefined,
  nextStatus: string,
): boolean {
  if (!caseId || !isCaseStatusOpen(nextStatus)) return false;
  return openStepCount(followUps, caseId, followUpId) === 0;
}

type NoNextStepCaseFields = Pick<CaseRecord, 'id' | 'title' | 'status' | 'updatedAt'> & { stageChangedAt?: string };

export function casesNeedingNextStep(cases: NoNextStepCaseFields[], followUps: FollowUp[], now: Date): TodayCard[] {
  const withStep = new Set<string>();
  for (const item of followUps) if (item.caseId && item.status === 'open') withStep.add(item.caseId);
  const cards: TodayCard[] = [];
  for (const record of cases) {
    if (!isCaseStatusOpen(record.status) || withStep.has(record.id)) continue;
    const basis = record.updatedAt || record.stageChangedAt || '';
    const parsed = new Date(basis);
    const idle = Number.isNaN(parsed.getTime()) ? 0 : daysOverdue(dateStamp(parsed), now);
    const bits = [`${record.status} · no next step`];
    if (idle > 0) bits.push(`last change ${idle} ${idle === 1 ? 'day' : 'days'} ago`);
    cards.push({
      id: `next-step-${record.id}`,
      kind: 'no_next_step',
      title: record.title,
      subtitle: bits.join(' · '),
      daysOverdue: 0,
      caseId: record.id,
      context: { caseTitle: record.title },
    });
  }
  // Leads first (they go cold fastest), then the longest without a change.
  const leadRank = (card: TodayCard) => (cases.find((item) => item.id === card.caseId)?.status === 'inquiry' ? 0 : 1);
  const basisOf = (card: TodayCard) => cases.find((item) => item.id === card.caseId)?.updatedAt || '';
  return cards.sort((a, b) => leadRank(a) - leadRank(b) || basisOf(a).localeCompare(basisOf(b)) || a.title.localeCompare(b.title));
}
