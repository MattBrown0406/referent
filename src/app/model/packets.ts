import { useEffect, useRef, useState } from 'react';
import { Alert, Share } from 'react-native';
import { financialRelationshipLabel, Partner, PlacementReason, Referral, ReferralMatch, shortDate } from '../../data';
import {
  hasFinancialRelationship,
  placementCandidates,
  PlacementCandidate,
  ProgramScore,
  rankOfPartner,
  scoreProgram,
  scoringWeights,
  trackRecordPrior,
} from '../../lib/matching';
import { describeError } from '../../lib/errors';
import { beginOverlay, overlayOpen } from '../../lib/overlay';
import { familyCostPacketLines, perProgramNetwork } from '../../lib/family-cost';
import { licenseConcernAlert, licenseOverrideNote, type LicenseConcern } from '../../lib/integrity';
import { levelOfCarePacketLines, pathLabel } from '../../lib/level-of-care';
import { assessmentNames, BRIEF_HEADER, caseBriefText, shareBriefProblem } from '../../lib/case-brief';
import { currentAssessment as currentFamilyAssessment } from '../../lib/family-assessment';
import { listFamilyAssessments } from '../../lib/family-assessment-api';
import {
  createTouch,
  finalizeMatchPacket,
  FollowUp,
  PlacementDecision,
  recordPlacementDecision,
  Snapshot,
  Touch,
  updateReferralPacketStamp,
} from '../../lib/store';
import { countUse } from '../../lib/usage';
import { matchIsSample } from '../../lib/sample-data';
import { blockedForSample } from '../../lib/SampleGuardNotice';
import { buildFitReasons, buildPacket, PacketAudience, PacketFitInput, packetFitInput, withDisclosure } from '../../lib/packet';
import { CaseEvent, logCaseEvent } from '../../lib/cases';
import { labelCarriesCaseName } from '../../lib/identifying-text';
import { localDateStamp, addDaysStamp } from '../helpers/dates';
import { makeId } from '../helpers/async';
import type { ShellStateModel } from './shell';
import type { SessionStateModel, SnapshotSyncModel } from './session';
import type { NetworkStateModel } from './network';
import type { CaseStateModel, CaseFileModel } from './cases';
import type { BenefitsStateModel } from './benefits';
import type { MatchFormStateModel, MatchActionsModel } from './match';
import type { SampleStateModel } from './samples';
import type { LookupsModel } from './lookups';

// The packet composer and the placement decision waiting on it.
export function usePacketState() {
  // Match Packet compose state: which partner + which match profile the
  // packet is for, and whether the assign-on-send flow should run.
  // licenseOverride: the practitioner went ahead past a license concern
  // (Program Integrity Watch); the packet's timeline entry says so.
  const [packetTarget, setPacketTarget] = useState<{ partner: Partner; match: ReferralMatch; assignOnSend: boolean; licenseOverride?: LicenseConcern | null } | null>(null);
  const [packetAudience, setPacketAudience] = useState<PacketAudience>('family');
  const [packetText, setPacketText] = useState('');
  // "Add the case brief" (src/lib/case-brief.ts) is reading the case's family assessment.
  const [packetBriefBusy, setPacketBriefBusy] = useState(false);
  // The financial-relationship disclosure was missing from the edited packet
  // and was put back on the end before sharing; the composer says so.
  const [packetDisclosureRestored, setPacketDisclosureRestored] = useState(false);
  // One-tap confirm shown when Share.share can't tell us whether the user
  // actually sent (iOS reports dismiss and send identically in most cases).
  const [packetSendConfirm, setPacketSendConfirm] = useState(false);
  // The shortlist the clinician saw when they started an assignment, so the
  // placement record can say what was shown and at what rank the pick sat.
  const [pendingPlacement, setPendingPlacement] = useState<{ matchProfileId: string; rankedIds: string[]; candidates: PlacementCandidate[] } | null>(null);
  const [placementReason, setPlacementReason] = useState<PlacementReason | null>(null);
  const [placementReasonNote, setPlacementReasonNote] = useState('');
  // The packet composer is closing (its nested confirm first, then itself).
  const packetClosingRef = useRef(false);
  // Each composer close gets a token; a rollback cancels a pending close.
  const packetCloseTokenRef = useRef(0);

  return {
    packetTarget, setPacketTarget, packetAudience, setPacketAudience, packetText, setPacketText, packetBriefBusy, setPacketBriefBusy,
    packetDisclosureRestored, setPacketDisclosureRestored, packetSendConfirm, setPacketSendConfirm, pendingPlacement, setPendingPlacement,
    placementReason, setPlacementReason, placementReasonNote, setPlacementReasonNote, packetClosingRef, packetCloseTokenRef,
  };
}

export type PacketStateModel = ReturnType<typeof usePacketState>;

// Building, sharing and sending a referral packet, with the disclosure and
// license checks.
export function usePacketActions(
  shellState: ShellStateModel,
  sessionState: SessionStateModel,
  networkState: NetworkStateModel,
  caseState: CaseStateModel,
  benefitsState: BenefitsStateModel,
  packetState: PacketStateModel,
  matchFormState: MatchFormStateModel,
  sampleState: SampleStateModel,
  snapshotSync: SnapshotSyncModel,
  caseFile: CaseFileModel,
  lookups: LookupsModel,
  matchActions: MatchActionsModel,
) {
  const { tab, setTab, matchOrigin, setMatchOrigin, anySheetOpenRef, screenOpenings, shareSheetRef } = shellState;
  const { activeUserId, afterSheetCloses } = sessionState;
  const {
    partners, setPartners, referrals, setReferrals, referralMatches, setReferralMatches, touches, setTouches, followUps, setFollowUps, scorecards,
  } = networkState;
  const { setCaseEvents } = caseState;
  const { benefitsByCase, vobsByCase, costDaysByCase, familyCostFor } = benefitsState;
  const {
    packetTarget, setPacketTarget, packetAudience, setPacketAudience, packetText, setPacketText, packetBriefBusy, setPacketBriefBusy,
    setPacketDisclosureRestored, packetSendConfirm, setPacketSendConfirm, pendingPlacement, setPendingPlacement, placementReason, setPlacementReason,
    placementReasonNote, setPlacementReasonNote, packetClosingRef, packetCloseTokenRef,
  } = packetState;
  const {
    selectedMatchId, matchClientLabel, setMatchClientLabel, matchType, setMatchType, matchInsurance, setMatchInsurance,
    matchNetworkPreferences, setMatchNetworkPreferences, matchState, setMatchState, matchBudget, setMatchBudget, matchTherapies, setMatchTherapies,
    matchPopulation, setMatchPopulation, matchLocationPreference, setMatchLocationPreference, matchMustHave, setMatchMustHave,
    pendingPlacementChoice, setPendingPlacementChoice, selectedMatchIdRef,
  } = matchFormState;
  const { pendingCaseMatchId } = caseState;
  const { sampleIdx } = sampleState;
  const { settleOptimisticWrite, mutationSlotAvailable } = snapshotSync;
  const { applyCaseEvent } = caseFile;
  const { caseAssessments, integrityByPartner, matches, partnerById, caseById, handoffCaseNames } = lookups;
  const { openMatchedReferral, currentOrSavedMatch, requireMatchCase, formSampleTarget } = matchActions;
  // "Choose this program" on the answers screen: the request's saved match
  // is on the form by now (choosePlacementProgram loaded it), so the usual
  // Assign & refer / Send packet flow runs exactly as from a match card,
  // once the answers screen has finished closing. It is never duplicated.
  useEffect(() => {
    const pending = pendingPlacementChoice;
    if (!pending || selectedMatchId !== pending.matchId) return;
    setPendingPlacementChoice(null);
    afterSheetCloses(() => {
      const partner = partnerById.get(pending.partnerId);
      if (!partner) return;
      if (pending.choice === 'refer') {
        void openMatchedReferral(partner.id);
        return;
      }
      const shown = matches.find((item) => item.partner.id === partner.id);
      const match = referralMatches.find((item) => item.id === pending.matchId);
      if (!match) return;
      void openPacketComposer(partner, shown ?? scoreProgram(match, partner, scorecards[partner.id], trackRecordPrior(scorecards, matchIsSample(match, sampleIdx))));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingPlacementChoice, selectedMatchId]);

  // The packet's "why this fits" comes from the same scoring the ranker ran
  // (src/lib/matching.ts scoreProgram), so the two can never disagree.
  function fitInputForMatch(matchProfile: ReferralMatch, partner: Partner): PacketFitInput {
    const score = scoreProgram(matchProfile, partner, scorecards[partner.id], trackRecordPrior(scorecards, matchIsSample(matchProfile, sampleIdx)));
    return packetFitInput(score, matchProfile);
  }

  // The family copy's side-by-side estimate. buildPacket leaves it out of
  // the program's copy whatever is passed: the family's finances stay theirs.
  function packetCostLines(matchProfile: ReferralMatch, partner: Partner, networkStatus: PacketFitInput['networkStatus']): string[] {
    const caseId = matchProfile.caseId;
    if (!caseId || !familyCostFor(caseId, matchProfile.insurance, partner, networkStatus)) return [];
    return familyCostPacketLines({
      insurance: matchProfile.insurance,
      plan: benefitsByCase[caseId] ?? null,
      planCarrier: benefitsByCase[caseId]?.carrier ?? '',
      requests: vobsByCase[caseId] || [],
      partner,
      perProgram: perProgramNetwork(networkStatus),
      days: costDaysByCase[caseId],
    });
  }

  // A program with a disclosed financial relationship needs one more tap
  // before it is assigned, in either flow. The wording is plain on purpose.
  function confirmDisclosedRelationship(partner: Partner, proceed: () => void) {
    if (!hasFinancialRelationship(partner)) {
      proceed();
      return;
    }
    Alert.alert(
      'Disclosed relationship',
      `${partner.organization} has a disclosed financial relationship with your practice (${financialRelationshipLabel(partner.financialRelationship).toLowerCase()}). It did not affect the ranking, and the family packet will say so. Continue with this program?`,
      [
        { text: 'Go back', style: 'cancel' },
        { text: 'Continue', onPress: proceed },
      ],
    );
  }

  // Program Integrity Watch: a program whose state license shows expired or
  // could not be confirmed needs one more tap before a referral or a packet.
  // An Alert, never a sheet. `proceed` gets the concern so the referral can
  // record that the practitioner went ahead anyway. No concern (or no
  // credentials loaded): proceed runs at once, exactly as before.
  function licenseConcernFor(partner: Partner): LicenseConcern | null {
    return integrityByPartner.get(partner.id)?.licenseConcern ?? null;
  }

  function confirmLicenseConcern(partner: Partner, action: 'refer' | 'packet', proceed: (concern: LicenseConcern | null) => void) {
    const concern = licenseConcernFor(partner);
    if (!concern) {
      proceed(null);
      return;
    }
    const prompt = licenseConcernAlert(partner.organization || partner.name, concern, action);
    Alert.alert(prompt.title, prompt.message, [
      { text: 'Go back', style: 'cancel' },
      { text: prompt.proceed, onPress: () => proceed(concern) },
    ]);
  }

  // From a recommended match card: the profile only gets assigned (status →
  // Referred) if the packet is actually sent. The shortlist is captured now,
  // while the card order the clinician saw is still on screen.
  async function openPacketComposer(partner: Partner, score: ProgramScore, licenseChecked = false, licenseOverride: LicenseConcern | null = null, labelChecked = false) {
    // A packet goes out for a case: a Quick match picks its case first.
    if (!requireMatchCase('packet')) return;
    // Send packet to or from a sample row: nothing goes out (said before the
    // match is saved or the composer opens).
    if (blockedForSample('send_packet', { ...formSampleTarget, partner }, sampleIdx)) return;
    if (!licenseChecked && licenseConcernFor(partner)) {
      // The composer presents once the Alert has finished going away.
      confirmLicenseConcern(partner, 'packet', (concern) => afterSheetCloses(() => { void openPacketComposer(partner, score, true, concern); }));
      return;
    }
    // A label that names the family is caught before the match is saved with
    // it (opening the composer saves the match first).
    const formCaseId = referralMatches.find((item) => item.id === selectedMatchId)?.caseId || pendingCaseMatchId || null;
    if (!labelChecked && labelCarriesCaseName(matchClientLabel, handoffCaseNames(formCaseId ?? undefined))) {
      Alert.alert(
        'The label names the family',
        `"${matchClientLabel.trim()}" is in this family's case. The packet goes to a program, so use initials or a private label instead.`,
        [
          { text: 'Change the label', style: 'cancel' },
          // The composer presents once the Alert has finished going away (as above).
          { text: 'Use it anyway', onPress: () => afterSheetCloses(() => { void openPacketComposer(partner, score, licenseChecked, licenseOverride, true); }) },
        ],
      );
      return;
    }
    const openings = screenOpenings();
    const matchProfile = await currentOrSavedMatch();
    if (!matchProfile) return;
    // As in openMatchedReferral: never present over (or as it closes) a sheet opened during the save.
    if (anySheetOpenRef.current || overlayOpen() || screenOpenings() !== openings) return;
    // Already referred to this same program: a second packet only stamps the
    // existing referral (as from the saved match's "Send packet"). Assigning
    // again would log a second outbound referral and a second admit check.
    const alreadyReferred = matchProfile.status === 'Referred' && matchProfile.assignedPartnerId === partner.id && Boolean(matchProfile.referralId);
    setPlacementReason(null);
    setPlacementReasonNote('');
    if (alreadyReferred) setPendingPlacement(null);
    else setPendingPlacement({ matchProfileId: matchProfile.id, rankedIds: matches.map((item) => item.partner.id), candidates: placementCandidates(matches) });
    const reasons = buildFitReasons(matchProfile, partner, packetFitInput(score, matchProfile));
    // For the program's copy: the case's level-of-care rationale (read now if not yet).
    if (matchProfile.caseId && !caseAssessments.entryFor(matchProfile.caseId)) void caseAssessments.load(matchProfile.caseId);
    setPacketDisclosureRestored(false);
    setPacketTarget({ partner, match: matchProfile, assignOnSend: !alreadyReferred, licenseOverride });
    setPacketAudience('family');
    setPacketText(buildPacket(matchProfile, partner, reasons, 'family', packetCostLines(matchProfile, partner, score.networkStatus)));
  }

  // From a Referred profile (assigned partner): the assignment already
  // exists, so sending only logs the packet + follow-up on that referral.
  function openPacketForAssigned(matchProfile: ReferralMatch, licenseChecked = false, licenseOverride: LicenseConcern | null = null) {
    const partner = partners.find((item) => item.id === matchProfile.assignedPartnerId);
    if (!partner) return;
    if (blockedForSample('send_packet', { partner, match: matchProfile, case: matchProfile.caseId ? caseById.get(matchProfile.caseId) : null }, sampleIdx)) return;
    if (!licenseChecked && licenseConcernFor(partner)) {
      confirmLicenseConcern(partner, 'packet', (concern) => afterSheetCloses(() => openPacketForAssigned(matchProfile, true, concern)));
      return;
    }
    const fitInput = fitInputForMatch(matchProfile, partner);
    const reasons = buildFitReasons(matchProfile, partner, fitInput);
    if (matchProfile.caseId && !caseAssessments.entryFor(matchProfile.caseId)) void caseAssessments.load(matchProfile.caseId);
    setPacketDisclosureRestored(false);
    setPacketTarget({ partner, match: matchProfile, assignOnSend: false, licenseOverride });
    setPacketAudience('family');
    setPacketText(buildPacket(matchProfile, partner, reasons, 'family', packetCostLines(matchProfile, partner, fitInput.networkStatus)));
  }

  // Regenerate the editable text when the audience toggle flips. Edits made
  // in the textarea are replaced — same behavior as re-tapping a template.
  function switchPacketAudience(audience: PacketAudience) {
    if (!packetTarget) return;
    setPacketAudience(audience);
    setPacketDisclosureRestored(false);
    const fitInput = fitInputForMatch(packetTarget.match, packetTarget.partner);
    const costLines = audience === 'family' ? packetCostLines(packetTarget.match, packetTarget.partner, fitInput.networkStatus) : [];
    // The level-of-care rationale: the program's copy only (buildPacket drops it from the family's).
    const rationaleLines = audience === 'partner' ? levelOfCarePacketLines(caseAssessments.currentFor(packetTarget.match.caseId), packetTarget.match.levelOfCare) : [];
    setPacketText(buildPacket(packetTarget.match, packetTarget.partner, buildFitReasons(packetTarget.match, packetTarget.partner, fitInput, audience), audience, costLines, rationaleLines));
  }

  // "Add the case brief": the program's copy of the packet gets the brief
  // built from the case's finished family assessment, appended to the text
  // the practitioner can still edit before sharing.
  const packetTargetRef = useRef(packetTarget);
  packetTargetRef.current = packetTarget;
  const packetAudienceRef = useRef(packetAudience);
  packetAudienceRef.current = packetAudience;
  async function addCaseBriefToPacket() {
    const target = packetTarget;
    const caseId = target?.match.caseId;
    if (!target || !caseId || packetBriefBusy || packetAudience !== 'partner') return;
    if (packetText.includes(BRIEF_HEADER)) { Alert.alert('Already in the packet', 'The case brief is already in this packet.'); return; }
    setPacketBriefBusy(true);
    try {
      const list = await listFamilyAssessments(caseId);
      // The program's copy only: never the family's, even if the toggle moved meanwhile.
      if (packetTargetRef.current !== target || packetAudienceRef.current !== 'partner') return;
      const newest = currentFamilyAssessment(list);
      const finished = newest?.status === 'submitted' ? newest : list.find((item) => item.status === 'submitted') ?? null;
      if (!finished) { Alert.alert('No case brief yet', 'The case brief comes from a finished family assessment. Send the family the assessment from the case file.'); return; }
      const rating = caseAssessments.currentFor(caseId);
      const brief = caseBriefText({
        answers: finished.answers,
        planCarrier: benefitsByCase[caseId]?.carrier || '',
        rated: rating ? { chosenLevel: rating.chosenLevel, recommended: pathLabel(rating.recommendation) } : null,
      });
      if (!brief) { Alert.alert('Nothing to add', 'The family’s answers do not have enough for a brief.'); return; }
      const problem = shareBriefProblem(brief, [...handoffCaseNames(caseId), ...assessmentNames(finished.answers)]);
      if (problem) { Alert.alert('Check the brief', `${problem} Open the family assessment to edit and share the brief from there.`); return; }
      setPacketText((current) => (current.includes(BRIEF_HEADER) ? current : `${current.replace(/\s+$/, '')}\n\n${brief}`));
      countUse('case_brief_shared');
    } catch (error) {
      if (packetTargetRef.current === target) Alert.alert('Could not add the brief', describeError(error));
    } finally {
      setPacketBriefBusy(false);
    }
  }

  // The placement record for an assignment made from a match: what was
  // shown, what was picked, at what rank, and why when it was not the top.
  function buildPlacementDecision(matchProfile: ReferralMatch, partner: Partner, referralId: string, now: Date): PlacementDecision | null {
    const placement = pendingPlacement && pendingPlacement.matchProfileId === matchProfile.id
      ? pendingPlacement
      : { matchProfileId: matchProfile.id, rankedIds: matches.map((item) => item.partner.id), candidates: placementCandidates(matches) };
    const rank = rankOfPartner(placement.rankedIds.map((id) => ({ partner: { id } })), partner.id);
    if (rank > 1 && !placementReason) return null;
    return {
      id: makeId('pd'),
      matchProfileId: matchProfile.id,
      caseId: matchProfile.caseId,
      referralId,
      chosenPartnerId: partner.id,
      chosenRank: rank,
      reason: rank > 1 ? placementReason || undefined : undefined,
      reasonNote: rank > 1 ? placementReasonNote.trim() : '',
      candidates: placement.candidates,
      weights: scoringWeights(),
      decidedAt: now.toISOString(),
    };
  }

  function placementRankFor(matchProfileId: string, partnerId: string): number {
    const placement = pendingPlacement && pendingPlacement.matchProfileId === matchProfileId ? pendingPlacement : null;
    const rankedIds = placement ? placement.rankedIds : matches.map((item) => item.partner.id);
    return rankOfPartner(rankedIds.map((id) => ({ partner: { id } })), partnerId);
  }

  function clearPendingPlacement() {
    setPendingPlacement(null);
    setPlacementReason(null);
    setPlacementReasonNote('');
  }

  // One share sheet at a time. Returns its end call (which also ends its
  // overlay), or null while one is already up or on its way.
  function beginShareSheet(): (() => void) | null {
    if (shareSheetRef.current) return null;
    shareSheetRef.current = true;
    const endOverlay = beginOverlay();
    return () => {
      shareSheetRef.current = false;
      endOverlay();
    };
  }

  async function sharePacketText() {
    if (!packetTarget || packetClosingRef.current) return;
    // EKRA: an edited packet that lost the financial-relationship disclosure
    // gets it back on the end before sharing, and the composer says so.
    const ensured = withDisclosure(packetText, packetTarget.partner);
    if (ensured.added) {
      setPacketText(ensured.text);
      setPacketDisclosureRestored(true);
    }
    const endOverlay = beginShareSheet();
    if (!endOverlay) return;
    try {
      const result = await Share.share({
        title: `Placement recommendation — ${packetTarget.match.clientLabel}`,
        message: ensured.text,
      });
      endOverlay();
      // Honest platform note: on iOS, UIActivityViewController does not
      // reliably distinguish "shared" from "dismissed" — dismissing the sheet
      // can resolve with activityType null and no error, and some share
      // extensions report success before the user confirms. Rather than guess,
      // we always ask the one-tap confirm before running post-send automation.
      if (result.action === Share.sharedAction || result.action === Share.dismissedAction) {
        setPacketSendConfirm(true);
      }
    } catch {
      endOverlay();
      Alert.alert('Unable to share', 'The share sheet could not be opened. Please try again.');
    }
  }

  function closePacketComposer() {
    const token = ++packetCloseTokenRef.current;
    const finish = () => {
      if (packetCloseTokenRef.current !== token) return; // cancelled by a rollback
      setPacketSendConfirm(false);
      setPacketTarget(null);
      setPacketAudience('family');
      setPacketDisclosureRestored(false);
      clearPendingPlacement();
      packetClosingRef.current = false;
    };
    if (packetSendConfirm) {
      // The confirm is nested in the composer: iOS has to finish closing it
      // before the composer itself can close, or the composer stays frozen.
      packetClosingRef.current = true;
      setPacketSendConfirm(false);
      afterSheetCloses(finish, { ifScreenBusy: 'ignore', stillWanted: () => packetCloseTokenRef.current === token });
      return;
    }
    finish();
  }

  // Post-send automation ("the loop"): referral + touch + follow-up, all
  // through the sync data layer so they queue offline like everything else.
  // If the profile wasn't assigned yet, this runs the SAME assignment code
  // path as the manual "Assign & refer" flow (assignMatchReferral: referral
  // insert first, then the match profile update) — not a duplicate of it.
  function finalizePacketSend(disclosureConfirmed = false) {
    if (!packetTarget) return;
    // Assigning from a packet: a pick below the top needs a reason, and a
    // program with a disclosed relationship needs one more tap.
    if (packetTarget.assignOnSend) {
      if (placementRankFor(packetTarget.match.id, packetTarget.partner.id) > 1 && !placementReason) {
        Alert.alert('One more thing', 'This program was not the top match. Choose the reason so the placement record is complete.');
        return;
      }
      if (!disclosureConfirmed && hasFinancialRelationship(packetTarget.partner)) {
        confirmDisclosedRelationship(packetTarget.partner, () => finalizePacketSend(true));
        return;
      }
    }
    if (!mutationSlotAvailable('The packet log')) return;
    const previousMatchUi = {
      selectedMatchId, matchClientLabel, matchType, matchInsurance,
      matchNetworkPreferences, matchState, matchBudget, matchTherapies,
      matchMustHave, matchPopulation, matchLocationPreference,
      tab, matchOrigin, packetTarget, packetSendConfirm, packetAudience, packetText,
    };
    const { partner, match, assignOnSend, licenseOverride } = packetTarget;
    const overrideNote = licenseOverride ? licenseOverrideNote(partner.organization || partner.name, licenseOverride, 'packet') : '';
    const now = new Date();
    const todayStamp = localDateStamp();
    // A packet sent on a case-linked profile links everything it creates.
    const caseId = match.caseId;
    let nextMatches = referralMatches;
    let referral: Referral | null = null;
    let assignedMatch: ReferralMatch | null = null;

    if (assignOnSend) {
      // New outbound referral linked to the profile, packet fields set.
      referral = {
        id: makeId('r'),
        partnerId: partner.id,
        direction: 'Outbound',
        date: todayStamp,
        clientLabel: match.clientLabel,
        outcome: 'Introduced',
        // With no case file to hold it, the override stays with the referral.
        note: overrideNote && !match.caseId ? `Match packet sent. ${overrideNote}` : 'Match packet sent',
        packetSentAt: now.toISOString(),
        matchProfileId: match.id,
        caseId,
      };
      assignedMatch = {
        ...match,
        status: 'Referred',
        assignedPartnerId: partner.id,
        referralId: referral.id,
        updatedAt: now.toISOString(),
      };
      nextMatches = referralMatches.map((item) => (item.id === match.id ? (assignedMatch as ReferralMatch) : item));
      // The Match screen stays on this case's match (now Referred); it never
      // moves on to another family's match.
      setReferralMatches(nextMatches);
    } else if (match.referralId) {
      // Already assigned: stamp the packet fields onto the existing referral.
      referral = referrals.find((item) => item.id === match.referralId) || null;
      if (referral) {
        referral = { ...referral, packetSentAt: now.toISOString(), matchProfileId: referral.matchProfileId || match.id, caseId: referral.caseId || caseId };
      }
    }
    if (!referral) {
      closePacketComposer();
      return;
    }
    const referralId = referral.id;

    const touch: Touch = {
      id: makeId('t'),
      partnerId: partner.id,
      kind: 'text',
      note: 'Sent match packet',
      occurredAt: now.toISOString(),
    };
    // One admit check per referral: a packet sent again for a referral that
    // already has an open check, or already has its answer, adds none.
    const admitCheckOpen = followUps.some((item) => item.referralId === referralId && item.status === 'open' && item.kind !== 'check_in' && item.kind !== 'referral_handshake');
    const needsAdmitCheck = assignOnSend || (!admitCheckOpen && referral.admitted == null);
    const followUp: FollowUp | null = needsAdmitCheck ? {
      id: makeId('f'),
      partnerId: partner.id,
      referralId,
      caseId,
      title: 'Check in — did they admit?',
      dueOn: addDaysStamp(3),
      status: 'open',
      note: '',
    } : null;

    const nextReferrals = [referral, ...referrals.filter((item) => item.id !== referralId)];
    const nextTouches = [touch, ...touches];
    const nextFollowUps = followUp ? [followUp, ...followUps] : followUps;
    // Activity-count + last-contact optimistic bumps mirror addReferral/saveTouch;
    // the server (counts view, touches trigger) stays canonical. These counts
    // are shown as activity only; the ranker never reads them.
    const nextPartners = partners.map((item) => item.id === partner.id
      ? {
          ...item,
          outbound: item.outbound + (assignOnSend ? 1 : 0),
          lastContact: todayStamp,
        }
      : item);
    setReferrals(nextReferrals);
    setTouches(nextTouches);
    setFollowUps(nextFollowUps);
    setPartners(nextPartners);
    closePacketComposer();

    const previousSnapshot: Snapshot = { partners, referrals, referralMatches, touches, followUps, scorecards };
    const snapshot: Snapshot = { partners: nextPartners, referrals: nextReferrals, referralMatches: nextMatches, touches: nextTouches, followUps: nextFollowUps, scorecards };
    let packetEvent: CaseEvent | null = null;
    if (caseId) {
      const eventId = makeId('e');
      packetEvent = {
        id: eventId,
        caseId,
        kind: 'referral',
        body: overrideNote ? `Sent packet to ${partner.organization}. ${overrideNote}` : `Sent packet to ${partner.organization}`,
        referralId,
        occurredAt: now.toISOString(),
      };
      applyCaseEvent(packetEvent);
    }

    // The placement record is written after the assignment it describes.
    const decision = assignOnSend && assignedMatch ? buildPlacementDecision(assignedMatch, partner, referralId, now) : null;
    const packetReferral = referral;
    const packetWrite = followUp
      ? async () => {
        await finalizeMatchPacket(packetReferral, assignedMatch, touch, followUp, packetEvent, activeUserId);
        if (decision) await recordPlacementDecision(decision, activeUserId);
      }
      // No new admit check: finalize_match_packet always inserts one, so
      // stamp the referral and log the touch on their own (both queue
      // offline); the case timeline entry is best effort, as elsewhere.
      : async () => {
        await updateReferralPacketStamp(referralId, packetReferral.packetSentAt as string, packetReferral.matchProfileId || match.id, activeUserId);
        await createTouch(touch, activeUserId);
        if (packetEvent) {
          const event = packetEvent;
          logCaseEvent(event.caseId, event.kind, event.body, { referralId }, event.id).catch(() => {
            setCaseEvents((current) => current.filter((item) => item.id !== event.id));
          });
        }
      };
    void settleOptimisticWrite(
      packetWrite,
      snapshot,
      previousSnapshot,
      () => {
        setPartners(partners); setReferrals(referrals); setReferralMatches(referralMatches);
        setTouches(touches); setFollowUps(followUps);
        if (packetEvent) setCaseEvents((current) => current.filter((item) => item.id !== packetEvent?.id));
        // The form goes back to how it was only while it is still on the
        // match it was on when the packet was sent: another match opened
        // meanwhile is never given this one's id or fields.
        if (selectedMatchIdRef.current === previousMatchUi.selectedMatchId) {
          setMatchClientLabel(previousMatchUi.matchClientLabel);
          setMatchType(previousMatchUi.matchType);
          setMatchInsurance(previousMatchUi.matchInsurance);
          setMatchNetworkPreferences(previousMatchUi.matchNetworkPreferences);
          setMatchState(previousMatchUi.matchState);
          setMatchBudget(previousMatchUi.matchBudget);
          setMatchTherapies(previousMatchUi.matchTherapies);
          setMatchMustHave(previousMatchUi.matchMustHave);
          setMatchPopulation(previousMatchUi.matchPopulation);
          setMatchLocationPreference(previousMatchUi.matchLocationPreference);
        }
        // Back to the screen it was sent from, with the same Back target
        // (setTab alone would record the tab the user is on now as the one
        // Match was opened over).
        setTab(previousMatchUi.tab);
        if (previousMatchUi.tab === 'match') setMatchOrigin(previousMatchUi.matchOrigin);
        // Cancel a composer close still in progress, and reopen the composer
        // (never its nested confirm) once the screen is clear.
        packetCloseTokenRef.current += 1;
        packetClosingRef.current = false;
        setPacketSendConfirm(false);
        afterSheetCloses(() => setPacketTarget((current) => current ?? previousMatchUi.packetTarget));
        setPacketAudience(previousMatchUi.packetAudience);
        setPacketText(previousMatchUi.packetText);
      },
      'The packet log',
    ).then((saved) => {
      if (!saved) return;
      countUse('packet_shared');
      // A packet sent with "assign" made a new referral; a packet sent again
      // for a referral already logged only stamped it.
      if (assignOnSend) countUse('referral_logged');
      Alert.alert('Packet logged', followUp
        ? `Referral logged, touch recorded, and a follow-up was set for ${shortDate(followUp.dueOn)}.`
        : 'Packet stamped on the existing referral and the touch recorded. Its admit check is already scheduled, or its answer is already recorded.');
    });
  }

  return {
    confirmDisclosedRelationship, licenseConcernFor, confirmLicenseConcern, openPacketComposer, openPacketForAssigned, switchPacketAudience,
    addCaseBriefToPacket, buildPlacementDecision, placementRankFor, clearPendingPlacement, beginShareSheet, sharePacketText, closePacketComposer,
    finalizePacketSend,
  };
}

export type PacketActionsModel = ReturnType<typeof usePacketActions>;
