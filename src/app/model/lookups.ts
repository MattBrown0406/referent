import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Partner } from '../../data';
import { rankPrograms, typesForPartner } from '../../lib/matching';
import { bedsLine } from '../../lib/beds';
import { isIndividualProfessional } from '../../lib/directory-submission';
import { credentialsForPartner } from '../../lib/CredentialsCard';
import { credentialWatchItems, programIntegrity, type ProgramIntegrity } from '../../lib/integrity';
import { useCaseAssessments } from '../../lib/level-of-care-api';
import { rescheduleNotifications } from '../../lib/notifications';
import { CaseContact } from '../../lib/cases';
import { buildCasePlacements, matchesWithoutCase } from '../../lib/case-hub';
import type { ShellStateModel } from './shell';
import type { SessionStateModel } from './session';
import type { NetworkStateModel } from './network';
import type { CaseStateModel } from './cases';
import type { ReferralStateModel } from './referrals';
import type { TodayStateModel } from './today';
import type { MatchFormStateModel } from './match';
import type { LiveDataModel } from './live';

// Worked out from the data: program integrity, ranked matches, lookups by
// id, and the referral lists.
export function useLookups(
  shellState: ShellStateModel,
  sessionState: SessionStateModel,
  networkState: NetworkStateModel,
  caseState: CaseStateModel,
  referralState: ReferralStateModel,
  todayState: TodayStateModel,
  matchFormState: MatchFormStateModel,
  liveData: LiveDataModel,
) {
  const { tab } = shellState;
  const { session, workspaceEpoch, activeUserId } = sessionState;
  const { partners, referrals, referralMatches, followUps, scorecards } = networkState;
  const { cases, activeCaseId, allCaseContacts, caseListSource } = caseState;
  const { referralSearch, referralDirectionFilter } = referralState;
  const { todayStamp } = todayState;
  const { listingBeds, credentialsNonce } = matchFormState;
  const { lastReferralByPartner, draftMatchProfile, matchCaseId, bedOptions, credentialIndex, placement } = liveData;
  const placementAvailable = placement.state.status === 'ready';
  // Level-of-care assessment (src/lib/level-of-care.ts): the open case
  // file's assessments and the match's case's, read again on every full
  // refresh. Matching reads only the CHOSEN level, as the match's level of
  // care; scores and ranking never read anything else. Online only; on a
  // server without 20261104150000 every card, note and packet line hides.
  const caseAssessments = useCaseAssessments(session?.user?.id, credentialsNonce, [activeCaseId, tab === 'match' ? matchCaseId : null], workspaceEpoch);
  const matchAssessment = tab === 'match' ? caseAssessments.currentFor(matchCaseId) : null;
  const integrityByPartner = useMemo(() => {
    const result = new Map<string, ProgramIntegrity>();
    if (credentialIndex.state.status !== 'ready') return result;
    for (const partner of partners) result.set(partner.id, programIntegrity(credentialsForPartner(credentialIndex.state.index, partner), todayStamp));
    return result;
  }, [partners, credentialIndex.state, todayStamp]);
  // The Directory list's chip: programs always; an interventionist or
  // therapist only once something is on file (no accreditation to expect).
  function directoryChipFor(partner: Partner): ProgramIntegrity | undefined {
    const integrity = integrityByPartner.get(partner.id);
    if (!integrity) return undefined;
    return integrity.onFile > 0 || !isIndividualProfessional(typesForPartner(partner)) ? integrity : undefined;
  }
  // Today's one card: programs referred to in the last 12 months whose
  // license or accreditation has expired or expires within 30 days.
  const credentialWatch = useMemo(
    () => (credentialIndex.state.status === 'ready'
      ? credentialWatchItems({ partners, referrals, integrityFor: (id) => integrityByPartner.get(id) ?? null, today: todayStamp })
      : []),
    [credentialIndex.state.status, partners, referrals, integrityByPartner, todayStamp],
  );

  function bedLineForPartner(partner: Partner): string {
    return partner.globalPartnerId ? bedsLine(listingBeds[partner.globalPartnerId]) : '';
  }

  // Hard requirements hide, the 0-100 score orders, cost then a seeded
  // rotation breaks ties (src/lib/matching.ts). Referral counts are not an
  // input: the ranker never reads inbound/outbound. With the bed filter on, a
  // confirmed 0 hides; an unknown count sorts below a confirmed open bed.
  const matches = useMemo(
    () => rankPrograms(draftMatchProfile, partners, scorecards, bedOptions),
    [draftMatchProfile, partners, scorecards, bedOptions],
  );

  // Id lookups (Today's cards, the referral list): one Map per list instead
  // of a linear find per row per render.
  const partnerById = useMemo(() => new Map(partners.map((item) => [item.id, item])), [partners]);
  const caseById = useMemo(() => new Map(cases.map((item) => [item.id, item])), [cases]);

  // Case hub (src/lib/case-hub.ts): each case's placement work in one place
  // (its saved match, "Matching" / "Referred to <program>", the newest
  // placement request), for the case file, the Cases list and Home. DISPLAY
  // ONLY: nothing here is read by the ranking.
  const casePlacements = useMemo(
    () => buildCasePlacements({
      cases,
      matches: referralMatches,
      referrals,
      requests: placementAvailable ? placement.state.requests : [],
      programName: (partnerId) => partnerById.get(partnerId)?.organization,
    }),
    [cases, referralMatches, referrals, placementAvailable, placement.state.requests, partnerById],
  );
  // Saved matches with no case (made before a match had to belong to one):
  // Home lists them to attach or remove. Only once the case list is on
  // screen, so a list that has not loaded never makes every match look
  // unattached.
  const caseListShown = Boolean(caseListSource && caseListSource.source !== 'unavailable');
  const orphanMatches = useMemo(
    () => (caseListShown ? matchesWithoutCase(referralMatches, cases) : []),
    [caseListShown, referralMatches, cases],
  );

  // A new lead's first-call alarm (notifications.ts firstCallAlarmTimes)
  // ends as soon as the lead is called or texted, which is a timeline write
  // that does not rebuild the reminders by itself. Rebuild them whenever the
  // set of first calls that should ring changes (the plan is compared before
  // anything is applied, so an unchanged plan costs nothing).
  const firstCallAlarmKey = useMemo(() => followUps
    .filter((item) => item.status === 'open' && item.kind === 'first_call' && item.dueTime)
    .map((item) => `${item.id}:${item.dueOn}:${item.dueTime}:${item.snoozedUntil || ''}:${item.caseId && caseById.get(item.caseId)?.firstTouchAt ? 'touched' : ''}`)
    .sort()
    .join('|'), [followUps, caseById]);
  const firstCallAlarmKeyRef = useRef<string | null>(null);
  useEffect(() => {
    const previous = firstCallAlarmKeyRef.current;
    firstCallAlarmKeyRef.current = firstCallAlarmKey;
    if (previous === null || previous === firstCallAlarmKey || !activeUserId) return;
    void rescheduleNotifications({ partners, referrals, referralMatches, followUps, cases }, activeUserId).catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstCallAlarmKey]);
  // The contact each case card shows (CaseRow), found once per change rather
  // than by scanning every contact for every row.
  // What a handoff's alias must not contain: the case's title and its
  // contacts' names (HandoffsSheet checks; the server checks again).
  const handoffCaseNames = useCallback((caseId: string | undefined): string[] => {
    if (!caseId) return [];
    const title = caseById.get(caseId)?.title;
    return [...(title ? [title] : []), ...allCaseContacts.filter((contact) => contact.caseId === caseId).map((contact) => contact.name)];
  }, [caseById, allCaseContacts]);
  const primaryContactByCase = useMemo(() => {
    const index = new Map<string, CaseContact>();
    for (const contact of allCaseContacts) if (contact.isPrimary && !index.has(contact.caseId)) index.set(contact.caseId, contact);
    return index;
  }, [allCaseContacts]);
  const referralById = useMemo(() => new Map(referrals.map((item) => [item.id, item])), [referrals]);
  // Referrals' "Partner activity": the five most recently referred-with.
  const recentPartnerActivity = useMemo(() => partners.slice()
    .sort((a, b) => (lastReferralByPartner[b.id] || '').localeCompare(lastReferralByPartner[a.id] || '') || a.organization.localeCompare(b.organization))
    .slice(0, 5), [partners, lastReferralByPartner]);

  // Sorted once per change to the list (it was re-sorted on every render,
  // which also re-ran the filter below each time).
  const sortedReferrals = useMemo(
    () => referrals.slice().sort((a, b) => b.date.localeCompare(a.date)),
    [referrals],
  );

  const recentReferrals = useMemo(() => sortedReferrals.slice(0, 5), [sortedReferrals]);

  const filteredReferrals = useMemo(() => {
    const needle = referralSearch.trim().toLowerCase();
    return sortedReferrals.filter((referral) => {
      if (referralDirectionFilter !== 'All' && referral.direction !== referralDirectionFilter) return false;
      if (!needle) return true;
      const partner = partnerById.get(referral.partnerId);
      return [
        referral.clientLabel,
        referral.outcome,
        referral.note,
        partner?.name,
        partner?.organization,
      ].filter(Boolean).join(' ').toLowerCase().includes(needle);
    });
  }, [sortedReferrals, referralSearch, referralDirectionFilter, partnerById]);

  return {
    placementAvailable, caseAssessments, matchAssessment, integrityByPartner, directoryChipFor, credentialWatch, bedLineForPartner, matches,
    partnerById, caseById, handoffCaseNames, primaryContactByCase, referralById, recentPartnerActivity, recentReferrals, filteredReferrals,
    casePlacements, orphanMatches,
  };
}

export type LookupsModel = ReturnType<typeof useLookups>;
