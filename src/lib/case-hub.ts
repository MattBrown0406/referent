// Case hub: every placement starts from a case file.
//
// The tabs are Home, Cases, Directory and Referrals. The Match screen is not
// a tab: it opens from a case ("Find programs") or from Quick match on Home,
// and a match is saved to a case. This file is the plain logic behind that
// (which match is a case's, which matches have no case, the status lines);
// the screens are in src/app/. Nothing here reads or changes the ranking,
// and nothing here changes saved data.

import type { ReferralMatch, Referral } from '../data';
import { latestRequestForMatch, requestProgress, type PlacementRequestView } from './placement-requests';

/** The tabs in the bar, in order. Match is a screen, not a tab. */
export const TAB_KEYS = ['home', 'cases', 'directory', 'referrals'] as const;

/** What these helpers read of a case file. */
export type HubCase = { id: string; title: string; status: string; matchProfileId?: string; assignedTo?: string | null };

// Closed and lost cases are finished (the same two as CLOSED_CASE_STATUSES in cases.ts).
const ENDED_CASE_STATUSES = ['closed', 'lost'];

/**
 * The saved match of a case: the one the case points at, else one that points
 * at the case (older data can have only one side of the link).
 */
export function matchForCase(record: Pick<HubCase, 'id' | 'matchProfileId'>, matches: ReferralMatch[]): ReferralMatch | null {
  return (record.matchProfileId ? matches.find((item) => item.id === record.matchProfileId) : undefined)
    || matches.find((item) => item.caseId === record.id)
    || null;
}

/**
 * The case a saved match belongs to: the one it points at, else a case that
 * points at it (the other side of the same link).
 */
export function caseIdForMatch(match: Pick<ReferralMatch, 'id' | 'caseId'>, cases: Pick<HubCase, 'id' | 'matchProfileId'>[]): string | null {
  return match.caseId || cases.find((record) => record.matchProfileId === match.id)?.id || null;
}

/**
 * Saved matches with no case on either side: made before matches had to
 * belong to a case. Home lists them once, to attach or remove; nothing
 * removes or changes them on its own.
 */
export function matchesWithoutCase(matches: ReferralMatch[], cases: Pick<HubCase, 'id' | 'matchProfileId'>[]): ReferralMatch[] {
  const pointedAt = new Set(cases.map((record) => record.matchProfileId).filter((id): id is string => Boolean(id)));
  return matches
    .filter((match) => !match.caseId && !pointedAt.has(match.id)) // as caseIdForMatch, without a scan per match
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
}

/** "Matching", or "Referred to <program>". */
export function matchStatusLine(match: Pick<ReferralMatch, 'status'>, programName?: string): string {
  if (match.status !== 'Referred') return 'Matching';
  return programName ? `Referred to ${programName}` : 'Referred';
}

/** Level, payment and state of a saved match, in that order. */
export function matchCriteriaLine(match: Pick<ReferralMatch, 'levelOfCare' | 'insurance' | 'state'>): string {
  return [
    match.levelOfCare === 'Any type' ? 'Any level' : match.levelOfCare,
    match.insurance || 'Cash pay',
    match.state === 'ANY' ? 'Any location' : match.state,
  ].join(' · ');
}

/** "Answers 2 of 5". */
export function answersLine(view: PlacementRequestView, now: Date): string {
  const progress = requestProgress(view, now);
  return `Answers ${progress.answered} of ${progress.total}`;
}

/** A case's placement work in one place: its saved match and what hangs off it. */
export type CasePlacement = {
  caseId: string;
  match: ReferralMatch;
  /** "Matching" or "Referred to <program>". */
  status: string;
  /** Level, payment, state. */
  criteria: string;
  /** The referral a Referred match was assigned through (packet and admit state), when it is loaded. */
  referral: Referral | null;
  /** The newest placement request for the match, if any. */
  request: PlacementRequestView | null;
};

/** Each case's placement, by case id. A case with no saved match has no entry. */
export function buildCasePlacements(input: {
  cases: HubCase[];
  matches: ReferralMatch[];
  referrals: Referral[];
  requests: PlacementRequestView[];
  programName: (partnerId: string) => string | undefined;
}): Map<string, CasePlacement> {
  const result = new Map<string, CasePlacement>();
  if (!input.matches.length) return result;
  const referralById = new Map(input.referrals.map((item) => [item.id, item]));
  for (const record of input.cases) {
    const match = matchForCase(record, input.matches);
    if (!match) continue;
    result.set(record.id, {
      caseId: record.id,
      match,
      status: matchStatusLine(match, match.assignedPartnerId ? input.programName(match.assignedPartnerId) : undefined),
      criteria: matchCriteriaLine(match),
      referral: match.referralId ? referralById.get(match.referralId) ?? null : null,
      request: latestRequestForMatch(input.requests, match.id),
    });
  }
  return result;
}

/**
 * Still in progress: the case is open, and the match is being worked or was
 * referred and the program has not said the client admitted.
 */
export function placementInProgress(record: Pick<HubCase, 'status'>, placement: Pick<CasePlacement, 'match' | 'referral'>): boolean {
  if (ENDED_CASE_STATUSES.includes(record.status)) return false;
  if (placement.match.status === 'Referred') return placement.referral?.admitted !== true;
  return true;
}

export type PlacementRow = {
  caseId: string;
  title: string;
  /** "Matching" or "Referred to <program>". */
  status: string;
  /** "Answers 2 of 5", when programs were asked. */
  answers: string | null;
};

/**
 * Home's "Placements in progress": one row per open case with placement
 * work under way, the most recently worked first. `mine` (a team's Mine
 * view) keeps the cases assigned to that member and the ones nobody took.
 */
export function placementsInProgress(input: {
  cases: HubCase[];
  placements: Map<string, CasePlacement>;
  now: Date;
  mine?: string | null;
}): PlacementRow[] {
  const me = input.mine ? input.mine.toLowerCase() : null;
  return input.cases
    .map((record) => ({ record, placement: input.placements.get(record.id) }))
    .filter((item): item is { record: HubCase; placement: CasePlacement } => Boolean(item.placement) && placementInProgress(item.record, item.placement as CasePlacement))
    .filter((item) => !me || !item.record.assignedTo || item.record.assignedTo.toLowerCase() === me)
    .sort((a, b) => b.placement.match.updatedAt.localeCompare(a.placement.match.updatedAt) || a.record.id.localeCompare(b.record.id))
    .map(({ record, placement }) => ({
      caseId: record.id,
      title: record.title,
      status: placement.status,
      answers: placement.request ? answersLine(placement.request, input.now) : null,
    }));
}

/**
 * Where a referral stands, for the case file: the packet, then the admit
 * answer. `day` formats a date the way the screen shows dates.
 */
export function referralStateLine(referral: Pick<Referral, 'direction' | 'packetSentAt' | 'admitted'>, day: (iso: string) => string): string {
  const packet = referral.packetSentAt ? `Packet sent ${day(referral.packetSentAt)}` : 'No packet sent';
  if (referral.admitted === true) return `${packet} · Admitted`;
  if (referral.admitted === false) return `${packet} · Did not admit`;
  return referral.direction === 'Outbound' ? `${packet} · Waiting on the admit answer` : packet;
}

/** Why "Which case is this for?" came up. */
export type AttachReason = 'save' | 'packet' | 'refer' | 'ask' | 'choose' | 'orphan';

/** The plain-words reason shown on "Which case is this for?". */
export function attachReasonLine(reason: AttachReason): string {
  switch (reason) {
    case 'packet': return 'A packet goes out for a case, so the family’s file shows what was sent. Pick the case, then tap Send packet again.';
    case 'refer': return 'A referral is logged on a case, so the family’s file shows where they were sent. Pick the case, then tap Assign & refer again.';
    case 'ask': return 'Programs are asked on behalf of a case, so their answers land in the family’s file. Pick the case, then tap Ask programs again.';
    case 'choose': return 'Choosing a program refers the family, and a referral is logged on a case. Pick the case, then open the answers and choose again.';
    case 'orphan': return 'This match was saved before matches belonged to a case. Pick the case it is for.';
    default: return 'A saved match belongs to a case. Pick the case this one is for.';
  }
}

/**
 * The cases a match can be attached to: open ones with no saved match of
 * their own, the most recently worked first.
 *
 * Sample workspace (docs/SAMPLE_WORKSPACE.md): a sample case is never
 * offered. A match that needs a case is one of the practice's own (a Quick
 * match, or an older match saved with no case), and a real match and a
 * sample case are never joined: "Remove sample data" would take the case
 * away with a real family's match on it. The one sample match comes already
 * on its case, so it never needs this list.
 */
export function casesToAttach<T extends HubCase & { updatedAt: string; isSample?: boolean }>(cases: T[], matches: ReferralMatch[]): T[] {
  return cases
    .filter((record) => record.isSample !== true)
    .filter((record) => !ENDED_CASE_STATUSES.includes(record.status) && !matchForCase(record, matches))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
}

/** The match form as the fields a save would write, for telling whether it differs from the saved match. */
export type MatchFields = Pick<ReferralMatch, 'clientLabel' | 'levelOfCare' | 'state' | 'insurance' | 'therapies'> & {
  networkPreferences: string[];
  maxBudget: number | undefined;
  mustHaveTherapies: string[];
  population: string;
  locationPreference: string;
};

/** True when the form holds criteria the saved match does not. */
export function matchFieldsDiffer(form: MatchFields, saved: MatchFields): boolean {
  const key = (fields: MatchFields) => JSON.stringify([
    fields.clientLabel.trim(), fields.levelOfCare, fields.state, fields.insurance, fields.networkPreferences,
    fields.maxBudget ?? null, fields.therapies, fields.mustHaveTherapies, fields.population, fields.locationPreference,
  ]);
  return key(form) !== key(saved);
}
