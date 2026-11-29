// Case hub: every placement starts from a case file.
//
// The tabs are Home, Cases, Directory and Referrals. The Match screen is not
// a tab: it opens from a case ("Find programs") or from Quick match on Home,
// and a match is saved to a case. This file is the plain logic behind that
// (which match is a case's, which matches have no case, the status lines);
// the screens are in src/app/. Nothing here reads or changes the ranking,
// and nothing here changes saved data.

import type { ReferralMatch, Referral } from '../data';
import { defaultMustHaveNeeds } from './matching';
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

/**
 * The referral a case's placement line is about, among the family's
 * outbound referrals (on the case, or made from its match): the one that
 * admitted; else the one still waiting for its answer (the match's own
 * first, then the newest); else the match's own.
 */
export function placementReferral(
  match: Pick<ReferralMatch, 'id' | 'referralId'>,
  caseId: string,
  referrals: Referral[],
): { referral: Referral | null; admitted: boolean } {
  const family = referrals
    .filter((item) => item.direction === 'Outbound' && (item.caseId === caseId || item.matchProfileId === match.id || item.id === match.referralId))
    .sort((a, b) => b.date.localeCompare(a.date) || a.id.localeCompare(b.id));
  const admitted = family.find((item) => item.admitted === true);
  if (admitted) return { referral: admitted, admitted: true };
  const own = family.find((item) => item.id === match.referralId) ?? null;
  const waiting = (own && own.admitted == null ? own : null) ?? family.find((item) => item.admitted == null) ?? null;
  return { referral: waiting ?? own, admitted: false };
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
  /** "Matching", "Referred to <program>", or "Admitted at <program>". */
  status: string;
  /** Level, payment, state. */
  criteria: string;
  /** The referral the status line is about (placementReferral), when it is loaded. */
  referral: Referral | null;
  /** A program has said the client admitted: the placement is done. */
  admitted: boolean;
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
  for (const record of input.cases) {
    const match = matchForCase(record, input.matches);
    if (!match) continue;
    // With two referrals for one family the line follows the one that
    // admitted, else the one still open: never a program the family did not
    // go to once another has said they admitted.
    const { referral, admitted } = placementReferral(match, record.id, input.referrals);
    const programId = referral?.partnerId || match.assignedPartnerId;
    const program = programId ? input.programName(programId) : undefined;
    result.set(record.id, {
      caseId: record.id,
      match,
      status: admitted ? (program ? `Admitted at ${program}` : 'Admitted') : matchStatusLine(match, program),
      criteria: matchCriteriaLine(match),
      referral,
      admitted,
      request: latestRequestForMatch(input.requests, match.id),
    });
  }
  return result;
}

/**
 * Still in progress: the case is open, and no program has said the client
 * admitted (any of the family's referrals, not only the newest).
 */
export function placementInProgress(record: Pick<HubCase, 'status'>, placement: Pick<CasePlacement, 'admitted'>): boolean {
  if (ENDED_CASE_STATUSES.includes(record.status)) return false;
  return !placement.admitted;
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

// Words too small to stand for a family in a label.
const LABEL_SMALL_WORDS = new Set(['the', 'a', 'an', 'and', 'of', 'for', 're', 'mr', 'mrs', 'ms', 'dr']);

/**
 * The label a new match starts with when it is opened from a case: initials
 * from the start of the case's title, never the title itself. The label is
 * printed in both copies of the packet ("Placement recommendation — <label>")
 * and on referral rows, so a title such as "Marlow family — daughter Quinn,
 * 27" must not become it: that gives "M.F.". The practitioner can change it.
 * Only what comes before the first dash, comma or bracket is read (what
 * follows is usually who the case is about), and at most three words.
 */
export function matchLabelFromCaseTitle(title: string): string {
  const initials = (text: string) => text
    .split(/[^\p{L}]+/u)
    .filter((word) => word && !LABEL_SMALL_WORDS.has(word.toLowerCase()))
    .slice(0, 3)
    .map((word) => `${Array.from(word)[0].toUpperCase()}.`)
    .join('');
  const lead = title.split(/\s[—–-]\s|[—–,:;(/]/u)[0] ?? '';
  return initials(lead) || initials(title);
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
 * The match being given a case: the one on the Match form, or a saved match
 * that has none. `formLoad` is which load of the form it was asked for: once
 * another match has been loaded, or the form cleared, a case saved later is
 * not attached to whatever is on the form by then.
 */
export type AttachTarget = { kind: 'form'; formLoad?: number } | { kind: 'saved'; matchId: string };

/** The same match asked about twice: the same saved match, or the same load of the match form. */
export function sameAttachTarget(a: AttachTarget | null | undefined, b: AttachTarget | null | undefined): boolean {
  if (!a || !b) return false;
  if (a.kind === 'saved' || b.kind === 'saved') return a.kind === 'saved' && b.kind === 'saved' && a.matchId === b.matchId;
  return a.formLoad !== undefined && a.formLoad === b.formLoad;
}

/** Whether the match form is still the one a 'form' target was asked for. */
export function formTargetCurrent(target: AttachTarget, formLoad: number): boolean {
  return target.kind !== 'form' || target.formLoad === undefined || target.formLoad === formLoad;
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

/**
 * "Which case is this for?" lists the most recently worked cases; the search
 * box reaches every open case with no match, by title. `rows` is what the
 * sheet shows (at most `limit`), `total` how many fit.
 */
export function searchCasesToAttach<T extends { title: string }>(options: T[], query: string, limit: number): { rows: T[]; total: number; searching: boolean } {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? options.filter((record) => words.every((word) => record.title.toLowerCase().includes(word))) : options;
  return { rows: found.slice(0, limit), total: found.length, searching: words.length > 0 };
}

/** The match form as the fields a save would write, for telling whether it differs from the saved match. */
export type MatchFields = Pick<ReferralMatch, 'clientLabel' | 'levelOfCare' | 'state' | 'insurance' | 'therapies'> & {
  networkPreferences: string[];
  maxBudget: number | undefined;
  mustHaveTherapies: string[];
  population: string;
  locationPreference: string;
};

/**
 * A saved match as the fields the form holds for it (what the form shows
 * when that match is loaded and nothing is typed).
 */
export function savedMatchFields(match: ReferralMatch): MatchFields {
  const insurance = match.insurance || 'Cash pay';
  return {
    clientLabel: match.clientLabel || '',
    levelOfCare: match.levelOfCare || 'Any type',
    state: match.state || 'ANY',
    insurance,
    networkPreferences: match.networkPreferences?.length ? match.networkPreferences : ['In-network'],
    // The form holds a budget only for cash pay, so a budget saved beside
    // an insurance plan (the sample match has one) is not an unsaved change.
    maxBudget: insurance === 'Cash pay' ? match.maxBudget || undefined : undefined,
    therapies: match.therapies || [],
    mustHaveTherapies: match.mustHaveTherapies ?? defaultMustHaveNeeds(match.therapies || []),
    population: match.population || 'Any',
    locationPreference: match.locationPreference || 'No preference',
  };
}

/**
 * True when the two hold different criteria. The lists are sets: the order
 * things were ticked in is not a difference (In-network turned off and on
 * again is the same match).
 */
export function matchFieldsDiffer(form: MatchFields, saved: MatchFields): boolean {
  const set = (list: string[]) => [...list].sort();
  const key = (fields: MatchFields) => JSON.stringify([
    fields.clientLabel.trim(), fields.levelOfCare, fields.state, fields.insurance, set(fields.networkPreferences),
    fields.maxBudget ?? null, set(fields.therapies), set(fields.mustHaveTherapies), fields.population, fields.locationPreference,
  ]);
  return key(form) !== key(saved);
}

/**
 * Where the form stands against its saved match. `baseline` is what the form
 * was last loaded from or saved as; `saved` is the match as it is now (a
 * refresh may have brought a teammate's or another device's change).
 *
 * - `clean`: nothing typed, nothing changed elsewhere.
 * - `edited`: typed here, not saved yet.
 * - `follow`: changed elsewhere and nothing typed here (or the very same
 *   change typed here): the form loads the newer one.
 * - `conflict`: changed elsewhere AND typed here. The form keeps what was
 *   typed; a save asks before it writes over the newer one.
 */
export type MatchFormStanding = 'clean' | 'edited' | 'follow' | 'conflict';

export function matchFormStanding(form: MatchFields, baseline: MatchFields, saved: MatchFields): MatchFormStanding {
  const typed = matchFieldsDiffer(form, baseline);
  if (!matchFieldsDiffer(saved, baseline)) return typed ? 'edited' : 'clean';
  if (!typed) return 'follow';
  return matchFieldsDiffer(form, saved) ? 'conflict' : 'follow';
}
