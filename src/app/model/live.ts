import AsyncStorage from '@react-native-async-storage/async-storage';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Alert } from 'react-native';
import {
  insuranceProvidersForState,
  medicaidPlansByState,
  nationalInsuranceProviders,
  Partner,
  paymentOptionsForState,
  ReferralMatch,
  regionalInsuranceByState,
  stateOptions,
} from '../../data';
import { BedOptions, typesForPartner } from '../../lib/matching';
import { describeError } from '../../lib/errors';
import { overlayOpen } from '../../lib/overlay';
import { caseIdForMatch } from '../../lib/case-hub';
import { discardSharedFile, readSharedNote, sweepSharedCopies, useIncomingShare } from '../../lib/share-receiver';
import { sweepConversationCopies } from '../../lib/conversation-file';
import { shareKey, SHARE_UNREADABLE_MESSAGE, type SharedNote, type SharedPayload } from '../../lib/share-intake';
import { fetchListingBeds } from '../../lib/directory';
import { parseWholeDollars } from '../../lib/business';
import { type PartnerPlanStatus, planNetworkStatusForPartner } from '../../lib/insurance';
import { useCredentialIndex } from '../../lib/CredentialsCard';
import { usePlacementRequests } from '../../lib/placement-api';
import { subscribeToNotificationResponses } from '../../lib/notifications';
import { countUse } from '../../lib/usage';
import { prunePartnerSnoozes } from '../../lib/today';
import { SHEET_SWAP_MS, partnerSnoozeKey } from '../constants';
import { partnerTypeLabel } from '../helpers/partners';
import type { ShellStateModel } from './shell';
import type { SessionStateModel, ServerRefreshModel } from './session';
import type { NetworkStateModel } from './network';
import type { CaseStateModel, CaseFileModel } from './cases';
import type { BenefitsStateModel } from './benefits';
import type { DirectoryStateModel } from './directory';
import type { WorkspaceStateModel } from './workspace';
import type { TodayStateModel } from './today';
import type { MatchFormStateModel } from './match';
import type { RecordingsModel } from './recordings';
import type { SampleStateModel } from './samples';

// What comes in while the app is open (notification taps, shared text) and
// the lookups read for the directory and the match form: plan statuses,
// beds, credentials, placement requests. They sit together because their
// effects must keep the order they had in App.
export function useLiveData(
  shellState: ShellStateModel,
  sessionState: SessionStateModel,
  networkState: NetworkStateModel,
  caseState: CaseStateModel,
  benefitsState: BenefitsStateModel,
  directoryState: DirectoryStateModel,
  workspaceState: WorkspaceStateModel,
  todayState: TodayStateModel,
  matchFormState: MatchFormStateModel,
  recordings: RecordingsModel,
  sampleState: SampleStateModel,
  caseFile: CaseFileModel,
  serverRefresh: ServerRefreshModel,
) {
  const { tab, setTab, anySheetOpenRef, pendingNav, setPendingNav } = shellState;
  const { loaded, authResolved, session, passwordRecovery, workspaceEpoch, afterSheetCloses } = sessionState;
  const { partners, referrals, referralMatches, setSelectedPartner } = networkState;
  const { cases, pendingCaseMatchId, latestCasesRef } = caseState;
  const { vobsByCase, benefitsLoadedFor, planStatuses, directoryPlan, loadCaseBenefits, loadPlanStatuses } = benefitsState;
  const { orgProfileForm, partnerForm, search, directoryType } = directoryState;
  const { setShowWorkspace } = workspaceState;
  const {
    pendingNotificationPartnerId, setPendingNotificationPartnerId, setPartnerSnoozes, pendingNotificationCaseId, setPendingNotificationCaseId,
    pendingNotificationAtRef,
  } = todayState;
  const {
    selectedMatchId, matchType, matchInsurance, matchNetworkPreferences, matchState, matchBudget, matchTherapies, matchPopulation,
    matchLocationPreference, matchMustHave, bedFilterOn, bedFor, listingBeds, setListingBeds, credentialsNonce, setPlacementCompareId,
  } = matchFormState;
  const { showDayReview, setShowDayReview, setDayReviewRecorder, waitingRecorderRef } = recordings;
  const { sampleIdx, realPartners } = sampleState;
  const { openCaseById } = caseFile;
  const { refreshFromServer } = serverRefresh;
  const notificationTapRef = useRef<(...args: Parameters<Parameters<typeof subscribeToNotificationResponses>[0]>) => void>(() => undefined);
  notificationTapRef.current = (target, partnerId, caseId, placementRequestId) => {
    setPendingNav({ target, partnerId, caseId, placementRequestId, at: Date.now() });
    // A lead that arrived since the last refresh is not on this phone yet.
    if (target === 'case' && caseId && !latestCasesRef.current.some((item) => item.id === caseId)) {
      void refreshFromServer('pull').catch(() => undefined);
    }
  };
  useEffect(() => {
    if (!pendingNav) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let clearSince = 0;
    const check = () => {
      if (Date.now() - pendingNav.at > 10 * 60_000) {
        setPendingNav(null);
        return;
      }
      if (anySheetOpenRef.current || overlayOpen()) {
        clearSince = 0;
      } else if (!clearSince) {
        // The screen just cleared; let any closing sheet finish animating.
        clearSince = Date.now();
      } else if (Date.now() - clearSince >= SHEET_SWAP_MS) {
        const { target, partnerId, caseId, placementRequestId } = pendingNav;
        setPendingNav(null);
        if (target === 'placement') {
          // A program answered: its request's answers, read fresh on open.
          setTab('home');
          if (placementRequestId) openPlacementCompare(placementRequestId);
          return;
        }
        if (target === 'case') {
          setTab('home');
          if (caseId) {
            pendingNotificationAtRef.current = Date.now();
            setPendingNotificationCaseId(caseId);
            if (!latestCasesRef.current.some((item) => item.id === caseId)) void refreshFromServer('pull').catch(() => undefined);
          }
          return;
        }
        if (target === 'workspace') {
          setTab('home');
          setShowWorkspace(true);
          return;
        }
        if (target === 'day_review') {
          // The day review reminder: the review opens and reads the recorder with the most waiting.
          setTab('home');
          setDayReviewRecorder(waitingRecorderRef.current ?? 'fieldy');
          setShowDayReview(true);
          return;
        }
        setTab(target);
        if (partnerId) {
          pendingNotificationAtRef.current = Date.now();
          setPendingNotificationPartnerId(partnerId);
        }
        return;
      }
      timer = setTimeout(check, 300);
    };
    check();
    return () => { if (timer) clearTimeout(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingNav]);
  useEffect(() => {
    if (!session?.user?.id) return undefined;
    // Through a ref, so the handler always sees this render's state (the
    // subscription itself lives for the whole sign-in).
    return subscribeToNotificationResponses((target, partnerId, caseId, placementRequestId) => notificationTapRef.current(target, partnerId, caseId, placementRequestId));
  }, [session?.user?.id]);

  // Share to ReferralFit (docs/DAY_REVIEW.md): text or a link shared from
  // another app opens Review notes with it in the notes box, never sent to
  // the AI on its own. Kept here, in memory only, until the sheet takes it:
  // through sign-in (nobody signed in when it came: whoever signs in next),
  // the Face ID lock (the lock's cover hides the sheet until it opens), or an
  // open sheet (it waits until that one is closed, as a notification tap
  // does). A share that came for one account never opens in another. Two
  // shares before the first is taken wait in turn, each going into the box.
  const [pendingShares, setPendingShares] = useState<(SharedNote & { id: string; userId: string | null; key: string })[]>([]);
  const pendingShare = pendingShares[0] ?? null;
  const shareSignInAskedRef = useRef<string | null>(null);
  const shareAccountRef = useRef<{ resolved: boolean; userId: string | null }>({ resolved: false, userId: null });
  shareAccountRef.current = { resolved: authResolved, userId: session?.user?.id ?? null };
  const lastShareRef = useRef<{ key: string; at: number; paths?: string[] } | null>(null);
  // Copies left from a file reading the app never finished: cleared once, as the app starts.
  // So are shared files the share extension left in the app group.
  useEffect(() => {
    void sweepConversationCopies();
    const timer = setTimeout(() => { void sweepSharedCopies(); }, 2 * 60 * 1000);
    return () => clearTimeout(timer);
  }, []);
  const shareCountRef = useRef(0);
  const showDayReviewRef = useRef(false);
  showDayReviewRef.current = showDayReview;
  useIncomingShare((payload: SharedPayload) => {
    const key = shareKey(payload);
    const now = Date.now();
    // iOS can hand the same share over twice (as the app opens and as it comes to the front).
    const paths = (payload.files || []).map((file) => file?.path).filter((path): path is string => Boolean(path));
    if (lastShareRef.current && lastShareRef.current.key === key && now - lastShareRef.current.at < 60_000) {
      // The same share again: iOS's double delivery has the same copies, but
      // sharing the same file again on purpose makes new ones, never read: they go.
      const kept = lastShareRef.current.paths ?? [];
      paths.filter((path) => !kept.includes(path)).forEach((path) => { void discardSharedFile({ file: { uri: path, name: '', mimeType: null, size: null } }); });
      return;
    }
    lastShareRef.current = { key, at: now, paths };
    const account = shareAccountRef.current;
    void readSharedNote(payload).then((note) => {
      if (!note) {
        Alert.alert('Nothing to add', SHARE_UNREADABLE_MESSAGE);
        return;
      }
      countUse('share_received');
      shareCountRef.current += 1;
      const id = `share-${now}-${shareCountRef.current}`;
      const userId = account.resolved ? account.userId : null;
      setPendingShares((current) => [...current, { ...note, id, userId, key }]);
      if (account.resolved && account.userId && anySheetOpenRef.current && !showDayReviewRef.current) {
        Alert.alert('Shared to ReferralFit', 'It opens in Review notes when you close this screen.');
      }
    }).catch(() => Alert.alert('Nothing to add', SHARE_UNREADABLE_MESSAGE));
  });
  useEffect(() => {
    if (!pendingShare) return undefined;
    const userId = session?.user?.id ?? null;
    if (!authResolved || !loaded) return undefined;
    if (!userId) {
      // One that came for an account that has since signed out waits for it, without a word.
      if (!pendingShare.userId && shareSignInAskedRef.current !== pendingShare.id) {
        shareSignInAskedRef.current = pendingShare.id;
        Alert.alert('Sign in to review it', 'What you shared opens in Review notes once you sign in. It is kept only while ReferralFit stays open.');
      }
      return undefined;
    }
    if (pendingShare.userId && pendingShare.userId !== userId) {
      // Shared while another account was signed in here: never shown to this one (a shared file's copy goes).
      pendingShares.filter((share) => share.userId && share.userId !== userId).forEach((share) => { void discardSharedFile(share); });
      setPendingShares((current) => current.filter((share) => !share.userId || share.userId === userId));
      return undefined;
    }
    // The review sheet takes it itself (DayReviewSheet incomingShare).
    if (passwordRecovery || showDayReview) return undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let clearSince = 0;
    const check = () => {
      if (anySheetOpenRef.current || overlayOpen()) {
        clearSince = 0;
      } else if (!clearSince) {
        // The screen just cleared; let any closing sheet finish animating.
        clearSince = Date.now();
      } else if (Date.now() - clearSince >= SHEET_SWAP_MS) {
        setDayReviewRecorder(null);
        setShowDayReview(true);
        return;
      }
      timer = setTimeout(check, 300);
    };
    check();
    return () => { if (timer) clearTimeout(timer); };
  }, [pendingShare, session?.user?.id, authResolved, loaded, passwordRecovery, showDayReview]);

  useEffect(() => {
    if (!pendingNotificationCaseId) return;
    // A tap's case opens only onto a clear screen and within a minute; after
    // that the user has moved on and it would hijack whatever they opened.
    if (Date.now() - pendingNotificationAtRef.current > 60_000 || anySheetOpenRef.current) {
      setPendingNotificationCaseId(null);
      return;
    }
    if (!cases.some((item) => item.id === pendingNotificationCaseId)) return;
    openCaseById(pendingNotificationCaseId);
    setPendingNotificationCaseId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pendingNotificationCaseId, cases]);

  // The open profile follows the partner list: after a refresh it shows a
  // teammate's change, and Edit starts from it instead of writing the older
  // copy back over it.
  useEffect(() => {
    setSelectedPartner((current) => {
      if (!current) return current;
      const fresh = partners.find((item) => item.id === current.id);
      return fresh && fresh !== current ? fresh : current;
    });
  }, [partners]);

  useEffect(() => {
    if (!pendingNotificationPartnerId) return;
    if (Date.now() - pendingNotificationAtRef.current > 60_000 || anySheetOpenRef.current) {
      setPendingNotificationPartnerId(null);
      return;
    }
    const partner = partners.find((item) => item.id === pendingNotificationPartnerId);
    if (!partner) return;
    setSelectedPartner(partner);
    setPendingNotificationPartnerId(null);
  }, [pendingNotificationPartnerId, partners]);

  // Virtual cadence snoozes are namespaced by account. A global legacy snooze
  // blob is never imported because it has no trustworthy owner metadata.
  useEffect(() => {
    const userId = session?.user?.id;
    setPartnerSnoozes({});
    if (!userId) return undefined;
    let active = true;
    AsyncStorage.getItem(partnerSnoozeKey(userId))
      .then((raw) => {
        if (!active || !raw) return;
        const parsed = JSON.parse(raw) as Record<string, string>;
        setPartnerSnoozes(prunePartnerSnoozes(parsed, new Date()));
      })
      .catch((error) => {
        if (active) Alert.alert('Snoozes unavailable', `Saved snoozes could not be loaded: ${describeError(error)}`);
      });
    return () => { active = false; };
  }, [session?.user?.id]);

  // The referral ledger's totals, over the practice's own partners only: a
  // sample program's referrals are listed with their badge, never counted.
  const totals = useMemo(() => ({
    inbound: realPartners.reduce((sum, partner) => sum + partner.inbound, 0),
    outbound: realPartners.reduce((sum, partner) => sum + partner.outbound, 0),
    active: realPartners.filter((partner) => partner.inbound + partner.outbound > 0).length,
  }), [realPartners]);

  // Most recent referral date per partner, either direction, for the neutral
  // activity line on cards and profiles.
  const lastReferralByPartner = useMemo(() => {
    const latest: Record<string, string> = {};
    for (const referral of referrals) {
      if (!latest[referral.partnerId] || referral.date > latest[referral.partnerId]) latest[referral.partnerId] = referral.date;
    }
    return latest;
  }, [referrals]);

  // "Takes <plan>": partners_for_plan decides (the linked listing counts);
  // until it answers, the partner's own data stands in with the same rule.
  const directoryPlanStatuses = directoryPlan ? planStatuses[`${directoryPlan}|ANY`] : undefined;
  useEffect(() => {
    if (!directoryPlan || directoryPlanStatuses) return;
    void loadPlanStatuses(directoryPlan, 'ANY');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [directoryPlan, directoryPlanStatuses]);

  // Server answers by plan and state, then by partner: planStatusFor and the
  // Directory filter look a partner up instead of scanning the whole list for
  // every partner (millions of comparisons in a large network).
  const planStatusIndex = useMemo(() => {
    const index = new Map<string, Map<string, PartnerPlanStatus>>();
    for (const [key, list] of Object.entries(planStatuses)) index.set(key, new Map(list.map((item) => [item.partnerId, item])));
    return index;
  }, [planStatuses]);

  const directoryPartners = useMemo(() => {
    const needle = search.trim().toLowerCase();
    const fromServer = directoryPlan ? planStatusIndex.get(`${directoryPlan}|ANY`) : undefined;
    return partners
      .filter((partner) => directoryType === 'All' || typesForPartner(partner).includes(directoryType as Partner['type']))
      .filter((partner) => !needle || `${partner.name} ${partner.organization} ${partner.city} ${partner.state} ${partnerTypeLabel(partner)} ${partner.therapies.join(' ')}`.toLowerCase().includes(needle))
      .filter((partner) => !directoryPlan || (fromServer?.get(partner.id)?.networkStatus || planNetworkStatusForPartner(partner, directoryPlan)) === 'in_network')
      .sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)) || a.organization.localeCompare(b.organization));
  }, [partners, directoryType, search, directoryPlan, planStatusIndex]);

  // The match's own payment stays listed even when this state's list lacks
  // it (paymentOptionsForState), so the form never shows Cash pay for a
  // match that ranks by a carrier.
  const insuranceOptions = useMemo(() => paymentOptionsForState(matchState, matchInsurance), [matchState, matchInsurance]);

  const insuranceDropdownOptions = useMemo(() => {
    const stateName = stateOptions.find((state) => state.code === matchState)?.name;
    return insuranceOptions.map((provider) => {
      let detail: string | undefined;
      if (provider !== 'Cash pay' && matchState === 'ANY' && nationalInsuranceProviders.includes(provider)) {
        detail = 'Major national provider';
      } else if (provider !== 'Cash pay' && matchState !== 'ANY' && medicaidPlansByState[matchState]?.includes(provider)) {
        detail = `Medicaid program or plan in ${stateName}`;
      } else if (provider !== 'Cash pay' && matchState !== 'ANY' && regionalInsuranceByState[matchState]?.includes(provider)) {
        detail = `Regional commercial plan in ${stateName}`;
      } else if (provider !== 'Cash pay' && nationalInsuranceProviders.includes(provider)) {
        detail = 'Major national provider';
      } else if (provider !== 'Cash pay' && !insuranceProvidersForState(matchState).includes(provider)) {
        detail = 'This match\'s payment (not on this state\'s list)';
      }
      return { label: provider, value: provider, detail };
    });
  }, [insuranceOptions, matchState]);

  const partnerInsuranceOptions = useMemo(() => {
    const stateCode = partnerForm.state.trim().toUpperCase();
    const validState = stateOptions.some((state) => state.code === stateCode);
    const plansForState = insuranceProvidersForState(validState ? stateCode : 'ANY').filter((plan) => plan !== 'Cash pay');
    return Array.from(new Set([...plansForState, ...partnerForm.insurance.filter((plan) => plan !== 'Cash pay')]));
  }, [partnerForm.state, partnerForm.insurance]);

  const orgProfileInsuranceOptions = useMemo(() => {
    const stateCode = orgProfileForm.state.trim().toUpperCase();
    const validState = stateOptions.some((state) => state.code === stateCode);
    const plansForState = insuranceProvidersForState(validState ? stateCode : 'ANY').filter((plan) => plan !== 'Cash pay');
    return Array.from(new Set([...plansForState, ...orgProfileForm.insurance.filter((plan) => plan !== 'Cash pay')]));
  }, [orgProfileForm.state, orgProfileForm.insurance]);

  // The case behind the match profile on screen (a saved profile's case, or
  // the case "Find programs" started from). Its VOB answers label the
  // results; "Request VOB" lands there.
  const matchCaseId = useMemo(() => {
    const saved = selectedMatchId ? referralMatches.find((item) => item.id === selectedMatchId) : undefined;
    return (saved ? caseIdForMatch(saved, cases) : null) || pendingCaseMatchId || null;
  }, [selectedMatchId, referralMatches, pendingCaseMatchId, cases]);

  // Sample workspace: the match on the form is a sample one when it is a
  // saved sample match or it is for a sample case. rankPrograms reads this:
  // a real family is never shown a sample program, and a sample match sees
  // only sample programs (src/lib/matching.ts).
  const matchFormIsSample = Boolean(selectedMatchId && sampleIdx.matches.has(selectedMatchId.toLowerCase()))
    || Boolean(matchCaseId && sampleIdx.cases.has(matchCaseId.toLowerCase()));

  // The criteria as they stand in the form, in the shape the ranker reads. A
  // profile that is not saved yet ranks under a fixed draft id, so its tie
  // rotation is stable while the clinician edits. The client label is left
  // out (the ranker never reads it), so typing a label does not re-rank every
  // program on each keystroke; saving and the packet use matchClientLabel.
  const draftMatchProfile = useMemo((): ReferralMatch => ({
    id: selectedMatchId || 'draft',
    clientLabel: '',
    levelOfCare: matchType as ReferralMatch['levelOfCare'],
    state: matchState,
    insurance: matchInsurance,
    networkPreferences: matchNetworkPreferences,
    maxBudget: matchInsurance === 'Cash pay' ? parseWholeDollars(matchBudget) || undefined : undefined,
    therapies: matchTherapies,
    mustHaveTherapies: matchMustHave,
    population: matchPopulation,
    locationPreference: matchLocationPreference,
    status: 'Matching',
    createdAt: '',
    updatedAt: '',
    // Only a sample match carries the key, as on a saved match.
    ...(matchFormIsSample ? { isSample: true } : {}),
  }), [selectedMatchId, matchType, matchState, matchInsurance, matchNetworkPreferences, matchBudget, matchTherapies, matchMustHave, matchPopulation, matchLocationPreference, matchFormIsSample]);

  const matchCaseVobs = matchCaseId ? vobsByCase[matchCaseId] || [] : [];
  useEffect(() => {
    if (tab !== 'match' || !matchCaseId || benefitsLoadedFor[matchCaseId]) return;
    void loadCaseBenefits(matchCaseId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab, matchCaseId]);

  // Live bed counts for partners linked to a directory listing, read from
  // the listing itself (fetch_listing_beds). Refreshed when the set of linked
  // partners changes or the clinician turns the bed filter on. Offline, or on
  // a server without the migration, every count is simply unknown.
  const linkedListingIds = useMemo(
    () => Array.from(new Set(partners.map((partner) => partner.globalPartnerId).filter((id): id is string => Boolean(id)))).sort().join(','),
    [partners],
  );
  useEffect(() => {
    if (!session?.user?.id || !linkedListingIds) { setListingBeds({}); return undefined; }
    let active = true;
    fetchListingBeds(linkedListingIds.split(','))
      .then((next) => { if (active) setListingBeds(Object.fromEntries(next)); })
      .catch(() => { /* unknown counts never hide a program */ });
    return () => { active = false; };
  }, [session?.user?.id, linkedListingIds, bedFilterOn]);

  const bedOptions = useMemo((): BedOptions => ({ bedFor: bedFilterOn ? bedFor : null, beds: listingBeds }), [bedFilterOn, bedFor, listingBeds]);

  // Program Integrity Watch (src/lib/integrity.ts): each partner's
  // credentials, its directory listing's plus the practice's own checks.
  // DISPLAY ONLY: rankPrograms below never reads them. Online only; on a
  // server without 20261104130000 the index is 'unavailable' and every
  // credential chip, card and prompt stays hidden.
  // Scoped to the account AND the workspace (workspaceEpoch): after a move to
  // another workspace the last one's credentials never show, even when the
  // first read for the new one fails. The same holds for the two hooks below.
  const credentialIndex = useCredentialIndex(session?.user?.id, linkedListingIds, credentialsNonce, workspaceEpoch);
  // Placement Request (src/lib/placement-requests.ts): this practice's
  // requests and the programs' answers, read again on every full refresh.
  // DISPLAY ONLY: rankPrograms below never reads them and nothing writes
  // back to matching. Online only; on a server without 20261104140000 the
  // state is 'unavailable' and every placement button, card and screen hides.
  const placement = usePlacementRequests(session?.user?.id, credentialsNonce, workspaceEpoch);

  // From Today or a saved match card (nothing else is up then), or after
  // another sheet has finished closing.
  function openPlacementCompare(requestId: string) {
    const view = placement.state.requests.find((item) => item.request.id === requestId);
    const match = view?.request.matchProfileId ? referralMatches.find((item) => item.id === view.request.matchProfileId) : undefined;
    // The family-cost estimate beside each answer needs the case's benefits.
    if (match?.caseId && !benefitsLoadedFor[match.caseId]) void loadCaseBenefits(match.caseId);
    if (anySheetOpenRef.current || overlayOpen()) {
      afterSheetCloses(() => setPlacementCompareId(requestId));
      return;
    }
    setPlacementCompareId(requestId);
  }

  return {
    pendingShares, setPendingShares, pendingShare, lastShareRef, totals, lastReferralByPartner, directoryPlanStatuses, planStatusIndex,
    directoryPartners, insuranceDropdownOptions, partnerInsuranceOptions, orgProfileInsuranceOptions, draftMatchProfile, matchFormIsSample, matchCaseId,
    matchCaseVobs,
    bedOptions, credentialIndex, placement, openPlacementCompare,
  };
}

export type LiveDataModel = ReturnType<typeof useLiveData>;
