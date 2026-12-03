import { isPartnerPurpose, makePartnerPurpose, partnerAgenda } from '../../lib/partner-purpose';
import { Alert } from 'react-native';
import { Partner } from '../../data';
import { type OutreachSent, type OutreachSheetRequest } from '../../lib/OutreachSheet';
import {
  channelAvailable,
  caseRecipients,
  caseTarget,
  dueAfter,
  followUpToComplete,
  initialPartnerFollowUp,
  nextOutreachFollowUp,
  OUTREACH_INTERVAL_HOURS,
  outreachEventBody,
  partnerRecipient,
  partnerTarget,
} from '../../lib/outreach';
import { createFollowUp, FollowUp, loadCaseFile, logContactActivity, recordOutreachSent, Snapshot, Touch, updateFollowUp } from '../../lib/store';
import { countUse } from '../../lib/usage';
import { TodayCard } from '../../lib/today';
import { CaseEvent, CaseRecord } from '../../lib/cases';
import { localDateStamp } from '../helpers/dates';
import { makeId } from '../helpers/async';
import type { SessionStateModel, SnapshotSyncModel } from './session';
import type { NetworkStateModel } from './network';
import type { CaseStateModel, CaseFileModel } from './cases';

// Follow-up outreach: opening the sheet, recording what was sent, and a new
// partner's first follow-up.
export function useOutreachActions(
  sessionState: SessionStateModel,
  networkState: NetworkStateModel,
  caseState: CaseStateModel,
  snapshotSync: SnapshotSyncModel,
  caseFile: CaseFileModel,
) {
  const { authGenerationRef, mutationActiveRef, members, activeUserId, activeUserIdRef } = sessionState;
  const {
    partners, setPartners, referrals, referralMatches, touches, setTouches, setSelectedPartner, followUps, setFollowUps, scorecards,
    latestSnapshotRef,
  } = networkState;
  const { cases, setCases, allCaseContacts, setOutreach, setCaseEvents } = caseState;
  const { settleOptimisticWrite, mutationSlotAvailable } = snapshotSync;
  const { applyCaseEvent } = caseFile;
  // From the case file or a profile there is no card: the step this outreach
  // would close is the one the timeline rules pick (never a consult, a
  // waiting-on item, a check-in, or a referral's admit check).
  function currentOutreachStep(target: OutreachSheetRequest['target']): FollowUp | undefined {
    return followUpToComplete(followUps, target, dueAfter(new Date(), OUTREACH_INTERVAL_HOURS).dueOn) || undefined;
  }

  function openOutreachForCase(record: CaseRecord, origin: 'root' | 'case', startedFrom?: FollowUp, contactId?: string) {
    const contacts = allCaseContacts.filter((item) => item.caseId === record.id);
    const target = caseTarget(record);
    setOutreach({ origin, target, callbackPreference: record.callbackPreference, recipients: caseRecipients(contacts), initialRecipientKey: contactId ?? startedFrom?.contactId, startedFrom: startedFrom ?? currentOutreachStep(target) });
  }

  function openOutreachForPartner(partner: Partner, origin: 'root' | 'partner', startedFrom?: FollowUp, initialChannel?: 'call') {
    const recipient = partnerRecipient(partner);
    const target = partnerTarget(partner);
    if (initialChannel === 'call' && !channelAvailable(recipient, 'call')) { Alert.alert('No usable phone number', 'Add a phone number in Edit.'); return; }
    const prep = partnerAgenda(followUps, partner.id, startedFrom?.id)[0];
    // The call comes from the topic or promise only when it is due (one
    // dated later is shown as something to bring up, not as the step this
    // call settles: the routine reach-out due now is that).
    const prepDue = prep && (prep.snoozedUntil || prep.dueOn) <= dueAfter(new Date(), 0).dueOn ? prep : undefined;
    setOutreach({ origin, target, initialChannel, prep, recipients: recipient ? [recipient] : [], startedFrom: startedFrom ?? (initialChannel === 'call' ? prepDue : undefined) ?? currentOutreachStep(target) });
  }

  function openOutreachForCard(card: TodayCard, initialChannel?: 'call') {
    if (card.caseId) {
      const record = cases.find((item) => item.id === card.caseId);
      if (!record) {
        Alert.alert('Case not loaded yet', 'Pull down to refresh, then try again.');
        return;
      }
      openOutreachForCase(record, 'root', card.followUp);
      return;
    }
    if (card.partnerId) {
      const partner = partners.find((item) => item.id === card.partnerId);
      if (!partner) {
        Alert.alert('Partner not found', 'Pull down to refresh, then try again.');
        return;
      }
      openOutreachForPartner(partner, 'root', card.followUp, initialChannel);
      return;
    }
    Alert.alert('No one to reach', 'Link this item to a case or partner to draft a follow-up.');
  }

  async function loadOutreachCaseEvents(caseId: string): Promise<CaseEvent[]> {
    const { file } = await loadCaseFile(activeUserId, caseId);
    return file.events;
  }

  // One atomic, replay-safe write (record_outreach_sent): the step it came
  // from is done, the text/email/call is on the case timeline or the
  // partner's touches, and the next step is due 48 hours after the send.
  async function recordOutreach(sent: OutreachSent): Promise<FollowUp | null> {
    if (!mutationSlotAvailable('The follow-up')) return null;
    const userId = activeUserId;
    const sentAtIso = sent.sentAt.toISOString();
    const planned = nextOutreachFollowUp({ id: makeId('f'), target: sent.target, sentAt: sent.sentAt });
    // What a send settles is picked in the same 48-hour window the sheet
    // showed (currentOutreachStep), never the partner's whole cadence: a
    // step due weeks out is not closed by today's text.
    // A partner's routine reach-out (a plain touch) scheduled within its
    // cadence is the exception: contacting them now is that reach-out, so it
    // is settled rather than left to come back on Today later.
    const routineTouch = sent.target.kind === 'partner'
      ? followUps
        .filter((row) => row.status === 'open' && row.kind === 'touch' && row.partnerId === (sent.target as { partnerId: string }).partnerId && !row.caseId && !row.referralId && row.dueOn <= planned.dueOn)
        .sort((a, b) => a.dueOn.localeCompare(b.dueOn))[0]
      : undefined;
    // A send from a saved partner topic or promise leaves the partner's other
    // steps alone, except their routine reach-out, which it still settles.
    const completed = sent.preserveOtherSteps ? routineTouch ?? null
      : followUpToComplete(followUps, sent.target, dueAfter(sent.sentAt, OUTREACH_INTERVAL_HOURS).dueOn, sent.startedFromId, { channel: sent.channel, contactId: sent.recipient.contactId, callResult: sent.callResult })
        ?? routineTouch ?? null;
    // Keep the owner of the step it replaces, while they are still on the team.
    const owner = completed?.assignedTo && members.some((member) => member.userId === completed.assignedTo?.toLowerCase())
      ? completed.assignedTo
      : undefined;
    const purpose = sent.target.kind === 'partner' && sent.callResult === 'talked' && sent.partnerPurpose
      ? makePartnerPurpose(sent.partnerPurpose, sent.target.partnerId, planned.id, userId, sent.sentAt) : null;
    const partnerId = sent.target.kind === 'partner' ? sent.target.partnerId : undefined;
    const existing = sent.preserveOtherSteps && partnerId && !purpose
      ? followUps.find(row => row.id === sent.startedFromId && row.status === 'open' && isPartnerPurpose(row) && row.partnerId === partnerId)
      : undefined;
    const next: FollowUp = purpose ?? existing ?? (owner ? { ...planned, assignedTo: owner } : planned);
    const event: CaseEvent | null = sent.target.kind === 'case' ? {
      id: makeId('e'),
      caseId: sent.target.caseId,
      kind: sent.channel,
      body: outreachEventBody(sent.channel, sent.recipient, sent.callResult),
      contactId: sent.recipient.contactId,
      occurredAt: sentAtIso,
    } : null;
    const touch: Touch | null = sent.target.kind === 'partner' ? {
      id: makeId('t'),
      partnerId: sent.target.partnerId,
      kind: sent.channel,
      note: outreachEventBody(sent.channel, sent.recipient, sent.callResult),
      occurredAt: sentAtIso,
    } : null;
    const previousFollowUps = followUps;
    const previousTouches = touches;
    const previousPartners = partners;
    const previousCases = cases;
    const settle = (item: FollowUp) => (item.id === completed?.id
      ? { ...item, status: 'done' as const, completedAt: sentAtIso, snoozedUntil: undefined }
      : item);
    const nextFollowUps = existing ? followUps.map(settle) : [next, ...followUps.map(settle)];
    const todayStamp = localDateStamp();
    const nextTouches = touch ? [touch, ...touches] : touches;
    const nextPartners = touch
      ? partners.map((partner) => (partner.id === touch.partnerId ? { ...partner, lastContact: todayStamp } : partner))
      : partners;
    setFollowUps(nextFollowUps);
    if (touch) {
      setTouches(nextTouches);
      setPartners(nextPartners);
      setSelectedPartner((current) => (current && current.id === touch.partnerId ? { ...current, lastContact: todayStamp } : current));
    }
    if (event) applyCaseEvent(event);
    const saved = await settleOptimisticWrite(
      () => existing
        ? logContactActivity(event, touch, userId).then(() => (completed ? updateFollowUp(settle(completed), userId) : undefined))
        : recordOutreachSent(completed?.id ?? null, next, event, touch, userId),
      { partners: nextPartners, referrals, referralMatches, touches: nextTouches, followUps: nextFollowUps, scorecards },
      { partners: previousPartners, referrals, referralMatches, touches: previousTouches, followUps: previousFollowUps, scorecards },
      () => {
        setFollowUps(previousFollowUps);
        setTouches(previousTouches);
        setPartners(previousPartners);
        if (touch) setSelectedPartner(current => current?.id === touch.partnerId
          ? previousPartners.find(p => p.id === touch.partnerId) ?? current : current);
        if (event) {
          setCaseEvents((current) => current.filter((item) => item.id !== event.id));
          setCases(previousCases); // undoes the first-touch / activity stamp too
        }
      },
      'The follow-up',
    );
    if (saved) countUse('follow_up_sent');
    return saved ? next : null;
  }

  // The first step of a new partner's timeline (added by hand or from the
  // directory), unless one is already open. It waits — briefly, on a timer —
  // for the partner to be in state and for any save in progress to finish,
  // so adding two partners back to back never drops the second one's step.
  function scheduleFirstPartnerFollowUp(partnerId: string, attempt = 0) {
    const userId = activeUserIdRef.current;
    const generation = authGenerationRef.current;
    const base = latestSnapshotRef.current;
    const partner = base?.partners.find((item) => item.id === partnerId);
    if (!userId) return;
    if (!base || !partner || mutationActiveRef.current) {
      if (attempt < 40) {
        setTimeout(() => {
          if (activeUserIdRef.current === userId && authGenerationRef.current === generation) scheduleFirstPartnerFollowUp(partnerId, attempt + 1);
        }, 500);
      }
      return;
    }
    if (base.followUps.some((item) => item.status === 'open' && item.partnerId === partnerId && !item.caseId)) return;
    const followUp = initialPartnerFollowUp(makeId('f'), partner, new Date());
    const nextSnapshot: Snapshot = { ...base, followUps: [followUp, ...base.followUps] };
    setFollowUps(nextSnapshot.followUps);
    void settleOptimisticWrite(
      () => createFollowUp(followUp, userId),
      nextSnapshot,
      base,
      () => setFollowUps((current) => current.filter((item) => item.id !== followUp.id)),
      'The first follow-up',
    );
  }

  return {
    openOutreachForCase, openOutreachForPartner, openOutreachForCard, loadOutreachCaseEvents, recordOutreach, scheduleFirstPartnerFollowUp,
  };
}

export type OutreachActionsModel = ReturnType<typeof useOutreachActions>;
