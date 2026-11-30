import { useEffect, useRef, useState } from 'react';
import { Alert, BackHandler, TextInput } from 'react-native';
import {
  ClientPopulation,
  InsuranceNetworkPreference,
  insuranceProvidersForState,
  LocationPreference,
  nationalInsuranceProviders,
  Partner,
  ReferralDirection,
  ReferralMatch,
  stateOptions,
  therapyOptions,
} from '../../data';
import { defaultMustHaveNeeds, placementCandidates, scoreProgram, trackRecordPrior } from '../../lib/matching';
import { type BedFor } from '../../lib/beds';
import { overlayOpen } from '../../lib/overlay';
import { IS_WEB } from '../../lib/web-layout';
import {
  caseIdForMatch, formTargetCurrent, matchFieldsDiffer, matchForCase, matchFormStanding, matchLabelFromCaseTitle, savedMatchFields, type AttachReason,
  type MatchFields,
} from '../../lib/case-hub';
import type { LevelOfCareSeed } from '../../lib/LevelOfCareSheet';
import { type CardReading } from '../../lib/card-reading';
import { type ListingBedsStatus } from '../../lib/directory';
import { parseWholeDollars } from '../../lib/business';
import { familyCostCardLine } from '../../lib/family-cost';
import { type PlacementSheetRequest } from '../../lib/PlacementRequestSheet';
import { type CompareChoice } from '../../lib/PlacementCompare';
import { type PlacementRequest, type PlacementRequestView } from '../../lib/placement-requests';
import { type PlacementLevel } from '../../lib/level-of-care';
import { matchFromAssessment } from '../../lib/assessment-match';
import type { Answers } from '../../lib/assessment-schema';
import { deleteMatchProfile, saveMatchWithCase } from '../../lib/store';
import { caseIsSample, matchIsSample } from '../../lib/sample-data';
import { blockedForSample } from '../../lib/SampleGuardNotice';
import { countUse } from '../../lib/usage';
import { CaseRecord } from '../../lib/cases';
import { emptyReferral } from '../constants';
import { makeId } from '../helpers/async';
import type { AttachCaseRequest, AttachCaseTarget } from '../types';
import { partnerTypeLabel } from '../helpers/partners';
import type { ShellStateModel } from './shell';
import type { SessionStateModel, SnapshotSyncModel } from './session';
import type { NetworkStateModel } from './network';
import type { CaseStateModel, CaseFileModel } from './cases';
import type { BenefitsStateModel } from './benefits';
import type { PacketStateModel } from './packets';
import type { ReferralStateModel } from './referrals';
import type { SampleStateModel } from './samples';
import type { LookupsModel } from './lookups';

// The match form, the bed filter, and the placement and assessment sheets.
export function useMatchFormState() {
  const [showMatchExplanation, setShowMatchExplanation] = useState(false);
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(null);
  const selectedMatchIdRef = useRef<string | null>(null);
  selectedMatchIdRef.current = selectedMatchId;
  // The Match form as last loaded from a profile, and as on screen now: equal
  // means nothing was typed since (launch then loads the server's version).
  const appliedMatchFormRef = useRef('');
  const currentMatchFormRef = useRef('');
  // Every load into the form (a profile picked, a new match started, launch):
  // a load that leaves the form looking the same still counts as a choice.
  const matchFormLoadsRef = useRef(0);
  const [matchClientLabel, setMatchClientLabel] = useState('');
  const [matchType, setMatchType] = useState('Any type');
  const [matchInsurance, setMatchInsurance] = useState('Cash pay');
  const [matchNetworkPreferences, setMatchNetworkPreferences] = useState<InsuranceNetworkPreference[]>(['In-network']);
  const [matchState, setMatchState] = useState('ANY');
  const [matchBudget, setMatchBudget] = useState('');
  const [matchTherapies, setMatchTherapies] = useState<string[]>([]);
  // Matching integrity: who the client is, where the family wants care, and
  // which selected needs are must-haves (hide a program) versus preferred
  // (score it). MAT is must-have by default when selected.
  const [matchPopulation, setMatchPopulation] = useState<ClientPopulation>('Any');
  const [matchLocationPreference, setMatchLocationPreference] = useState<LocationPreference>('No preference');
  const [matchMustHave, setMatchMustHave] = useState<string[]>([]);
  // "Has a bed for": off by default. When turned on, the client's population
  // picks men / women; the clinician can change it. Live counts come from
  // each linked directory listing (src/lib/beds.ts), never from the partner.
  const [bedFilterOn, setBedFilterOn] = useState(false);
  const [bedFor, setBedFor] = useState<BedFor>('any');
  const [listingBeds, setListingBeds] = useState<Record<string, ListingBedsStatus>>({});
  // Program Integrity Watch: bumped by every full refresh so credentials
  // (online only, never cached) are read again with everything else.
  const [credentialsNonce, setCredentialsNonce] = useState(0);
  // Placement Request: the "Ask programs" sheet, the answers screen, and a
  // program chosen there, handed to Assign & refer / Send packet once the
  // answers screen has closed. Answers never change the ranking.
  const [placementSheet, setPlacementSheet] = useState<PlacementSheetRequest | null>(null);
  const [placementCompareId, setPlacementCompareId] = useState<string | null>(null);
  const [pendingPlacementChoice, setPendingPlacementChoice] = useState<{ matchId: string; partnerId: string; choice: CompareChoice } | null>(null);
  // Level-of-care assessment: the case whose assessment sheet is showing,
  // inside the case file's own sheet (CaseDetailModal swaps its contents).
  // The sheet's guarded "back" for the Modal's onRequestClose.
  const [assessmentCaseId, setAssessmentCaseId] = useState<string | null>(null);
  // The family assessment on a case (src/lib/FamilyAssessmentSheet.tsx), and
  // the head start it gives the level-of-care sheet when opened from it.
  const [familyAssessmentCaseId, setFamilyAssessmentCaseId] = useState<string | null>(null);
  const [levelOfCareSeed, setLevelOfCareSeed] = useState<LevelOfCareSeed | null>(null);
  // What "See matches from these answers" filled in on the Match form, shown above it until another match loads.
  const [matchFromAnswers, setMatchFromAnswers] = useState<{ caseId: string; used: string[]; toCheck: string[] } | null>(null);
  const assessmentBackRef = useRef<() => void>(() => setAssessmentCaseId(null));
  // The family assessment sheet's card reading arrives after a wait: it is
  // handed to the newest render's handler, which checks the case is still
  // the one open and reads the plan as it is now.
  const cardReadRef = useRef<(caseId: string, reading: CardReading) => void>(() => undefined);
  const matchClientLabelRef = useRef<TextInput>(null);
  // Case hub (src/lib/case-hub.ts): a saved match belongs to a case. "Which
  // case is this for?" (AttachCaseSheet) is up while this is set.
  const [attachCase, setAttachCase] = useState<AttachCaseRequest | null>(null);
  // "New case" picked there: the match waiting for the case being typed. It
  // is taken when that form is saved and dropped when it is cancelled.
  const attachAfterNewCaseRef = useRef<AttachCaseTarget | null>(null);
  // Attaching after a new case has saved runs in the newest render (the
  // match form may have changed while the case was saving).
  const attachMatchRef = useRef<(target: AttachCaseTarget, caseId: string) => void>(() => undefined);
  // Program answers opened from a case file: the case to reopen when the
  // answers close.
  const compareReturnCaseRef = useRef<string | null>(null);
  // What the form was last loaded from or saved as, for a saved match (its
  // fields only). "Changes not saved yet" means the form differs from this;
  // a saved match that differs from it was changed elsewhere since (a
  // teammate, another device). applyMatchToForm sets it with the form.
  const [matchBaseline, setMatchBaseline] = useState<MatchFields | null>(null);

  return {
    showMatchExplanation, setShowMatchExplanation, selectedMatchId, setSelectedMatchId, selectedMatchIdRef, appliedMatchFormRef, currentMatchFormRef,
    matchFormLoadsRef, matchClientLabel, setMatchClientLabel, matchType, setMatchType, matchInsurance, setMatchInsurance, matchNetworkPreferences,
    setMatchNetworkPreferences, matchState, setMatchState, matchBudget, setMatchBudget, matchTherapies, setMatchTherapies, matchPopulation,
    setMatchPopulation, matchLocationPreference, setMatchLocationPreference, matchMustHave, setMatchMustHave, bedFilterOn, setBedFilterOn, bedFor,
    setBedFor, listingBeds, setListingBeds, credentialsNonce, setCredentialsNonce, placementSheet, setPlacementSheet, placementCompareId,
    setPlacementCompareId, pendingPlacementChoice, setPendingPlacementChoice, assessmentCaseId, setAssessmentCaseId, familyAssessmentCaseId,
    setFamilyAssessmentCaseId, levelOfCareSeed, setLevelOfCareSeed, matchFromAnswers, setMatchFromAnswers, assessmentBackRef, cardReadRef,
    matchClientLabelRef, attachCase, setAttachCase, attachAfterNewCaseRef, attachMatchRef, compareReturnCaseRef, matchBaseline, setMatchBaseline,
  };
}

export type MatchFormStateModel = ReturnType<typeof useMatchFormState>;

// The match form and saved matches, asking programs about a placement,
// starting a match from a case file or as a Quick match, and giving a match
// its case.
export function useMatchActions(
  shellState: ShellStateModel,
  sessionState: SessionStateModel,
  networkState: NetworkStateModel,
  caseState: CaseStateModel,
  benefitsState: BenefitsStateModel,
  packetState: PacketStateModel,
  referralState: ReferralStateModel,
  matchFormState: MatchFormStateModel,
  sampleState: SampleStateModel,
  snapshotSync: SnapshotSyncModel,
  caseFile: CaseFileModel,
  lookups: LookupsModel,
) {
  const { tab, setTab, matchOrigin, anySheetOpenRef, screenOpenings } = shellState;
  const { activeUserId, afterSheetCloses } = sessionState;
  const {
    partners, referrals, setReferrals, referralMatches, setReferralMatches, touches, selectedPartner, setSelectedPartner, setShowAddReferral,
    setActiveReferralMatchId, followUps, scorecards,
  } = networkState;
  const { cases, setCases, allCaseContacts, pendingCaseMatchId, setPendingCaseMatchId } = caseState;
  const { benefitsByCase, familyCostFor } = benefitsState;
  const { setPendingPlacement, setPlacementReason, setPlacementReasonNote } = packetState;
  const { setReferralForm } = referralState;
  const {
    selectedMatchId, setSelectedMatchId, matchClientLabel, setMatchClientLabel, matchType, setMatchType, matchInsurance, setMatchInsurance,
    matchNetworkPreferences, setMatchNetworkPreferences, matchState, setMatchState, matchBudget, setMatchBudget, matchTherapies, setMatchTherapies,
    matchPopulation, setMatchPopulation, matchLocationPreference, matchMustHave, setMatchMustHave, setPlacementSheet, setPlacementCompareId,
    setPendingPlacementChoice, setMatchFromAnswers, matchClientLabelRef, attachCase, setAttachCase, attachMatchRef, compareReturnCaseRef,
    selectedMatchIdRef, matchFormLoadsRef, matchBaseline, setMatchBaseline,
  } = matchFormState;
  const { sampleIdx } = sampleState;
  const { settleOptimisticWrite, mutationSlotAvailable, applyMatchToForm } = snapshotSync;
  const { closeCase, openCase } = caseFile;
  const { caseAssessments, integrityByPartner, matches, partnerById, caseById } = lookups;
  const activeReferralMatches = referralMatches.filter((item) => item.status === 'Matching' || item.status === 'Referred');

  // ─── Case hub ────────────────────────────────────────────────────────────
  // Match is a screen, not a tab. It opens for a case ("Find programs" on the
  // case file) or as a Quick match from Home, and its Back returns to the
  // case (reopened) or to the tab it was opened over.

  // The saved match on the form, and the case the form's match is for: the
  // saved match's case, else the case "Find programs" started from.
  const selectedSavedMatch = selectedMatchId ? referralMatches.find((item) => item.id === selectedMatchId) : undefined;
  const formCaseId = (selectedSavedMatch ? caseIdForMatch(selectedSavedMatch, cases) : null) || pendingCaseMatchId || null;
  const matchCase = formCaseId ? caseById.get(formCaseId) ?? null : null;
  // Sample workspace (docs/SAMPLE_WORKSPACE.md): what the form's match is
  // about, for the guards. Nothing is sent, asked or assigned for a sample
  // match, a sample case or a sample program (the server refuses it too).
  const formSampleTarget = { match: selectedSavedMatch ?? null, case: matchCase };
  // The form against its saved match (matchFormStanding, src/lib/case-hub.ts).
  // The baseline is what the form was last loaded from or saved as, so a
  // match changed on another device or by a teammate (a refresh brings it)
  // never makes an untouched form read as edited.
  const formFields: MatchFields = {
    clientLabel: matchClientLabel,
    levelOfCare: matchType as ReferralMatch['levelOfCare'],
    state: matchState,
    insurance: matchInsurance,
    networkPreferences: matchNetworkPreferences,
    maxBudget: matchInsurance === 'Cash pay' ? parseWholeDollars(matchBudget) || undefined : undefined,
    therapies: matchTherapies,
    mustHaveTherapies: matchMustHave.filter((need) => matchTherapies.includes(need)),
    population: matchPopulation,
    locationPreference: matchLocationPreference,
  };
  const savedFields = selectedSavedMatch ? savedMatchFields(selectedSavedMatch) : null;
  const formStanding = savedFields ? matchFormStanding(formFields, matchBaseline ?? savedFields, savedFields) : 'clean';
  // Criteria typed since the match was loaded or saved. They stay on the
  // form when the practitioner goes Back and comes in again from the same case.
  const matchFormEdited = formStanding === 'edited' || formStanding === 'conflict';
  // ...and the saved match was changed elsewhere meanwhile: the form keeps
  // what was typed, the screen says so, and a save asks before it writes
  // over the newer one.
  const matchChangedElsewhere = formStanding === 'conflict';
  // Read by the prompts below, which can run from an older render's handler.
  const unsavedEditsRef = useRef(false);
  unsavedEditsRef.current = matchFormEdited;

  // A new match not saved yet (a case's, or a quick match) has no saved copy
  // to compare with. Its starting point is the form as first shown after it
  // was set up (applyMatchToForm counts every load): blank, or the case's
  // hints. All the setters of one handler land in one render, so the hints
  // (initials label, state, insurance, budget, answers) are part of it. It is
  // taken once that render is on screen; until then nothing reads as typed.
  const newFormBaselineRef = useRef<{ load: number; fields: MatchFields } | null>(null);
  useEffect(() => {
    if (newFormBaselineRef.current?.load === matchFormLoadsRef.current) return;
    newFormBaselineRef.current = { load: matchFormLoadsRef.current, fields: formFields };
  });
  const newFormBaseline = newFormBaselineRef.current;
  const newFormEdited = !selectedMatchId && Boolean(
    newFormBaseline && newFormBaseline.load === matchFormLoadsRef.current && matchFieldsDiffer(formFields, newFormBaseline.fields),
  );
  const newEditsRef = useRef(false);
  newEditsRef.current = newFormEdited;
  // The form load a match start was last counted for: Quick match coming
  // back to the quick match being worked on is not another start.
  const countedStartLoadRef = useRef(-1);

  // Changed elsewhere with nothing typed here: the form follows the saved
  // match, wherever the newer copy came from (a refresh, a live update), so
  // old criteria are never shown as the match or written back over it.
  useEffect(() => {
    if (formStanding === 'follow' && selectedSavedMatch) applyMatchToForm(selectedSavedMatch);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formStanding, selectedSavedMatch]);

  // Back on the Match screen: the case file of the match on screen, opened
  // again over the tab Match came from; with no case, just that tab. A new
  // match not saved yet, and a quick match, stay on the form as typed.
  // Changes to a saved match that were not saved: Back asks first (Save,
  // Don't save, Cancel). So does every other way of putting a different
  // match on the form (keepOrDropEdits below): Quick match, Find programs
  // on another case, a program chosen for another case's request. They are
  // never dropped without asking. Leaving by a tab keeps them on the form.
  function closeMatchScreen() {
    if (matchFormEdited) {
      Alert.alert('Save your changes?', 'You changed this match and did not save it.', [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Don’t save', style: 'destructive', onPress: () => { undoMatchEdits(); leaveMatchScreen(true); } },
        { text: 'Save', onPress: () => { void saveCurrentReferralMatch().then((saved) => { if (saved) leaveMatchScreen(true); }); } },
      ]);
      return;
    }
    leaveMatchScreen(false);
  }

  // `afterAlert`: the case file presents once the alert has gone away.
  function leaveMatchScreen(afterAlert: boolean) {
    const backToCase = matchCase?.id ?? null;
    setTab(matchOrigin);
    if (!backToCase) return;
    if (afterAlert) afterSheetCloses(() => openCase(backToCase));
    else openCase(backToCase);
  }

  // Another match is about to replace the one on the form. With changes to
  // a saved match that were not saved, ask first: Save, Don't save, or stay.
  // True means it asked, and `go` runs (in the newest render) once the
  // changes are saved or given up; false means there is nothing to lose and
  // the caller goes on. `targetMatchId`: the match about to load (null for a
  // blank form); the same match staying on the form loses nothing.
  // `targetCaseId`: the case a new (blank) form is for, null for a quick match.
  // A new match not saved yet with criteria typed is asked about too
  // (askDropNewMatch below), unless the same new match stays on the form.
  function keepOrDropEdits(targetMatchId: string | null, go: () => void, targetCaseId: string | null = null): boolean {
    const onForm = selectedMatchIdRef.current;
    if (!onForm && newEditsRef.current) return askDropNewMatch(targetMatchId, targetCaseId, go);
    if (!unsavedEditsRef.current || !onForm || onForm === targetMatchId) return false;
    Alert.alert('Save your changes?', 'You changed the match that is open and did not save it.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Don’t save', style: 'destructive', onPress: () => { latestRef.current.undoMatchEdits(); unsavedEditsRef.current = false; go(); } },
      {
        text: 'Save',
        onPress: () => {
          void latestRef.current.saveCurrentReferralMatch().then((saved) => {
            if (!saved) return;
            unsavedEditsRef.current = false;
            go();
          });
        },
      },
    ]);
    return true;
  }

  // A new match not saved yet, with criteria typed, about to be replaced:
  // coming back to the same one (its case's Find programs, or Quick match on
  // a quick match) keeps it as typed. Anything else asks first: Cancel, or
  // Don't save. Save is not offered (a quick match has no case to save to);
  // Cancel leaves it on the form to save from the Match screen.
  function askDropNewMatch(targetMatchId: string | null, targetCaseId: string | null, go: () => void): boolean {
    if (targetMatchId === null && targetCaseId === pendingCaseMatchId) return false;
    const what = pendingCaseMatchId ? `The new match for ${matchCase?.title || 'this case'}` : 'The quick match you were working on';
    Alert.alert('Discard the new match?', `${what} has not been saved. To keep it, tap Cancel and save it first.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Don’t save',
        style: 'destructive',
        // Cleared now, so nothing asks about it again on the way (a prompt
        // further on, such as "Update the saved match?", included).
        onPress: () => { newEditsRef.current = false; applyMatchToForm(null); go(); },
      },
    ]);
    return true;
  }

  // Quick match on Home: the same screen with no case attached. A quick
  // match still being worked on stays as it was; anything else on the form
  // (a case's match) is cleared first, after asking about changes to it
  // that were not saved. Only a fresh form is a match started: one cleared
  // here, or a blank one not counted yet (never each time Quick match is
  // opened again on the same quick match).
  function openQuickMatch() {
    if (keepOrDropEdits(null, () => latestRef.current.openQuickMatch())) return;
    if (selectedMatchId || pendingCaseMatchId) applyMatchToForm(null);
    if (countedStartLoadRef.current !== matchFormLoadsRef.current) {
      countedStartLoadRef.current = matchFormLoadsRef.current;
      countUse('match_started');
    }
    setTab('match');
  }

  // "Start over" on a quick match: a blank form, as a new match starts.
  function clearQuickMatch() {
    startNewReferralMatch();
  }

  // Put the saved match back on the form, dropping the changes not saved.
  function undoMatchEdits() {
    if (selectedSavedMatch) applyMatchToForm(selectedSavedMatch);
  }

  // "Which case is this for?" One sheet at a time: it waits for a sheet that
  // is closing.
  function openAttachCase(target: AttachCaseTarget, reason: AttachReason) {
    // The match on the form is the one on it now: a case made for it later
    // (a New case draft that waited for its retry) is not attached to
    // whatever the form holds by then.
    const asked: AttachCaseTarget = target.kind === 'form' ? { kind: 'form', formLoad: matchFormLoadsRef.current } : target;
    const request: AttachCaseRequest = { target: asked, reason, caseId: null };
    if (anySheetOpenRef.current || overlayOpen()) {
      afterSheetCloses(() => setAttachCase(request));
      return;
    }
    setAttachCase(request);
  }

  // Sending a packet, assigning, or asking programs needs the match's case
  // first. With none, the sheet says why and the step stops there.
  function requireMatchCase(reason: AttachReason): boolean {
    if (formCaseId) return true;
    openAttachCase({ kind: 'form' }, reason);
    return false;
  }

  // Give a match its case. The match on the form is saved with it (the usual
  // save); a saved match that had none (older data) is written again with
  // the case, the same write a match started from a case file uses.
  // A match that has a case by now keeps it, and a case that has a match by
  // now is not given a second one: either can change while a new case saves.
  function attachMatchToCase(target: AttachCaseTarget, caseId: string) {
    const record = cases.find((item) => item.id === caseId);
    if (!record) return;
    // Asked for a form that has been replaced since (another match loaded,
    // or the form cleared): what is on it now is not the match the case was
    // made for, so nothing is attached. The case itself is saved.
    if (!formTargetCurrent(target, matchFormLoadsRef.current)) {
      Alert.alert('Case saved', `${record.title} was saved. The match it was started for is no longer on the screen, so no match was saved to it. Open the case and tap Find programs.`);
      return;
    }
    const match = target.kind === 'saved' ? referralMatches.find((item) => item.id === target.matchId) : selectedSavedMatch;
    if (target.kind === 'saved' ? !match || Boolean(caseIdForMatch(match, cases)) : Boolean(formCaseId)) return;
    const caseMatch = matchForCase(record, referralMatches);
    if (caseMatch && caseMatch.id !== match?.id) {
      Alert.alert('This case already has a match', `Open ${record.title} and tap Find programs to work on its match.`);
      return;
    }
    // A sample case and a real match are never linked (nor the reverse). The
    // sheet does not list such a case; this is the same rule for a case
    // picked any other way.
    if (caseIsSample(record, sampleIdx) !== Boolean(match && matchIsSample(match, sampleIdx))) {
      Alert.alert('Sample data', 'A sample case and one of your own matches cannot be joined. Pick one of your own cases, or start a new case.');
      return;
    }
    if (target.kind === 'form') {
      void saveCurrentReferralMatch(caseId);
      return;
    }
    if (!match) return;
    if (!mutationSlotAvailable('The match')) return;
    const now = new Date().toISOString();
    const attached: ReferralMatch = { ...match, caseId, updatedAt: now };
    const previousMatches = referralMatches;
    const previousCases = cases;
    const nextMatches = previousMatches.map((item) => (item.id === match.id ? attached : item));
    const nextCases = previousCases.map((item) => (item.id === caseId ? { ...item, matchProfileId: match.id, updatedAt: now } : item));
    setReferralMatches(nextMatches);
    setCases(nextCases);
    void settleOptimisticWrite(
      () => saveMatchWithCase(attached, caseId, activeUserId),
      { partners, referrals, referralMatches: nextMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches: previousMatches, touches, followUps, scorecards },
      () => {
        setReferralMatches(previousMatches);
        setCases(previousCases);
      },
      'The match',
    );
  }
  attachMatchRef.current = attachMatchToCase;

  // "Attach" on the sheet, with a case picked.
  function confirmAttachCase() {
    const request = attachCase;
    if (!request?.caseId) return;
    setAttachCase(null);
    attachMatchToCase(request.target, request.caseId);
  }

  // Program answers from the case file: the file closes (one sheet at a
  // time), the answers open, and closing them brings the file back.
  function openCaseAnswers(caseId: string, requestId: string) {
    closeCase();
    afterSheetCloses(() => {
      compareReturnCaseRef.current = caseId;
      setPlacementCompareId(requestId);
    });
  }

  function closePlacementCompare() {
    const backToCase = compareReturnCaseRef.current;
    compareReturnCaseRef.current = null;
    setPlacementCompareId(null);
    if (backToCase) afterSheetCloses(() => openCase(backToCase));
  }

  // Match is a full screen, not a sheet: Android's back button, and Escape
  // in a browser, are its Back while no sheet, picker or dialog is up.
  const closeMatchScreenRef = useRef(closeMatchScreen);
  closeMatchScreenRef.current = closeMatchScreen;
  // The newest render's actions, for a prompt answered later: by then the
  // saved matches and the form may have changed.
  const latestRef = useRef({ undoMatchEdits, saveCurrentReferralMatch, openQuickMatch, startMatchForCase, startMatchFromAssessment, choosePlacementProgram });
  latestRef.current = { undoMatchEdits, saveCurrentReferralMatch, openQuickMatch, startMatchForCase, startMatchFromAssessment, choosePlacementProgram };
  useEffect(() => {
    if (tab !== 'match') return undefined;
    const goBack = () => {
      if (anySheetOpenRef.current || overlayOpen()) return false;
      closeMatchScreenRef.current();
      return true;
    };
    if (!IS_WEB) {
      const hardwareBack = BackHandler.addEventListener('hardwareBackPress', goBack);
      return () => hardwareBack.remove();
    }
    if (typeof document === 'undefined') return undefined;
    // On key up, as the browser's sheets close on Escape: a dropdown or a
    // dialog that is up takes the key (it is still in the page here), and
    // the case file this Back opens is not closed by the same key press.
    const onEscape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      if (document.querySelector('[aria-modal="true"]')) return;
      goBack();
    };
    document.addEventListener('keyup', onEscape);
    return () => document.removeEventListener('keyup', onEscape);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  function loadReferralMatch(referralMatch: ReferralMatch) {
    applyMatchToForm(referralMatch);
  }

  // Needs and must-haves move together: a need that leaves the selection
  // leaves the must-have list, and a newly selected MAT starts as must-have.
  function updateMatchTherapies(next: string[]) {
    setMatchMustHave((current) => [
      ...current.filter((need) => next.includes(need)),
      ...defaultMustHaveNeeds(next.filter((need) => !matchTherapies.includes(need) && !current.includes(need))),
    ]);
    setMatchTherapies(next);
  }

  function toggleMustHave(need: string) {
    setMatchMustHave((current) => (current.includes(need) ? current.filter((item) => item !== need) : [...current, need]));
  }

  function toggleMatchNetworkPreference(preference: InsuranceNetworkPreference) {
    setMatchNetworkPreferences((current) => {
      if (!current.includes(preference)) return [...current, preference];
      if (current.length === 1) return current;
      return current.filter((item) => item !== preference);
    });
  }

  function startNewReferralMatch() {
    countUse('match_started');
    applyMatchToForm(null);
    countedStartLoadRef.current = matchFormLoadsRef.current; // Quick match coming back to it is not another start
    requestAnimationFrame(() => matchClientLabelRef.current?.focus());
  }

  function removeReferralMatch(item: ReferralMatch) {
    Alert.alert(
      'Remove from active matches?',
      `This removes ${item.clientLabel}'s saved matching criteria. Existing case and referral records will not be deleted.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: () => {
            if (!mutationSlotAvailable('The match removal')) return;
            const previousMatches = referralMatches;
            const previousCases = cases;
            const previousReferrals = referrals;
            const nextMatches = previousMatches.filter((match) => match.id !== item.id);
            const nextCases = previousCases.map((record) => record.matchProfileId === item.id ? { ...record, matchProfileId: undefined } : record);
            const nextReferrals = previousReferrals.map((referral) => referral.matchProfileId === item.id ? { ...referral, matchProfileId: undefined } : referral);
            setReferralMatches(nextMatches);
            setCases(nextCases);
            setReferrals(nextReferrals);
            // The match on screen is gone: the form clears (never another
            // family's match) and the Match screen goes back to the case.
            let clearedFormLoad: number | null = null;
            if (selectedMatchId === item.id) {
              const leaveTo = tab === 'match' ? (item.caseId && caseById.has(item.caseId) ? item.caseId : null) : undefined;
              applyMatchToForm(null);
              if (leaveTo !== undefined) {
                setTab(matchOrigin);
                // The case file presents once this alert has gone away.
                if (leaveTo) afterSheetCloses(() => openCase(leaveTo));
              }
              clearedFormLoad = matchFormLoadsRef.current;
            }
            void settleOptimisticWrite(
              () => deleteMatchProfile(item.id, activeUserId),
              { partners, referrals: nextReferrals, referralMatches: nextMatches, touches, followUps, scorecards },
              { partners, referrals: previousReferrals, referralMatches: previousMatches, touches, followUps, scorecards },
              () => {
                setReferralMatches(previousMatches);
                setCases(previousCases);
                setReferrals(previousReferrals);
                // The match goes back on the form only if this removal
                // cleared it and nothing else has been put on it since.
                if (clearedFormLoad !== null && matchFormLoadsRef.current === clearedFormLoad) loadReferralMatch(item);
              },
              'The match removal',
            );
          },
        },
      ],
    );
  }

  // The saved match was changed elsewhere and this form was changed too:
  // which one stays is the practitioner's call, asked before anything is
  // written. Resolves once the alert has gone away (a sheet may follow).
  function askWhichMatchVersion(): Promise<'mine' | 'newer' | 'cancel'> {
    return new Promise((resolve) => {
      const answer = (choice: 'mine' | 'newer' | 'cancel') => () => afterSheetCloses(() => resolve(choice), { ifScreenBusy: 'ignore' });
      Alert.alert(
        'Changed elsewhere',
        'This match was changed elsewhere since you opened it. Save your version over it?',
        [
          { text: 'Cancel', style: 'cancel', onPress: answer('cancel') },
          { text: 'Use the newer one', onPress: answer('newer') },
          { text: 'Save mine', onPress: answer('mine') },
        ],
        { onDismiss: answer('cancel') },
      );
    });
  }

  // A match is always saved to a case. `attachCaseId` is the case picked on
  // "Which case is this for?"; with no case at all (a Quick match), that
  // sheet opens and nothing is saved yet. `overNewer`: the practitioner has
  // just said to save this version over a newer one.
  async function saveCurrentReferralMatch(attachCaseId?: string, overNewer = false): Promise<ReferralMatch | null> {
    const existing = referralMatches.find((item) => item.id === selectedMatchId);
    // A case the match already has always wins: attaching never moves a
    // match from one case to another. Otherwise a match started from a case
    // file (Find programs) inherits that case, and a quick match takes the
    // case picked for it.
    const linkedCaseId = (existing ? caseIdForMatch(existing, cases) : null) || pendingCaseMatchId || attachCaseId;
    if (!linkedCaseId) {
      openAttachCase({ kind: 'form' }, 'save');
      return null;
    }
    // Attached with no label typed: initials from the case's title, as a
    // match started from the case file gets (never the title: the label is
    // printed in the packet).
    const clientLabel = matchClientLabel.trim() || (attachCaseId === linkedCaseId ? matchLabelFromCaseTitle(caseById.get(linkedCaseId)?.title || '') : '');
    if (!clientLabel) {
      Alert.alert('Name this match', 'Add a private client or family label so you can return to it later.');
      return null;
    }
    // Changed elsewhere since it was opened, and changed here too: this save
    // would write the older criteria over the newer ones, so it asks first.
    // The answer is acted on in the newest render (a refresh can land while
    // the question is up).
    if (existing && matchChangedElsewhere && !overNewer) {
      const choice = await askWhichMatchVersion();
      if (choice === 'mine') return latestRef.current.saveCurrentReferralMatch(attachCaseId, true);
      if (choice === 'newer') latestRef.current.undoMatchEdits();
      return null;
    }
    if (!mutationSlotAvailable('The match')) return null;
    const now = new Date().toISOString();
    const referralMatch: ReferralMatch = {
      id: existing?.id || makeId('m'),
      clientLabel,
      levelOfCare: matchType as ReferralMatch['levelOfCare'],
      state: matchState,
      insurance: matchInsurance,
      networkPreferences: matchNetworkPreferences,
      maxBudget: matchInsurance === 'Cash pay' ? parseWholeDollars(matchBudget) || undefined : undefined,
      therapies: matchTherapies,
      mustHaveTherapies: matchMustHave.filter((need) => matchTherapies.includes(need)),
      population: matchPopulation,
      locationPreference: matchLocationPreference,
      status: existing?.status || 'Matching',
      createdAt: existing?.createdAt || now,
      updatedAt: now,
      assignedPartnerId: existing?.assignedPartnerId,
      referralId: existing?.referralId,
      caseId: linkedCaseId,
    };
    const previousMatches = referralMatches;
    const previousCases = cases;
    const previousSelectedMatchId = selectedMatchId;
    const previousPendingCaseMatchId = pendingCaseMatchId;
    const previousClientLabel = matchClientLabel;
    const previousBaseline = matchBaseline;
    const nextMatches = [referralMatch, ...previousMatches.filter((item) => item.id !== referralMatch.id)];
    const nextCases = previousCases.map((item) => item.id === linkedCaseId ? { ...item, matchProfileId: referralMatch.id, updatedAt: now } : item);
    setReferralMatches(nextMatches);
    setCases(nextCases);
    setSelectedMatchId(referralMatch.id);
    selectedMatchIdRef.current = referralMatch.id; // known at once, for the rollback's check below
    setPendingCaseMatchId(null);
    if (clientLabel !== matchClientLabel) setMatchClientLabel(clientLabel);
    // The form is now saved as this: nothing on it is an unsaved change.
    setMatchBaseline(savedMatchFields(referralMatch));
    const saved = await settleOptimisticWrite(
      () => saveMatchWithCase(referralMatch, linkedCaseId, activeUserId),
      { partners, referrals, referralMatches: nextMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches: previousMatches, touches, followUps, scorecards },
      () => {
        setReferralMatches(previousMatches);
        setCases(previousCases);
        // The form goes back to "not saved" only while it is still on this
        // match: another match opened meanwhile is left exactly as it is.
        if (selectedMatchIdRef.current !== referralMatch.id) return;
        setSelectedMatchId(previousSelectedMatchId);
        selectedMatchIdRef.current = previousSelectedMatchId;
        setPendingCaseMatchId(previousPendingCaseMatchId);
        setMatchClientLabel(previousClientLabel);
        // What was typed reads as changes not saved again (never as the
        // saved match, which the form would then be reloaded from).
        setMatchBaseline(previousBaseline);
      },
      'The match',
    );
    if (saved) countUse('match_saved');
    return saved ? referralMatch : null;
  }

  async function openMatchedReferral(partnerId: string) {
    if (!requireMatchCase('refer')) return;
    // Assign & refer to or from a sample row: nothing is assigned.
    if (blockedForSample('send_packet', { ...formSampleTarget, partner: partnerById.get(partnerId) }, sampleIdx)) return;
    const openings = screenOpenings();
    const referralMatch = await saveCurrentReferralMatch();
    if (!referralMatch) return;
    // The save can take a few seconds. A sheet opened meanwhile (a match
    // card's profile) means the user moved on: presenting over it, or as it
    // closes, would freeze the new sheet. The count catches one already
    // closed again. The match itself is saved.
    if (anySheetOpenRef.current || overlayOpen() || screenOpenings() !== openings) return;
    setPendingPlacement({ matchProfileId: referralMatch.id, rankedIds: matches.map((item) => item.partner.id), candidates: placementCandidates(matches) });
    setPlacementReason(null);
    setPlacementReasonNote('');
    setActiveReferralMatchId(referralMatch.id);
    setReferralForm({
      ...emptyReferral,
      direction: 'Outbound',
      partnerId,
      clientLabel: referralMatch.clientLabel,
      outcome: 'Introduced',
    });
    setShowAddReferral(true);
  }

  // ─── Placement Request ──────────────────────────────────────────────────
  // "Ask programs" sends ONE de-identified request (built on the server from
  // the saved match) to up to 8 of the ranked programs; the answers screen
  // shows their replies in that same ranked order. ETHICS: answers never
  // change ranking or scores, programs cannot pay to be asked, and nothing
  // identifies the client until the packet goes out through the usual flow.

  // From the match results. The match is saved first (as for a packet),
  // and the sheet lists the programs in the order on screen.
  async function openPlacementSheet() {
    if (!requireMatchCase('ask')) return;
    // Never for a sample match or case, nor a sample program: checked before
    // the match is saved (a write and a count), as the packet and Assign &
    // refer are. Checked again below on the match as saved.
    if (blockedForSample('ask_programs', { ...formSampleTarget, partners: matches.map((score) => score.partner) }, sampleIdx)) return;
    const openings = screenOpenings();
    const saved = await currentOrSavedMatch();
    if (!saved) return;
    if (anySheetOpenRef.current || overlayOpen() || screenOpenings() !== openings) return;
    // Ask programs: never for a sample match or case, and never a sample
    // program. The reason is shown in place of the sheet.
    if (blockedForSample('ask_programs', { match: saved, case: saved.caseId ? caseById.get(saved.caseId) : null, partners: matches.map((score) => score.partner) }, sampleIdx)) return;
    setPlacementSheet({
      match: saved,
      caseTitle: saved.caseId ? caseById.get(saved.caseId)?.title : undefined,
      // The note may not name anyone on the case (identifying-text.ts).
      contactNames: saved.caseId ? caseContactNames(saved.caseId) : [],
      options: matches.map((score, index) => ({
        partner: score.partner,
        rank: index + 1,
        line: `${partnerTypeLabel(score.partner)} · ${score.partner.city}, ${score.partner.state}`,
        integrity: integrityByPartner.get(score.partner.id) ?? null,
      })),
    });
  }

  // The names on a case: what text programs read may never carry them.
  function caseContactNames(caseId: string): string[] {
    const id = caseId.toLowerCase();
    return allCaseContacts.filter((item) => item.caseId.toLowerCase() === id).map((item) => item.name).filter((name) => name.trim() !== '');
  }

  // How the practitioner knows the request: its saved match's label.
  function placementLabelFor(request: PlacementRequest): string {
    const match = request.matchProfileId ? referralMatches.find((item) => item.id === request.matchProfileId) : undefined;
    return match?.clientLabel || (request.caseId ? caseById.get(request.caseId)?.title : '') || 'Placement request';
  }

  // The family's estimated cost at that program (true cost to the family),
  // shown to the practitioner only. scoreProgram here reads the network
  // status for the estimate; the order on the answers screen never moves.
  function placementCostLine(view: PlacementRequestView, partner: Partner): string | null {
    const match = view.request.matchProfileId ? referralMatches.find((item) => item.id === view.request.matchProfileId) : undefined;
    if (!match) return null;
    const score = scoreProgram(match, partner, scorecards[partner.id], trackRecordPrior(scorecards, matchIsSample(match, sampleIdx)));
    const cost = familyCostFor(match.caseId, match.insurance, partner, score.networkStatus);
    return cost ? `${familyCostCardLine(cost)}${cost.known && cost.balanceBilling ? ' · balance billing possible' : ''}` : null;
  }

  function placementMatchSaved(view: PlacementRequestView): boolean {
    return Boolean(view.request.matchProfileId && referralMatches.some((item) => item.id === view.request.matchProfileId));
  }

  // "Choose this program": close the answers screen, put the request's saved
  // match on the form, and let the effect above start the usual flow.
  function choosePlacementProgram(view: PlacementRequestView, partner: Partner, choice: CompareChoice) {
    const match = view.request.matchProfileId ? referralMatches.find((item) => item.id === view.request.matchProfileId) : undefined;
    if (!match) {
      Alert.alert('Saved match removed', 'This request\'s saved match was removed. Open the program from the Directory to refer the family.');
      return;
    }
    // An older match with no case: it gets its case first (a referral is
    // logged on a case). Nothing is chosen yet.
    if (!caseIdForMatch(match, cases)) {
      Alert.alert(
        'Pick the case first',
        'This match was saved before matches belonged to a case. Attach it to the family’s case, then open the answers and choose the program again.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Attach to a case',
            onPress: () => {
              compareReturnCaseRef.current = null;
              setPlacementCompareId(null);
              afterSheetCloses(() => setAttachCase({ target: { kind: 'saved', matchId: match.id }, reason: 'choose', caseId: null }));
            },
          },
        ],
      );
      return;
    }
    // Another match is on the form with changes not saved: ask first.
    if (keepOrDropEdits(match.id, () => latestRef.current.choosePlacementProgram(view, partner, choice))) return;
    // The Match screen opens for the request's case, with its Back going to
    // that case file; the answers screen does not come back over it.
    compareReturnCaseRef.current = null;
    setPlacementCompareId(null);
    // Already on the form: it stays as it is, with any changes not saved
    // yet (the packet or the referral saves them first, as always).
    if (selectedMatchIdRef.current !== match.id) loadReferralMatch(match);
    setTab('match');
    setPendingPlacementChoice({ matchId: match.id, partnerId: partner.id, choice });
  }

  function openReferral(direction: ReferralDirection, partnerId?: string) {
    if (!partners.length) {
      Alert.alert('Add a partner first', 'Create the person or program in your Directory before logging a referral.');
      setTab('directory');
      return;
    }
    setActiveReferralMatchId(null);
    setReferralForm({ ...emptyReferral, direction, partnerId: partnerId || partners[0]?.id || '' });
    if (selectedPartner) {
      setSelectedPartner(null);
      afterSheetCloses(() => setShowAddReferral(true));
    } else {
      setShowAddReferral(true);
    }
  }

  // ─── Match Packet ───────────────────────────────────────────────────────

  // Save the match profile as it currently stands (or reuse the saved one),
  // so the packet always reflects the same criteria the matcher used.
  async function currentOrSavedMatch(): Promise<ReferralMatch | null> {
    return saveCurrentReferralMatch();
  }

  // ─── Case → Match linkage ────────────────────────────────────────────────

  // "Find programs" on a case file: the Match screen opens for that case.
  // With a saved match the case's own match loads. With none, the match form
  // is pre-filled with hints from the case (a de-identified label made of
  // the title's initials, state code, the plan's carrier or an insurance
  // name, cash budget); when it is saved on the Match screen it
  // is linked back to the case (pendingCaseMatchId), and the case row points
  // at the profile. Coming in again from the same case keeps what was typed
  // and not saved yet (changes to its saved match, or its new match); a
  // saved match changed elsewhere meanwhile loads again when nothing was
  // typed here. Coming from another case's match with changes not saved
  // asks first (Save, Don't save, Cancel); from a new match not saved yet
  // (another case's, or a quick match) with criteria typed, it asks too
  // (Don't save, Cancel).
  //
  // `level` (Level-of-care assessment: "Find programs at this level"):
  // the chosen level goes on the match form as its level of care, exactly as
  // if picked by hand. Nothing else changes; the practitioner saves as usual.
  function startMatchForCase(record: CaseRecord, level?: PlacementLevel) {
    const existing = matchForCase(record, referralMatches);
    if (keepOrDropEdits(existing?.id ?? null, () => latestRef.current.startMatchForCase(record, level), record.id)) return;
    // Opening the case's saved match again, or coming back to a new one
    // still being typed, is not a match started: only a new one is counted.
    const unsavedForCase = !existing && !selectedMatchId && pendingCaseMatchId === record.id;
    if (existing || unsavedForCase) {
      if (existing && !(selectedMatchId === existing.id && matchFormEdited)) loadReferralMatch(existing);
      if (level) setMatchType(level);
      setTab('match');
      closeCase();
      return;
    }
    const text = `${record.title} ${record.summary}`;
    const stateHint = stateOptions.find((state) => new RegExp(`\\b${state.code}\\b`).test(text) || text.toLowerCase().includes(state.name.toLowerCase()));
    // The plan on the case file is the family's payment; words in the
    // title or summary are only a guess when no plan with a carrier is on
    // file (so the match and the plan's cost estimate agree).
    const planCarrier = (benefitsByCase[record.id]?.carrier || '').trim();
    const insuranceHint = planCarrier || nationalInsuranceProviders.find((provider) => provider !== 'Cash pay' && text.toLowerCase().includes(provider.toLowerCase()));
    const budgetMatch = text.match(/\$\s?([\d,]{3,})/);
    const budgetHint = budgetMatch ? String(Number(budgetMatch[1].replace(/,/g, '')) || '') : '';
    countUse('match_started');
    applyMatchToForm(null); // nothing carried over from the previous family
    setPendingCaseMatchId(record.id);
    // The label goes out in the packet (both copies) and shows on referral
    // rows, so it starts as initials from the title, never the title itself
    // ("Marlow family — daughter Quinn, 27" would name the family to the
    // program). The screen's heading still says which case this is for.
    setMatchClientLabel(matchLabelFromCaseTitle(record.title));
    setMatchState(stateHint?.code || 'ANY');
    setMatchInsurance(insuranceHint || 'Cash pay');
    setMatchBudget(insuranceHint ? '' : budgetHint);
    if (level) setMatchType(level);
    setTab('match');
    closeCase();
  }

  // "See matches from these answers" (finished family assessment,
  // src/lib/assessment-match.ts): Find programs as above, then the
  // family's answers on top. A saved match of the case keeps everything the
  // answers do not speak to; nothing is saved until the practitioner saves.
  function startMatchFromAssessment(record: CaseRecord, answers: Answers) {
    const existing = matchForCase(record, referralMatches);
    // Another case's match is on the form with changes not saved: that is
    // settled first, before anything is said about this case's match.
    if (keepOrDropEdits(existing?.id ?? null, () => latestRef.current.startMatchFromAssessment(record, answers), record.id)) return;
    const fill = () => {
      countUse('match_from_assessment');
      const text = `${record.title} ${record.summary}`;
      const stateHint = stateOptions.find((state) => new RegExp(`\\b${state.code}\\b`).test(text) || text.toLowerCase().includes(state.name.toLowerCase()));
      const state = existing ? existing.state : stateHint?.code || 'ANY';
      const result = matchFromAssessment({
        answers,
        planCarrier: benefitsByCase[record.id]?.carrier || '',
        ratedLevel: caseAssessments.currentFor(record.id)?.chosenLevel ?? null,
        insuranceOptions: insuranceProvidersForState(state),
        needOptions: therapyOptions,
      });
      startMatchForCase(record, (result.levelOfCare as PlacementLevel | null) ?? undefined);
      if (result.population !== 'Any') setMatchPopulation(result.population);
      if (result.needs.length) {
        const base = existing ? existing.therapies : [];
        const next = Array.from(new Set([...base, ...result.needs]));
        // Population needs are always required; every other need from the
        // answers is a preference (it raises a program, never hides one).
        const required = existing ? (existing.mustHaveTherapies ?? defaultMustHaveNeeds(existing.therapies)) : [];
        setMatchTherapies(next);
        setMatchMustHave(required.filter((need) => next.includes(need)));
      }
      if (result.insurance !== 'Cash pay') { setMatchInsurance(result.insurance); setMatchBudget(''); }
      setMatchFromAnswers({ caseId: record.id, used: result.used, toCheck: result.toCheck });
    };
    if (!existing) { fill(); return; }
    Alert.alert(
      'Update the saved match?',
      'This case already has a match. Fill it in from the family’s answers? Fields the answers do not cover stay as they are, and nothing is saved until you save the match.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Fill it in', onPress: fill },
      ],
    );
  }

  return {
    activeReferralMatches, loadReferralMatch, updateMatchTherapies, toggleMustHave, toggleMatchNetworkPreference, startNewReferralMatch,
    removeReferralMatch, saveCurrentReferralMatch, openMatchedReferral, openPlacementSheet, caseContactNames, placementLabelFor, placementCostLine,
    placementMatchSaved, choosePlacementProgram, openReferral, currentOrSavedMatch, startMatchForCase, startMatchFromAssessment, matchCase,
    matchFormEdited, matchChangedElsewhere, closeMatchScreen, openQuickMatch, clearQuickMatch, undoMatchEdits, openAttachCase, requireMatchCase, confirmAttachCase,
    openCaseAnswers, closePlacementCompare, formSampleTarget,
  };
}

export type MatchActionsModel = ReturnType<typeof useMatchActions>;
