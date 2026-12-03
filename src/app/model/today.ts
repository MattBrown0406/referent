import { captureInteractionScope } from '../../lib/interaction-scope';
import { isPartnerPurpose } from '../../lib/partner-purpose';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState } from 'react-native';
import { Partner, shortDate } from '../../data';
import { describeError, LeadTakenError } from '../../lib/errors';
import { memberDisplayName } from '../../lib/org';
import { openCallOrText, outcomeSuffix, type PhoneActionResult } from '../../lib/phone-actions';
import { completeFollowUpWithNext, createFollowUp, FollowUp, FollowUpKind, logContactActivity, Touch, updateFollowUp } from '../../lib/store';
import { countUse } from '../../lib/usage';
import {
  buildTodaySections,
  countTodayActions,
  cardAssignee,
  casesNeedingNextStep,
  defaultTodayScope,
  leavesCaseWithoutNextStep,
  filterTodaySections,
  type TodayScope,
  newLeadCards,
  nextStepDate,
  partnersDueToday,
  prunePartnerSnoozes,
  skipFollowUpsOnCaseClose,
  snoozeDate,
  TodayCard,
  WhenChoice,
} from '../../lib/today';
import {
  CaseContact,
  CaseEvent,
  CaseRecord,
  CaseStatus,
  assignCase,
  completeFollowUpWithCase,
  logCaseEvent,
  searchCases,
  takeCase,
} from '../../lib/cases';
import type { TodayListSection, TimePeriod } from '../types';
import { TODAY_ROWS_SHOWN, partnerSnoozeKey } from '../constants';
import { localDateStamp, addDaysStamp, clockTime, relativeActivity, twelveHourToStoredTime, storedTimeToTwelveHour } from '../helpers/dates';
import { makeId } from '../helpers/async';
import type { SessionStateModel, SnapshotSyncModel, ServerRefreshModel } from './session';
import type { NetworkStateModel } from './network';
import type { CaseStateModel, CaseFileModel, CaseEditsModel } from './cases';
import type { LeadStateModel } from './leads';
import type { LookupsModel } from './lookups';
import type { ReferralStateModel } from './referrals';

// Today: the done, next-step, snooze, quick-add and note sheets, the clock
// tick, and what a notification is waiting to open.
export function useTodayState() {
  const [todayRowLimits, setTodayRowLimits] = useState<Record<TodayListSection, number>>({ partnerPromises: TODAY_ROWS_SHOWN, overdue: TODAY_ROWS_SHOWN, needsNextStep: TODAY_ROWS_SHOWN, today: TODAY_ROWS_SHOWN, partnersDue: TODAY_ROWS_SHOWN });
  const [pendingNotificationPartnerId, setPendingNotificationPartnerId] = useState<string | null>(null);
  // Today Command Center (v4)
  const [partnerSnoozes, setPartnerSnoozes] = useState<Record<string, string>>({});
  const [showHomeMore, setShowHomeMore] = useState(false);
  const [doneCard, setDoneCard] = useState<TodayCard | null>(null); // "Done — what's next?" sheet
  const [nextStepCard, setNextStepCard] = useState<TodayCard | null>(null); // Set-next-step sheet
  const [doneStatusPicker, setDoneStatusPicker] = useState(false); // Close-the-loop case status picker
  const [stepForm, setStepForm] = useState<{ contactId?: string; kind: FollowUpKind; when: WhenChoice; customDate: string; time: string; timePeriod: TimePeriod; waitingOn: string; note: string }>({ kind: 'follow_up', when: 'tomorrow', customDate: '', time: '', timePeriod: 'AM', waitingOn: '', note: '' });
  const [snoozeCard, setSnoozeCard] = useState<TodayCard | null>(null);
  const [showQuickAdd, setShowQuickAdd] = useState(false);
  const [quickAddForm, setQuickAddForm] = useState<{ contactId?: string; kind: FollowUpKind; title: string; targetType: 'none' | 'case' | 'partner'; targetId: string; targetSearch: string; when: WhenChoice; customDate: string; time: string; timePeriod: TimePeriod; waitingOn: string }>({ kind: 'follow_up', title: '', targetType: 'none', targetId: '', targetSearch: '', when: 'today', customDate: '', time: '', timePeriod: 'AM', waitingOn: '' });
  const [contactPick, setContactPick] = useState<{ card: TodayCard; action: 'call' | 'text'; contacts: CaseContact[] } | null>(null);
  const [todayQuickNote, setTodayQuickNote] = useState<{ card: TodayCard; action: 'call' | 'text'; contact?: CaseContact } | null>(null);
  const [todayScopeChoice, setTodayScopeChoice] = useState<TodayScope | null>(null);
  const [pendingNotificationCaseId, setPendingNotificationCaseId] = useState<string | null>(null);
  const [nowTick, setNowTick] = useState(() => new Date());
  // The local day Today is sorted against (due today vs overdue). It moves at
  // midnight and on every return to the foreground, so a list left open
  // overnight, or reopened offline the next morning, is never a day behind.
  const [todayStamp, setTodayStamp] = useState(localDateStamp);
  // When a notification asked to open something, and the case list as of the
  // latest render (the tap handler runs outside render).
  const pendingNotificationAtRef = useRef(0);

  return {
    todayRowLimits, setTodayRowLimits, pendingNotificationPartnerId, setPendingNotificationPartnerId, partnerSnoozes, setPartnerSnoozes,
    showHomeMore, setShowHomeMore, doneCard, setDoneCard, nextStepCard, setNextStepCard, doneStatusPicker, setDoneStatusPicker, stepForm,
    setStepForm, snoozeCard, setSnoozeCard, showQuickAdd, setShowQuickAdd, quickAddForm, setQuickAddForm, contactPick, setContactPick,
    todayQuickNote, setTodayQuickNote, todayScopeChoice, setTodayScopeChoice, pendingNotificationCaseId, setPendingNotificationCaseId, nowTick,
    setNowTick, todayStamp, setTodayStamp, pendingNotificationAtRef,
  };
}

export type TodayStateModel = ReturnType<typeof useTodayState>;

// Case search, Today's sections, and who each case and step is assigned to.
export function useTodayData(
  sessionState: SessionStateModel,
  networkState: NetworkStateModel,
  caseState: CaseStateModel,
  todayState: TodayStateModel,
  leadState: LeadStateModel,
  snapshotSync: SnapshotSyncModel,
  caseFile: CaseFileModel,
  serverRefresh: ServerRefreshModel,
  lookups: LookupsModel,
) {
  const { authGenerationRef, members, activeUserId, activeUserIdRef, localChangeSerialRef } = sessionState;
  const { partners, referrals, referralMatches, touches, followUps, setFollowUps, scorecards } = networkState;
  const { cases, setCases, activeCaseIdRef, allCaseContacts, caseSearch, setCaseSearchResults, setCaseSearching } = caseState;
  const { partnerSnoozes, todayScopeChoice, setNowTick, todayStamp, setTodayStamp } = todayState;
  const { leadSettings } = leadState;
  const { settleOptimisticWrite, mutationSlotAvailable } = snapshotSync;
  const { applyCaseEvent } = caseFile;
  const { refreshFromServer } = serverRefresh;
  const { partnerById, caseById, referralById } = lookups;
  // ─── Case search ("the 14 months ago moment") ────────────────────────────

  useEffect(() => {
    const query = caseSearch.trim();
    if (!query) {
      setCaseSearchResults(null);
      setCaseSearching(false);
      return;
    }
    setCaseSearching(true);
    let cancelled = false;
    const userId = activeUserId;
    const timer = setTimeout(() => {
      searchCases(query)
        .then((results) => { if (!cancelled && userId && activeUserIdRef.current === userId) { setCaseSearchResults(results); setCaseSearching(false); } })
        .catch(() => { if (!cancelled && userId && activeUserIdRef.current === userId) { setCaseSearchResults([]); setCaseSearching(false); } });
    }, 300);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [caseSearch, activeUserId]);

  // ─── Today Command Center ───────────────────────────────────────────────
  // Home is a prioritized operating list built from open follow_ups (mirroring
  // the today_actions view semantics client-side) + virtual partner-cadence
  // cards. Every card action either logs work or forces a decision.

  function followUpContext(followUp: FollowUp) {
    const partner = followUp.partnerId ? partnerById.get(followUp.partnerId) : undefined;
    const linkedCase = followUp.caseId ? caseById.get(followUp.caseId) : undefined;
    const referral = followUp.referralId ? referralById.get(followUp.referralId) : undefined;
    return {
      caseTitle: linkedCase?.title,
      partnerName: partner ? partner.organization : undefined,
      partnerPhone: partner?.phone || undefined,
      // Every outbound referral is waiting on the admit answer until one is
      // recorded, whether it went out by packet or by Assign & refer (which
      // never stamps packetSentAt).
      // A handoff's reminder is about the handoff, not the admit answer.
      referralAwaitingAnswer: Boolean(referral && referral.direction === 'Outbound' && referral.admitted == null && followUp.kind !== 'referral_handshake'),
    };
  }

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const sync = () => setTodayStamp(localDateStamp());
    const scheduleMidnight = () => {
      if (timer) clearTimeout(timer);
      const now = new Date();
      const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 0, 0, 5);
      timer = setTimeout(() => { sync(); scheduleMidnight(); }, Math.max(1000, next.getTime() - now.getTime()));
    };
    scheduleMidnight();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      sync();
      scheduleMidnight();
    });
    return () => {
      if (timer) clearTimeout(timer);
      subscription.remove();
    };
  }, []);

  const allTodaySections = useMemo(() => {
    const now = new Date();
    const leads = newLeadCards(cases, allCaseContacts, followUps, leadSettings.leadResponseTargetMinutes, now);
    // A closed or lost case's steps leave Today because closing skips them
    // (skipFollowUpsOnCaseClose, as the server does), not by case status: a
    // step scheduled on the case after it closed still shows.
    // An open lead or case with no open step at all: listed until one is set.
    const needsNextStep = casesNeedingNextStep(cases, followUps, now);
    return buildTodaySections(followUps, partnersDueToday(partners, now, partnerSnoozes), now, followUpContext, leads, needsNextStep);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [followUps, partners, cases, allCaseContacts, referrals, partnerSnoozes, leadSettings.leadResponseTargetMinutes, todayStamp]);

  // Mine / Everyone. Only a workspace with staff has the choice; "Mine"
  // keeps what is assigned to me and anything nobody has taken yet, so an
  // unowned item never disappears from everyone's list at once.
  const teamWorkspace = members.length > 1;
  const todayScope: TodayScope = teamWorkspace ? (todayScopeChoice ?? defaultTodayScope(members.length)) : 'everyone';
  const caseAssignee = (caseId: string) => caseById.get(caseId)?.assignedTo;
  const todaySections = useMemo(
    () => filterTodaySections(allTodaySections, todayScope, activeUserId, caseAssignee),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [allTodaySections, todayScope, activeUserId, cases],
  );

  function cardAssigneeLabel(card: TodayCard): string {
    if (!card.followUp && card.kind !== 'no_next_step') return '';
    const assignee = cardAssignee(card, caseAssignee);
    if (!assignee) return 'Unassigned';
    return assignee === activeUserId.toLowerCase() ? 'Yours' : `Assigned to ${memberDisplayName(members, assignee)}`;
  }

  // Assign a case, or take it. The server writes the timeline entry and
  // returns its wording so the optimistic row matches; a failure rolls the
  // case back and says so.
  async function assignCaseTo(caseId: string, assignedTo: string | null) {
    const record = cases.find((item) => item.id === caseId);
    if (!record) return;
    const previousAssignee = record.assignedTo;
    const userId = activeUserIdRef.current;
    const generation = authGenerationRef.current;
    const stillCurrent = () => activeUserIdRef.current === userId && authGenerationRef.current === generation;
    // A refresh that read the server before this lands must not paint over it.
    localChangeSerialRef.current += 1;
    setCases((current) => current.map((item) => (item.id === caseId ? { ...item, assignedTo: assignedTo || undefined } : item)));
    const eventId = makeId('e');
    try {
      const saved = await assignCase(caseId, assignedTo, eventId);
      if (!stillCurrent()) return;
      // …nor one that started while this was in flight.
      localChangeSerialRef.current += 1;
      if (activeCaseIdRef.current === caseId) {
        applyCaseEvent({ id: eventId, caseId, kind: 'system', body: saved.eventBody, occurredAt: saved.occurredAt, actorId: activeUserId.toLowerCase() });
      }
    } catch (error) {
      // Undo this one assignment only, and only in the account and workspace
      // it was made in: the list on screen may be newer, or someone else's.
      if (!stillCurrent()) return;
      localChangeSerialRef.current += 1;
      setCases((current) => current.map((item) => (item.id === caseId ? { ...item, assignedTo: previousAssignee } : item)));
      Alert.alert('Assignment not saved', describeError(error));
    }
  }

  // "Take this lead" on a NEW LEADS card: claim a lead nobody has taken yet.
  // Two teammates can tap at once. take_case only claims an unassigned lead:
  // the later tap is refused (LeadTakenError, naming who has it) and nothing
  // changes on the server, so the card shows the real owner instead of
  // reverting to a stale copy. Taking a lead that is already yours (or a
  // replay) succeeds without a second timeline entry.
  async function takeLead(caseId: string) {
    const record = cases.find((item) => item.id === caseId);
    if (!record) return;
    const previousAssignee = record.assignedTo;
    const userId = activeUserIdRef.current;
    const generation = authGenerationRef.current;
    const stillCurrent = () => activeUserIdRef.current === userId && authGenerationRef.current === generation;
    localChangeSerialRef.current += 1;
    setCases((current) => current.map((item) => (item.id === caseId ? { ...item, assignedTo: userId.toLowerCase() } : item)));
    const eventId = makeId('e');
    try {
      const saved = await takeCase(caseId, eventId);
      if (!stillCurrent()) return;
      localChangeSerialRef.current += 1;
      if (saved.eventBody && activeCaseIdRef.current === caseId) {
        applyCaseEvent({ id: eventId, caseId, kind: 'system', body: saved.eventBody, occurredAt: saved.occurredAt, actorId: userId.toLowerCase() });
      }
    } catch (error) {
      if (!stillCurrent()) return;
      localChangeSerialRef.current += 1;
      if (error instanceof LeadTakenError) {
        const holder = error.takenBy || previousAssignee || undefined;
        setCases((current) => current.map((item) => (item.id === caseId ? { ...item, assignedTo: holder } : item)));
        const holderName = error.takenBy ? members.find((member) => member.userId === error.takenBy)?.displayName : undefined;
        Alert.alert('Already taken', holderName ? `${holderName} already took this lead.` : error.message);
        void refreshFromServer('pull').catch(() => undefined);
        return;
      }
      setCases((current) => current.map((item) => (item.id === caseId ? { ...item, assignedTo: previousAssignee } : item)));
      Alert.alert('Lead not taken', describeError(error));
    }
  }

  function assigneeChoices(onPick: (userId: string | null) => void): { text: string; style?: 'cancel'; onPress?: () => void }[] {
    return [
      ...members.map((member) => ({
        text: member.userId === activeUserId.toLowerCase() ? `${member.displayName} (you)` : member.displayName,
        onPress: () => onPick(member.userId),
      })),
      { text: 'Unassigned', onPress: () => onPick(null) },
      { text: 'Cancel', style: 'cancel' as const },
    ];
  }

  function pickCaseAssignee(record: CaseRecord) {
    Alert.alert('Assigned to', 'Who is handling this case? Its follow-ups follow unless one is assigned on its own.', assigneeChoices((userId) => { void assignCaseTo(record.id, userId); }));
  }

  function pickFollowUpAssignee(followUp: FollowUp) {
    Alert.alert('Assigned to', 'Who is handling this follow-up?', assigneeChoices((userId) => {
      const updated: FollowUp = { ...followUp, assignedTo: userId };
      persistFollowUpChange(updated, followUps.map((item) => (item.id === followUp.id ? updated : item)));
    }));
  }

  function followUpAssigneeLabel(followUp: FollowUp, record: CaseRecord): string {
    if (followUp.assignedTo) return followUp.assignedTo === activeUserId.toLowerCase() ? 'You' : memberDisplayName(members, followUp.assignedTo);
    if (record.assignedTo) return `${record.assignedTo === activeUserId.toLowerCase() ? 'You' : memberDisplayName(members, record.assignedTo)} (case)`;
    return 'Assign';
  }

  // "note · Maria · by Mikayla · 2h ago"; a completed follow-up reads
  // "Done by Mikayla, 2:14 PM". Names only: who did what, never how much.
  function timelineMetaLine(event: CaseEvent, contactName?: string): string {
    const actor = teamWorkspace && event.actorId ? memberDisplayName(members, event.actorId) : '';
    if (actor && event.kind === 'system' && /^(Completed|Done)\b/.test(event.body)) {
      return `Done by ${actor}, ${clockTime(event.occurredAt)}`;
    }
    const bits = [event.kind.replace('_', ' ')];
    if (contactName) bits.push(contactName);
    if (actor) bits.push(`by ${actor}`);
    bits.push(relativeActivity(event.occurredAt));
    return bits.join(' · ');
  }

  // The NEW LEADS clocks tick every 30 seconds while a lead is waiting.
  useEffect(() => {
    if (!todaySections.newLeads.length) return undefined;
    setNowTick(new Date());
    const timer = setInterval(() => setNowTick(new Date()), 30000);
    return () => clearInterval(timer);
  }, [todaySections.newLeads.length]);

  function persistFollowUpChange(updated: FollowUp, nextFollowUps: FollowUp[]) {
    if (!mutationSlotAvailable('The follow-up change')) return;
    const previousFollowUps = followUps;
    setFollowUps(nextFollowUps);
    void settleOptimisticWrite(
      () => updateFollowUp(updated, activeUserId),
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps: previousFollowUps, scorecards },
      () => setFollowUps(previousFollowUps), 'The follow-up change',
    );
  }

  return {
    teamWorkspace, todayScope, caseAssignee, todaySections, practiceHasDue: countTodayActions(allTodaySections).actions > 0, cardAssigneeLabel, takeLead, pickCaseAssignee, pickFollowUpAssignee,
    followUpAssigneeLabel, timelineMetaLine, persistFollowUpChange,
  };
}

export type TodayDataModel = ReturnType<typeof useTodayData>;

// Today's actions: done, next step, snooze, quick add, and contact from a
// card.
export function useTodayActions(
  sessionState: SessionStateModel,
  networkState: NetworkStateModel,
  caseState: CaseStateModel,
  referralState: ReferralStateModel,
  todayState: TodayStateModel,
  snapshotSync: SnapshotSyncModel,
  caseFile: CaseFileModel,
  caseEdits: CaseEditsModel,
  todayData: TodayDataModel,
) {
  const { session, authGenerationRef, activeUserId, activeUserIdRef, afterSheetCloses } = sessionState;
  const {
    partners, setPartners, referrals, referralMatches, touches, setTouches, followUps, setFollowUps, scorecards, openTouchLogger,
  } = networkState;
  const {
    cases, setCases, allCaseContacts, setCaseEvents, quickNoteText, setQuickNoteText, setCaseNextStepCaseId, caseCloseLoopSaving,
    setCaseCloseLoopSaving,
  } = caseState;
  const {
    setShowHandoffs, setOutcomeFollowUp, setOutcomeAnswer, setOutcomeAdmittedOn, setOutcomeStars, setOutcomeNote, setOutcomeStatus,
  } = referralState;
  const {
    partnerSnoozes, setPartnerSnoozes, doneCard, setDoneCard, nextStepCard, setNextStepCard, setDoneStatusPicker, stepForm, setStepForm, snoozeCard,
    setSnoozeCard, setShowQuickAdd, quickAddForm, setQuickAddForm, setContactPick, todayQuickNote, setTodayQuickNote, todayStamp,
  } = todayState;
  const { settleOptimisticWrite, mutationSlotAvailable } = snapshotSync;
  const { applyCaseEvent } = caseFile;
  const { readBackReopenedCase } = caseEdits;
  const { persistFollowUpChange } = todayData;
  const todayCounts = countTodayActions(todayData.todaySections);

  // THE RULE: completing anything requires an outcome. Backed items always
  // open the "Done — what's next?" sheet; only virtual partner cards and
  // unlinked standalone items may complete plainly (cadence self-reschedules).
  function validPromisePerson(kind: FollowUpKind, caseId?: string, personId?: string) {
    if (kind !== 'promised_call' || !caseId || allCaseContacts.some(c => c.caseId === caseId && c.id === personId)) return true;
    Alert.alert('Who did you promise to call?', 'Choose the person, or add their contact in the case first.');
    return false;
  }
  function validatedStepDueTime(): string | undefined | null {
    if (!['consult', 'promised_call'].includes(stepForm.kind) || !stepForm.time.trim()) return undefined;
    const dueTime = twelveHourToStoredTime(stepForm.time, stepForm.timePeriod);
    if (dueTime) return dueTime;
    Alert.alert('Check the time', 'Enter a time from 1:00 through 12:59, then choose AM or PM.');
    return null;
  }

  function openDoneSheet(card: TodayCard) {
    // A handoff's reminder moves on when its step is marked, from the
    // program's link or here: Done opens Handoffs.
    if (card.kind === 'referral_handshake') {
      setShowHandoffs(true);
      return;
    }
    if (card.virtual || (!card.caseId && !card.referralId)) {
      if (card.virtual) openTouchLogger(partners.find((item) => item.id === card.partnerId) as Partner);
      else if (card.followUp) completePlainFollowUp(card.followUp);
      return;
    }
    setNextStepCard(null);
    setDoneStatusPicker(false);
    setStepForm({ kind: 'follow_up', when: 'tomorrow', customDate: '', time: '', timePeriod: 'AM', waitingOn: '', note: '' });
    setDoneCard(card);
  }

  function openDoneNextStepFlow(card: TodayCard) {
    // Keep the existing Done native Modal mounted and switch its inner
    // content. Presenting a second sibling Modal over it is unreliable on iOS.
    // Preselect a sensible kind so one tap can finish: first_call → Consult
    // (book it), waiting_on → keep waiting.
    const followUp = card.followUp;
    const suggested: FollowUpKind = followUp?.kind === 'first_call' ? 'consult' : followUp?.kind === 'waiting_on' ? 'waiting_on' : 'follow_up';
    setStepForm({
      kind: suggested,
      when: followUp?.kind === 'first_call' ? 'in3days' : 'tomorrow',
      customDate: '',
      time: '',
      timePeriod: 'AM',
      contactId: followUp?.contactId,
      waitingOn: followUp?.waitingOn || '',
      note: '',
    });
    setNextStepCard(card);
  }

  function openNextStepSheet(card: TodayCard) {
    const followUp = card.followUp;
    const existingTime = storedTimeToTwelveHour(followUp?.dueTime);
    setStepForm({
      kind: followUp?.kind || (card.virtual ? 'touch' : 'follow_up'),
      when: 'tomorrow',
      customDate: '',
      contactId: followUp?.contactId,
      time: existingTime.time,
      timePeriod: existingTime.timePeriod,
      waitingOn: followUp?.waitingOn || '',
      note: followUp?.note || '',
    });
    setNextStepCard(card);
  }

  // Complete with nothing after — allowed only for unlinked standalone items.
  function completePartnerPurpose(row: FollowUp) {
    const open = followUps.find(item => item.id === row.id && item.partnerId === row.partnerId && item.status === 'open');
    if (open && isPartnerPurpose(open)) completePlainFollowUp(open);
  }

  function completePlainFollowUp(followUp: FollowUp) {
    const updated: FollowUp = { ...followUp, status: 'done', completedAt: new Date().toISOString(), snoozedUntil: undefined };
    persistFollowUpChange(updated, followUps.map((item) => (item.id === followUp.id ? updated : item)));
  }

  // Log a 'system' timeline event on a case-linked card action. Timeline
  // failures are visible and the optimistic event is removed.
  function logTodaySystemEvent(caseId: string, body: string) {
    const eventId = makeId('e');
    const event: CaseEvent = { id: eventId, caseId, kind: 'system', body, occurredAt: new Date().toISOString() };
    applyCaseEvent(event);
    logCaseEvent(caseId, 'system', body, {}, eventId).catch((error) => {
      setCaseEvents((current) => current.filter((item) => item.id !== eventId));
      Alert.alert('Timeline not saved', `The main action was saved, but its case timeline entry failed: ${error.message}`);
    });
  }

  // Done → "Next step…": complete the current item AND create the next
  // follow_up, carrying the case/partner links forward.
  function confirmDoneNextStep() {
    const card = doneCard;
    if (!card?.followUp) return;
    if (!mutationSlotAvailable('The completed step and its next step')) return;
    const followUp = card.followUp;
    const now = new Date().toISOString();
    if (!validPromisePerson(stepForm.kind, card.caseId, stepForm.contactId)) return;
    const dueOn = nextStepDate(stepForm.when, new Date(), stepForm.customDate);
    const dueTime = validatedStepDueTime();
    if (dueTime === null) return;
    const completed: FollowUp = { ...followUp, status: 'done', completedAt: now, snoozedUntil: undefined };
    const next: FollowUp = {
      id: makeId('f'),
      partnerId: followUp.partnerId,
      referralId: followUp.referralId,
      caseId: followUp.caseId,
      // Whoever had this step has the next one (complete_follow_up_with_next
      // takes assigned_to in the next-step row).
      assignedTo: followUp.assignedTo,
      kind: stepForm.kind,
      contactId: stepForm.kind === 'promised_call' ? stepForm.contactId : undefined,
      title: nextStepTitle(stepForm.kind, card),
      dueOn,
      dueTime,
      waitingOn: stepForm.kind === 'waiting_on' ? stepForm.waitingOn.trim() : undefined,
      note: stepForm.note.trim(),
      status: 'open',
    };
    const nextFollowUps = [next, ...followUps.map((item) => (item.id === followUp.id ? completed : item))];
    setFollowUps(nextFollowUps);
    setNextStepCard(null);
    setDoneCard(null);
    const event: CaseEvent | null = followUp.caseId ? {
      id: makeId('e'),
      caseId: followUp.caseId,
      kind: 'system',
      body: `Completed: ${followUp.title} — set next: ${next.title} (${shortDate(next.dueOn)}${next.dueTime ? ` ${next.dueTime}` : ''})`,
      occurredAt: now,
    } : null;
    if (event) applyCaseEvent(event);
    void settleOptimisticWrite(
      () => completeFollowUpWithNext(completed, next, event, activeUserId),
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        setFollowUps(followUps);
        if (event) setCaseEvents((current) => current.filter((item) => item.id !== event.id));
      },
      'The completed step and its next step',
    );
  }

  function nextStepTitle(kind: FollowUpKind, card: TodayCard): string {
    const anchor = card.context.caseTitle || card.context.partnerName || card.title;
    switch (kind) {
      case 'partner_topic':
      case 'partner_promise': return card.followUp?.title || card.title;
      case 'promised_call': return `Call back — ${allCaseContacts.find(c => c.caseId === card.caseId && c.id === stepForm.contactId)?.name || anchor}`;
      case 'consult': return `Consult — ${anchor}`;
      case 'waiting_on': return `Check — ${stepForm.waitingOn.trim() || anchor}`;
      case 'touch': return `Reach out — ${anchor}`;
      case 'first_call': return `First call — ${anchor}`;
      default: return `Follow up — ${anchor}`;
    }
  }

  // Done → "Close the loop": referral admit-checks route to the existing
  // outcome capture; case-linked items complete + optionally advance/close
  // the case; partner items complete plainly.
  function confirmDoneCloseLoop() {
    const card = doneCard;
    if (!card?.followUp || caseCloseLoopSaving) return;
    const followUp = card.followUp;
    if (card.kind === 'check_in' && card.referralId) {
      // A post-placement check-in: same sheet, one question, stars
      // pre-filled with the current family experience.
      const referral = referrals.find((item) => item.id === card.referralId);
      setDoneCard(null);
      afterSheetCloses(() => {
        setOutcomeFollowUp(followUp);
        setOutcomeAnswer(null);
        setOutcomeAdmittedOn(referral?.admittedOn || localDateStamp());
        setOutcomeStars(referral?.familyExperience || 0);
        setOutcomeNote('');
        setOutcomeStatus(referral?.completed === true ? 'completed'
          : referral?.completed === false ? 'left'
            : referral?.stillEnrolled === true ? 'enrolled' : null);
      });
      return;
    }
    if (card.referralId && card.context.referralAwaitingAnswer) {
      // Reuse the packet outcome sheet as-is (admitted? experience stars).
      setDoneCard(null);
      afterSheetCloses(() => {
        setOutcomeFollowUp(followUp);
        setOutcomeAnswer(null);
        setOutcomeAdmittedOn(localDateStamp());
        setOutcomeStars(0);
        setOutcomeNote('');
      });
      return;
    }
    if (card.caseId) {
      // Keep the same native Modal mounted and change only its inner content.
      // Unmounting and immediately remounting this sheet could leave an
      // invisible iOS modal overlay intercepting every touch.
      setDoneStatusPicker(true);
      return;
    }
    setDoneCard(null);
    completePlainFollowUp(followUp);
  }

  // Case-linked close-the-loop: complete the item and set the case status
  // (status 'keep' = leave it where it is).
  function closeLoopWithStatus(status: CaseStatus | 'keep') {
    const card = doneCard;
    if (!card?.followUp || caseCloseLoopSaving) return;
    if (!mutationSlotAvailable('The follow-up and case status')) return;
    const followUp = card.followUp;
    const record = cases.find((item) => item.id === followUp.caseId);
    if (!record) {
      Alert.alert('Case file', 'The linked case could not be found. Refresh before closing this step.');
      return;
    }
    // An open case always keeps an open step: its last one is completed only
    // with a next step (Next step…) or by closing the case (closed / lost).
    if (leavesCaseWithoutNextStep(followUps, followUp.id, record.id, status === 'keep' ? record.status : status)) {
      Alert.alert('Set the next step', 'This is the last open step on this case. Set what comes next, or close the case as closed or lost, so it does not drop off Today.');
      return;
    }
    const now = new Date().toISOString();
    const completed: FollowUp = { ...followUp, status: 'done', completedAt: now, snoozedUntil: undefined };
    const updatedCase: CaseRecord = {
      ...record,
      status: status === 'keep' ? record.status : status,
      updatedAt: now,
    };
    const event: CaseEvent = {
      id: makeId('e'),
      caseId: record.id,
      kind: 'system',
      body: `Completed: ${followUp.title} — closed the loop${status !== 'keep' ? ` (case → ${status})` : ''}`,
      occurredAt: now,
    };
    const previousCases = cases;
    const previousFollowUps = followUps;
    const nextCases = cases.map((item) => item.id === record.id ? updatedCase : item);
    // Closing or losing the case skips its other open steps (check-ins stay),
    // as the server's close trigger does.
    const nextFollowUps = skipFollowUpsOnCaseClose(
      followUps.map((item) => item.id === followUp.id ? completed : item),
      record.id, record.status, updatedCase.status, now,
    );
    // Reopened from closed or lost (a check-in done with a new status): the
    // server brings back the steps the close skipped, as in changeCaseStatus.
    const inactive = (value: CaseStatus) => value === 'closed' || value === 'lost';
    const reopening = inactive(record.status) && !inactive(updatedCase.status);
    setCaseCloseLoopSaving(true);
    setCases(nextCases);
    setFollowUps(nextFollowUps);
    applyCaseEvent(event);
    void settleOptimisticWrite(
      () => completeFollowUpWithCase(completed, updatedCase, event, status !== 'keep'),
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps: previousFollowUps, scorecards },
      () => {
        setCases(previousCases);
        setFollowUps(previousFollowUps);
        setCaseEvents((current) => current.filter((item) => item.id !== event.id));
      },
      'The follow-up and case status',
      nextCases,
      previousCases,
    ).then((saved) => {
      if (!saved) return;
      if (reopening) readBackReopenedCase();
      if (status !== 'keep' && inactive(updatedCase.status) && !inactive(record.status)) countUse('case_closed');
      // The original status-pill press has fully settled before dismissing the
      // native sheet, avoiding the stale transparent-overlay race on iOS.
      requestAnimationFrame(() => {
        setDoneCard((current) => current?.id === card.id ? null : current);
        setDoneStatusPicker(false);
      });
    }).finally(() => setCaseCloseLoopSaving(false));
  }

  // Set Next Step WITHOUT completing: retype/reschedule the current item
  // (kind/due_on/due_time/waiting_on/note), or MATERIALIZE a one-off
  // follow_up for a virtual cadence card (the only way a cadence card gets a
  // concrete next step — the cadence itself still self-heals on a touch).
  function confirmNextStep() {
    const card = nextStepCard;
    if (!card) return;
    if (!mutationSlotAvailable('The next step') || !validPromisePerson(stepForm.kind, card.caseId, stepForm.contactId)) return;
    const dueOn = nextStepDate(stepForm.when, new Date(), stepForm.customDate);
    const dueTime = validatedStepDueTime();
    if (dueTime === null) return;
    const waitingOn = stepForm.kind === 'waiting_on' ? stepForm.waitingOn.trim() : undefined;
    setNextStepCard(null);
    if (card.virtual) {
      const created: FollowUp = {
        id: makeId('f'),
        partnerId: card.virtual.partnerId,
        kind: stepForm.kind,
      contactId: stepForm.kind === 'promised_call' ? stepForm.contactId : undefined,
        title: nextStepTitle(stepForm.kind, card),
        dueOn,
        dueTime,
        waitingOn,
        note: stepForm.note.trim(),
        status: 'open',
      };
      const nextFollowUps = [created, ...followUps];
      setFollowUps(nextFollowUps);
      void settleOptimisticWrite(
        () => createFollowUp(created, activeUserId),
        { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
        { partners, referrals, referralMatches, touches, followUps, scorecards },
        () => setFollowUps(followUps), 'The next step',
      );
      return;
    }
    const followUp = card.followUp as FollowUp;
    // The item's own title stays (typed by hand, from a day review, a
    // check-in, a partner topic). Only a title the app made itself
    // ("Follow up — …", "Call back — <person>", "Check — <what>") follows
    // the form: a new kind, person to call or thing waited on.
    const generatedTitle = /^(Follow up|Reach out|First call|Consult|Check|Call back) — /.test(followUp.title)
      && !['partner_topic', 'partner_promise', 'check_in', 'referral_handshake'].includes(followUp.kind as string);
    const updated: FollowUp = {
      ...followUp,
      title: generatedTitle ? nextStepTitle(stepForm.kind, card) : followUp.title,
      kind: stepForm.kind,
      contactId: stepForm.kind === 'promised_call' ? stepForm.contactId : undefined,
      dueOn,
      dueTime,
      waitingOn,
      note: stepForm.note.trim(),
      snoozedUntil: undefined, // a fresh next step clears any snooze
    };
    if (followUp.caseId) logTodaySystemEvent(followUp.caseId, `Next step: ${followUp.title} → ${updated.title} (${shortDate(updated.dueOn)}${updated.dueTime ? ` ${updated.dueTime}` : ''})`);
    persistFollowUpChange(updated, followUps.map((item) => (item.id === followUp.id ? updated : item)));
  }

  function saveCaseNextStep(record: CaseRecord) {
    if (!mutationSlotAvailable('The case next step') || !validPromisePerson(stepForm.kind, record.id, stepForm.contactId)) return;
    const dueOn = nextStepDate(stepForm.when, new Date(), stepForm.customDate);
    const dueTime = validatedStepDueTime();
    if (dueTime === null) return;
    const waitingOn = stepForm.kind === 'waiting_on' ? stepForm.waitingOn.trim() : undefined;
    const titleAnchor = allCaseContacts.find(c => c.caseId === record.id && c.id === stepForm.contactId)?.name || record.title;
    const title = stepForm.kind === 'promised_call' ? `Call back — ${titleAnchor}`
      : stepForm.kind === 'consult' ? `Consult — ${titleAnchor}`
        : stepForm.kind === 'waiting_on' ? `Check — ${waitingOn || titleAnchor}`
          : stepForm.kind === 'touch' ? `Reach out — ${titleAnchor}`
            : stepForm.kind === 'first_call' ? `First call — ${titleAnchor}`
              : `Follow up — ${titleAnchor}`;
    const followUp: FollowUp = {
      id: makeId('f'),
      caseId: record.id,
      kind: stepForm.kind,
      contactId: stepForm.kind === 'promised_call' ? stepForm.contactId : undefined,
      title,
      dueOn,
      dueTime,
      waitingOn,
      note: stepForm.note.trim(),
      status: 'open',
    };
    const previousFollowUps = followUps;
    const nextFollowUps = [followUp, ...previousFollowUps];
    setFollowUps(nextFollowUps);
    setCaseNextStepCaseId(null);
    void settleOptimisticWrite(
      () => createFollowUp(followUp, activeUserId),
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps: previousFollowUps, scorecards },
      () => setFollowUps(previousFollowUps),
      'The case next step',
    );
  }

  // Snooze: backed items write snoozed_until (today_actions hides them until
  // then); virtual partner cards use the local AsyncStorage snooze map and
  // materialize nothing.
  async function confirmSnooze(choice: 'plus1' | 'plus2' | 'nextweek') {
    const card = snoozeCard;
    if (!card) return;
    const until = snoozeDate(choice, new Date());
    setSnoozeCard(null);
    if (card.virtual) {
      const userId = session?.user?.id;
      const generation = authGenerationRef.current;
      if (!userId) {
        Alert.alert('Snooze not saved', 'Sign in again before snoozing this partner.');
        return;
      }
      const previous = partnerSnoozes;
      const next = prunePartnerSnoozes({ ...partnerSnoozes, [card.virtual.partnerId]: until }, new Date());
      setPartnerSnoozes(next);
      try {
        await AsyncStorage.setItem(partnerSnoozeKey(userId), JSON.stringify(next));
      } catch (error) {
        if (activeUserIdRef.current === userId && authGenerationRef.current === generation) {
          setPartnerSnoozes(previous);
          Alert.alert('Snooze not saved', `The on-device snooze could not be stored: ${describeError(error)}`);
        }
      }
      return;
    }
    const followUp = card.followUp as FollowUp;
    const updated: FollowUp = { ...followUp, snoozedUntil: until };
    persistFollowUpChange(updated, followUps.map((item) => (item.id === followUp.id ? updated : item)));
  }

  // Call/Text from a card. Target resolution: case-linked → the case's
  // primary contact (action sheet when several have numbers); partner-linked
  // → the partner's phone. Every completed action logs (case_event and/or
  // partner touch) and offers the same quick-note prompt the case file uses.
  function cardContactAction(card: TodayCard, action: 'call' | 'text') {
    const current = captureInteractionScope(sessionState);
    const launch = async (digits: string, who: string): Promise<PhoneActionResult> => {
      const opened = await openCallOrText(action, digits, who, current);
      if (!current()) return 'declined';
      if (opened === 'failed') Alert.alert('Unable to open', 'This device could not open that action. Nothing was logged.');
      return opened;
    };
    const clean = (phone: string) => phone.replace(/[^\d+]/g, '');
    if (card.caseId) {
      const record = cases.find((item) => item.id === card.caseId);
      // Contacts are loaded for the whole workspace with the case list, so
      // this works from memory (and offline); foreground refresh keeps it fresh.
      const contacts = allCaseContacts.filter((item) => item.caseId === card.caseId && item.phone.trim());
      if (!contacts.length) {
        Alert.alert('No phone on file', `This case has no contact with a phone number.${record ? ' Add one in the case file.' : ''}`);
        return;
      }
      const promised = card.followUp?.contactId && contacts.find(c => c.id === card.followUp?.contactId);
      if (promised) {
        launch(promised.phone, promised.name).then(result => {
          if (result !== 'failed' && result !== 'declined') logCardContactRef.current(card, action, promised, {result});
        });
        return;
      }
      const primary = contacts.find((item) => item.isPrimary) || contacts[0];
      if (contacts.length > 1) {
        setContactPick({ card, action, contacts });
        return;
      }
      launch(primary.phone, primary.name).then((opened) => {
        if (opened !== 'failed' && opened !== 'declined') logCardContactRef.current(card, action, primary, { result: opened });
      });
      return;
    }
    if (card.partnerId) {
      const partner = partners.find((item) => item.id === card.partnerId);
      const digits = partner ? clean(partner.phone) : '';
      if (!digits) {
        Alert.alert('No phone on file', `${partner?.organization || 'This partner'} has no phone number — add one in the Directory.`);
        return;
      }
      launch(partner?.phone ?? digits, partner?.organization || 'this partner').then((opened) => {
        if (opened !== 'failed' && opened !== 'declined') logCardContactRef.current(card, action, undefined, { result: opened });
      });
      return;
    }
    Alert.alert('No one to reach', 'Link this item to a case or partner to call or text from here.');
  }

  // The logging half of a card call/text. A case event and partner touch are
  // committed/queued as one owner-fenced operation after the OS handoff succeeds.
  // Called after the call or text app returns (which can take minutes): the
  // newest render's copy, so it logs on top of data refreshed meanwhile,
  // never on the snapshot from the tap.
  const logCardContactRef = useRef(logCardContact);
  logCardContactRef.current = logCardContact;
  async function logCardContact(card: TodayCard, action: 'call' | 'text', contact?: CaseContact, options: { deferNoteSheet?: boolean; result?: PhoneActionResult } = {}) {
    if (!mutationSlotAvailable('The contact log')) return;
    const current = captureInteractionScope(sessionState);
    const now = new Date().toISOString();
    const verb = action === 'call' ? 'Called' : 'Texted';
    const previousTouches = touches;
    const previousPartners = partners;
    const event: CaseEvent | null = card.caseId && contact ? {
      id: makeId('e'),
      caseId: card.caseId,
      kind: action,
      body: `${verb} ${contact.name}${contact.relationship ? ` (${contact.relationship})` : ''} — ${card.title}${outcomeSuffix(options.result ?? 'done')}`,
      contactId: contact.id,
      occurredAt: now,
    } : null;
    const touch: Touch | null = card.partnerId
      ? { id: makeId('t'), partnerId: card.partnerId, kind: action, note: card.title, occurredAt: now }
      : null;
    const nextTouches = touch ? [touch, ...previousTouches] : previousTouches;
    const todayStamp = localDateStamp();
    const nextPartners = touch
      ? previousPartners.map((partner) => partner.id === touch.partnerId ? { ...partner, lastContact: todayStamp } : partner)
      : previousPartners;
    if (touch) {
      setTouches(nextTouches);
      setPartners(nextPartners);
    }
    if (!event && !touch) return;
    const saved = await settleOptimisticWrite(
      () => logContactActivity(event, touch, activeUserId),
      { partners: nextPartners, referrals, referralMatches, touches: nextTouches, followUps, scorecards },
      { partners: previousPartners, referrals, referralMatches, touches: previousTouches, followUps, scorecards },
      () => {
        setTouches(previousTouches);
        setPartners(previousPartners);
      },
      'The contact log',
    );
    if (!saved || !current()) return;
    if (event) applyCaseEvent(event);
    setQuickNoteText('');
    const offerNote = () => { if (current()) setTodayQuickNote({ card, action, contact }); };
    if (options.deferNoteSheet) afterSheetCloses(offerNote);
    else offerNote();
  }

  function saveTodayQuickNote() {
    const note = quickNoteText.trim();
    const target = todayQuickNote;
    if (!note || !target) return;
    if (!mutationSlotAvailable('The contact note')) return;
    setTodayQuickNote(null);
    setQuickNoteText('');
    const now = new Date().toISOString();
    const previousTouches = touches;
    const event: CaseEvent | null = target.card.caseId && target.contact
      ? { id: makeId('e'), caseId: target.card.caseId, kind: 'note', body: note, contactId: target.contact.id, occurredAt: now }
      : null;
    const touch: Touch | null = target.card.partnerId
      ? { id: makeId('t'), partnerId: target.card.partnerId, kind: 'other', note, occurredAt: now }
      : null;
    if (event) applyCaseEvent(event);
    const nextTouches = touch ? [touch, ...previousTouches] : previousTouches;
    if (touch) setTouches(nextTouches);
    if (!event && !touch) return;
    void settleOptimisticWrite(
      () => logContactActivity(event, touch, activeUserId),
      { partners, referrals, referralMatches, touches: nextTouches, followUps, scorecards },
      { partners, referrals, referralMatches, touches: previousTouches, followUps, scorecards },
      () => {
        if (event) setCaseEvents((current) => current.filter((item) => item.id !== event.id));
        setTouches(previousTouches);
      },
      'The contact note',
    );
  }

  // Quick-add ("I need to…"): the 5-second capture. kind + who + when →
  // a follow_up, optionally linked to a case or partner.
  function saveQuickAdd() {
    if (!quickAddForm.title.trim()) {
      Alert.alert('Say what it is', 'One line is enough — "I promised Sarah I\'d call Thursday".');
      return;
    }
    const quickDueTime = ['consult', 'promised_call'].includes(quickAddForm.kind) && quickAddForm.time.trim()
      ? twelveHourToStoredTime(quickAddForm.time, quickAddForm.timePeriod)
      : undefined;
    if (['consult', 'promised_call'].includes(quickAddForm.kind) && quickAddForm.time.trim() && !quickDueTime) {
      Alert.alert('Check the time', 'Enter a time from 1:00 through 12:59, then choose AM or PM.');
      return;
    }
    if (!mutationSlotAvailable('The follow-up')) return;
    const linkedCase = quickAddForm.targetType === 'case' ? cases.find((item) => item.id === quickAddForm.targetId) : undefined;
    const linkedPartner = quickAddForm.targetType === 'partner' ? partners.find((item) => item.id === quickAddForm.targetId) : undefined;
    if ((quickAddForm.targetType === 'case' && !linkedCase) || (quickAddForm.targetType === 'partner' && !linkedPartner)) {
      Alert.alert('Choose who this is for', 'Select a search result before saving.'); return;
    }
    if (!validPromisePerson(quickAddForm.kind, linkedCase?.id, quickAddForm.contactId)) return;
    const followUp: FollowUp = {
      id: makeId('f'),
      caseId: linkedCase?.id,
      contactId: linkedCase && quickAddForm.kind === 'promised_call' ? quickAddForm.contactId : undefined,
      partnerId: linkedPartner?.id,
      kind: quickAddForm.kind,
      title: quickAddForm.title.trim(),
      dueOn: nextStepDate(quickAddForm.when, new Date(), quickAddForm.customDate),
      dueTime: quickDueTime || undefined,
      waitingOn: quickAddForm.kind === 'waiting_on' ? quickAddForm.waitingOn.trim() : undefined,
      status: 'open',
      note: '',
    };
    const nextFollowUps = [followUp, ...followUps];
    setFollowUps(nextFollowUps);
    setShowQuickAdd(false);
    setQuickAddForm({ kind: 'follow_up', title: '', targetType: 'none', targetId: '', targetSearch: '', when: 'today', customDate: '', time: '', timePeriod: 'AM', waitingOn: '' });
    void settleOptimisticWrite(
      () => createFollowUp(followUp, activeUserId),
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => setFollowUps(followUps), 'The follow-up',
    );
  }

  function skipFollowUp(followUp: FollowUp) {
    const updated: FollowUp = { ...followUp, status: 'skipped', completedAt: new Date().toISOString() };
    persistFollowUpChange(updated, followUps.map((item) => (item.id === followUp.id ? updated : item)));
  }

  function snoozeFollowUp(followUp: FollowUp, days: number) {
    const updated: FollowUp = { ...followUp, dueOn: addDaysStamp(days) };
    persistFollowUpChange(updated, followUps.map((item) => (item.id === followUp.id ? updated : item)));
  }

  // ─── Today Command Center sheets ─────────────────────────────────────────

  const WHEN_OPTIONS: { label: string; value: WhenChoice }[] = [
    { label: 'Today', value: 'today' },
    { label: 'Tomorrow', value: 'tomorrow' },
    { label: 'In 3 days', value: 'in3days' },
    { label: 'Next week', value: 'nextweek' },
    { label: 'Pick a date', value: 'custom' },
  ];
  const STEP_KIND_OPTIONS: { label: string; value: FollowUpKind; hint: string }[] = [
    { label: 'Call them back', value: 'promised_call', hint: 'You owe them a call' },
    { label: 'Consult', value: 'consult', hint: 'A scheduled sit-down — set a time' },
    { label: 'Waiting on them', value: 'waiting_on', hint: 'The ball is in their court' },
    { label: 'Follow up', value: 'follow_up', hint: 'General check-in' },
    { label: 'Partner touch', value: 'touch', hint: 'Keep the relationship warm' },
  ];
  // "Pick a date" without a calendar dependency: the next 21 days.
  const customDateOptions = Array.from({ length: 21 }, (_, index) => {
    const date = new Date();
    date.setDate(date.getDate() + index + 1);
    const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    return { label: shortDate(value), value };
  });

  return {
    todayCounts, completePartnerPurpose, openDoneSheet, openDoneNextStepFlow, openNextStepSheet, confirmDoneNextStep, confirmDoneCloseLoop, closeLoopWithStatus,
    confirmNextStep, saveCaseNextStep, confirmSnooze, cardContactAction, logCardContactRef, saveTodayQuickNote, saveQuickAdd, snoozeFollowUp,
    WHEN_OPTIONS, STEP_KIND_OPTIONS, customDateOptions,
  };
}

export type TodayActionsModel = ReturnType<typeof useTodayActions>;
