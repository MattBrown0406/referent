import { useEffect, useState } from 'react';
import { Alert } from 'react-native';
import { Partner } from '../../data';
import { cardFill, cardReadingLine, type CardDifference, type CardReading } from '../../lib/card-reading';
import { parseWholeDollars } from '../../lib/business';
import {
  type CaseBenefits,
  EMPTY_NETWORK_BENEFITS,
  EMPTY_VOB_COSTS,
  type PartnerPlanStatus,
  type VobRequest,
  changedVobCostsPatch,
  isVobAnswered,
  mergePlanCostsChanges,
  memberIdLast4,
  nextBusinessDay,
  planNetworkStatusForPartner,
  vobChaseTitle,
  vobCostsFromRow,
  vobCostsToPatch,
} from '../../lib/insurance';
import { familyCostForProgram, perProgramNetwork, type FamilyCostEstimate } from '../../lib/family-cost';
import { parsePlanCostsDraft, parseVobCostsDraft, planCostsDraft, vobCostsDraft, type NetworkBenefitsDraft } from '../../lib/family-cost-form';
import { FollowUp } from '../../lib/store';
import { countUse } from '../../lib/usage';
import { caseIsSample, partnerIsSample } from '../../lib/sample-data';
import { blockedForSample } from '../../lib/SampleGuardNotice';
import { PacketFitInput } from '../../lib/packet';
import { CaseRecord, fetchCaseBenefits, fetchPartnersForPlan, requestVob, saveCaseBenefits, isOpenCase, updateVobStatus } from '../../lib/cases';
import type { CaseBenefitsFormState, VobRequestFormState, VobAnswerFormState } from '../types';
import { LIST_ROWS_SHOWN } from '../constants';
import { localDateStamp } from '../helpers/dates';
import { makeId } from '../helpers/async';
import type { SessionStateModel, SnapshotSyncModel } from './session';
import type { NetworkStateModel } from './network';
import type { CaseStateModel, CaseFileModel } from './cases';
import type { MatchFormStateModel } from './match';
import type { SampleStateModel } from './samples';
import type { LiveDataModel } from './live';

// Insurance: each case's plan and VOB requests, the plan and VOB forms, plan
// statuses, and the loaders that read them.
export function useBenefitsState(sessionState: SessionStateModel) {
  const { activeUserId, activeUserIdRef } = sessionState;
  // Insurance workflow: the family's plan and the VOB requests, per case,
  // read from the server when a case opens or a match links to one. Not
  // part of the offline copy: a case file opened without a connection shows
  // "needs a connection" on the Benefits card instead.
  const [benefitsByCase, setBenefitsByCase] = useState<Record<string, CaseBenefits | null>>({});
  const [vobsByCase, setVobsByCase] = useState<Record<string, VobRequest[]>>({});
  const [benefitsLoadedFor, setBenefitsLoadedFor] = useState<Record<string, 'remote' | 'unavailable'>>({});
  const [benefitsForm, setBenefitsForm] = useState<CaseBenefitsFormState | null>(null);
  const [vobForm, setVobForm] = useState<VobRequestFormState | null>(null);
  const [vobRowLimit, setVobRowLimit] = useState(LIST_ROWS_SHOWN);
  const vobFormOpen = Boolean(vobForm);
  useEffect(() => { if (!vobFormOpen) setVobRowLimit(LIST_ROWS_SHOWN); }, [vobFormOpen]);
  const [vobAnswerForm, setVobAnswerForm] = useState<VobAnswerFormState | null>(null);
  const [vobSaving, setVobSaving] = useState(false);
  // True cost to the family (src/lib/family-cost.ts): the length of stay each
  // case's estimates use (30 days until changed; this device, this session),
  // and whether the server stores the amounts (false before 20261104120000).
  const [costDaysByCase, setCostDaysByCase] = useState<Record<string, number>>({});
  const [benefitCostsAvailable, setBenefitCostsAvailable] = useState(true);
  // "Which of my partners take this plan?" from partners_for_plan, keyed by
  // "<plan>|<state>". The Directory filter and the VOB suggestion list read it.
  const [planStatuses, setPlanStatuses] = useState<Record<string, PartnerPlanStatus[]>>({});
  const [directoryPlan, setDirectoryPlan] = useState('');

  // True cost to the family (src/lib/family-cost.ts) for one program, from
  // the linked case's plan and VOB answers. Display only: the ranking never
  // reads it. Null when there is nothing to estimate from: no linked case,
  // its benefits not loaded, or (insured) no plan on file.
  // A match whose payment is not the plan on file (another carrier, or no
  // carrier on the plan) gets no estimate from that plan's numbers: the
  // card says "unknown — the match's payment isn't the plan on file".
  function familyCostFor(caseId: string | null | undefined, insurance: string, partner: Partner, networkStatus: PacketFitInput['networkStatus']): FamilyCostEstimate | null {
    if (!caseId || benefitsLoadedFor[caseId] !== 'remote' || !benefitCostsAvailable) return null;
    const plan = benefitsByCase[caseId] ?? null;
    if (insurance !== 'Cash pay' && !plan) return null;
    return familyCostForProgram({ insurance, plan, planCarrier: plan?.carrier ?? '', requests: vobsByCase[caseId] || [], partner, perProgram: perProgramNetwork(networkStatus), days: costDaysByCase[caseId] });
  }

  // ─── Insurance workflow: the Benefits card ──────────────────────────────
  // The plan and the VOB requests for one case, straight from the server.
  // Never cached: a case opened offline shows the card as unavailable.
  async function loadCaseBenefits(caseId: string): Promise<void> {
    const userId = activeUserId;
    if (!userId) return;
    try {
      const file = await fetchCaseBenefits(caseId);
      if (activeUserIdRef.current !== userId) return;
      setBenefitsByCase((current) => ({ ...current, [caseId]: file.plan }));
      setVobsByCase((current) => ({ ...current, [caseId]: file.requests }));
      setBenefitCostsAvailable(file.costsAvailable);
      setBenefitsLoadedFor((current) => ({ ...current, [caseId]: 'remote' }));
    } catch {
      if (activeUserIdRef.current !== userId) return;
      setBenefitsLoadedFor((current) => ({ ...current, [caseId]: 'unavailable' }));
    }
  }

  // partners_for_plan for one plan (and optional state), cached by key for
  // the session. Returns the cached answer at once when it is there.
  async function loadPlanStatuses(plan: string, state: string): Promise<PartnerPlanStatus[] | null> {
    const key = `${plan}|${state || 'ANY'}`;
    if (planStatuses[key]) return planStatuses[key];
    const userId = activeUserId;
    if (!userId || !plan || plan === 'Cash pay') return null;
    try {
      const rows = await fetchPartnersForPlan(plan, state || 'ANY');
      if (activeUserIdRef.current !== userId) return null;
      setPlanStatuses((current) => ({ ...current, [key]: rows }));
      return rows;
    } catch {
      return null;
    }
  }

  return {
    benefitsByCase, setBenefitsByCase, vobsByCase, setVobsByCase, benefitsLoadedFor, setBenefitsLoadedFor, benefitsForm, setBenefitsForm, vobForm,
    setVobForm, vobRowLimit, setVobRowLimit, vobAnswerForm, setVobAnswerForm, vobSaving, setVobSaving, costDaysByCase, setCostDaysByCase,
    benefitCostsAvailable, setBenefitCostsAvailable, planStatuses, setPlanStatuses, directoryPlan, setDirectoryPlan, familyCostFor, loadCaseBenefits,
    loadPlanStatuses,
  };
}

export type BenefitsStateModel = ReturnType<typeof useBenefitsState>;

// Editing a case's plan and costs, and requesting and answering a VOB.
export function useBenefitActions(
  sessionState: SessionStateModel,
  networkState: NetworkStateModel,
  caseState: CaseStateModel,
  benefitsState: BenefitsStateModel,
  matchFormState: MatchFormStateModel,
  sampleState: SampleStateModel,
  snapshotSync: SnapshotSyncModel,
  caseFile: CaseFileModel,
  liveData: LiveDataModel,
) {
  const { activeUserId } = sessionState;
  const { sampleIdx } = sampleState;
  const { partners, referrals, referralMatches, touches, followUps, setFollowUps, scorecards } = networkState;
  const { cases, activeCaseId, activeCaseIdRef, setCaseEvents } = caseState;
  const {
    benefitsByCase, setBenefitsByCase, vobsByCase, setVobsByCase, benefitsLoadedFor, benefitsForm, setBenefitsForm, setVobForm, vobAnswerForm,
    setVobAnswerForm, vobSaving, setVobSaving, benefitCostsAvailable, loadCaseBenefits, loadPlanStatuses,
  } = benefitsState;
  const { familyAssessmentCaseId, cardReadRef } = matchFormState;
  const { settleOptimisticWrite, mutationSlotAvailable } = snapshotSync;
  const { applyCaseEvent, promptNextStepIfNone } = caseFile;
  const { planStatusIndex } = liveData;
  // The client-side reading of a partner's own data, used while the server
  // answer is loading or unreachable. Same rule as partners_for_plan minus
  // the linked listing, which the server reads.
  function planStatusFor(partner: Partner, plan: string, state: string): PartnerPlanStatus {
    const key = `${plan}|${state || 'ANY'}`;
    const fromServer = planStatusIndex.get(key)?.get(partner.id);
    if (fromServer) return fromServer;
    return {
      partnerId: partner.id,
      organization: partner.organization,
      networkStatus: planNetworkStatusForPartner(partner, plan),
      source: planNetworkStatusForPartner(partner, plan) === 'unknown' ? 'none' : 'partner',
      sameState: !state || state === 'ANY' ? null : partner.state === state,
    };
  }

  // The plan editor opens only on what the server holds for this case right
  // now (benefitsLoadedFor 'remote'): an editor opened on nothing, or on a
  // copy a failed refresh left behind, would save its blanks over the plan.
  function benefitsEditorBlock(caseId: string): { title: string; message: string } | null {
    const loaded = benefitsLoadedFor[caseId];
    if (loaded === 'remote') return null;
    return loaded === 'unavailable'
      ? { title: 'Benefits need a connection', message: 'The plan could not be loaded, so it cannot be edited yet. Pull to refresh once you are back online.' }
      : { title: 'Benefits are still loading', message: 'The plan is on its way from the server. Try again in a moment.' };
  }

  function openBenefitsEditor(record: CaseRecord) {
    const blocked = benefitsEditorBlock(record.id);
    if (blocked) {
      Alert.alert(blocked.title, blocked.message);
      if (benefitsLoadedFor[record.id] === 'unavailable') void loadCaseBenefits(record.id);
      return;
    }
    const plan = benefitsByCase[record.id];
    setBenefitsForm({
      carrier: plan?.carrier || '',
      planName: plan?.planName || '',
      memberIdLast4: plan?.memberIdLast4 || '',
      subscriberRelationship: plan?.subscriberRelationship || '',
      costs: planCostsDraft(plan),
      openedCosts: plan ? { inNetwork: plan.inNetwork, outOfNetwork: plan.outOfNetwork, oonBenefits: plan.oonBenefits } : null,
    });
  }

  // "Read the card into Benefits" from the family assessment: the plan
  // editor opens on what the case holds now, with only the empty fields
  // filled from the card and every difference shown. Saving is the normal
  // save. A reading for a case that is no longer open is dropped.
  function openBenefitsFromCard(caseId: string, reading: CardReading) {
    const record = cases.find((item) => item.id === caseId);
    if (!record || activeCaseIdRef.current !== caseId || familyAssessmentCaseId !== caseId || benefitsForm) return;
    const blocked = benefitsEditorBlock(caseId);
    if (blocked) {
      Alert.alert(blocked.title, `${blocked.message}\n\nRead from the card: ${cardReadingLine(reading)}.`);
      if (benefitsLoadedFor[caseId] === 'unavailable') void loadCaseBenefits(caseId);
      return;
    }
    const plan = benefitsByCase[caseId];
    const fill = cardFill({ carrier: plan?.carrier || '', planName: plan?.planName || '', memberIdLast4: plan?.memberIdLast4 || '' }, reading);
    setBenefitsForm({
      carrier: fill.fields.carrier,
      planName: fill.fields.planName,
      memberIdLast4: fill.fields.memberIdLast4,
      subscriberRelationship: plan?.subscriberRelationship || '',
      costs: planCostsDraft(plan),
      openedCosts: plan ? { inNetwork: plan.inNetwork, outOfNetwork: plan.outOfNetwork, oonBenefits: plan.oonBenefits } : null,
      fromCard: { filled: fill.filled, differences: fill.differences, cardCarrier: reading.cardCarrier, note: reading.note },
    });
  }
  cardReadRef.current = openBenefitsFromCard;

  // The plan editor's "Use the card's" on one difference: that field takes the card's reading.
  function takeCardReading(difference: CardDifference) {
    setBenefitsForm((current) => {
      if (!current?.fromCard) return current;
      return {
        ...current,
        [difference.field]: difference.read,
        fromCard: {
          ...current.fromCard,
          filled: [...current.fromCard.filled, difference.label],
          differences: current.fromCard.differences.filter((item) => item.field !== difference.field),
        },
      };
    });
  }

  // One cost field of the plan editor (network: inNetwork / outOfNetwork).
  function setBenefitsCost(network: 'inNetwork' | 'outOfNetwork', key: keyof NetworkBenefitsDraft, value: string) {
    setBenefitsForm((current) => (current ? { ...current, costs: { ...current.costs, [network]: { ...current.costs[network], [key]: value } } } : current));
  }

  function saveBenefits(record: CaseRecord) {
    const form = benefitsForm;
    if (!form) return;
    if (!mutationSlotAvailable('The insurance plan')) return;
    const last4 = memberIdLast4(form.memberIdLast4);
    if (form.memberIdLast4.trim() && last4.length !== 4) {
      Alert.alert('Member id', 'Enter the last four characters of the member id, or leave it blank.');
      return;
    }
    // The amounts are whole dollars, checked as the server checks them. A
    // server without them (benefitCostsAvailable) keeps what it had: none.
    const parsedCosts = benefitCostsAvailable ? parsePlanCostsDraft(form.costs) : null;
    if (parsedCosts && !parsedCosts.ok) {
      Alert.alert('Plan benefits', parsedCosts.message);
      return;
    }
    const previousPlan = benefitsByCase[record.id] ?? null;
    // Only the amounts changed in the editor move; the rest stay as the case
    // holds them now (a teammate may have changed one meanwhile).
    const costs = parsedCosts?.ok ? mergePlanCostsChanges(previousPlan, form.openedCosts, parsedCosts.value) : {
      inNetwork: previousPlan?.inNetwork ?? EMPTY_NETWORK_BENEFITS,
      outOfNetwork: previousPlan?.outOfNetwork ?? EMPTY_NETWORK_BENEFITS,
      oonBenefits: previousPlan?.oonBenefits ?? null,
    };
    const optimistic: CaseBenefits = {
      caseId: record.id,
      carrier: form.carrier.trim(),
      planName: form.planName.trim(),
      memberIdLast4: last4,
      subscriberRelationship: form.subscriberRelationship,
      ...costs,
      updatedAt: new Date().toISOString(),
    };
    setBenefitsByCase((current) => ({ ...current, [record.id]: optimistic }));
    setBenefitsForm(null);
    const eventId = makeId('e');
    let saved: Awaited<ReturnType<typeof saveCaseBenefits>> | null = null;
    void settleOptimisticWrite(
      async () => {
        saved = await saveCaseBenefits(record.id, eventId, {
          carrier: optimistic.carrier,
          planName: optimistic.planName,
          memberIdLast4: optimistic.memberIdLast4,
          subscriberRelationship: optimistic.subscriberRelationship,
          ...(parsedCosts?.ok ? { costs: parsedCosts.value, costsOpened: form.openedCosts } : {}),
        });
      },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => setBenefitsByCase((current) => ({ ...current, [record.id]: previousPlan })),
      'The insurance plan',
    ).then((ok) => {
      if (!ok || !saved) return;
      countUse('benefits_saved');
      const confirmed = saved as Awaited<ReturnType<typeof saveCaseBenefits>>;
      setBenefitsByCase((current) => ({
        ...current,
        [record.id]: { ...optimistic, carrier: confirmed.carrier, planName: confirmed.planName, memberIdLast4: confirmed.memberIdLast4, subscriberRelationship: confirmed.subscriberRelationship, updatedAt: confirmed.occurredAt },
      }));
      if (confirmed.eventBody && activeCaseId === record.id) {
        applyCaseEvent({ id: eventId, caseId: record.id, kind: 'system', body: confirmed.eventBody, occurredAt: confirmed.occurredAt, actorId: activeUserId.toLowerCase() });
      }
    });
  }

  // "Request VOB" from the Benefits card: opens the picker, pre-filled with
  // the partners that take the plan (in-network first) when a plan is set.
  function openVobRequest(record: CaseRecord, partnerId: string | null = null) {
    const plan = benefitsByCase[record.id];
    const linked = referralMatches.find((item) => item.id === record.matchProfileId) || referralMatches.find((item) => item.caseId === record.id);
    if (plan?.carrier) void loadPlanStatuses(plan.carrier, linked?.state || 'ANY');
    setVobForm({ caseId: record.id, partnerId, programName: '', note: '' });
  }

  // Creates the request (status requested), the chase follow-up due the
  // next business day and assigned to whoever asked, and the timeline entry,
  // in one server transaction. The optimistic rows match what lands.
  // Sample workspace: a benefits check ties a case to a program, and the two
  // must be the same kind (the server refuses a sample row with a real one).
  // True when they are not: the reason has been shown and nothing is asked.
  function vobBlockedForSample(record: CaseRecord, partner: Partner | undefined): boolean {
    if (!partner || caseIsSample(record, sampleIdx) === partnerIsSample(partner, sampleIdx)) return false;
    return blockedForSample('benefits_check', { case: record, partner }, sampleIdx);
  }

  function submitVobRequest(form: VobRequestFormState) {
    const record = cases.find((item) => item.id === form.caseId);
    if (!record) return;
    const partner = form.partnerId ? partners.find((item) => item.id === form.partnerId) : undefined;
    if (vobBlockedForSample(record, partner)) return;
    const programName = partner ? partner.organization : form.programName.trim();
    if (!programName) {
      Alert.alert('Which program?', 'Pick a partner or type the program name.');
      return;
    }
    if (!mutationSlotAvailable('The VOB request')) return;
    const now = new Date();
    const id = makeId('v');
    const followUpId = makeId('f');
    const eventId = makeId('e');
    const dueOn = nextBusinessDay(localDateStamp());
    const optimistic: VobRequest = {
      id,
      caseId: record.id,
      partnerId: partner?.id,
      globalPartnerId: partner?.globalPartnerId,
      programName,
      status: 'requested',
      requestedAt: now.toISOString(),
      requestedBy: activeUserId.toLowerCase(),
      answeredBy: '',
      note: form.note.trim(),
      quotedOutOfPocket: null,
      ...EMPTY_VOB_COSTS,
      followUpId,
    };
    const followUp: FollowUp = {
      id: followUpId,
      caseId: record.id,
      partnerId: partner?.id,
      kind: 'waiting_on',
      waitingOn: programName,
      title: vobChaseTitle(programName),
      dueOn,
      note: '',
      status: 'open',
      assignedTo: activeUserId.toLowerCase(),
    };
    const previousVobs = vobsByCase[record.id] || [];
    const previousFollowUps = followUps;
    const nextFollowUps = [followUp, ...previousFollowUps];
    setVobsByCase((current) => ({ ...current, [record.id]: [optimistic, ...previousVobs] }));
    setFollowUps(nextFollowUps);
    setVobForm(null);
    const eventBody = `VOB requested: ${programName}`;
    if (activeCaseId === record.id) {
      applyCaseEvent({ id: eventId, caseId: record.id, kind: 'system', body: eventBody, occurredAt: optimistic.requestedAt, actorId: activeUserId.toLowerCase() });
    }
    let saved: Awaited<ReturnType<typeof requestVob>> | null = null;
    void settleOptimisticWrite(
      async () => {
        saved = await requestVob({
          id, caseId: record.id, partnerId: partner?.id, programName, note: optimistic.note, dueOn, followUpId, eventId,
        });
      },
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps: previousFollowUps, scorecards },
      () => {
        setVobsByCase((current) => ({ ...current, [record.id]: previousVobs }));
        setFollowUps(previousFollowUps);
        setCaseEvents((current) => current.filter((item) => item.id !== eventId));
      },
      'The VOB request',
    ).then((ok) => {
      if (!ok || !saved) return;
      countUse('vob_requested');
      const confirmed = saved as Awaited<ReturnType<typeof requestVob>>;
      setVobsByCase((current) => ({
        ...current,
        [record.id]: (current[record.id] || []).map((item) => item.id === id
          ? { ...item, programName: confirmed.programName, globalPartnerId: confirmed.globalPartnerId, requestedAt: confirmed.requestedAt, followUpId: confirmed.followUpId }
          : item),
      }));
      if (confirmed.dueOn && confirmed.dueOn !== dueOn) {
        setFollowUps((current) => current.map((item) => item.id === followUpId ? { ...item, dueOn: confirmed.dueOn as string } : item));
      }
    });
  }

  // One tap from a match result or a partner profile. The case comes from
  // the match profile when it is linked to one; otherwise the user picks
  // among the most recently active open cases.
  function quickRequestVob(partner: Partner, caseId?: string) {
    const submit = (targetCaseId: string) => {
      const record = cases.find((item) => item.id === targetCaseId);
      if (!record) return;
      if (vobBlockedForSample(record, partner)) return;
      const already = (vobsByCase[targetCaseId] || []).find((item) => item.partnerId === partner.id && !isVobAnswered(item.status));
      if (already) {
        Alert.alert('Already asked', `A VOB request to ${partner.organization} is still open on ${record.title}.`);
        return;
      }
      Alert.alert(
        'Request VOB',
        `Ask ${partner.organization} to verify benefits for ${record.title}? A reminder to check on it lands on your Today list the next business day.`,
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Request VOB', onPress: () => submitVobRequest({ caseId: targetCaseId, partnerId: partner.id, programName: '', note: '' }) },
        ],
      );
    };
    if (caseId && cases.some((item) => item.id === caseId)) {
      submit(caseId);
      return;
    }
    // The families offered are the same kind as the program: a real program
    // is never offered a sample case, nor a sample program a real one.
    const samplePartner = partnerIsSample(partner, sampleIdx);
    const candidates = cases.filter(isOpenCase).filter((record) => caseIsSample(record, sampleIdx) === samplePartner)
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 5);
    if (!candidates.length) {
      Alert.alert('No open case', 'Open a case file for the family first, then request the VOB from there.');
      return;
    }
    Alert.alert('Which family?', 'The VOB request lands on the case file.', [
      ...candidates.map((record): { text: string; onPress: () => void } => ({
        text: record.title,
        onPress: () => submit(record.id),
      })),
      { text: 'Cancel', style: 'cancel' },
    ]);
  }

  function openVobAnswer(request: VobRequest) {
    setVobAnswerForm({
      requestId: request.id,
      status: request.status,
      answeredBy: request.answeredBy,
      note: request.note,
      quoted: request.quotedOutOfPocket == null ? '' : String(request.quotedOutOfPocket),
      costs: vobCostsDraft(request),
      openedCosts: { allowedDailyRate: request.allowedDailyRate, billedDailyRate: request.billedDailyRate, copayPerDay: request.copayPerDay, precertRequired: request.precertRequired },
    });
  }

  // Records what the program said. A status change is written to the
  // timeline by the server with the member who recorded it; an answer also
  // completes the chase follow-up.
  function saveVobAnswer(record: CaseRecord) {
    const form = vobAnswerForm;
    if (!form || vobSaving) return;
    const current = (vobsByCase[record.id] || []).find((item) => item.id === form.requestId);
    if (!current) return;
    const quotedParsed = parseWholeDollars(form.quoted);
    if (quotedParsed === undefined) {
      Alert.alert('Out of pocket', 'Enter whole dollars, or leave it blank.');
      return;
    }
    const parsedCosts = benefitCostsAvailable ? parseVobCostsDraft(form.costs) : null;
    if (parsedCosts && !parsedCosts.ok) {
      Alert.alert('Daily rates', parsedCosts.message);
      return;
    }
    if (!mutationSlotAvailable('The VOB update')) return;
    const quoted = quotedParsed ?? null;
    const nowIso = new Date().toISOString();
    const statusChanged = form.status !== current.status;
    const optimistic: VobRequest = {
      ...current,
      status: form.status,
      answeredBy: form.answeredBy.trim(),
      note: form.note.trim(),
      quotedOutOfPocket: quoted,
      // Only the rates changed in the form move; the rest stay as they are now.
      ...(parsedCosts?.ok ? vobCostsFromRow({ ...vobCostsToPatch(current), ...changedVobCostsPatch(form.openedCosts, parsedCosts.value) }) : {}),
      answeredAt: isVobAnswered(form.status) ? (statusChanged || !current.answeredAt ? nowIso : current.answeredAt) : undefined,
    };
    const previousVobs = vobsByCase[record.id] || [];
    const previousFollowUps = followUps;
    const nextFollowUps = statusChanged && isVobAnswered(form.status) && current.followUpId
      ? previousFollowUps.map((item) => item.id === current.followUpId && item.status === 'open' ? { ...item, status: 'done' as const, completedAt: nowIso } : item)
      : previousFollowUps;
    setVobsByCase((state) => ({ ...state, [record.id]: previousVobs.map((item) => item.id === current.id ? optimistic : item) }));
    setFollowUps(nextFollowUps);
    setVobAnswerForm(null);
    setVobSaving(true);
    const eventId = makeId('e');
    let saved: Awaited<ReturnType<typeof updateVobStatus>> | null = null;
    void settleOptimisticWrite(
      async () => {
        saved = await updateVobStatus(current.id, eventId, {
          status: form.status,
          answeredBy: optimistic.answeredBy,
          note: optimistic.note,
          quotedOutOfPocket: quoted,
          ...(parsedCosts?.ok ? { costs: parsedCosts.value, costsOpened: form.openedCosts } : {}),
        });
      },
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps: previousFollowUps, scorecards },
      () => {
        setVobsByCase((state) => ({ ...state, [record.id]: previousVobs }));
        setFollowUps(previousFollowUps);
      },
      'The VOB update',
    ).then((ok) => {
      setVobSaving(false);
      if (!ok || !saved) return;
      const confirmed = saved as Awaited<ReturnType<typeof updateVobStatus>>;
      setVobsByCase((state) => ({
        ...state,
        [record.id]: (state[record.id] || []).map((item) => item.id === current.id
          ? { ...item, status: confirmed.status, answeredAt: confirmed.answeredAt, answeredBy: confirmed.answeredBy, note: confirmed.note, quotedOutOfPocket: confirmed.quotedOutOfPocket }
          : item),
      }));
      if (confirmed.eventBody && activeCaseId === record.id) {
        applyCaseEvent({ id: eventId, caseId: record.id, kind: 'system', body: confirmed.eventBody, occurredAt: confirmed.occurredAt, actorId: activeUserId.toLowerCase() });
      }
      // The answer completed the VOB's step: if that was the case's last
      // open one, ask for the next.
      if (nextFollowUps !== previousFollowUps) promptNextStepIfNone(record, nextFollowUps);
    });
  }

  return {
    planStatusFor, benefitsEditorBlock, openBenefitsEditor, takeCardReading, setBenefitsCost, saveBenefits, openVobRequest, submitVobRequest,
    quickRequestVob, openVobAnswer, saveVobAnswer,
  };
}

export type BenefitActionsModel = ReturnType<typeof useBenefitActions>;
