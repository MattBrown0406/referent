import { useShellState } from './model/shell';
import { useSessionState, useSnapshotSync, useAuthSession, useServerRefresh } from './model/session';
import { useNetworkState } from './model/network';
import { useCaseState, useCaseFile, useCaseEdits, useCaseTimeline } from './model/cases';
import { useBenefitsState, useBenefitActions } from './model/benefits';
import { usePacketState, usePacketActions } from './model/packets';
import { useReferralState, useOutcomeActions, useReferralActions } from './model/referrals';
import { useDirectoryState, usePartnerActions } from './model/directory';
import { useWorkspaceState, useWorkspaceActions } from './model/workspace';
import { useTodayState, useTodayData, useTodayActions } from './model/today';
import { useLeadState, useLeadActions } from './model/leads';
import { useMatchFormState, useMatchActions } from './model/match';
import { useRecordings } from './model/recordings';
import { useLiveData } from './model/live';
import { useLookups } from './model/lookups';
import { useOutreachActions } from './model/outreach';
import { useSampleState, useSampleActions } from './model/samples';

// Everything the screens share: the app's state, what is worked out from it,
// and every action. App.tsx calls this once; each screen and sheet under
// src/app/ takes the result as `app`.
//
// The pieces live in src/app/model/, one file per area. They are called here
// in a fixed order: first the hooks that hold state, then the ones that act
// on it, in the order the code had when it was one component, so every
// effect still runs in the same order as before. A hook takes the earlier
// hooks' results it needs as arguments.
export function useAppModel() {
  const shellState = useShellState();
  const sessionState = useSessionState(shellState);
  const networkState = useNetworkState();
  const caseState = useCaseState(networkState);
  const benefitsState = useBenefitsState(sessionState);
  const packetState = usePacketState();
  const referralState = useReferralState();
  const directoryState = useDirectoryState();
  const workspaceState = useWorkspaceState();
  const todayState = useTodayState();
  const leadState = useLeadState(sessionState);
  const matchFormState = useMatchFormState();
  const recordings = useRecordings(sessionState);
  // Which rows are sample ones (a memo over the lists; no state of its own).
  const sampleState = useSampleState(networkState, caseState);

  const snapshotSync = useSnapshotSync(
    shellState, sessionState, networkState, caseState, benefitsState, packetState, referralState, directoryState, workspaceState, todayState,
    leadState, matchFormState, recordings,
  );
  const caseFile = useCaseFile(sessionState, networkState, caseState, benefitsState, todayState, matchFormState, snapshotSync);
  useAuthSession(sessionState, networkState, caseState, workspaceState, leadState, matchFormState, recordings, snapshotSync);
  const serverRefresh = useServerRefresh(sessionState, caseState, benefitsState, workspaceState, leadState, matchFormState, snapshotSync);
  const liveData = useLiveData(
    shellState, sessionState, networkState, caseState, benefitsState, directoryState, workspaceState, todayState, matchFormState, recordings,
    sampleState, caseFile, serverRefresh,
  );
  const lookups = useLookups(shellState, sessionState, networkState, caseState, referralState, todayState, matchFormState, liveData);
  const matchActions = useMatchActions(
    shellState, sessionState, networkState, caseState, benefitsState, packetState, referralState, matchFormState, sampleState, snapshotSync,
    caseFile, lookups,
  );
  const packetActions = usePacketActions(
    shellState, sessionState, networkState, caseState, benefitsState, packetState, matchFormState, sampleState, snapshotSync, caseFile, lookups,
    matchActions,
  );
  const benefitActions = useBenefitActions(
    sessionState, networkState, caseState, benefitsState, matchFormState, sampleState, snapshotSync, caseFile, liveData,
  );
  const caseEdits = useCaseEdits(
    shellState, sessionState, networkState, caseState, packetState, referralState, directoryState, workspaceState, todayState, leadState,
    matchFormState, recordings, snapshotSync, caseFile, serverRefresh,
  );
  const outreachActions = useOutreachActions(sessionState, networkState, caseState, snapshotSync, caseFile);
  const caseTimeline = useCaseTimeline(sessionState, caseState, sampleState, caseFile, caseEdits);
  const todayData = useTodayData(sessionState, networkState, caseState, todayState, leadState, snapshotSync, caseFile, serverRefresh, lookups);
  const leadActions = useLeadActions(sessionState, networkState, caseState, leadState, snapshotSync, caseFile, serverRefresh);
  const todayActions = useTodayActions(
    sessionState, networkState, caseState, referralState, todayState, snapshotSync, caseFile, caseEdits, todayData,
  );
  const outcomeActions = useOutcomeActions(sessionState, networkState, caseState, referralState, snapshotSync, caseFile, serverRefresh, todayActions);
  const partnerActions = usePartnerActions(
    sessionState, networkState, caseState, directoryState, workspaceState, sampleState, snapshotSync, packetActions, outreachActions,
  );
  const referralActions = useReferralActions(
    shellState, sessionState, networkState, caseState, packetState, referralState, matchFormState, sampleState, snapshotSync, caseFile,
    matchActions, packetActions,
  );
  const workspaceActions = useWorkspaceActions(sessionState, snapshotSync);
  const sampleActions = useSampleActions(
    shellState, sessionState, networkState, caseState, matchFormState, sampleState, snapshotSync, caseFile, serverRefresh,
  );

  return {
    ...shellState,
    ...sessionState,
    ...networkState,
    ...caseState,
    ...benefitsState,
    ...packetState,
    ...referralState,
    ...directoryState,
    ...workspaceState,
    ...todayState,
    ...leadState,
    ...matchFormState,
    ...recordings,
    ...sampleState,
    ...snapshotSync,
    ...caseFile,
    ...serverRefresh,
    ...liveData,
    ...lookups,
    ...matchActions,
    ...packetActions,
    ...benefitActions,
    ...caseEdits,
    ...outreachActions,
    ...caseTimeline,
    ...todayData,
    ...leadActions,
    ...todayActions,
    ...outcomeActions,
    ...partnerActions,
    ...referralActions,
    ...workspaceActions,
    ...sampleActions,
  };
}

export type AppModel = ReturnType<typeof useAppModel>;
