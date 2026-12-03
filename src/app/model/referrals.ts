import { makePartnerPurpose, purposeError } from '../../lib/partner-purpose';
import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { Referral, ReferralDirection, ReferralMatch } from '../../data';
import { hasFinancialRelationship } from '../../lib/matching';
import { licenseOverrideNote, type LicenseConcern } from '../../lib/integrity';
import {
  assignMatchReferral,
  createFollowUp,
  recordPlacementOutcome,
  type ReferralOutcomePatch,
  createReferral,
  createTouch,
  recordOutreachSent,
  FollowUp,
  logContactActivity,
  recordPlacementDecision,
  Snapshot,
  Touch,
  updateFollowUp,
  updatePartner,
} from '../../lib/store';
import { countUse } from '../../lib/usage';
import { caseIdForMatch } from '../../lib/case-hub';
import { blockedForSample } from '../../lib/SampleGuardNotice';
import { CaseEvent } from '../../lib/cases';
import { LIST_ROWS_SHOWN, emptyReferral } from '../constants';
import { localDateStamp, addDaysStamp } from '../helpers/dates';
import { makeId } from '../helpers/async';
import type { SessionStateModel, SnapshotSyncModel, ServerRefreshModel } from './session';
import type { NetworkStateModel } from './network';
import type { CaseStateModel, CaseFileModel } from './cases';
import type { TodayActionsModel } from './today';
import type { ShellStateModel } from './shell';
import type { PacketStateModel, PacketActionsModel } from './packets';
import type { MatchFormStateModel, MatchActionsModel } from './match';
import type { SampleStateModel } from './samples';

// The referral ledger's form, search and filters, and the outcome sheet.
export function useReferralState() {
  // Referrals > Handoffs (src/lib/HandoffsSheet.tsx).
  const [showHandoffs, setShowHandoffs] = useState(false);
  // Outcome capture sheet, opened when completing an admit-check follow-up.
  const [outcomeFollowUp, setOutcomeFollowUp] = useState<FollowUp | null>(null);
  const [outcomeAnswer, setOutcomeAnswer] = useState<'yes' | 'no' | null>(null);
  const [outcomeAdmittedOn, setOutcomeAdmittedOn] = useState('');
  const [outcomeStars, setOutcomeStars] = useState(0);
  const [outcomeNote, setOutcomeNote] = useState('');
  // Post-placement check-ins (kind 'check_in') reuse the same sheet with one
  // question: still enrolled, completed, or left before completing.
  const [outcomeStatus, setOutcomeStatus] = useState<'enrolled' | 'completed' | 'left' | null>(null);
  const [referralForm, setReferralForm] = useState(emptyReferral);
  const [referralSearch, setReferralSearch] = useState('');
  const [referralDirectionFilter, setReferralDirectionFilter] = useState<'All' | ReferralDirection>('All');
  const [referralRowLimit, setReferralRowLimit] = useState(LIST_ROWS_SHOWN);
  useEffect(() => { setReferralRowLimit(LIST_ROWS_SHOWN); }, [referralSearch, referralDirectionFilter]);

  return {
    showHandoffs, setShowHandoffs, outcomeFollowUp, setOutcomeFollowUp, outcomeAnswer, setOutcomeAnswer, outcomeAdmittedOn, setOutcomeAdmittedOn,
    outcomeStars, setOutcomeStars, outcomeNote, setOutcomeNote, outcomeStatus, setOutcomeStatus, referralForm, setReferralForm, referralSearch,
    setReferralSearch, referralDirectionFilter, setReferralDirectionFilter, referralRowLimit, setReferralRowLimit,
  };
}

export type ReferralStateModel = ReturnType<typeof useReferralState>;

// Recording what happened to a referral.
export function useOutcomeActions(
  sessionState: SessionStateModel,
  networkState: NetworkStateModel,
  caseState: CaseStateModel,
  referralState: ReferralStateModel,
  snapshotSync: SnapshotSyncModel,
  caseFile: CaseFileModel,
  serverRefresh: ServerRefreshModel,
  todayActions: TodayActionsModel,
) {
  const { activeUserId } = sessionState;
  const { partners, referrals, setReferrals, referralMatches, touches, followUps, setFollowUps, scorecards } = networkState;
  const { cases } = caseState;
  const {
    outcomeFollowUp, setOutcomeFollowUp, outcomeAnswer, setOutcomeAnswer, outcomeAdmittedOn, outcomeStars, setOutcomeStars, outcomeNote,
    setOutcomeNote, outcomeStatus, setOutcomeStatus,
  } = referralState;
  const { settleOptimisticWrite, mutationSlotAvailable } = snapshotSync;
  const { promptNextStepIfNone } = caseFile;
  const { refreshFromServer } = serverRefresh;
  const { snoozeFollowUp } = todayActions;
  function closeOutcomeSheet() {
    setOutcomeFollowUp(null);
    setOutcomeAnswer(null);
    setOutcomeStars(0);
    setOutcomeNote('');
    setOutcomeStatus(null);
  }

  // The admit question and every later check-in go through one server path
  // (record_placement_outcome): it updates the referral, completes the
  // follow-up, and creates the 7 / 30 / 90 day check-ins once for an
  // admission. Those check-ins are server-made, so a refresh follows.
  function saveOutcome() {
    const followUp = outcomeFollowUp;
    if (!followUp) return;
    const checkIn = followUp.kind === 'check_in';
    if (checkIn ? !outcomeStatus : !outcomeAnswer) return;
    if (!mutationSlotAvailable('The outcome')) return;
    const now = new Date().toISOString();
    const completed: FollowUp = { ...followUp, status: 'done', completedAt: now };
    const nextFollowUps = followUps.map((item) => (item.id === followUp.id ? completed : item));
    setFollowUps(nextFollowUps);
    let nextReferrals = referrals;
    let write: () => Promise<void>;
    let admission = false;
    if (followUp.referralId) {
      const referralId = followUp.referralId;
      const current = referrals.find((item) => item.id === referralId);
      const stars = outcomeStars > 0 ? outcomeStars : null;
      const note = outcomeNote.trim();
      let patch: ReferralOutcomePatch;
      if (checkIn) {
        const completedProgram = outcomeStatus === 'completed' ? true : outcomeStatus === 'left' ? false : null;
        patch = {
          stillEnrolled: outcomeStatus === 'enrolled',
          completed: completedProgram,
          completedOn: completedProgram ? (current?.completedOn || localDateStamp()) : null,
          familyExperience: stars,
          checkIn: true,
          ...(note ? { outcomeNote: current?.outcomeNote ? `${current.outcomeNote}\n${note}` : note } : {}),
        };
      } else if (outcomeAnswer === 'yes') {
        admission = true;
        patch = { admitted: true, admittedOn: outcomeAdmittedOn || localDateStamp(), outcome: 'Placed', familyExperience: stars, outcomeNote: note };
      } else {
        patch = { admitted: false, outcomeNote: note };
      }
      const local: Partial<Referral> = {
        ...(patch.admitted !== undefined ? { admitted: patch.admitted } : {}),
        ...(patch.admittedOn ? { admittedOn: patch.admittedOn } : {}),
        ...(patch.outcome ? { outcome: patch.outcome } : {}),
        ...(patch.familyExperience !== undefined ? { familyExperience: patch.familyExperience } : {}),
        ...(patch.outcomeNote !== undefined ? { outcomeNote: patch.outcomeNote } : {}),
        ...(patch.completed !== undefined ? { completed: patch.completed } : {}),
        ...(patch.completedOn !== undefined ? { completedOn: patch.completedOn || undefined } : {}),
        ...(patch.stillEnrolled !== undefined ? { stillEnrolled: patch.stillEnrolled } : {}),
        ...(patch.checkIn ? { lastCheckInAt: now } : {}),
      };
      nextReferrals = referrals.map((item) => (item.id === referralId ? { ...item, ...local } : item));
      setReferrals(nextReferrals);
      write = () => recordPlacementOutcome(referralId, patch, completed, activeUserId);
    } else {
      write = () => updateFollowUp(completed, activeUserId);
    }
    closeOutcomeSheet();
    void settleOptimisticWrite(
      write,
      { partners, referrals: nextReferrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        setFollowUps(followUps);
        setReferrals(referrals);
      },
      'The outcome',
    ).then((saved) => {
      if (saved) countUse('outcome_logged');
      // Pull the server-created check-ins onto Today (no-op when offline:
      // they arrive with the next successful refresh after the queue flushes).
      if (saved && admission) void refreshFromServer('pull');
      // No admission: no check-ins follow, so this may have been the case's
      // last open step.
      const outcomeCase = saved && !admission && completed.caseId ? cases.find((item) => item.id === completed.caseId) : undefined;
      if (outcomeCase) promptNextStepIfNone(outcomeCase, nextFollowUps);
    });
  }

  function outcomeNotYet() {
    // "Not yet" isn't an outcome — snooze the check-in +4 days and keep it open.
    if (!outcomeFollowUp) return;
    snoozeFollowUp(outcomeFollowUp, 4);
    closeOutcomeSheet();
  }

  return {
    closeOutcomeSheet, saveOutcome, outcomeNotYet,
  };
}

export type OutcomeActionsModel = ReturnType<typeof useOutcomeActions>;

// Logging a referral, logging a touch, and favorites.
export function useReferralActions(
  shellState: ShellStateModel,
  sessionState: SessionStateModel,
  networkState: NetworkStateModel,
  caseState: CaseStateModel,
  packetState: PacketStateModel,
  referralState: ReferralStateModel,
  matchFormState: MatchFormStateModel,
  sampleState: SampleStateModel,
  snapshotSync: SnapshotSyncModel,
  caseFile: CaseFileModel,
  matchActions: MatchActionsModel,
  packetActions: PacketActionsModel,
) {
  const { tab, setTab, matchOrigin, setMatchOrigin } = shellState;
  const { sampleIdx } = sampleState;
  const { activeUserId, afterSheetCloses } = sessionState;
  const {
    partners, setPartners, referrals, setReferrals, referralMatches, setReferralMatches, touches, setTouches, setSelectedPartner, showAddReferral,
    setShowAddReferral, activeReferralMatchId, setActiveReferralMatchId, touchPartner, setTouchPartner, touchKind, setTouchKind, touchNote,
    setTouchNote, touchPurpose, followUps, setFollowUps, scorecards,
  } = networkState;
  const { cases, setCaseEvents, activeCaseIdRef } = caseState;
  const { placementReason } = packetState;
  const { referralForm, setReferralForm } = referralState;
  const {
    selectedMatchId, matchClientLabel, setMatchClientLabel, matchType, setMatchType, matchInsurance, setMatchInsurance,
    matchNetworkPreferences, setMatchNetworkPreferences, matchState, setMatchState, matchBudget, setMatchBudget, matchTherapies, setMatchTherapies,
    matchPopulation, setMatchPopulation, matchLocationPreference, setMatchLocationPreference, matchMustHave, setMatchMustHave,
    selectedMatchIdRef, matchBaseline, setMatchBaseline,
  } = matchFormState;
  const { settleOptimisticWrite, mutationSlotAvailable } = snapshotSync;
  const { applyCaseEvent, openCase, closeCase } = caseFile;
  const {
    confirmDisclosedRelationship, licenseConcernFor, confirmLicenseConcern, buildPlacementDecision, placementRankFor, clearPendingPlacement,
  } = packetActions;
  function addReferral(disclosureConfirmed = false, licenseOverride: LicenseConcern | null = null) {
    if (!referralForm.partnerId || !referralForm.clientLabel.trim()) {
      Alert.alert('A little more detail', 'Choose a partner and add a client or family label.');
      return;
    }
    const chosenPartner = partners.find((item) => item.id === referralForm.partnerId);
    // Assign & refer to or from a sample row: nothing is assigned.
    if (activeReferralMatchId && chosenPartner && blockedForSample('send_packet', {
      partner: chosenPartner,
      match: referralMatches.find((item) => item.id === activeReferralMatchId) ?? null,
    }, sampleIdx)) return;
    if (activeReferralMatchId && chosenPartner) {
      // Assigning from a match: a pick below the top needs a reason, and a
      // program with a disclosed relationship needs one more tap.
      if (placementRankFor(activeReferralMatchId, chosenPartner.id) > 1 && !placementReason) {
        Alert.alert('One more thing', 'This program was not the top match. Choose the reason so the placement record is complete.');
        return;
      }
      if (!disclosureConfirmed && hasFinancialRelationship(chosenPartner)) {
        confirmDisclosedRelationship(chosenPartner, () => addReferral(true));
        return;
      }
    }
    // Referring a client out (Assign & refer, or an outbound referral) to a
    // program whose state license shows expired or could not be confirmed:
    // one more tap, and the referral records that it went ahead anyway.
    if (chosenPartner && !licenseOverride && (activeReferralMatchId || referralForm.direction === 'Outbound') && licenseConcernFor(chosenPartner)) {
      confirmLicenseConcern(chosenPartner, 'refer', (concern) => addReferral(disclosureConfirmed, concern));
      return;
    }
    if (!mutationSlotAvailable('The referral')) return;
    const previousReferralUi = {
      referralForm, showAddReferral, activeReferralMatchId, tab, matchOrigin,
      selectedMatchId, matchClientLabel, matchType, matchInsurance,
      matchNetworkPreferences, matchState, matchBudget, matchTherapies,
      matchMustHave, matchPopulation, matchLocationPreference, matchBaseline,
    };
    // Assign & refer (from a match): the referral is linked to the match
    // profile and its case, exactly as a packet send links it, so the case
    // file lists it and its admit answer can be recorded. "Placed" is not
    // offered on that form: admission is recorded through the admit check
    // below (record_placement_outcome), never typed onto the referral.
    const matchForReferral = activeReferralMatchId ? referralMatches.find((item) => item.id === activeReferralMatchId) || null : null;
    // A license override goes on the case timeline when there is a case,
    // otherwise on the referral's own note.
    const overrideNote = licenseOverride && chosenPartner ? licenseOverrideNote(chosenPartner.organization || chosenPartner.name, licenseOverride) : '';
    const overrideCaseId = overrideNote ? matchForReferral?.caseId : undefined;
    const referral: Referral = {
      id: makeId('r'),
      partnerId: referralForm.partnerId,
      direction: matchForReferral ? 'Outbound' : referralForm.direction,
      date: localDateStamp(),
      clientLabel: referralForm.clientLabel.trim(),
      outcome: matchForReferral && referralForm.outcome === 'Placed' ? 'Introduced' : referralForm.outcome,
      note: [referralForm.note.trim(), overrideNote && !overrideCaseId ? overrideNote : ''].filter(Boolean).join('\n'),
      ...(matchForReferral ? { matchProfileId: matchForReferral.id, caseId: matchForReferral.caseId } : {}),
    };
    const overrideEvent: CaseEvent | null = overrideCaseId ? {
      id: makeId('e'),
      caseId: overrideCaseId,
      kind: 'referral',
      body: overrideNote,
      referralId: referral.id,
      occurredAt: new Date().toISOString(),
    } : null;
    // The same "did they admit?" check the packet path sets, so Today asks
    // and the outcome lands on the referral and the partner's track record.
    const admitCheck: FollowUp | null = matchForReferral ? {
      id: makeId('f'),
      partnerId: referral.partnerId,
      referralId: referral.id,
      caseId: matchForReferral.caseId,
      title: 'Check in — did they admit?',
      dueOn: addDaysStamp(3),
      status: 'open',
      note: '',
    } : null;
    const nextReferrals = [referral, ...referrals];
    setReferrals(nextReferrals);
    const nextFollowUps = admitCheck ? [admitCheck, ...followUps] : followUps;
    if (admitCheck) setFollowUps(nextFollowUps);
    let assignedMatch: ReferralMatch | null = null;
    let nextMatches = referralMatches;
    if (activeReferralMatchId) {
      assignedMatch = matchForReferral;
      nextMatches = referralMatches.map((item) => item.id === activeReferralMatchId
        ? {
            ...item,
            clientLabel: referral.clientLabel,
            status: 'Referred' as const,
            assignedPartnerId: referral.partnerId,
            referralId: referral.id,
            updatedAt: new Date().toISOString(),
          }
        : item);
      setReferralMatches(nextMatches);
      // The match form stays on this case's match (now Referred, under the
      // label the referral was saved with); it never moves on to another
      // family's match.
      // The label is saved with the match, so it is not an unsaved change
      // (nor a change made elsewhere): the form's baseline takes it too.
      if (selectedMatchId === activeReferralMatchId) {
        setMatchClientLabel(referral.clientLabel);
        setMatchBaseline((current) => (current ? { ...current, clientLabel: referral.clientLabel } : current));
      }
    }
    const nextPartners = partners.map((partner) => partner.id === referral.partnerId
      ? {
          ...partner,
          inbound: partner.inbound + (referral.direction === 'Inbound' ? 1 : 0),
          outbound: partner.outbound + (referral.direction === 'Outbound' ? 1 : 0),
          lastContact: referral.date,
        }
      : partner);
    setPartners(nextPartners);
    if (overrideEvent) applyCaseEvent(overrideEvent);
    setShowAddReferral(false);
    setReferralForm(emptyReferral);
    // Where an assignment lands. From a case's Match screen: back on the case
    // file, whose Placement card now reads "Referred to <program>" (the file
    // opens once this sheet has closed). The Referrals tab is the landing
    // only for a referral that was not started from a case's match.
    const backToCase = activeReferralMatchId && tab === 'match' && matchForReferral ? caseIdForMatch(matchForReferral, cases) : null;
    let refused = false;
    if (backToCase) {
      setTab(matchOrigin);
      afterSheetCloses(() => { if (!refused) openCase(backToCase); });
    } else if (activeReferralMatchId) {
      setTab('referrals');
    }
    setActiveReferralMatchId(null);
    const snapshot: Snapshot = { partners: nextPartners, referrals: nextReferrals, referralMatches: nextMatches, touches, followUps: nextFollowUps, scorecards };
    // The placement record is written after the assignment it describes.
    const decision = assignedMatch && chosenPartner ? buildPlacementDecision(assignedMatch, chosenPartner, referral.id, new Date()) : null;
    clearPendingPlacement();
    // Assignment flow: referral first, then the match profile update, then
    // the admit check (queued in that order offline).
    void settleOptimisticWrite(
      async () => {
        if (assignedMatch) {
          await assignMatchReferral(referral, { ...assignedMatch, clientLabel: referral.clientLabel, status: 'Referred', assignedPartnerId: referral.partnerId, referralId: referral.id, updatedAt: new Date().toISOString() }, activeUserId);
          if (admitCheck) await createFollowUp(admitCheck, activeUserId);
          if (decision) await recordPlacementDecision(decision, activeUserId);
        } else {
          await createReferral(referral, activeUserId);
        }
        // After the referral it names (queued behind it offline). Best
        // effort: the referral stands even if the timeline entry does not.
        if (overrideEvent) {
          await logContactActivity(overrideEvent, null, activeUserId).catch(() => {
            setCaseEvents((current) => current.filter((item) => item.id !== overrideEvent.id));
          });
        }
      },
      snapshot,
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        setPartners(partners); setReferrals(referrals); setReferralMatches(referralMatches);
        if (overrideEvent) setCaseEvents((current) => current.filter((item) => item.id !== overrideEvent.id));
        if (admitCheck) setFollowUps(followUps);
        setReferralForm(previousReferralUi.referralForm);
        // The case file this assignment went back to closes again (or never
        // opens): the form comes back over the Match screen it was sent from.
        refused = true;
        if (backToCase && activeCaseIdRef.current === backToCase) closeCase();
        // The form reopens once its sheet has finished closing and nothing
        // else is up (presenting during the dismissal freezes it on iOS).
        if (previousReferralUi.showAddReferral) afterSheetCloses(() => setShowAddReferral(true));
        setActiveReferralMatchId(previousReferralUi.activeReferralMatchId);
        // Back to the screen it was sent from, with the same Back target:
        // an assignment moved to Referrals, and setTab alone would record
        // Referrals as the tab Match was opened over.
        setTab(previousReferralUi.tab);
        if (previousReferralUi.tab === 'match') setMatchOrigin(previousReferralUi.matchOrigin);
        // The form goes back to how it was only while it is still on the
        // match it was on when the referral was sent: another match opened
        // meanwhile is never given this one's id or fields.
        if (selectedMatchIdRef.current === previousReferralUi.selectedMatchId) {
          setMatchClientLabel(previousReferralUi.matchClientLabel);
          setMatchType(previousReferralUi.matchType);
          setMatchInsurance(previousReferralUi.matchInsurance);
          setMatchNetworkPreferences(previousReferralUi.matchNetworkPreferences);
          setMatchState(previousReferralUi.matchState);
          setMatchBudget(previousReferralUi.matchBudget);
          setMatchTherapies(previousReferralUi.matchTherapies);
          setMatchMustHave(previousReferralUi.matchMustHave);
          setMatchPopulation(previousReferralUi.matchPopulation);
          setMatchLocationPreference(previousReferralUi.matchLocationPreference);
          setMatchBaseline(previousReferralUi.matchBaseline);
        }
      },
      'The referral',
    ).then((saved) => {
      if (saved) countUse('referral_logged');
    });
  }

  async function saveTouch() {
    if (!touchPartner) return;
    if (!mutationSlotAvailable('The touch')) return;
    const now = new Date();
    const issue = purposeError(touchPurpose, now);
    if (issue) { Alert.alert('Check the reminder', issue); return; }
    const next = makePartnerPurpose(touchPurpose, touchPartner.id, makeId('f'), activeUserId, now);
    const nextFollowUps = next ? [next, ...followUps] : followUps;
    if (next) setFollowUps(nextFollowUps);
    const touch: Touch = {
      id: makeId('t'),
      partnerId: touchPartner.id,
      kind: touchKind,
      note: touchNote.trim(),
      occurredAt: now.toISOString(),
    };
    const nextTouches = [touch, ...touches];
    setTouches(nextTouches);
    // Reflect last contact locally right away; the server trigger keeps
    // partners.last_contact_at in sync for the canonical value.
    const todayStamp = localDateStamp();
    const nextPartners = partners.map((partner) => partner.id === touchPartner.id
      ? { ...partner, lastContact: todayStamp }
      : partner);
    setPartners(nextPartners);
    setSelectedPartner((current) => current?.id === touchPartner.id ? { ...current, lastContact: todayStamp } : current);
    const saved = await settleOptimisticWrite(
      () => next ? recordOutreachSent(null, next, null, touch, activeUserId) : createTouch(touch, activeUserId),
      { partners: nextPartners, referrals, referralMatches, touches: nextTouches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => { if (next) setFollowUps(followUps); setTouches(touches); setPartners(partners); setSelectedPartner((current) => current?.id === touch.partnerId ? partners.find((item) => item.id === touch.partnerId) || current : current); },
      'The touch',
    );
    if (saved) setTouchPartner(current => current?.id === touch.partnerId ? null : current);
  }

  function toggleFavorite(id: string) {
    const target = partners.find((partner) => partner.id === id);
    if (!target) return;
    if (!mutationSlotAvailable('The favorite change')) return;
    const updated = { ...target, favorite: !target.favorite };
    const nextPartners = partners.map((partner) => partner.id === id ? updated : partner);
    setPartners(nextPartners);
    setSelectedPartner((current) => current?.id === id ? { ...current, favorite: !current.favorite } : current);
    void settleOptimisticWrite(
      () => updatePartner(updated, activeUserId),
      { partners: nextPartners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => { setPartners(partners); setSelectedPartner((current) => current?.id === id ? target : current); },
      'The favorite change',
    );
  }

  return {
    addReferral, saveTouch, toggleFavorite,
  };
}

export type ReferralActionsModel = ReturnType<typeof useReferralActions>;
