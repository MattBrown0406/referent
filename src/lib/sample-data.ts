import type { Partner, Referral, ReferralMatch } from '../data';
import type { CaseContact, CaseRecord } from './cases';
import { OfflineError, StoreError, asOfflineError, describeError, withHttpStatus } from './errors';
import { flushWriteQueue, pendingWriteCount, type FollowUp, type Touch } from './store';
import { supabase } from './supabase';

// ─── Sample workspace ───────────────────────────────────────────────────────
// A practice that signs up in the app opens to a few fictional cases,
// programs, follow-ups, a referral with an outcome and a saved match, so the
// app is seen working in the first minute (migration 20261128140000,
// docs/SAMPLE_WORKSPACE.md). Every such row carries isSample, set by the
// server and never written by the app.
//
// The rules the app keeps (the server keeps them too, whatever the app does):
//   - a sample row is shown with a "Sample" badge;
//   - a row made on a sample row is sample (a note on a sample case, a
//     follow-up for a sample program), even before the server has said so;
//   - sample rows are in no statistic, no reminder, no Day review match and
//     no real family's ranking;
//   - nothing is sent for a sample row;
//   - "Remove sample data" removes them all, with what was added to them.
//
// The server gives sample rows only to a client that sends the header set in
// supabase.ts (SAMPLE_ROWS_HEADER): this one. A build without the badge and
// the Remove button never receives them.

export const SAMPLE_BADGE_LABEL = 'Sample';
export const SAMPLE_BANNER_TEXT = 'These are sample cases so you can look around.';
export const SAMPLE_REMOVE_LABEL = 'Remove sample data';
export const SAMPLE_REMOVE_CONFIRM_TITLE = 'Remove sample data?';
export const SAMPLE_REMOVE_CONFIRM_BODY = 'The sample cases, programs and follow-ups go, with anything you added to them. Your own records stay.';
export const SAMPLE_REMOVED_NOTICE = 'Sample data removed.';

export type SampleSources = {
  partners?: Partner[];
  cases?: CaseRecord[];
  referrals?: Referral[];
  referralMatches?: ReferralMatch[];
  followUps?: FollowUp[];
};

/** The ids of every sample row, by kind (lower-case). */
export type SampleIndex = {
  partners: Set<string>;
  cases: Set<string>;
  referrals: Set<string>;
  matches: Set<string>;
  followUps: Set<string>;
};

const key = (id: string | undefined | null): string => (id ? String(id).toLowerCase() : '');

function has(set: Set<string>, id: string | undefined | null): boolean {
  return Boolean(id) && set.has(key(id));
}

/** A row the server marked as sample. */
export function isSampleRecord(record: { isSample?: boolean } | null | undefined): boolean {
  return record?.isSample === true;
}

/**
 * Every sample row in what is loaded. A row is sample when the server said so
 * or when it hangs on a sample row: the server marks such a row sample when
 * it saves it, and until then (a follow-up added offline to a sample case)
 * the app already treats it as one.
 */
export function sampleIndex(sources: SampleSources): SampleIndex {
  const partners = new Set((sources.partners ?? []).filter(isSampleRecord).map((item) => key(item.id)));
  const cases = new Set((sources.cases ?? []).filter(isSampleRecord).map((item) => key(item.id)));
  const matches = new Set((sources.referralMatches ?? [])
    .filter((item) => isSampleRecord(item) || has(cases, item.caseId) || has(partners, item.assignedPartnerId))
    .map((item) => key(item.id)));
  const referrals = new Set((sources.referrals ?? [])
    .filter((item) => isSampleRecord(item) || has(partners, item.partnerId) || has(cases, item.caseId) || has(matches, item.matchProfileId))
    .map((item) => key(item.id)));
  const followUps = new Set((sources.followUps ?? [])
    .filter((item) => isSampleRecord(item) || has(cases, item.caseId) || has(partners, item.partnerId) || has(referrals, item.referralId))
    .map((item) => key(item.id)));
  return { partners, cases, referrals, matches, followUps };
}

export type SampleCounts = { cases: number; partners: number; followUps: number; referrals: number; matches: number; total: number };

export function sampleCounts(sources: SampleSources): SampleCounts {
  const index = sampleIndex(sources);
  const counts = {
    cases: index.cases.size,
    partners: index.partners.size,
    followUps: index.followUps.size,
    referrals: index.referrals.size,
    matches: index.matches.size,
  };
  return { ...counts, total: counts.cases + counts.partners + counts.followUps + counts.referrals + counts.matches };
}

/** Is anything on screen sample? The Home banner shows while this is true. */
export function hasSampleData(sources: SampleSources): boolean {
  return sampleCounts(sources).total > 0;
}

export function partnerIsSample(partner: Pick<Partner, 'id' | 'isSample'> | null | undefined, index?: SampleIndex): boolean {
  return Boolean(partner) && (isSampleRecord(partner) || Boolean(index && has(index.partners, partner?.id)));
}

export function caseIsSample(record: Pick<CaseRecord, 'id' | 'isSample'> | null | undefined, index?: SampleIndex): boolean {
  return Boolean(record) && (isSampleRecord(record) || Boolean(index && has(index.cases, record?.id)));
}

export function referralIsSample(referral: Pick<Referral, 'id' | 'isSample' | 'partnerId' | 'caseId' | 'matchProfileId'> | null | undefined, index: SampleIndex): boolean {
  if (!referral) return false;
  return isSampleRecord(referral) || has(index.referrals, referral.id) || has(index.partners, referral.partnerId)
    || has(index.cases, referral.caseId) || has(index.matches, referral.matchProfileId);
}

export function matchIsSample(match: Pick<ReferralMatch, 'id' | 'isSample' | 'caseId' | 'assignedPartnerId'> | null | undefined, index: SampleIndex): boolean {
  if (!match) return false;
  return isSampleRecord(match) || has(index.matches, match.id) || has(index.cases, match.caseId) || has(index.partners, match.assignedPartnerId);
}

export function followUpIsSample(followUp: Pick<FollowUp, 'id' | 'isSample' | 'caseId' | 'partnerId' | 'referralId'> | null | undefined, index: SampleIndex): boolean {
  if (!followUp) return false;
  return isSampleRecord(followUp) || has(index.followUps, followUp.id) || has(index.cases, followUp.caseId)
    || has(index.partners, followUp.partnerId) || has(index.referrals, followUp.referralId);
}

/** A Today card: its follow-up, or the program or case it stands for (stay in touch, no next step). */
export function todayCardIsSample(
  card: { followUp?: Pick<FollowUp, 'id' | 'isSample' | 'caseId' | 'partnerId' | 'referralId'>; partnerId?: string; caseId?: string; referralId?: string } | null | undefined,
  index: SampleIndex,
): boolean {
  if (!card) return false;
  return followUpIsSample(card.followUp, index) || has(index.partners, card.partnerId) || has(index.cases, card.caseId) || has(index.referrals, card.referralId);
}

/** A contact log entry is its program's. */
export function touchIsSample(touch: Pick<Touch, 'partnerId'> | null | undefined, index: SampleIndex): boolean {
  return Boolean(touch) && has(index.partners, touch?.partnerId);
}

/** A case contact is its case's. */
export function contactIsSample(contact: Pick<CaseContact, 'caseId'> | null | undefined, index: SampleIndex): boolean {
  return Boolean(contact) && has(index.cases, contact?.caseId);
}

export type RealSources = SampleSources & { contacts?: CaseContact[]; touches?: Touch[] };

/**
 * The same lists without their sample rows: what statistics, reminders and
 * Day review read, and what the screen shows the moment the samples are
 * removed. A list with no sample row comes back as the same array.
 */
export function withoutSamples<T extends RealSources>(sources: T): T {
  const index = sampleIndex(sources);
  const keep = <Item,>(list: Item[] | undefined, sample: (item: Item) => boolean): Item[] | undefined => {
    if (!list) return list;
    const kept = list.filter((item) => !sample(item));
    return kept.length === list.length ? list : kept;
  };
  return {
    ...sources,
    partners: keep(sources.partners, (item) => partnerIsSample(item, index)),
    cases: keep(sources.cases, (item) => caseIsSample(item, index)),
    referrals: keep(sources.referrals, (item) => referralIsSample(item, index)),
    referralMatches: keep(sources.referralMatches, (item) => matchIsSample(item, index)),
    followUps: keep(sources.followUps, (item) => followUpIsSample(item, index)),
    contacts: keep(sources.contacts, (item) => contactIsSample(item, index)),
    touches: keep(sources.touches, (item) => touchIsSample(item, index)),
  };
}

/**
 * The programs a match may rank: a real family is never shown a sample
 * program, and a sample match sees only sample programs (the server refuses
 * to link the two kinds). rankPrograms applies the same rule itself.
 */
export function partnersForMatch(partners: Partner[], sampleMatch: boolean): Partner[] {
  return partners.filter((partner) => isSampleRecord(partner) === sampleMatch);
}

// ─── Nothing is sent for a sample row ───────────────────────────────────────

/** What the app would send or keep. The server refuses each for a sample row. */
export type SampleBlockedAction =
  | 'ask_programs' // a placement request to programs
  | 'send_packet' // a match packet to a family
  | 'family_assessment' // the family assessment link
  | 'handoff' // a referral handoff link to a program
  | 'directory' // submit a program to the shared Directory
  | 'document' // keep a file or voice recording on a case
  | 'contract' // link a contract or payment to a case
  | 'benefits_check'; // a benefits check that pairs a sample row with a real one

export const SAMPLE_SEND_BLOCKED = 'This is sample data: add a real case to send this';

const BLOCKED_MESSAGE: Record<SampleBlockedAction, string> = {
  ask_programs: SAMPLE_SEND_BLOCKED,
  send_packet: SAMPLE_SEND_BLOCKED,
  family_assessment: SAMPLE_SEND_BLOCKED,
  handoff: SAMPLE_SEND_BLOCKED,
  directory: 'This is sample data: add a real program to share it with the Directory',
  document: 'This is sample data: add a real case to keep files',
  contract: 'This is sample data: add a real case to link a contract or payment',
  benefits_check: 'This is sample data: use a real case and a real program for a benefits check',
};

export type SampleBlockTarget = {
  case?: Pick<CaseRecord, 'id' | 'isSample'> | null;
  partner?: Pick<Partner, 'id' | 'isSample'> | null;
  partners?: Pick<Partner, 'id' | 'isSample'>[];
  referral?: Pick<Referral, 'id' | 'isSample' | 'partnerId' | 'caseId' | 'matchProfileId'> | null;
  match?: Pick<ReferralMatch, 'id' | 'isSample' | 'caseId' | 'assignedPartnerId'> | null;
};

const NO_INDEX: SampleIndex = { partners: new Set(), cases: new Set(), referrals: new Set(), matches: new Set(), followUps: new Set() };

/**
 * Why this cannot be sent, or null when it can: any sample row among what the
 * action is about blocks it. Shown in place of the sheet (an alert, or the
 * SampleGuardNotice card).
 */
export function sampleSendBlock(action: SampleBlockedAction, target: SampleBlockTarget, index: SampleIndex = NO_INDEX): string | null {
  const sample = caseIsSample(target.case, index)
    || partnerIsSample(target.partner, index)
    || (target.partners ?? []).some((partner) => partnerIsSample(partner, index))
    || referralIsSample(target.referral, index)
    || matchIsSample(target.match, index);
  return sample ? BLOCKED_MESSAGE[action] : null;
}

// ─── Remove sample data ─────────────────────────────────────────────────────

export const SAMPLE_REMOVE_OFFLINE = 'You are offline. Connect to remove the sample data.';
export const SAMPLE_REMOVE_UNSENT = 'Some changes on this device have not reached the server yet. Connect, let them send, then remove the sample data.';

export type SampleRemoval = { cases: number; partners: number; followUps: number; referrals: number; matches: number };

function wholeNumber(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0;
}

/**
 * Removes every sample row in the workspace on the server (one call, all or
 * nothing) and says how many of each went. Afterwards the caller drops them
 * from the screen (withoutSamples) and reloads.
 *
 * It needs the server: it is never queued. Changes waiting on this device
 * are sent first, so an edit to a sample row is not left behind to fail
 * after the row is gone. If they cannot be sent, or the server cannot be
 * reached, nothing is removed and an OfflineError says so in plain words.
 * Running it again is safe: with nothing left it removes nothing.
 */
export async function removeSampleData(expectedUserId: string): Promise<SampleRemoval> {
  let waiting: number;
  try {
    if (await pendingWriteCount(expectedUserId) > 0) await flushWriteQueue(expectedUserId);
    waiting = await pendingWriteCount(expectedUserId);
  } catch (error) {
    const offline = asOfflineError(error);
    if (offline instanceof OfflineError) throw new OfflineError(SAMPLE_REMOVE_OFFLINE, { timedOut: offline.timedOut, cause: error });
    throw error instanceof StoreError ? error : new StoreError(describeError(error, 'The sample data could not be removed.'), false);
  }
  if (waiting > 0) throw new OfflineError(SAMPLE_REMOVE_UNSENT);

  let response: { data: unknown; error: unknown; status?: number };
  try {
    response = await supabase.rpc('remove_sample_data');
  } catch (error) {
    response = { data: null, error };
  }
  if (response.error) {
    const offline = asOfflineError(withHttpStatus(response.error, response.status));
    if (offline instanceof OfflineError) throw new OfflineError(SAMPLE_REMOVE_OFFLINE, { timedOut: offline.timedOut, cause: response.error });
    throw new StoreError(describeError(response.error, 'The sample data could not be removed.'), false);
  }
  const row = (response.data && typeof response.data === 'object' ? response.data : {}) as Record<string, unknown>;
  return {
    cases: wholeNumber(row.cases),
    partners: wholeNumber(row.partners),
    followUps: wholeNumber(row.follow_ups),
    referrals: wholeNumber(row.referrals),
    matches: wholeNumber(row.matches),
  };
}
