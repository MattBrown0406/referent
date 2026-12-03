import { emptyPartnerPurpose } from '../../lib/partner-purpose';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, AppState, Linking } from 'react-native';
import type { Session } from '@supabase/supabase-js';
import { ReferralMatch } from '../../data';
import { defaultMustHaveNeeds } from '../../lib/matching';
import { savedMatchFields } from '../../lib/case-hub';
import { supabase } from '../../lib/supabase';
import {
  checkLinkToken,
  confirmSessionStillValid,
  currentAuthSessionIdentity,
  forceLocalSignOut,
  isAuthNetworkError,
  offlineSessionFallback,
  resolveLaunchSession,
} from '../../lib/auth-session';
import { describeError, OfflineError, RejectedWritesError } from '../../lib/errors';
import { overlayOpen } from '../../lib/overlay';
import { loadDayReviewReminder } from '../../lib/day-review-reminder';
import { finishWebConnect, removeBrowserRecorderSignIns } from '../../lib/fieldy-api';
import { removeBrowserAnthropicKeys } from '../../lib/outreach-api';
import { decideAuthLink, jwtEmail, linkEmailAllowed, parseAuthRedirect, retryWhileOffline } from '../../lib/auth-flows';
import {
  clearAuthFlowStart,
  clearAuthLinkFromAddressBar,
  currentWebOrigin,
  pruneAuthFlowEmails,
  readAuthFlowEmails,
  readAuthFlowStarts,
} from '../../lib/auth-link-guard';
import { DEFAULT_LEAD_SETTINGS, fetchCurrentOrgId, fetchLeadSettings, fetchWorkspaceMembers, type OrgMember } from '../../lib/org';
import { refreshPushRegistration } from '../../lib/push';
import { countUse, setUsageAccount } from '../../lib/usage';
import { fetchEntitlements, NO_ENTITLEMENTS, type EntitlementState } from '../../lib/entitlements';
import { fetchBusinessData } from '../../lib/business';
import { clearUnansweredSendKeys } from '../../lib/PlacementRequestSheet';
import { IS_WEB } from '../../lib/web-layout';
import { clearPlacementAnswerLinks } from '../../lib/placement-api';
import {
  bindLocalWorkspace,
  flushWriteQueue,
  wipeAccountDataWithoutSession,
  hydrate,
  readLaunchCopy,
  isOfflineSession,
  syncStatus,
  type RejectedWrite,
  isNetworkError,
  isPagingLimitError,
  isServerUnreachable,
  loadCaseFile,
  loadCaseList,
  pendingWriteCount,
  persistCache,
  persistCaseFile,
  persistCaseList,
  readBoundWorkspace,
  refreshSnapshot,
  Snapshot,
} from '../../lib/store';
import {
  activateReferralFitNotificationOwner,
  cancelReferralFitNotifications,
  getNotificationPermissionState,
  rescheduleNotifications,
} from '../../lib/notifications';
import { CaseContact, CaseRecord } from '../../lib/cases';
import type { CachedCopyState } from '../types';
import {
  LIST_ROWS_SHOWN,
  TODAY_ROWS_SHOWN,
  emptyReferral,
  welcomeKey,
  notificationScheduleKey,
  notificationPromptKey,
  CATCH_UP_REFRESH_TRIES,
  CATCH_UP_REFRESH_MS,
  FOREGROUND_REFRESH_MIN_INTERVAL_MS,
  SHEET_SWAP_MS,
} from '../constants';
import { makeEmptyCaseForm, makeEmptyOrgProfileForm, makeEmptyPartnerForm, matchFormSignature, matchFormValuesFor } from '../helpers/forms';
import { withTimeout } from '../helpers/async';
import type { ShellStateModel } from './shell';
import type { NetworkStateModel } from './network';
import type { CaseStateModel } from './cases';
import type { BenefitsStateModel } from './benefits';
import type { PacketStateModel } from './packets';
import type { ReferralStateModel } from './referrals';
import type { DirectoryStateModel } from './directory';
import type { WorkspaceStateModel } from './workspace';
import type { TodayStateModel } from './today';
import type { LeadStateModel } from './leads';
import type { MatchFormStateModel } from './match';
import type { RecordingsModel } from './recordings';

// Who is signed in and how the last sync went: the session, offline and
// queued-write flags, refresh bookkeeping, entitlements, team members, and
// the welcome and notification prompts.
export function useSessionState(shellState: ShellStateModel) {
  const { anySheetOpenRef } = shellState;
  const [loaded, setLoaded] = useState(false);
  const [authResolved, setAuthResolved] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  // True while the app was opened from a password-recovery email link and the
  // user has not yet set (or declined to set) a new password.
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [offline, setOffline] = useState(false);
  const [queuedWrites, setQueuedWrites] = useState(0);
  // Pull-to-refresh on the Today, Cases, Directory and Referrals lists.
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const [refreshNotice, setRefreshNotice] = useState('');
  // Queued offline changes the server refused, set aside so everything else
  // keeps syncing; the user reviews them (retry or discard) from a banner.
  const [rejectedWrites, setRejectedWrites] = useState(0);
  const [rejectedList, setRejectedList] = useState<RejectedWrite[] | null>(null);
  const [rejectedBusy, setRejectedBusy] = useState(false);
  const lastServerRefreshAtRef = useRef(0);
  const refreshInFlightRef = useRef<Promise<'ok' | 'offline'> | null>(null);
  const catchUpTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const catchUpTriesRef = useRef(0);
  const refreshFromServerRef = useRef<((trigger: 'foreground' | 'pull') => Promise<'ok' | 'offline'>) | null>(null);
  const [notifPrePromptVisible, setNotifPrePromptVisible] = useState(false);
  const [welcomeVisible, setWelcomeVisible] = useState(false);
  const [notificationPermissionState, setNotificationPermissionState] = useState<'authorized' | 'askable' | 'blocked' | 'unsupported'>('unsupported');
  const authGenerationRef = useRef(0);
  const mutationActiveRef = useRef<symbol | null>(null);
  // Team basics: who is in the workspace (names on timeline rows, the
  // assignee pickers, "Take this lead") and the Today scope. A scope of null
  // means "not chosen yet": the default follows the member count (Mine with
  // staff, Everyone solo). A solo workspace never shows any of this.
  const [members, setMembers] = useState<OrgMember[]>([]);
  const [entitlements, setEntitlements] = useState<EntitlementState>(NO_ENTITLEMENTS);
  // Incremented after the account joins a different practice workspace, which
  // re-homes its rows server-side; bumping it re-runs the hydration effect.
  const [workspaceEpoch, setWorkspaceEpoch] = useState(0);
  // Bind every mutation to the account from the render that initiated it. If
  // auth changes mid-flight, store.ts rejects the stale account ID.
  const activeUserId = session?.user?.id || '';
  const activeUserIdRef = useRef(activeUserId);
  const activeOrgIdRef = useRef('');
  // Bumped by every local change (an optimistic write or a timeline entry). A
  // refresh that read the server before a change landed must not paint over
  // it: it skips applying what it read, and the next refresh catches up.
  const localChangeSerialRef = useRef(0);
  activeUserIdRef.current = activeUserId;

  // iOS shows one sheet at a time from a screen: presenting the next while the
  // last is still animating away fails silently, and React Native then thinks
  // it is showing, so that sheet stays stuck until restart. Close first, then
  // open once the dismissal has finished (same delay used elsewhere here).
  // `ifScreenBusy`: when another sheet is up at that moment, 'skip' (the
  // user moved on; default), 'wait' and try again (prompts the app offers on
  // its own), or 'ignore' (the step closes a sheet rather than opening one).
  // `stillWanted` lets the caller cancel, e.g. after a rollback.
  function afterSheetCloses(open: () => void, options: { ifScreenBusy?: 'skip' | 'wait' | 'ignore'; stillWanted?: () => boolean; maxWaits?: number } = {}) {
    const userId = activeUserIdRef.current;
    const generation = authGenerationRef.current;
    const attempt = (tries: number, settling = false) => {
      setTimeout(() => {
        if (activeUserIdRef.current !== userId || authGenerationRef.current !== generation) return;
        if (options.stillWanted && !options.stillWanted()) return;
        const busy = anySheetOpenRef.current || overlayOpen();
        if (options.ifScreenBusy !== 'ignore' && (busy || settling)) {
          // 'wait': once the screen is clear, give whatever just closed one
          // more delay to finish animating away before presenting.
          if (options.ifScreenBusy === 'wait' && tries < (options.maxWaits ?? 50)) attempt(tries + 1, busy);
          return;
        }
        open();
      }, SHEET_SWAP_MS);
    };
    attempt(0);
  }

  return {
    loaded, setLoaded, authResolved, setAuthResolved, session, setSession, passwordRecovery, setPasswordRecovery, offline, setOffline, queuedWrites,
    setQueuedWrites, pullRefreshing, setPullRefreshing, refreshNotice, setRefreshNotice, rejectedWrites, setRejectedWrites, rejectedList,
    setRejectedList, rejectedBusy, setRejectedBusy, lastServerRefreshAtRef, refreshInFlightRef, catchUpTimerRef, catchUpTriesRef,
    refreshFromServerRef, notifPrePromptVisible, setNotifPrePromptVisible, welcomeVisible, setWelcomeVisible, notificationPermissionState,
    setNotificationPermissionState, authGenerationRef, mutationActiveRef, members, setMembers, entitlements, setEntitlements, workspaceEpoch,
    setWorkspaceEpoch, activeUserId, activeUserIdRef, activeOrgIdRef, localChangeSerialRef, afterSheetCloses,
  };
}

export type SessionStateModel = ReturnType<typeof useSessionState>;

// Puts a server snapshot on screen, settles optimistic writes, and clears
// everything when the account changes.
export function useSnapshotSync(
  shellState: ShellStateModel,
  sessionState: SessionStateModel,
  networkState: NetworkStateModel,
  caseState: CaseStateModel,
  benefitsState: BenefitsStateModel,
  packetState: PacketStateModel,
  referralState: ReferralStateModel,
  directoryState: DirectoryStateModel,
  workspaceState: WorkspaceStateModel,
  todayState: TodayStateModel,
  leadState: LeadStateModel,
  matchFormState: MatchFormStateModel,
  recordings: RecordingsModel,
) {
  const { setTab, setMatchOrigin, setPendingNav } = shellState;
  const {
    session, setOffline, setQueuedWrites, setPullRefreshing, setRefreshNotice, setRejectedWrites, setRejectedList, lastServerRefreshAtRef,
    refreshInFlightRef, catchUpTimerRef, catchUpTriesRef, refreshFromServerRef, setNotifPrePromptVisible, setWelcomeVisible,
    setNotificationPermissionState, authGenerationRef, mutationActiveRef, setMembers, setEntitlements, activeUserIdRef, activeOrgIdRef,
    localChangeSerialRef,
  } = sessionState;
  const {
    partners, setPartners, referrals, setReferrals, referralMatches, setReferralMatches, touches, setTouches, setSelectedPartner, setShowAddPartner,
    setEditingPartnerId, setShowAddReferral, setActiveReferralMatchId, setTouchPartner, setTouchNote, setTouchPurpose, followUps, setFollowUps, scorecards,
    setScorecards,
  } = networkState;
  const {
    cases, setCases, setActiveCaseId, setAllCaseContacts, setOutreach, setCaseEvents, setCaseDocuments, setCaseListSource, setCaseFileSource,
    setShowNewCase, setClosedCaseLimit, setCaseSearch, setCaseSearchResults, setPendingCaseMatchId, setCaseForm, setCaseContactForm, setCaseEditForm,
    setCaseBusinessForm, setCasePaymentForm, setQuickNoteContact, setDocView, setCaseCloseLoopSaving, caseLoadGenerationRef, pendingCaseFieldsRef, deferredCaseFieldsRef,
    setShowClosedCases, setTimelineDraft, setCaseNextStepCaseId,
  } = caseState;
  const {
    setBenefitsByCase, setVobsByCase, setBenefitsLoadedFor, setBenefitsForm, setVobForm, setVobAnswerForm, setCostDaysByCase,
    setBenefitCostsAvailable, setPlanStatuses, setDirectoryPlan,
  } = benefitsState;
  const {
    setPacketTarget, setPacketText, setPacketDisclosureRestored, setPacketSendConfirm, setPendingPlacement, packetClosingRef, packetCloseTokenRef,
  } = packetState;
  const { setShowHandoffs, setOutcomeFollowUp, setReferralForm, setReferralSearch, setReferralDirectionFilter, setReferralRowLimit } = referralState;
  const {
    setShowOrgProfile, setOrgProfileForm, setOrgProfileExisting, setPartnerForm, setShowGlobalDirectory, setShowPartnerImport, setSearch,
    setDirectoryType,
  } = directoryState;
  const {
    setShowBusinessDashboard, setShowWorkspace, setBusinessData, setBusinessLoading, setBusinessError, businessLoadGenerationRef,
  } = workspaceState;
  const {
    setTodayRowLimits, setPendingNotificationPartnerId, setPartnerSnoozes, setDoneCard, setNextStepCard, setDoneStatusPicker, setSnoozeCard,
    setShowQuickAdd, setQuickAddForm, setContactPick, setTodayQuickNote, setTodayScopeChoice, setPendingNotificationCaseId, setShowHomeMore,
  } = todayState;
  const {
    setShowNewLead, setLeadRetries, setCaseRetries, setLeadSheetRetry, setCaseFormRetry, leadRetriesRef, caseRetriesRef, pendingLeadsLoadedForRef,
    setLeadSettings,
  } = leadState;
  const {
    setShowMatchExplanation, setSelectedMatchId, selectedMatchIdRef, appliedMatchFormRef, matchFormLoadsRef, setMatchClientLabel, setMatchType,
    setMatchInsurance, setMatchNetworkPreferences, setMatchState, setMatchBudget, setMatchTherapies, setMatchPopulation, setMatchLocationPreference,
    setMatchMustHave, setPlacementSheet, setPlacementCompareId, setPendingPlacementChoice, setAssessmentCaseId, setFamilyAssessmentCaseId,
    setLevelOfCareSeed, setMatchFromAnswers, setAttachCase, attachAfterNewCaseRef, compareReturnCaseRef, setMatchBaseline,
    setBedFilterOn, setBedFor,
  } = matchFormState;
  const { setShowDayReview, setRecordingsWaiting, setDayReviewRecorder, recordingsWaitingRef } = recordings;
  const refreshBusiness = useCallback(async () => {
    const userId = session?.user?.id;
    if (!userId) return;
    const requestGeneration = ++businessLoadGenerationRef.current;
    setBusinessLoading(true);
    setBusinessError('');
    try {
      const next = await fetchBusinessData();
      if (activeUserIdRef.current !== userId || requestGeneration !== businessLoadGenerationRef.current) return;
      setBusinessData(next);
    } catch (error) {
      if (activeUserIdRef.current !== userId || requestGeneration !== businessLoadGenerationRef.current) return;
      setBusinessError(describeError(error));
    } finally {
      if (activeUserIdRef.current === userId && requestGeneration === businessLoadGenerationRef.current) {
        setBusinessLoading(false);
      }
    }
  }, [session?.user?.id]);

  // Push a snapshot of in-memory state to the offline cache, refresh the
  // offline indicator + queued-write count, and recompute notifications.
  // Cases are app-side state (not part of the store Snapshot) and are passed
  // separately to the briefing scheduler.
  const syncDerived = useCallback(async (snapshot?: Snapshot, caseList?: CaseRecord[]) => {
    const userId = session?.user?.id;
    if (!userId) throw new Error('The account changed before local data could be saved.');
    const generation = authGenerationRef.current;
    const accountIsCurrent = () => activeUserIdRef.current === userId && authGenerationRef.current === generation;
    // Taken now: a workspace switch while this waits on the cache lock never
    // gets this workspace's rows.
    const snapshotOrg = activeOrgIdRef.current || undefined;
    const data = snapshot || { partners, referrals, referralMatches, touches, followUps, scorecards };
    const activeCases = caseList ?? cases;
    await persistCache(data, userId, snapshotOrg);
    if (!accountIsCurrent()) throw new Error('The account changed before local data could be saved.');
    // Pending: still to send. Waiting (on a record the server lacks) and
    // rejected: the user's to review, so they sit in the banner, not the badge.
    const status = await syncStatus(userId).catch(() => null);
    if (!accountIsCurrent()) throw new Error('The account changed before local data could be saved.');
    const pending = status ? status.pending : await pendingWriteCount(userId);
    if (!accountIsCurrent()) throw new Error('The account changed before local data could be saved.');
    setQueuedWrites(pending);
    setOffline(pending > 0);
    setRejectedWrites(status ? status.waiting + status.rejected : 0);
    await withTimeout(
      rescheduleNotifications({ ...data, cases: activeCases }, userId),
      6000,
      'Notification scheduling timed out',
    );
    if (!accountIsCurrent()) throw new Error('The account changed before notification scheduling completed.');
  }, [session?.user?.id, partners, referrals, referralMatches, touches, followUps, scorecards, cases]);

  async function settleOptimisticWrite(
    operation: () => Promise<void>,
    nextSnapshot: Snapshot,
    previousSnapshot: Snapshot,
    rollback: () => void,
    label: string,
    nextCaseList?: CaseRecord[],
    previousCaseList?: CaseRecord[],
    // Called after a refused write is rolled back. Returning true means the
    // caller tells the user itself (a form reopened with a Retry), so the
    // generic "Not saved" alert is skipped: an alert up while a sheet
    // presents would wedge the sheet on iOS.
    options: { onRejected?: (error: unknown) => boolean } = {},
  ): Promise<boolean> {
    const userId = activeUserIdRef.current;
    const generation = authGenerationRef.current;
    const accountIsCurrent = () => Boolean(userId && activeUserIdRef.current === userId && authGenerationRef.current === generation);
    if (mutationActiveRef.current) {
      rollback();
      Alert.alert('Save in progress', `Wait for the current save to finish, then retry ${label.toLowerCase()}.`);
      return false;
    }
    localChangeSerialRef.current += 1;
    const mutationToken = Symbol(label);
    mutationActiveRef.current = mutationToken;
    let accepted = false;
    try {
      if (!accountIsCurrent()) return false;
      await operation();
      if (!accountIsCurrent()) return false;
      accepted = true; // Confirmed remotely or durably queued by store.ts.
      await syncDerived(nextSnapshot, nextCaseList);
      if (!accountIsCurrent()) return false;
      return true;
    } catch (error) {
      if (!accountIsCurrent()) return false;
      if (accepted) {
        Alert.alert('Local status unavailable', `${label} was accepted, but local status/notification refresh failed: ${describeError(error)}`);
        return true;
      }
      rollback();
      try {
        await syncDerived(previousSnapshot, previousCaseList);
        if (options.onRejected?.(error)) return false;
        if (error instanceof OfflineError) Alert.alert('Not saved', `${label} could not reach the server (no connection), so it was undone. Try again when you are back online.`);
        else Alert.alert('Not saved', `${label} was rejected and has been rolled back: ${describeError(error)}`);
      } catch (persistenceError) {
        Alert.alert('Not safely saved', `${label} was rejected (${describeError(error)}) and the rollback cache could not be persisted (${describeError(persistenceError)}). Refresh before continuing.`);
      }
      return false;
    } finally {
      if (mutationActiveRef.current === mutationToken) mutationActiveRef.current = null;
    }
  }

  // Event handlers execute synchronously until their first await. Checking
  // immediately before optimistic state changes guarantees the settlement call
  // takes the slot before another user action can interleave.
  function mutationSlotAvailable(label: string): boolean {
    if (!mutationActiveRef.current) return true;
    Alert.alert('Save in progress', `Wait for the current save to finish, then retry ${label.toLowerCase()}.`);
    return false;
  }

  // Apply a freshly loaded snapshot to state, restoring the match-form
  // selection exactly like the previous AsyncStorage loader did.
  // Every match field the form edits, from one saved profile (or blank), and
  // never a case link carried over from an earlier "Find programs". The
  // baseline is set with it: what the form was loaded from, which "changes
  // not saved" and "changed elsewhere" are both told against (case-hub.ts).
  const applyMatchToForm = useCallback((match: ReferralMatch | null) => {
    appliedMatchFormRef.current = matchFormSignature(matchFormValuesFor(match));
    matchFormLoadsRef.current += 1;
    setMatchBaseline(match ? savedMatchFields(match) : null);
    // Known at once, not at the next render: a rollback that runs before
    // then must already see that another match is on the form.
    selectedMatchIdRef.current = match?.id || null;
    setMatchFromAnswers(null);
    setPendingCaseMatchId(null);
    setSelectedMatchId(match?.id || null);
    setMatchClientLabel(match?.clientLabel || '');
    setMatchType(match?.levelOfCare || 'Any type');
    setMatchState(match?.state || 'ANY');
    setMatchInsurance(match?.insurance || 'Cash pay');
    setMatchNetworkPreferences(match?.networkPreferences?.length ? match.networkPreferences : ['In-network']);
    setMatchBudget(match?.maxBudget ? String(match.maxBudget) : '');
    setMatchTherapies(match?.therapies || []);
    setMatchMustHave(match ? (match.mustHaveTherapies ?? defaultMustHaveNeeds(match.therapies)) : []);
    setMatchPopulation(match?.population || 'Any');
    setMatchLocationPreference(match?.locationPreference || 'No preference');
  }, []);

  // `resetMatchForm` is for a fresh load (sign-in, launch, account reset). A
  // refresh leaves the form alone — a profile being edited or a new draft —
  // unless the profile on screen was removed elsewhere. A profile changed
  // elsewhere with nothing typed here is loaded again by the Match model
  // (the `follow` standing in match.ts), from the matches set just above.
  const applySnapshot = useCallback((snapshot: Snapshot, resetMatchForm = true) => {
    setPartners(snapshot.partners);
    setReferrals(snapshot.referrals);
    setTouches(snapshot.touches);
    setFollowUps(snapshot.followUps);
    setScorecards(snapshot.scorecards);
    setReferralMatches(snapshot.referralMatches);
    const onScreen = selectedMatchIdRef.current;
    if (!resetMatchForm && (!onScreen || snapshot.referralMatches.some((item) => item.id === onScreen))) return;
    // The form starts blank: Match is opened for a case (which loads that
    // case's match) or as a Quick match. A match removed elsewhere while it
    // was on screen clears the form too, never another family's match.
    applyMatchToForm(null);
  }, [applyMatchToForm]);

  const resetAccountState = useCallback(() => {
    clearUnansweredSendKeys();
    clearPlacementAnswerLinks();
    // A review open for the account that signed out closes (it is cleared as it closes).
    setShowHandoffs(false);
    setShowPartnerImport(false);
    setShowDayReview(false);
    setDayReviewRecorder(null);
    setRecordingsWaiting({ fieldy: 0, plaud: 0 });
    recordingsWaitingRef.current = { userId: '', counts: { fieldy: 0, plaud: 0 } };
    setShowMatchExplanation(false);
    setOutreach(null);
    setAssessmentCaseId(null);
    setFamilyAssessmentCaseId(null);
    setLevelOfCareSeed(null);
    setPlacementSheet(null);
    setPlacementCompareId(null);
    setPendingPlacementChoice(null);
    // Case hub: a case being picked for a match, a match waiting for a new
    // case, and the case to reopen after the answers never carry over.
    setAttachCase(null);
    attachAfterNewCaseRef.current = null;
    compareReturnCaseRef.current = null;
    setPendingNav(null);
    setPacketSendConfirm(false);
    packetClosingRef.current = false;
    packetCloseTokenRef.current += 1;
    setRejectedWrites(0);
    setRejectedList(null);
    setMembers([]);
    setTodayScopeChoice(null);
    setPendingNotificationCaseId(null);
    caseLoadGenerationRef.current += 1;
    businessLoadGenerationRef.current += 1;
    activeOrgIdRef.current = '';
    applySnapshot({ partners: [], referrals: [], referralMatches: [], touches: [], followUps: [], scorecards: {} });
    setEntitlements(NO_ENTITLEMENTS);
    setLeadSettings(DEFAULT_LEAD_SETTINGS);
    setCases([]);
    setAllCaseContacts([]);
    setCaseEvents([]);
    setCaseDocuments([]);
    setBenefitsByCase({});
    setVobsByCase({});
    setBenefitsLoadedFor({});
    setCostDaysByCase({});
    setBenefitCostsAvailable(true);
    setBenefitsForm(null);
    setVobForm(null);
    setVobAnswerForm(null);
    setPlanStatuses({});
    setDirectoryPlan('');
    setCaseListSource(null);
    setCaseFileSource(null);
    setPullRefreshing(false);
    setRefreshNotice('');
    lastServerRefreshAtRef.current = 0;
    refreshInFlightRef.current = null;
    if (catchUpTimerRef.current) clearTimeout(catchUpTimerRef.current);
    catchUpTimerRef.current = null;
    catchUpTriesRef.current = 0;
    setClosedCaseLimit(LIST_ROWS_SHOWN);
    setReferralRowLimit(LIST_ROWS_SHOWN);
    setTodayRowLimits({ partnerPromises: TODAY_ROWS_SHOWN, overdue: TODAY_ROWS_SHOWN, needsNextStep: TODAY_ROWS_SHOWN, today: TODAY_ROWS_SHOWN, partnersDue: TODAY_ROWS_SHOWN });
    setActiveCaseId(null);
    // Text still being typed into the previous account's case file is never saved under this one.
    pendingCaseFieldsRef.current = null;
    deferredCaseFieldsRef.current.clear();
    setSelectedPartner(null);
    setTouchPartner(null);
    setTouchNote('');
    setTouchPurpose(emptyPartnerPurpose());
    setPartnerForm(makeEmptyPartnerForm());
    setReferralForm(emptyReferral);
    setCaseForm(makeEmptyCaseForm());
    setCaseContactForm(null);
    setCaseEditForm(null);
    setCaseBusinessForm(null);
    setCasePaymentForm(null);
    setReferralSearch('');
    setReferralDirectionFilter('All');
    setShowBusinessDashboard(false);
    setShowWorkspace(false);
    setShowGlobalDirectory(false);
    // Forms and prompts close too. Left open, they come back on their own
    // once the reload finishes (beside any prompt it raises), and the
    // directory-profile form would publish the previous workspace's listing.
    setShowAddPartner(false);
    setEditingPartnerId(null);
    setShowAddReferral(false);
    setActiveReferralMatchId(null);
    setShowOrgProfile(false);
    setOrgProfileExisting(null);
    setOrgProfileForm(makeEmptyOrgProfileForm());
    setWelcomeVisible(false);
    setPendingPlacement(null);
    setBusinessData({ stages: [], integrations: [] });
    setBusinessLoading(false);
    setBusinessError('');
    setPacketTarget(null);
    setPacketText('');
    setDoneCard(null);
    setDoneStatusPicker(false);
    setCaseCloseLoopSaving(false);
    setNextStepCard(null);
    setSnoozeCard(null);
    setQuickNoteContact(null);
    setTodayQuickNote(null);
    setContactPick(null);
    setPartnerSnoozes({});
    setPendingNotificationPartnerId(null);
    setQueuedWrites(0);
    setOffline(false);
    setNotifPrePromptVisible(false);
    setNotificationPermissionState('unsupported');
    // Drafts and pickers from the previous account never carry over.
    setQuickAddForm({ kind: 'follow_up', title: '', targetType: 'none', targetId: '', targetSearch: '', when: 'today', customDate: '', time: '', timePeriod: 'AM', waitingOn: '' });
    setShowQuickAdd(false);
    setCaseSearch('');
    setCaseSearchResults(null);
    // What was only how the last account left its screens: sections opened,
    // a search typed, a filter set, a note half written. None of it carries
    // to the next account in the same browser or on the same phone.
    setShowHomeMore(false);
    setShowClosedCases(false);
    setSearch('');
    setDirectoryType('All');
    setBedFilterOn(false);
    setBedFor('any');
    setTimelineDraft('');
    setCaseNextStepCaseId(null);
    setOutcomeFollowUp(null);
    setDocView(null);
    setShowNewLead(false);
    setShowNewCase(false);
    // A draft kept for a retry belongs to the previous account. Its copy on
    // the device stays under that account and comes back at its next sign-in.
    pendingLeadsLoadedForRef.current = null;
    leadRetriesRef.current = [];
    caseRetriesRef.current = [];
    setLeadRetries([]);
    setCaseRetries([]);
    setLeadSheetRetry(null);
    setCaseFormRetry(null);
    setPacketDisclosureRestored(false);
    // Home, with the Match screen's Back pointing at Home too.
    setTab('home');
    setMatchOrigin('home');
  }, [applySnapshot]);

  // One refresh path for the foreground return and pull-to-refresh: flush
  // queued writes first, then re-read the snapshot, the case list and
  // contacts, business data, entitlements and the one open case file. Every
  // read is paged, so this is cheap enough to run unconditionally. Concurrent
  // calls share one run; a foreground return inside the debounce window is
  // skipped. Resolves 'offline' (nothing reached the server) instead of
  // throwing so callers can show a quiet notice rather than an alert.
  // What a skipped read would have shown arrives a moment later: the screen
  // never keeps an older copy as if it were current (and the next edit is
  // never compared against it).
  const scheduleCatchUpRefresh = useCallback(() => {
    if (catchUpTimerRef.current || catchUpTriesRef.current >= CATCH_UP_REFRESH_TRIES) return;
    const userId = activeUserIdRef.current;
    const generation = authGenerationRef.current;
    const wait = (waits: number) => {
      catchUpTimerRef.current = setTimeout(() => {
        catchUpTimerRef.current = null;
        if (activeUserIdRef.current !== userId || authGenerationRef.current !== generation) return;
        if ((mutationActiveRef.current || refreshInFlightRef.current) && waits < 20) {
          wait(waits + 1);
          return;
        }
        catchUpTriesRef.current += 1;
        void refreshFromServerRef.current?.('pull').catch(() => undefined);
      }, CATCH_UP_REFRESH_MS);
    };
    wait(0);
  }, []);

  return {
    refreshBusiness, syncDerived, settleOptimisticWrite, mutationSlotAvailable, applyMatchToForm, applySnapshot, resetAccountState,
    scheduleCatchUpRefresh,
  };
}

export type SnapshotSyncModel = ReturnType<typeof useSnapshotSync>;

// Sign-in state, sign-in and reset links, and the first load after launch.
export function useAuthSession(
  sessionState: SessionStateModel,
  networkState: NetworkStateModel,
  caseState: CaseStateModel,
  workspaceState: WorkspaceStateModel,
  leadState: LeadStateModel,
  matchFormState: MatchFormStateModel,
  recordings: RecordingsModel,
  snapshotSync: SnapshotSyncModel,
) {
  const {
    setLoaded, authResolved, setAuthResolved, session, setSession, setPasswordRecovery, setOffline, setQueuedWrites, setRefreshNotice,
    setRejectedWrites, lastServerRefreshAtRef, setNotifPrePromptVisible, setWelcomeVisible, setNotificationPermissionState, authGenerationRef,
    mutationActiveRef, setMembers, setEntitlements, workspaceEpoch, setWorkspaceEpoch, activeUserIdRef, activeOrgIdRef, localChangeSerialRef,
    afterSheetCloses,
  } = sessionState;
  const { latestSnapshotRef } = networkState;
  const { setCases, setAllCaseContacts, setCaseListSource, latestCasesRef } = caseState;
  const { setBusinessData, setBusinessError } = workspaceState;
  const { setLeadSettings, loadPendingLeads } = leadState;
  const { appliedMatchFormRef, currentMatchFormRef, matchFormLoadsRef } = matchFormState;
  const { setShowDayReview, setDayReviewRecorder, refreshFieldyWaiting } = recordings;
  const { applySnapshot, resetAccountState, scheduleCatchUpRefresh } = snapshotSync;
  // Resolve authentication separately from account hydration. The hydration
  // effect below runs on every user-id transition (including interactive sign
  // in) and generation-fences all async work against rapid account switching.
  // Auth session gate: resolve the current session; hydration is handled by
  // the user-id keyed effect below so interactive sign-in follows the same path.
  useEffect(() => {
    let mounted = true;
    const { data: { subscription } } = supabase.auth.onAuthStateChange((event, nextSession) => {
      if (!mounted) return;
      if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true);
      if (event === 'SIGNED_OUT') setPasswordRecovery(false);
      if (event === 'INITIAL_SESSION' && !nextSession) {
        // No signal to refresh an expired login is not a sign-out: keep the
        // stored session for the offline cache (never for server writes).
        void offlineSessionFallback().then((fallback) => {
          if (!mounted) return;
          setSession(fallback);
          setAuthResolved(true);
        }).catch(() => { if (mounted) setAuthResolved(true); });
        return;
      }
      setSession(nextSession);
      setAuthResolved(true);
    });
    // Never strands an offline user on sign-in or waits out the ~25 s refresh retry.
    resolveLaunchSession()
      .then(({ session: launched }) => {
        if (!mounted) return;
        setSession(launched);
        setAuthResolved(true);
      })
      .catch(() => {
        if (mounted) setAuthResolved(true);
      });
    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, []);

  // Auth deep links (referralfit://auth/recovery, referralfit://auth/confirmed;
  // in a browser, the same paths on the web app's origin, read from the page
  // URL). supabase.ts sets detectSessionInUrl: false, so the tokens in the
  // link are exchanged here explicitly. A recovery link then opens
  // ResetPasswordScreen. Any app or page can open such a URL, so tokens are
  // used only on those two paths and only for a sign-up or reset this device
  // started in the last 24 hours (decideAuthLink, src/lib/auth-flows.ts); a
  // link for a different account than the one signed in asks before
  // switching. In a browser the tokens are then cleared from the address bar.
  useEffect(() => {
    let active = true;
    const webOrigin = currentWebOrigin();
    const here = webOrigin ? 'this browser' : 'this device';
    void pruneAuthFlowEmails();
    // iOS hands over the link while it is still waking the app, and requests
    // sent then are the ones that fail on a connection that went stale in the
    // background. Wait until the app is in front (at most 2 s).
    const whenActive = () => new Promise<void>((resolve) => {
      if (AppState.currentState === 'active') {
        resolve();
        return;
      }
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        subscription.remove();
        resolve();
      };
      const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') finish(); });
      const timer = setTimeout(finish, 2000);
    });
    // Still no connection after the retries: the link's tokens are in hand
    // (the email link itself is used up), so keep them for Try again rather
    // than sending the person back for a new email.
    const offerRetry = (url: string, path: 'recovery' | 'confirmed') => Alert.alert(
      'No connection',
      `ReferralFit could not reach the server to finish ${path === 'recovery' ? 'your password reset' : 'confirming your email'}. Check your connection, then tap Try again. You only need a new link if you close ${webOrigin ? 'this page' : 'ReferralFit'} first.`,
      [
        { text: 'Not now', style: 'cancel' },
        { text: 'Try again', onPress: () => openAuthUrl(url, { retry: true }) },
      ],
    );
    // getInitialURL and the 'url' event can both deliver the link that
    // launched the app: each link is handled once, and again only from Try
    // again. (A link opened twice from the email arrives with different
    // contents the second time: Supabase's "already used" answer.)
    const seenAuthUrls = new Set<string>();
    function openAuthUrl(url: string | null, { retry = false }: { retry?: boolean } = {}) {
      if (!url || (seenAuthUrls.has(url) && !retry)) return;
      seenAuthUrls.add(url);
      void handleAuthUrl(url);
    }
    async function handleAuthUrl(url: string | null) {
      if (!url || !active) return;
      // Only parsed so non-auth URLs stay cheap; decideAuthLink re-checks.
      if (!parseAuthRedirect(url, webOrigin)) return;
      clearAuthLinkFromAddressBar();
      const decision = decideAuthLink(url, await readAuthFlowStarts(), Date.now(), webOrigin);
      if (!active || decision.action === 'ignore') return;
      if (decision.action === 'error') {
        Alert.alert('That link could not be used', `It has expired or was already used. Request a new one from the sign-in screen${decision.path === 'recovery' ? ' with “Forgot password?”' : ''}.`);
        return;
      }
      if (decision.action === 'not_started') {
        Alert.alert(
          decision.path === 'recovery' ? 'Request a new reset link' : 'Sign in to continue',
          decision.path === 'recovery'
            ? `For your security, a password reset link works only on the ${webOrigin ? 'browser' : 'device'} that asked for it, within a day. Use “Forgot password?” in ${here} to get a new one.`
            : `If you just confirmed your email, sign in with your email and password. A confirmation link signs you in only on the ${webOrigin ? 'browser' : 'device'} where you created the account.`,
        );
        return;
      }
      const redirect = decision.redirect;
      await whenActive();
      if (!active) return;
      // Only for an email this device asked for: a real link to someone
      // else's account (a look-alike email right after "Forgot password?")
      // never signs this device into that account.
      const startedFor = await readAuthFlowEmails(decision.flow);
      if (!active) return;
      const refuseOtherAccount = () => Alert.alert(
        'That link is for another account',
        `It was not sent to the email ${webOrigin ? 'this browser' : 'this phone'} asked for, so nothing was changed. Request a new link from the sign-in screen, and open it from your own email.`,
      );
      // The link's account, before anything about this device's session
      // changes: first its token's own claims (no network: a link for
      // another address is refused outright), then as the server reads the
      // token (claims are not signed until checked).
      let linkUserId: string | null = null;
      if (redirect.kind === 'tokens') {
        if (!linkEmailAllowed(jwtEmail(redirect.accessToken), startedFor)) {
          refuseOtherAccount();
          return;
        }
        const checked = await retryWhileOffline(
          () => checkLinkToken(redirect.accessToken),
          (outcome) => !outcome.ok && outcome.reason === 'unreachable',
          { keepGoing: () => active },
        );
        if (!active) return;
        const current = await currentAuthSessionIdentity({ allowOffline: true }).catch(() => null);
        if (!active) return;
        if (!checked.ok) {
          if (checked.reason === 'unreachable') {
            offerRetry(url, decision.path);
            return;
          }
          // Expired (left unopened for an hour): signing in refreshes with
          // the link's other token, which only a check afterwards can read.
          // Only when nobody is signed in here, so there is nothing to lose.
          if (current) {
            Alert.alert('That link has expired', `Request a new one from the sign-in screen and open it in ${here}.`);
            return;
          }
        } else {
          if (!linkEmailAllowed(checked.email, startedFor)) {
            refuseOtherAccount();
            return;
          }
          linkUserId = checked.userId;
        }
        if (current && linkUserId !== current.userId.toLowerCase()) {
          // A browser keeps one account's data: the one signed in now loses
          // what has not reached its workspace. Send what can be sent first.
          let unsentNote = '';
          if (webOrigin) {
            await flushWriteQueue(current.userId).catch(() => undefined);
            const status = await syncStatus(current.userId).catch(() => null);
            if (!active) return;
            const unsent = status ? status.pending + status.waiting + status.rejected : 0;
            if (unsent) unsentNote = ` ${unsent} ${unsent === 1 ? 'change' : 'changes'} made here for the account signed in now ${unsent === 1 ? 'has' : 'have'} not reached its workspace and will be removed from this browser.`;
          }
          const switchAccounts = await new Promise<boolean>((resolve) => {
            Alert.alert(
              'Switch accounts?',
              `This link is for a different ReferralFit account than the one signed in on ${webOrigin ? 'this browser' : 'this phone'}. Switching signs ${webOrigin ? 'this browser' : 'this phone'} into that account.${unsentNote}`,
              [
                { text: 'Stay signed in', style: 'cancel', onPress: () => resolve(false) },
                { text: 'Switch', style: 'destructive', onPress: () => resolve(true) },
              ],
              { cancelable: true, onDismiss: () => resolve(false) },
            );
          });
          if (!active || !switchAccounts) return;
        }
      }
      const result = redirect.kind === 'tokens'
        ? await retryWhileOffline(
          () => supabase.auth.setSession({ access_token: redirect.accessToken, refresh_token: redirect.refreshToken }),
          (outcome) => isAuthNetworkError(outcome.error),
          { keepGoing: () => active },
        )
        // Exchanged once: supabase-js drops the code's verifier even when the
        // request fails, so a retry could not succeed.
        : await supabase.auth.exchangeCodeForSession(redirect.code);
      if (!active) return;
      if (result.error) {
        // No connection is not an expired link: the tokens still work.
        if (redirect.kind === 'tokens' && isAuthNetworkError(result.error)) {
          offerRetry(url, decision.path);
          return;
        }
        Alert.alert('That link has expired', `Request a new one from the sign-in screen and open it in ${here}.`);
        return;
      }
      // The account the server signed in, checked again: the same one the
      // token was checked for (a code link has no token to check first).
      const signedIn = result.data.session?.user;
      if (!linkEmailAllowed(signedIn?.email, startedFor) || (linkUserId && signedIn?.id?.toLowerCase() !== linkUserId)) {
        let signedOut = !(await supabase.auth.signOut({ scope: 'local' })).error;
        if (!signedOut) signedOut = await forceLocalSignOut().then(() => true, () => false);
        if (!active) return;
        if (signedOut) refuseOtherAccount();
        else Alert.alert('Sign out now', `That link signed ${webOrigin ? 'this browser' : 'this phone'} into an account it did not ask for. Sign out from Settings.`);
        return;
      }
      // One link per start: a second link needs the flow started again.
      await clearAuthFlowStart(decision.flow);
      if (!active) return;
      if (decision.path === 'recovery') setPasswordRecovery(true);
    }
    Linking.getInitialURL().then((url) => { openAuthUrl(url); }).catch(() => undefined);
    const listener = Linking.addEventListener('url', ({ url }) => { openAuthUrl(url); });
    return () => {
      active = false;
      listener.remove();
    };
  }, []);

  useEffect(() => {
    if (!authResolved) return undefined;
    const generation = ++authGenerationRef.current;
    mutationActiveRef.current = null;
    const userId = session?.user?.id;
    resetAccountState();

    // The web app keeps practice data only for the account signed in here
    // now, and none when nobody is: a session that ended any way (another
    // device signed out, a revoked token, another account signing in, a
    // browser reopened after any of these) takes it out, as Sign out does.
    if (IS_WEB) {
      // The Anthropic key too: only the account signed in here keeps one in this browser.
      removeBrowserAnthropicKeys(userId);
      // And a Fieldy sign-in (revoked at Fieldy in the background).
      removeBrowserRecorderSignIns(userId);
      void wipeAccountDataWithoutSession(userId)
        .then((unsent) => {
          if (unsent <= 0 || generation !== authGenerationRef.current) return;
          const lost = `${unsent} ${unsent === 1 ? 'change' : 'changes'} made here had not reached ${userId ? 'that account’s' : 'your'} workspace and could not be saved.`;
          if (!userId) Alert.alert('Signed out', `You were signed out, and this browser’s copy of your practice’s data was removed. ${lost}`);
          else Alert.alert('Another account’s data was removed', `This browser held data for the account signed in here before. ${lost}`);
        })
        .catch((error) => {
          if (!userId) Alert.alert('Practice data still in this browser', `It could not be removed: ${describeError(error)}. Clear this site’s data in the browser’s settings.`);
        });
    }

    // Usage counts (docs/USAGE_COUNTS.md), after the reset: whose counts
    // these are from here on, and nobody's when signed out. Also counts the
    // day's app_opened. Nothing is counted before this runs.
    setUsageAccount(userId ?? null);

    if (!userId) {
      cancelReferralFitNotifications().catch(() => undefined);
      setLoaded(true);
      return undefined;
    }

    // In a browser, back from Fieldy's sign-in: finished for this account
    // only (fieldy-api finishWebConnect checks the tab, the account, the
    // state and the issuer), then said so.
    if (IS_WEB) {
      void finishWebConnect(userId).then((done) => {
        if (!done || generation !== authGenerationRef.current) return;
        countUse('recorder_connected');
        void refreshFieldyWaiting(true);
        Alert.alert(
          `${done.recorder.name} is connected`,
          `${done.status.email ? `Connected as ${done.status.email}. ` : ''}Open Review notes to read your new ${done.recorder.name} ${done.recorder.noun}s; you approve each item before anything is saved.`,
          [
            { text: 'Later', style: 'cancel' },
            { text: 'Review notes', onPress: () => { setDayReviewRecorder(null); setShowDayReview(true); } },
          ],
        );
      }).catch((error) => {
        if (generation !== authGenerationRef.current) return;
        Alert.alert('Fieldy was not connected', error instanceof Error ? error.message : 'Try connecting again from Review notes.');
      });
    }

    setLoaded(false);
    let active = true;
    // Once the saved copy is on screen, sheets can be open: an alert or a
    // prompt waits for them to close (iOS wedges a sheet presented over one).
    let showingSaved = false;
    const launchStartedAt = Date.now();
    const whenScreenClear = (open: () => void, untilRefreshed = false) => {
      // Up to about 2 minutes, and not once a refresh since has worked:
      // "Could not load account" is the only sign a launch failed while the
      // saved copy shows.
      if (showingSaved) {
        afterSheetCloses(open, {
          ifScreenBusy: 'wait',
          maxWaits: 200,
          stillWanted: () => !untilRefreshed || lastServerRefreshAtRef.current < launchStartedAt,
        });
      } else open();
    };
    (async () => {
      try {
        // With no signal the server cannot name the workspace; the caches are
        // read under the binding last verified on this device (never bound →
        // nothing cached → the original error surfaces).
        let orgId: string;
        const offlineBound = (await isOfflineSession(userId)) ? await readBoundWorkspace(userId) : null;
        if (offlineBound) {
          orgId = offlineBound;
        } else {
          try {
            orgId = await fetchCurrentOrgId();
          } catch (error) {
            if (!isNetworkError(error)) throw error;
            const bound = await readBoundWorkspace(userId);
            if (!bound) throw error;
            orgId = bound;
          }
        }
        if (!active || generation !== authGenerationRef.current) return;
        await bindLocalWorkspace(userId, orgId);
        if (!active || generation !== authGenerationRef.current) return;
        activeOrgIdRef.current = orgId;
        // Leads that did not save before the app was last ended: back on
        // Today as unsaved, and retried quietly (same ids) once online.
        await loadPendingLeads(userId);
        if (!active || generation !== authGenerationRef.current) return;
        // The time this account picked for the day review reminder (or
        // "off"), before its schedule can be made: a save during the rest of
        // launch already schedules.
        await loadDayReviewReminder(userId);
        if (!active || generation !== authGenerationRef.current) return;
        await activateReferralFitNotificationOwner(userId);
        if (!active || generation !== authGenerationRef.current) return;

        // A returning user sees the saved copy at once; the server copy read
        // below replaces it, unless something was saved meanwhile (then the
        // screen is newer than that read, and the next refresh brings the
        // rest). A first sign-in has no copy and waits for the server.
        const serialBeforeRead = localChangeSerialRef.current;
        const launchCopy = await readLaunchCopy(userId).catch(() => null);
        if (!active || generation !== authGenerationRef.current) return;
        showingSaved = Boolean(launchCopy);
        // The Match form as this launch loaded it from the saved copy: a
        // profile picked or a new match started meanwhile changes it.
        let launchMatchForm: string | null = null;
        let launchMatchLoads = -1;
        if (launchCopy) {
          applySnapshot(launchCopy.snapshot);
          launchMatchForm = appliedMatchFormRef.current;
          launchMatchLoads = matchFormLoadsRef.current;
          if (launchCopy.caseList) {
            setCases(launchCopy.caseList.list.cases);
            setAllCaseContacts(launchCopy.caseList.list.contacts);
            setCaseListSource({ userId, source: 'cache', savedAt: launchCopy.caseList.savedAt, truncated: false });
          }
          setLoaded(true);
          // The saved copy shows its waiting changes: so do the badge and the
          // banner (sign-out on the web reads them to warn about unsent work).
          const savedStatus = await syncStatus(userId).catch(() => null);
          if (!active || generation !== authGenerationRef.current) return;
          if (savedStatus) {
            setQueuedWrites(savedStatus.pending);
            setRejectedWrites(savedStatus.waiting + savedStatus.rejected);
            if (savedStatus.pending > 0) setOffline(true);
          }
        }
        const changedMeanwhile = () => showingSaved
          && (localChangeSerialRef.current !== serialBeforeRead || Boolean(mutationActiveRef.current));
        // Set when the server's copy was left unshown: read again once the
        // change that beat it is saved.
        let skippedServerCopy = false;

        const result = await hydrate(userId);
        if (!active || generation !== authGenerationRef.current) return;
        if (changedMeanwhile()) {
          lastServerRefreshAtRef.current = 0;
          skippedServerCopy = true;
        } else {
          // The Match form keeps anything done to it while the saved copy
          // showed (typed, a profile picked, a new match started); exactly as
          // launch loaded it, it loads the server's profile (edited elsewhere
          // since).
          const formAsLaunched = launchMatchForm !== null && matchFormLoadsRef.current === launchMatchLoads
            && appliedMatchFormRef.current === launchMatchForm && currentMatchFormRef.current === launchMatchForm;
          applySnapshot(result.snapshot, !showingSaved || formAsLaunched);
        }
        const hydratedStatus = await syncStatus(userId).catch(() => null);
        if (!active || generation !== authGenerationRef.current) return;
        const setAside = hydratedStatus ? hydratedStatus.waiting + hydratedStatus.rejected : 0;
        setRejectedWrites(setAside);
        if (result.notice) setRefreshNotice(result.notice);
        else if (result.syncError && !setAside) setRefreshNotice('Some offline changes have not synced yet. Pull down to try again.');

        // The case list and its contacts load here (from the server, or the
        // saved copy when there is no signal); each file's timeline and
        // documents are fetched per case when it is opened.
        let activeCaseList: CaseRecord[] = [];
        let activeContacts: CaseContact[] = [];
        let caseListLoad: CachedCopyState | null = null;
        try {
          const load = await loadCaseList(userId);
          ({ cases: activeCaseList, contacts: activeContacts } = load.list);
          caseListLoad = { userId, source: load.source, savedAt: load.savedAt, truncated: false };
        } catch (error) {
          // Only when there is no saved copy at all (or a real server error).
          if (active && generation === authGenerationRef.current) {
            const detail = describeError(error);
            whenScreenClear(() => Alert.alert('Case files unavailable', `Case files could not be loaded: ${detail}`));
          }
        }
        if (!active || generation !== authGenerationRef.current) return;
        if (changedMeanwhile() || (!caseListLoad && showingSaved)) {
          // Not shown (newer screen) or not read (a failed read keeps the
          // saved list): read again soon.
          skippedServerCopy = true;
        }
        if (!changedMeanwhile() && (caseListLoad || !showingSaved)) {
          // A failed read leaves the saved case list on screen.
          setCases(activeCaseList);
          setAllCaseContacts(activeContacts);
          setCaseListSource(caseListLoad);
        }

        try {
          const nextBusinessData = await fetchBusinessData();
          if (!active || generation !== authGenerationRef.current) return;
          setBusinessData(nextBusinessData);
          setBusinessError('');
        } catch (error) {
          if (active && generation === authGenerationRef.current) setBusinessError(describeError(error));
        }

        // Subscription state is advisory UI context; failures fall back to
        // the free tier rather than blocking hydration.
        try {
          const nextEntitlements = await fetchEntitlements();
          if (!active || generation !== authGenerationRef.current) return;
          setEntitlements(nextEntitlements);
        } catch {
          if (active && generation === authGenerationRef.current) setEntitlements(NO_ENTITLEMENTS);
        }

        // Lead settings (first-call target, intake link) are advisory UI
        // context too; the defaults are fine offline.
        try {
          const nextLeadSettings = await fetchLeadSettings();
          if (!active || generation !== authGenerationRef.current) return;
          setLeadSettings(nextLeadSettings);
        } catch {
          if (active && generation === authGenerationRef.current) setLeadSettings(DEFAULT_LEAD_SETTINGS);
        }
        try {
          const nextMembers = await fetchWorkspaceMembers();
          if (!active || generation !== authGenerationRef.current) return;
          setMembers(nextMembers);
        } catch {
          if (active && generation === authGenerationRef.current) setMembers([]);
        }
        // A member who turned push on gets this device re-registered quietly;
        // this never prompts and never fails loudly.
        void refreshPushRegistration(userId);
        // Signed out from another device while this one was closed: follow.
        void confirmSessionStillValid(0);

        const pending = await pendingWriteCount(userId);
        if (!active || generation !== authGenerationRef.current) return;
        setQueuedWrites(pending);
        setOffline(result.source === 'cache' || caseListLoad?.source === 'cache' || pending > 0);
        if (skippedServerCopy || changedMeanwhile()) {
          lastServerRefreshAtRef.current = 0;
          scheduleCatchUpRefresh();
        } else if (result.source === 'remote') {
          lastServerRefreshAtRef.current = Date.now();
        }

        const welcomeSeen = await AsyncStorage.getItem(welcomeKey(userId));
        if (!active || generation !== authGenerationRef.current) return;
        const showWelcome = welcomeSeen !== 'seen';
        if (showWelcome) whenScreenClear(() => setWelcomeVisible(true));

        const permission = await getNotificationPermissionState();
        if (!active || generation !== authGenerationRef.current) return;
        setNotificationPermissionState(permission);
        if (permission === 'authorized') {
          const scheduling = await AsyncStorage.getItem(notificationScheduleKey(userId));
          if (!active || generation !== authGenerationRef.current) return;
          if (scheduling !== 'disabled') {
            // From what is on screen when something was saved during launch
            // (a reminder completed or added is in it, not in the read above).
            const scheduleFrom = (changedMeanwhile() || !caseListLoad) && latestSnapshotRef.current
              ? { ...latestSnapshotRef.current, cases: latestCasesRef.current }
              : { ...result.snapshot, cases: activeCaseList };
            rescheduleNotifications(scheduleFrom, userId)
              .catch((error) => {
                if (active && generation === authGenerationRef.current) {
                  const detail = describeError(error);
                  whenScreenClear(() => Alert.alert('Notifications unavailable', detail));
                }
              });
          }
        } else if (!showWelcome && permission === 'askable') {
          const decision = await AsyncStorage.getItem(notificationPromptKey(userId));
          if (active && generation === authGenerationRef.current && decision !== 'dismissed') {
            // The first visit ends at Today. Settings can enable reminders at any time.
            whenScreenClear(() => setNotifPrePromptVisible(true));
          }
        }
      } catch (error) {
        if (active && generation === authGenerationRef.current) {
          const detail = describeError(error);
          whenScreenClear(() => Alert.alert('Could not load account', detail), true);
        }
      } finally {
        if (active && generation === authGenerationRef.current) setLoaded(true);
      }
    })();

    return () => {
      active = false;
      authGenerationRef.current += 1;
    };
  }, [authResolved, session?.user?.id, workspaceEpoch, applySnapshot, resetAccountState]);

  // Membership changes can happen from another owner's device. Realtime is the
  // fast path; the foreground check below is the durable fallback.
  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) return undefined;
    let active = true;
    const channel = supabase
      .channel(`workspace-membership-${userId}`)
      .on('postgres_changes', {
        event: 'UPDATE',
        schema: 'public',
        table: 'org_members',
        filter: `user_id=eq.${userId}`,
      }, () => {
        void fetchCurrentOrgId().then(async (orgId) => {
          if (!active || activeUserIdRef.current !== userId || orgId === activeOrgIdRef.current) return;
          await bindLocalWorkspace(userId, orgId);
          if (!active || activeUserIdRef.current !== userId) return;
          activeOrgIdRef.current = orgId;
          setWorkspaceEpoch((epoch) => epoch + 1);
        }).catch(() => undefined);
      })
      .subscribe();
    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, [session?.user?.id]);
}

// Refreshing from the server (pull, foreground, catch-up) and keeping the
// offline copies of the case list and case file.
export function useServerRefresh(
  sessionState: SessionStateModel,
  caseState: CaseStateModel,
  benefitsState: BenefitsStateModel,
  workspaceState: WorkspaceStateModel,
  leadState: LeadStateModel,
  matchFormState: MatchFormStateModel,
  snapshotSync: SnapshotSyncModel,
) {
  const {
    session, pullRefreshing, setPullRefreshing, setRefreshNotice, setRejectedWrites, lastServerRefreshAtRef, refreshInFlightRef, catchUpTriesRef,
    refreshFromServerRef, authGenerationRef, mutationActiveRef, setMembers, setEntitlements, setWorkspaceEpoch, activeUserIdRef, activeOrgIdRef,
    localChangeSerialRef,
  } = sessionState;
  const {
    cases, setCases, activeCaseId, activeCaseIdRef, allCaseContacts, setAllCaseContacts, caseEvents, setCaseEvents, caseDocuments, setCaseDocuments,
    caseListSource, setCaseListSource, caseFileSource, setCaseFileSource, caseLoadGenerationRef,
  } = caseState;
  const { loadCaseBenefits } = benefitsState;
  const { setBusinessData, setBusinessError } = workspaceState;
  const { setLeadSettings } = leadState;
  const { setCredentialsNonce } = matchFormState;
  const { syncDerived, applySnapshot, scheduleCatchUpRefresh } = snapshotSync;
  // After a change made on the server (an import, a referral logged from the
  // case card): a refresh already in flight may have read before it, so wait
  // for that one and read again.
  const refreshAfterServerChange = useCallback(() => {
    const again = () => { void refreshFromServerRef.current?.('pull').catch(() => undefined); };
    const running = refreshInFlightRef.current;
    if (running) {
      void running.then(again, again);
      return;
    }
    again();
  }, []);

  const refreshFromServer = useCallback(async (trigger: 'foreground' | 'pull'): Promise<'ok' | 'offline'> => {
    const userId = session?.user?.id;
    if (!userId) return 'ok';
    if (trigger === 'foreground' && Date.now() - lastServerRefreshAtRef.current < FOREGROUND_REFRESH_MIN_INTERVAL_MS) return 'ok';
    if (refreshInFlightRef.current) return refreshInFlightRef.current;
    const generation = authGenerationRef.current;
    const stillCurrent = () => generation === authGenerationRef.current && activeUserIdRef.current === userId;
    const run = (async (): Promise<'ok' | 'offline'> => {
      // Taken before the flush: a change saved any time after this point means
      // what this refresh reads may be older than the screen.
      const serialBeforeRead = localChangeSerialRef.current;
      try {
        // Keep the flush → refresh ordering: queued writes land before the
        // snapshot that would otherwise re-queue them is read back.
        await flushWriteQueue(userId);
      } catch (error) {
        // Refused changes were set aside; everything else synced. Say so, and
        // carry on (checked first: a refusal reason can mention a "timeout").
        if (!(error instanceof RejectedWritesError)) {
          if (isServerUnreachable(error)) return 'offline';
          throw error;
        }
      }
      if (!stillCurrent()) return 'ok';
      const refreshedStatus = await syncStatus(userId).catch(() => null);
      if (!stillCurrent()) return 'ok';
      setRejectedWrites(refreshedStatus ? refreshedStatus.waiting + refreshedStatus.rejected : 0);
      if (!stillCurrent()) return 'ok';
      const changedMeanwhile = () => localChangeSerialRef.current !== serialBeforeRead || Boolean(mutationActiveRef.current);
      const refreshed = await refreshSnapshot(userId);
      if (!stillCurrent()) return 'ok';
      if (!refreshed) return 'offline';
      if (changedMeanwhile()) {
        // Something was saved while this read was in flight; what was read is
        // older than the screen. Leave it, and read again once the save is done.
        lastServerRefreshAtRef.current = 0;
        scheduleCatchUpRefresh();
        return 'ok';
      }
      lastServerRefreshAtRef.current = Date.now();
      applySnapshot(refreshed, false);
      // The case list and contacts reload; the timeline is re-read for the one
      // open case file (below), never for every case.
      const caseLoad = await loadCaseList(userId);
      if (!stillCurrent()) return 'ok';
      if (changedMeanwhile()) {
        lastServerRefreshAtRef.current = 0;
        scheduleCatchUpRefresh();
        return 'ok';
      }
      setCases(caseLoad.list.cases);
      setAllCaseContacts(caseLoad.list.contacts);
      setCaseListSource({ userId, source: caseLoad.source, savedAt: caseLoad.savedAt, truncated: false });
      try {
        const nextBusinessData = await fetchBusinessData();
        if (!stillCurrent()) return 'ok';
        setBusinessData(nextBusinessData);
        setBusinessError('');
      } catch (error) {
        if (stillCurrent()) setBusinessError(describeError(error));
      }
      try {
        const nextEntitlements = await fetchEntitlements();
        if (!stillCurrent()) return 'ok';
        setEntitlements(nextEntitlements);
      } catch {
        // Preserve the last known entitlement state during a transient
        // foreground refresh failure; server-side gates remain authoritative.
      }
      try {
        const nextLeadSettings = await fetchLeadSettings();
        if (!stillCurrent()) return 'ok';
        setLeadSettings(nextLeadSettings);
      } catch {
        // Keep the last known target and intake link on a transient failure.
      }
      const openCaseId = activeCaseIdRef.current;
      const caseGeneration = caseLoadGenerationRef.current;
      if (openCaseId) {
        const fileLoad = await loadCaseFile(userId, openCaseId);
        if (!stillCurrent()) return 'ok';
        // The user may have closed this case or opened another meanwhile, or
        // added to its timeline since the read began.
        if (caseLoadGenerationRef.current === caseGeneration && activeCaseIdRef.current === openCaseId && !changedMeanwhile()) {
          setCaseEvents(fileLoad.file.events);
          setCaseDocuments(fileLoad.file.documents);
          setCaseFileSource({ userId, source: fileLoad.source, savedAt: fileLoad.savedAt, truncated: fileLoad.truncated });
          await loadCaseBenefits(openCaseId);
          if (!stillCurrent()) return 'ok';
        }
      }
      try {
        const nextMembers = await fetchWorkspaceMembers();
        if (!stillCurrent()) return 'ok';
        setMembers(nextMembers);
      } catch {
        // Keep the last known member list.
      }
      setCredentialsNonce((nonce) => nonce + 1);
      // A change that landed meanwhile saves its own copy; never overwrite it with this read.
      if (!changedMeanwhile()) await syncDerived(refreshed, caseLoad.list.cases);
      if (stillCurrent()) {
        setRefreshNotice('');
        catchUpTriesRef.current = 0;
      }
      return 'ok';
    })();
    refreshInFlightRef.current = run;
    try {
      return await run;
    } finally {
      if (refreshInFlightRef.current === run) refreshInFlightRef.current = null;
    }
  }, [session?.user?.id, activeCaseId, applySnapshot, syncDerived, scheduleCatchUpRefresh]);
  refreshFromServerRef.current = refreshFromServer;

  // Pull-to-refresh: always runs, stops the spinner on failure, and reports
  // a lost connection inline instead of with an alert.
  async function pullToRefresh() {
    if (pullRefreshing) return;
    setPullRefreshing(true);
    try {
      const outcome = await refreshFromServer('pull');
      if (outcome === 'offline') setRefreshNotice('No connection — showing saved data.');
    } catch (error) {
      if (isPagingLimitError(error)) setRefreshNotice(describeError(error));
      else setRefreshNotice(isServerUnreachable(error) ? 'No connection — showing saved data.' : `Refresh failed: ${describeError(error)}`);
    } finally {
      setPullRefreshing(false);
    }
  }

  // Flush queued offline writes and refresh when the app returns to the
  // foreground. The workspace check stays unconditional (it is the durable
  // fallback for a membership change made on another device).
  useEffect(() => {
    const userId = session?.user?.id;
    if (!userId) return undefined;
    const generation = authGenerationRef.current;
    let active = true;
    const stillCurrent = () => active
      && generation === authGenerationRef.current
      && activeUserIdRef.current === userId;
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active' || !stillCurrent()) return;
      (async () => {
        const currentOrgId = await fetchCurrentOrgId();
        if (!stillCurrent()) return;
        if (currentOrgId !== activeOrgIdRef.current) {
          await bindLocalWorkspace(userId, currentOrgId);
          if (!stillCurrent()) return;
          activeOrgIdRef.current = currentOrgId;
          setWorkspaceEpoch((epoch) => epoch + 1);
          return;
        }
        await refreshFromServer('foreground');
      })().catch((error) => {
        // Offline: the header badge already says so and the saved copies stay
        // on screen; alerting on every foreground return would be noise.
        if (stillCurrent() && isPagingLimitError(error)) setRefreshNotice(describeError(error));
        else if (stillCurrent() && !isServerUnreachable(error)) Alert.alert('Sync issue', describeError(error));
      }).finally(() => {
        // Signed out from another device meanwhile: this one follows, after
        // the refresh has sent what the still-valid token could save.
        if (stillCurrent()) void confirmSessionStillValid();
      });
    });
    return () => {
      active = false;
      subscription.remove();
    };
  }, [session?.user?.id, refreshFromServer]);

  // Keep the saved offline copies in step with what is on screen. Case writes
  // are online-only, so an in-memory case list or open file that came from the
  // server (and any edit that then landed) is live data worth keeping; a copy
  // that itself came from the cache is never written back.
  useEffect(() => {
    if (!caseListSource || caseListSource.source !== 'remote') return;
    void persistCaseList({ cases, contacts: allCaseContacts }, caseListSource.userId).catch(() => undefined);
  }, [cases, allCaseContacts, caseListSource]);
  useEffect(() => {
    if (!activeCaseId || !caseFileSource || caseFileSource.source !== 'remote') return;
    void persistCaseFile(activeCaseId, { events: caseEvents, documents: caseDocuments }, caseFileSource.userId).catch(() => undefined);
  }, [activeCaseId, caseEvents, caseDocuments, caseFileSource]);

  return {
    refreshAfterServerChange, refreshFromServer, pullToRefresh,
  };
}

export type ServerRefreshModel = ReturnType<typeof useServerRefresh>;
