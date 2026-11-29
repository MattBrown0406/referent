import { useRef, useState } from 'react';
import { Alert, TextInput } from 'react-native';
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
import { createMatchProfile, deleteMatchProfile, saveMatchWithCase, updateMatchProfile } from '../../lib/store';
import { CaseRecord } from '../../lib/cases';
import { emptyReferral } from '../constants';
import { makeId } from '../helpers/async';
import { partnerTypeLabel } from '../helpers/partners';
import type { ShellStateModel } from './shell';
import type { SessionStateModel, SnapshotSyncModel } from './session';
import type { NetworkStateModel } from './network';
import type { CaseStateModel, CaseFileModel } from './cases';
import type { BenefitsStateModel } from './benefits';
import type { PacketStateModel } from './packets';
import type { ReferralStateModel } from './referrals';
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

  return {
    showMatchExplanation, setShowMatchExplanation, selectedMatchId, setSelectedMatchId, selectedMatchIdRef, appliedMatchFormRef, currentMatchFormRef,
    matchFormLoadsRef, matchClientLabel, setMatchClientLabel, matchType, setMatchType, matchInsurance, setMatchInsurance, matchNetworkPreferences,
    setMatchNetworkPreferences, matchState, setMatchState, matchBudget, setMatchBudget, matchTherapies, setMatchTherapies, matchPopulation,
    setMatchPopulation, matchLocationPreference, setMatchLocationPreference, matchMustHave, setMatchMustHave, bedFilterOn, setBedFilterOn, bedFor,
    setBedFor, listingBeds, setListingBeds, credentialsNonce, setCredentialsNonce, placementSheet, setPlacementSheet, placementCompareId,
    setPlacementCompareId, pendingPlacementChoice, setPendingPlacementChoice, assessmentCaseId, setAssessmentCaseId, familyAssessmentCaseId,
    setFamilyAssessmentCaseId, levelOfCareSeed, setLevelOfCareSeed, matchFromAnswers, setMatchFromAnswers, assessmentBackRef, cardReadRef,
    matchClientLabelRef,
  };
}

export type MatchFormStateModel = ReturnType<typeof useMatchFormState>;

// The match form and saved matches, asking programs about a placement, and
// starting a match from a case file.
export function useMatchActions(
  shellState: ShellStateModel,
  sessionState: SessionStateModel,
  networkState: NetworkStateModel,
  caseState: CaseStateModel,
  benefitsState: BenefitsStateModel,
  packetState: PacketStateModel,
  referralState: ReferralStateModel,
  matchFormState: MatchFormStateModel,
  snapshotSync: SnapshotSyncModel,
  caseFile: CaseFileModel,
  lookups: LookupsModel,
) {
  const { setTab, anySheetOpenRef, screenOpenings } = shellState;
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
    setPendingPlacementChoice, setMatchFromAnswers, matchClientLabelRef,
  } = matchFormState;
  const { settleOptimisticWrite, mutationSlotAvailable, applyMatchToForm } = snapshotSync;
  const { closeCase } = caseFile;
  const { caseAssessments, integrityByPartner, matches, caseById } = lookups;
  const activeReferralMatches = referralMatches.filter((item) => item.status === 'Matching' || item.status === 'Referred');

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
    applyMatchToForm(null);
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
            const previousSelectedMatchId = selectedMatchId;
            const nextMatches = previousMatches.filter((match) => match.id !== item.id);
            const nextCases = previousCases.map((record) => record.matchProfileId === item.id ? { ...record, matchProfileId: undefined } : record);
            const nextReferrals = previousReferrals.map((referral) => referral.matchProfileId === item.id ? { ...referral, matchProfileId: undefined } : referral);
            const nextActive = nextMatches.find((match) => match.status === 'Matching' || match.status === 'Referred');
            setReferralMatches(nextMatches);
            setCases(nextCases);
            setReferrals(nextReferrals);
            if (selectedMatchId === item.id) {
              if (nextActive) loadReferralMatch(nextActive);
              else startNewReferralMatch();
            }
            void settleOptimisticWrite(
              () => deleteMatchProfile(item.id, activeUserId),
              { partners, referrals: nextReferrals, referralMatches: nextMatches, touches, followUps, scorecards },
              { partners, referrals: previousReferrals, referralMatches: previousMatches, touches, followUps, scorecards },
              () => {
                setReferralMatches(previousMatches);
                setCases(previousCases);
                setReferrals(previousReferrals);
                setSelectedMatchId(previousSelectedMatchId);
                if (previousSelectedMatchId === item.id) loadReferralMatch(item);
              },
              'The match removal',
            );
          },
        },
      ],
    );
  }

  async function saveCurrentReferralMatch(): Promise<ReferralMatch | null> {
    if (!matchClientLabel.trim()) {
      Alert.alert('Name this match', 'Add a private client or family label so you can return to it later.');
      return null;
    }
    if (!mutationSlotAvailable('The match')) return null;
    const existing = referralMatches.find((item) => item.id === selectedMatchId);
    const now = new Date().toISOString();
    // A match started from a case file (Find placement) inherits its case.
    const linkedCaseId = pendingCaseMatchId || existing?.caseId;
    const referralMatch: ReferralMatch = {
      id: existing?.id || makeId('m'),
      clientLabel: matchClientLabel.trim(),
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
      caseId: linkedCaseId || undefined,
    };
    const previousMatches = referralMatches;
    const previousCases = cases;
    const previousSelectedMatchId = selectedMatchId;
    const previousPendingCaseMatchId = pendingCaseMatchId;
    const nextMatches = [referralMatch, ...previousMatches.filter((item) => item.id !== referralMatch.id)];
    const nextCases = linkedCaseId
      ? previousCases.map((item) => item.id === linkedCaseId ? { ...item, matchProfileId: referralMatch.id, updatedAt: now } : item)
      : previousCases;
    setReferralMatches(nextMatches);
    setCases(nextCases);
    setSelectedMatchId(referralMatch.id);
    setPendingCaseMatchId(null);
    const saved = await settleOptimisticWrite(
      () => linkedCaseId
        ? saveMatchWithCase(referralMatch, linkedCaseId, activeUserId)
        : (existing ? updateMatchProfile(referralMatch, activeUserId) : createMatchProfile(referralMatch, activeUserId)),
      { partners, referrals, referralMatches: nextMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches: previousMatches, touches, followUps, scorecards },
      () => {
        setReferralMatches(previousMatches);
        setCases(previousCases);
        setSelectedMatchId(previousSelectedMatchId);
        setPendingCaseMatchId(previousPendingCaseMatchId);
      },
      'The match',
    );
    return saved ? referralMatch : null;
  }

  async function openMatchedReferral(partnerId: string) {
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
    const openings = screenOpenings();
    const saved = await currentOrSavedMatch();
    if (!saved) return;
    if (anySheetOpenRef.current || overlayOpen() || screenOpenings() !== openings) return;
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
    const score = scoreProgram(match, partner, scorecards[partner.id], trackRecordPrior(scorecards));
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
    setPlacementCompareId(null);
    loadReferralMatch(match);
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

  // "Find placement" on a case file: pre-fill the match form with hints from
  // the case summary (state code, insurance name, cash budget). When the new
  // profile is saved on the Match tab it is linked back to the case
  // (pendingCaseMatchId), and the case row points at the profile.
  //
  // `level` (Level-of-care assessment: "Find placement with this level"):
  // the chosen level goes on the match form as its level of care, exactly as
  // if picked by hand. Nothing else changes; the practitioner saves as usual.
  function startMatchForCase(record: CaseRecord, level?: PlacementLevel) {
    const existing = referralMatches.find((item) => item.id === record.matchProfileId);
    if (existing) {
      loadReferralMatch(existing);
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
    applyMatchToForm(null); // nothing carried over from the previous family
    setPendingCaseMatchId(record.id);
    setMatchClientLabel(record.title);
    setMatchState(stateHint?.code || 'ANY');
    setMatchInsurance(insuranceHint || 'Cash pay');
    setMatchBudget(insuranceHint ? '' : budgetHint);
    if (level) setMatchType(level);
    setTab('match');
    closeCase();
  }

  // "See matches from these answers" (finished family assessment,
  // src/lib/assessment-match.ts): Find placement as above, then the
  // family's answers on top. A saved match of the case keeps everything the
  // answers do not speak to; nothing is saved until the practitioner saves.
  function startMatchFromAssessment(record: CaseRecord, answers: Answers) {
    const existing = referralMatches.find((item) => item.id === record.matchProfileId);
    const fill = () => {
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
    placementMatchSaved, choosePlacementProgram, openReferral, currentOrSavedMatch, startMatchForCase, startMatchFromAssessment,
  };
}

export type MatchActionsModel = ReturnType<typeof useMatchActions>;
