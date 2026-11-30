import { useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import { supabase } from '../../lib/supabase';
import { forceLocalSignOut, isAuthNetworkError } from '../../lib/auth-session';
import { describeError } from '../../lib/errors';
import { removeBrowserRecorderSignIns } from '../../lib/fieldy-api';
import { removeBrowserAnthropicKeys } from '../../lib/outreach-api';
import { unregisterThisDevice } from '../../lib/push';
import { flushUsage } from '../../lib/usage';
import { type BusinessData } from '../../lib/business';
import { IS_WEB } from '../../lib/web-layout';
import {
  flushWriteQueue,
  wipeAccountDataWithoutSession,
  discardAllRejectedWrites,
  discardRejectedWrite,
  discardWaitingWrite,
  isOfflineSession,
  listRejectedWrites,
  listWaitingWrites,
  retryRejectedWrite,
  type RejectedWrite,
  isNetworkError,
  refreshSnapshot,
} from '../../lib/store';
import { cancelReferralFitNotifications } from '../../lib/notifications';
import type { Tab } from '../types';
import { type IconName } from '../theme';
import type { SessionStateModel, SnapshotSyncModel } from './session';

// The workspace screen and the business dashboard.
export function useWorkspaceState() {
  const [showBusinessDashboard, setShowBusinessDashboard] = useState(false);
  const [showWorkspace, setShowWorkspace] = useState(false);
  const workspaceVisitRef = useRef(0);
  useEffect(() => {
    workspaceVisitRef.current += 1;
  }, [showWorkspace]);
  const [businessData, setBusinessData] = useState<BusinessData>({ stages: [], integrations: [] });
  const [businessLoading, setBusinessLoading] = useState(false);
  const [businessError, setBusinessError] = useState('');
  const businessLoadGenerationRef = useRef(0);

  return {
    showBusinessDashboard, setShowBusinessDashboard, showWorkspace, setShowWorkspace, workspaceVisitRef, businessData, setBusinessData,
    businessLoading, setBusinessLoading, businessError, setBusinessError, businessLoadGenerationRef,
  };
}

export type WorkspaceStateModel = ReturnType<typeof useWorkspaceState>;

// Signing out, changes the server refused, and the tab list.
export function useWorkspaceActions(sessionState: SessionStateModel, snapshotSync: SnapshotSyncModel) {
  const {
    setSession, queuedWrites, rejectedWrites, setRejectedWrites, setRejectedList, rejectedBusy, setRejectedBusy, mutationActiveRef, activeUserIdRef,
    localChangeSerialRef,
  } = sessionState;
  const { applySnapshot, resetAccountState } = snapshotSync;
  function confirmSignOut() {
    // A browser may be shared, so signing out of the web app leaves none of
    // the practice's data in it; the phone keeps its offline copy.
    const unsaved = queuedWrites + rejectedWrites;
    const message = IS_WEB
      ? `This removes your practice’s data from this browser. Everything saved stays in your workspace.${unsaved ? ` ${unsaved} ${unsaved === 1 ? 'change has' : 'changes have'} not reached your workspace yet and will be lost if they cannot be saved now.` : ''}`
      : 'Offline data remains in this account’s isolated on-device cache.';
    Alert.alert('Sign out?', message, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign out', style: 'destructive', onPress: async () => {
        try {
          // Usage counts go while the session is still good (three seconds
          // at most, never throws). What is not sent waits on the device.
          await flushUsage(3000);
          const userId = activeUserIdRef.current;
          // Best effort: no signal must never trap someone signed in.
          await unregisterThisDevice(userId || undefined).catch(() => undefined);
          await cancelReferralFitNotifications().catch(() => undefined);
          if (IS_WEB && userId) {
            // Save what can still be saved, then remove the cache, the
            // queue and every saved case copy (store.ts). Needs no session,
            // so it works when the session has already gone too.
            await flushWriteQueue(userId).catch(() => undefined);
            await wipeAccountDataWithoutSession();
            removeBrowserAnthropicKeys();
            removeBrowserRecorderSignIns();
          }
          // Offline, supabase-js cannot sign out (it tries to refresh first and
          // gives up after ~25 s without clearing anything): clear it here.
          // Only this device or browser: signing out of the web app on a
          // shared computer never signs the phone out (nor the reverse).
          if (await isOfflineSession(activeUserIdRef.current).catch(() => false)) {
            await forceLocalSignOut();
          } else {
            const { error } = await supabase.auth.signOut({ scope: 'local' });
            if (error) {
              if (isAuthNetworkError(error) || isNetworkError(error)) await forceLocalSignOut();
              else throw error;
            }
          }
          setSession(null);
          resetAccountState();
        } catch (error) {
          Alert.alert('Could not sign out', describeError(error));
        }
      } },
    ]);
  }

  async function openRejectedWrites() {
    const userId = activeUserIdRef.current;
    if (!userId) return;
    try {
      const [rejected, waiting] = await Promise.all([listRejectedWrites(userId), listWaitingWrites(userId)]);
      if (activeUserIdRef.current === userId) setRejectedList([...rejected, ...waiting]);
    } catch (error) {
      Alert.alert('Could not open the list', describeError(error));
    }
  }

  // Retry or discard one set-aside change (or discard all), then re-read the
  // workspace so the screen matches the server.
  async function resolveRejectedWrite(action: 'retry' | 'discard' | 'discard_all', item?: RejectedWrite) {
    const userId = activeUserIdRef.current;
    if (!userId || rejectedBusy) return;
    setRejectedBusy(true);
    try {
      if (action === 'retry' && item && item.status === 'rejected') await retryRejectedWrite(userId, item.id);
      else if (action === 'discard' && item) {
        if (item.status === 'waiting') await discardWaitingWrite(userId, item.id);
        else await discardRejectedWrite(userId, item.id);
      } else if (action === 'discard_all') {
        await discardAllRejectedWrites(userId);
        for (const waiting of await listWaitingWrites(userId)) await discardWaitingWrite(userId, waiting.id);
      }
    } catch (error) {
      if (activeUserIdRef.current === userId) Alert.alert(action === 'retry' ? 'Still not saved' : 'Could not discard', describeError(error));
    }
    try {
      const serialBeforeRead = localChangeSerialRef.current;
      const snapshot = await refreshSnapshot(userId);
      // Never paint a read over a change saved while it was in flight.
      if (snapshot && activeUserIdRef.current === userId && localChangeSerialRef.current === serialBeforeRead && !mutationActiveRef.current) applySnapshot(snapshot, false);
    } catch {
      // The next refresh catches up.
    }
    if (activeUserIdRef.current === userId) {
      const [rejected, waiting] = await Promise.all([listRejectedWrites(userId).catch(() => []), listWaitingWrites(userId).catch(() => [])]);
      const list = [...rejected, ...waiting];
      setRejectedWrites(list.length);
      // Only refresh the sheet if it is still open; never reopen it.
      setRejectedList((current) => (current && list.length ? list : null));
    }
    setRejectedBusy(false);
  }

  // The tabs: Home, Cases, Directory, Referrals. Match is not one of them; it
  // opens from a case file or from Quick match on Home (src/lib/case-hub.ts).
  const NAV_ITEMS: { key: Tab; label: string; icon: IconName; activeIcon: IconName }[] = [
    { key: 'home', label: 'Home', icon: 'home-outline', activeIcon: 'home' },
    { key: 'cases', label: 'Cases', icon: 'folder-outline', activeIcon: 'folder' },
    { key: 'directory', label: 'Directory', icon: 'people-outline', activeIcon: 'people' },
    { key: 'referrals', label: 'Referrals', icon: 'swap-horizontal-outline', activeIcon: 'swap-horizontal' },
  ];

  return {
    confirmSignOut, openRejectedWrites, resolveRejectedWrite, NAV_ITEMS,
  };
}

export type WorkspaceActionsModel = ReturnType<typeof useWorkspaceActions>;
