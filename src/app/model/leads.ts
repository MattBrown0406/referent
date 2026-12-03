import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { describeError } from '../../lib/errors';
import { type NewLeadDraft } from '../../lib/NewLeadSheet';
import { DEFAULT_LEAD_SETTINGS, fetchLeadSettings, type LeadSettings } from '../../lib/org';
import { FollowUp } from '../../lib/store';
import { countUse } from '../../lib/usage';
import { leadsToRetryQuietly, mergePendingLeads, parsePendingLeads, pendingLeadInput, pendingLeadsKey, serializePendingLeads } from '../../lib/pending-leads';
import { CaseContact, CaseRecord, createLead, leadCallerRelationship, leadCaseTitle, leadFollowUpTitle } from '../../lib/cases';
import type { LeadRetry, CaseRetry } from '../types';
import { localDateStamp } from '../helpers/dates';
import { makeId, isRetryable } from '../helpers/async';
import type { SessionStateModel, SnapshotSyncModel, ServerRefreshModel } from './session';
import type { NetworkStateModel } from './network';
import type { CaseStateModel, CaseFileModel } from './cases';

// New leads and new cases that have not saved yet, the copy of them kept on
// this device, and the workspace's lead settings.
export function useLeadState(sessionState: SessionStateModel) {
  const { activeUserIdRef } = sessionState;
  // Lead capture: the "New lead" quick-add sheet, the workspace's first-call
  // target and intake token (advisory; defaults when offline), and a slow
  // tick that keeps the NEW LEADS waiting clocks moving.
  const [showNewLead, setShowNewLead] = useState(false);
  // A New lead or New case that did not save keeps its draft and its ids:
  // the sheet reopens filled in, with the reason and a Retry that sends the
  // same ids again (the server treats a same-id retry that landed as success).
  // Every failed save waits here, oldest first, until it is retried or
  // cancelled: a second failure (lead A fails while the sheet is open on lead
  // B, then B fails too, e.g. both offline) must never displace the first,
  // which would then be lost without a word.
  const [leadRetries, setLeadRetries] = useState<LeadRetry[]>([]);
  const [caseRetries, setCaseRetries] = useState<CaseRetry[]>([]);
  // The retry the open New lead sheet / New case form was opened FOR (null:
  // a new one). Only its Save sends the kept ids: a lead that fails while the
  // sheet is open on another lead must not lend that lead its ids (a same-id
  // retry of a lead that did land is a no-op, so the second lead would be
  // dropped) nor its notice. It waits in leadRetries / caseRetries instead.
  const [leadSheetRetry, setLeadSheetRetry] = useState<LeadRetry | null>(null);
  const [caseFormRetry, setCaseFormRetry] = useState<CaseRetry | null>(null);
  // The retries waiting, for the reopen timers (state in their closures is
  // stale). A failed save's sheet reopens once the screen is clear, and only
  // while its retry is still waiting: saving or cancelling it (from a New
  // lead / New case opened meanwhile) or signing out drops the reopen.
  // Saving a different lead meanwhile, or another failing, does not.
  const leadRetriesRef = useRef<LeadRetry[]>([]);
  const caseRetriesRef = useRef<CaseRetry[]>([]);
  leadRetriesRef.current = leadRetries;
  caseRetriesRef.current = caseRetries;
  const leadSheetRetryRef = useRef<LeadRetry | null>(null);
  leadSheetRetryRef.current = leadSheetRetry;
  // The account whose unsaved leads have been read back from this device:
  // until then nothing is written (an empty list on screen must never
  // replace the stored ones before they are read).
  const pendingLeadsLoadedForRef = useRef<string | null>(null);
  const pendingLeadRetryRunningRef = useRef(false);
  const [leadSettings, setLeadSettings] = useState<LeadSettings>(DEFAULT_LEAD_SETTINGS);

  // ─── Unsaved leads kept on the device (src/lib/pending-leads.ts) ─────────
  // A save on its way (written before it is sent, so an app ended mid-save
  // keeps it) plus every lead waiting for its retry. One writer, in order.
  const inFlightPendingLeadsRef = useRef(new Map<string, LeadRetry>());
  const pendingLeadWriteChainRef = useRef<Promise<void>>(Promise.resolve());
  // Every unsaved lead this app instance has held (by case id). On the web,
  // another tab of the same account writes the same stored list: a lead
  // stored there that this tab never held is the other tab's, and is kept
  // rather than written over. One this tab held and no longer has was saved
  // or dropped here, and goes.
  const knownPendingLeadIdsRef = useRef(new Set<string>());

  function persistPendingLeads(userId: string): Promise<void> {
    const run = async () => {
      if (!userId || pendingLeadsLoadedForRef.current !== userId || activeUserIdRef.current !== userId) return;
      const mine = mergePendingLeads(leadRetriesRef.current, Array.from(inFlightPendingLeadsRef.current.values()));
      mine.forEach((lead) => knownPendingLeadIdsRef.current.add(lead.ids.caseId));
      let others: LeadRetry[] = [];
      try {
        others = parsePendingLeads(await AsyncStorage.getItem(pendingLeadsKey(userId)))
          .filter((lead) => !knownPendingLeadIdsRef.current.has(lead.ids.caseId));
      } catch {
        others = [];
      }
      if (activeUserIdRef.current !== userId) return;
      const leads = mergePendingLeads(mine, others);
      try {
        if (leads.length) await AsyncStorage.setItem(pendingLeadsKey(userId), serializePendingLeads(leads));
        else await AsyncStorage.removeItem(pendingLeadsKey(userId));
      } catch {
        // The lead is still on screen with its Retry; the next change writes again.
      }
    };
    const next = pendingLeadWriteChainRef.current.catch(() => undefined).then(run);
    pendingLeadWriteChainRef.current = next;
    return next;
  }

  function writePendingLeadCopy(userId: string, lead: LeadRetry): Promise<void> {
    inFlightPendingLeadsRef.current.set(lead.ids.caseId, lead);
    return persistPendingLeads(userId);
  }

  async function loadPendingLeads(userId: string): Promise<void> {
    inFlightPendingLeadsRef.current.clear();
    knownPendingLeadIdsRef.current.clear();
    let stored: LeadRetry[] = [];
    try {
      stored = parsePendingLeads(await AsyncStorage.getItem(pendingLeadsKey(userId)));
    } catch {
      stored = [];
    }
    if (activeUserIdRef.current !== userId) return;
    pendingLeadsLoadedForRef.current = userId;
    if (!stored.length) return;
    stored.forEach((lead) => knownPendingLeadIdsRef.current.add(lead.ids.caseId));
    const merged = mergePendingLeads(leadRetriesRef.current, stored);
    leadRetriesRef.current = merged;
    setLeadRetries(merged);
  }

  return {
    showNewLead, setShowNewLead, leadRetries, setLeadRetries, caseRetries, setCaseRetries, leadSheetRetry, setLeadSheetRetry, caseFormRetry,
    setCaseFormRetry, leadRetriesRef, caseRetriesRef, leadSheetRetryRef, pendingLeadsLoadedForRef, pendingLeadRetryRunningRef, leadSettings,
    setLeadSettings, inFlightPendingLeadsRef, persistPendingLeads, writePendingLeadCopy, loadPendingLeads,
  };
}

export type LeadStateModel = ReturnType<typeof useLeadState>;

// Saving a new lead, and quietly retrying the ones that did not save.
export function useLeadActions(
  sessionState: SessionStateModel,
  networkState: NetworkStateModel,
  caseState: CaseStateModel,
  leadState: LeadStateModel,
  snapshotSync: SnapshotSyncModel,
  caseFile: CaseFileModel,
  serverRefresh: ServerRefreshModel,
) {
  const {
    offline, lastServerRefreshAtRef, authGenerationRef, mutationActiveRef, activeUserId, activeUserIdRef, activeOrgIdRef, afterSheetCloses,
  } = sessionState;
  const { partners, referrals, referralMatches, touches, followUps, setFollowUps, scorecards } = networkState;
  const { cases, setCases, activeCaseIdRef, allCaseContacts, setAllCaseContacts } = caseState;
  const {
    setShowNewLead, leadRetries, setLeadRetries, leadSheetRetry, setLeadSheetRetry, leadRetriesRef, leadSheetRetryRef, pendingLeadsLoadedForRef,
    pendingLeadRetryRunningRef, leadSettings, setLeadSettings, inFlightPendingLeadsRef, persistPendingLeads, writePendingLeadCopy,
  } = leadState;
  const { settleOptimisticWrite, mutationSlotAvailable } = snapshotSync;
  const { closeCase } = caseFile;
  const { refreshFromServer } = serverRefresh;
  async function reloadLeadSettings() {
    try {
      setLeadSettings(await fetchLeadSettings());
    } catch {
      // Keep what we have; the Workspace screen already reported the failure.
    }
  }

  // "New lead": the case, its primary contact, and the first-call follow-up
  // land together (create_lead). The first call is due today at now + target
  // when that stays inside today; past midnight it is simply due today.
  function saveNewLead(draft: NewLeadDraft) {
    if (!mutationSlotAvailable('The lead')) return;
    // A retry of a lead that did not save sends the same ids again (only
    // from the sheet opened for that retry).
    const retrying = leadSheetRetry;
    const ids = retrying?.ids ?? { caseId: makeId('c'), contactId: makeId('cc'), followUpId: makeId('f') };
    // Off the waiting list while this save runs; its copy on the device
    // stays until the server has the lead (removePendingLeadCopy below).
    if (retrying) leadRetriesRef.current = leadRetriesRef.current.filter((item) => item !== retrying);
    if (retrying) setLeadRetries((current) => current.filter((item) => item !== retrying));
    setLeadSheetRetry(null);
    const now = new Date();
    const nowIso = now.toISOString();
    const capturedAt = retrying?.capturedAt ?? nowIso;
    const leadUserId = activeUserIdRef.current;
    const leadOrgId = activeOrgIdRef.current;
    const title = leadCaseTitle(draft);
    const record: CaseRecord = {
      id: ids.caseId,
      title,
      status: 'inquiry',
      summary: draft.urgency === 'immediate_danger' ? 'Caller reported immediate danger when this lead arrived.' : '',
      leadSource: draft.leadSource,
      leadSourceDetail: '',
      lostReason: '',
      stageChangedAt: nowIso,
      paymentStatus: 'none',
      quotedAmount: null,
      paidAmount: 0,
      leadCapturedAt: nowIso,
      leadUrgency: draft.urgency,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
    const contact: CaseContact = {
      id: ids.contactId,
      caseId: record.id,
      name: draft.callerName,
      relationship: leadCallerRelationship(draft.aboutRelationship),
      phone: draft.phone,
      email: draft.email,
      isPrimary: true,
      note: '',
    };
    const due = new Date(now.getTime() + leadSettings.leadResponseTargetMinutes * 60000);
    const dueOn = localDateStamp();
    const dueTime = due.getDate() === now.getDate()
      ? `${String(due.getHours()).padStart(2, '0')}:${String(due.getMinutes()).padStart(2, '0')}`
      : null;
    const firstCall: FollowUp = {
      id: ids.followUpId,
      caseId: record.id,
      kind: 'first_call',
      title: leadFollowUpTitle(title),
      dueOn,
      dueTime: dueTime ?? undefined,
      status: 'open',
      note: '',
    };
    const previousCases = cases;
    const previousContacts = allCaseContacts;
    const previousFollowUps = followUps;
    const nextFollowUps = [firstCall, ...followUps];
    setCases([record, ...cases]);
    setAllCaseContacts([contact, ...allCaseContacts]);
    setFollowUps(nextFollowUps);
    setShowNewLead(false);
    // Written to the device before the save is sent: if iOS ends the app
    // mid-save, the lead is still here at the next launch (and a retry with
    // the same ids is a no-op if this save did land).
    const pendingCopy: LeadRetry = {
      draft,
      ids,
      retryable: true,
      message: 'The lead has not reached the server yet. It is kept on this phone and sent again when you are back online.',
      orgId: leadOrgId,
      capturedAt,
      dueOn,
      dueTime,
    };
    void writePendingLeadCopy(leadUserId, pendingCopy);
    void settleOptimisticWrite(
      () => createLead({
        caseId: record.id,
        contactId: contact.id,
        followUpId: firstCall.id,
        callerName: draft.callerName,
        phone: draft.phone,
        email: draft.email,
        aboutRelationship: draft.aboutRelationship,
        aboutFirstName: draft.aboutFirstName,
        leadSource: draft.leadSource,
        urgency: draft.urgency,
        dueOn,
        dueTime,
        capturedAt,
      }, activeUserId),
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps: previousFollowUps, scorecards },
      () => {
        setCases(previousCases);
        setAllCaseContacts(previousContacts);
        setFollowUps(previousFollowUps);
      },
      'The lead',
      [record, ...previousCases],
      previousCases,
      {
        // The sheet closed before the write. Bring it back with the draft,
        // the reason, and the same ids, once it has finished closing.
        onRejected: (error) => {
          const retryable = isRetryable(error);
          const retry: LeadRetry = { ...pendingCopy, retryable, message: leadRetryMessage(retryable, error) };
          leadRetriesRef.current = [...leadRetriesRef.current, retry];
          setLeadRetries((current) => [...current, retry]);
          // A file opened on the unsaved case closes with it (else the
          // screen stays "busy" and the sheet never returns).
          if (activeCaseIdRef.current === ids.caseId) closeCase();
          afterSheetCloses(() => { setLeadSheetRetry(retry); setShowNewLead(true); }, { ifScreenBusy: 'wait', stillWanted: () => leadRetriesRef.current.includes(retry) });
          return true;
        },
      },
    ).then((saved) => {
      inFlightPendingLeadsRef.current.delete(ids.caseId);
      // Saved: the server has it, so the device copy goes. Refused or not
      // reached: it is in leadRetries now, and is written from there.
      if (activeUserIdRef.current === leadUserId) void persistPendingLeads(leadUserId);
      if (saved) setLeadRetries((current) => current.filter((item) => item.ids.caseId !== ids.caseId));
      if (saved) countUse('lead_created');
    });
  }

  function leadRetryMessage(retryable: boolean, error: unknown): string {
    return retryable
      ? 'The lead did not reach the server (no connection). It is kept on this phone and sent again when you are back online, or tap Retry.'
      : `The lead was not saved: ${describeError(error)}`;
  }

  // Every change to the waiting list is written to the device.
  useEffect(() => {
    if (!activeUserId || pendingLeadsLoadedForRef.current !== activeUserId) return;
    void persistPendingLeads(activeUserId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadRetries, activeUserId]);

  // Send the waiting leads again, without asking, with the SAME ids
  // (create_lead: a repeat of a lead that landed is a no-op success, so this
  // never makes a second lead). Only leads that failed for want of a
  // connection, never the one open in the sheet, and never while another
  // save holds the slot. Stops at the first one that still cannot get
  // through. A refusal stays on Today with its reason for the person to fix.
  async function retryPendingLeadsQuietly(): Promise<void> {
    const userId = activeUserIdRef.current;
    const generation = authGenerationRef.current;
    if (!userId || pendingLeadRetryRunningRef.current || pendingLeadsLoadedForRef.current !== userId) return;
    const stillCurrent = () => activeUserIdRef.current === userId && authGenerationRef.current === generation;
    const waiting = leadsToRetryQuietly(leadRetriesRef.current, activeOrgIdRef.current, leadSheetRetryRef.current);
    if (!waiting.length || mutationActiveRef.current) return;
    pendingLeadRetryRunningRef.current = true;
    let savedAny = false;
    try {
      for (const lead of waiting) {
        if (!stillCurrent() || mutationActiveRef.current) break;
        if (!leadRetriesRef.current.includes(lead) || leadSheetRetryRef.current === lead) continue;
        const token = Symbol('The lead');
        mutationActiveRef.current = token;
        try {
          await createLead(pendingLeadInput(lead, localDateStamp()), userId);
          if (!stillCurrent()) break;
          savedAny = true;
          countUse('lead_created');
          leadRetriesRef.current = leadRetriesRef.current.filter((item) => item.ids.caseId !== lead.ids.caseId);
          setLeadRetries((current) => current.filter((item) => item.ids.caseId !== lead.ids.caseId));
        } catch (error) {
          if (!stillCurrent()) break;
          if (isRetryable(error)) break; // still offline: try again later
          const refused: LeadRetry = { ...lead, retryable: false, message: leadRetryMessage(false, error) };
          leadRetriesRef.current = leadRetriesRef.current.map((item) => (item === lead ? refused : item));
          setLeadRetries((current) => current.map((item) => (item.ids.caseId === lead.ids.caseId ? refused : item)));
        } finally {
          if (mutationActiveRef.current === token) mutationActiveRef.current = null;
        }
      }
    } finally {
      pendingLeadRetryRunningRef.current = false;
    }
    // The saved leads (and their first calls) come from the server now.
    if (savedAny && stillCurrent()) {
      lastServerRefreshAtRef.current = 0;
      void refreshFromServer('foreground').catch(() => undefined);
    }
  }

  // When to try: back in the foreground, when the connection comes back
  // (the offline badge clears), and every 30 seconds while a lead waits and
  // the app is open (there is no network-change event without a new native
  // module, and a cheap retry that fails fast is the same thing).
  useEffect(() => {
    if (!activeUserId) return undefined;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void retryPendingLeadsQuietly();
    });
    return () => subscription.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeUserId]);
  useEffect(() => {
    if (!offline) void retryPendingLeadsQuietly();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offline]);
  const quietRetryCount = leadRetries.filter((item) => item.retryable).length;
  useEffect(() => {
    if (!activeUserId || !quietRetryCount) return undefined;
    void retryPendingLeadsQuietly();
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void retryPendingLeadsQuietly();
    }, 30000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeUserId, quietRetryCount]);

  // A lead still waiting for its retry (the oldest) opens with its draft,
  // not blank.
  function openNewLeadSheet() {
    setLeadSheetRetry(leadRetries[0] ?? null);
    setShowNewLead(true);
  }

  function closeNewLeadSheet() {
    // Cancelling a retry's sheet discards that draft; cancelling a new lead
    // leaves one still waiting for its retry alone.
    const session = leadSheetRetry;
    if (session) setLeadRetries((current) => current.filter((item) => item !== session));
    setLeadSheetRetry(null);
    setShowNewLead(false);
  }

  return {
    reloadLeadSettings, saveNewLead, openNewLeadSheet, closeNewLeadSheet,
  };
}

export type LeadActionsModel = ReturnType<typeof useLeadActions>;
