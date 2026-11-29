// Privacy-safe usage counts, as the app calls them (docs/USAGE_COUNTS.md):
//
//   countUse('lead_created');
//
// A count is a feature key from src/lib/usage-features.ts and a number, kept
// per practice per day on the server (public.count_use, migration
// 20261128120000) where only ReferralFit staff can read it. Never a name, an
// id of a case, client, partner or program, or anything a person typed: this
// file has no way to send one.
//
// countUse never throws, never waits and never shows anything. Counts are
// batched in memory, written to this device per account (one small
// AsyncStorage key, localStorage in a browser), and sent at most every 30
// seconds, when the app goes to the background, and before sign-out. When
// the server has no count_use yet, or nobody is signed in, they are dropped.
// The rules, and their tests, are in src/lib/usage-core.ts.
//
// Wiring (docs/USAGE_COUNTS.md, "Wiring"):
//   * setUsageAccount(userId) wherever the signed-in account becomes known
//     or changes (null when signed out). Nothing is counted before it.
//   * await flushUsage(3000) just before signing out.
//   * countUse('<key>') in each feature's handler.

import AsyncStorage from '@react-native-async-storage/async-storage';
import { AppState } from 'react-native';

import { currentAuthSessionIdentity } from './auth-session';
import { supabase } from './supabase';
import { createUsageCounter, type UsageCounts } from './usage-core';
import type { UsageFeature } from './usage-features';

export type { UsageFeature } from './usage-features';

const counter = createUsageCounter({
  now: () => Date.now(),
  storage: AsyncStorage,
  // The account whose session this device can use for a server call now.
  // With no connection (an expired login that cannot be refreshed) nobody
  // is: the counts wait, and no request is left hanging (auth-session.ts
  // waits a few seconds at most and remembers the device is offline).
  signedInUserId: async () => {
    const identity = await currentAuthSessionIdentity({ allowOffline: true });
    return identity && !identity.offline ? identity.userId : null;
  },
  send: async (userId, counts) => {
    const { error } = await supabase.rpc('count_use', { p_user: userId, p_counts: counts });
    return error ? { code: error.code, message: error.message } : null;
  },
  setTimer: (fn, ms) => setTimeout(fn, ms),
  clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
});

let listening = false;

// Back in front: a new day's open is counted. To the background: what is
// waiting is written to the device and sent.
function listen(): void {
  if (listening) return;
  listening = true;
  try {
    AppState.addEventListener('change', (state) => {
      if (state === 'active') counter.noteAppOpened();
      else if (state === 'background') void counter.toBackground().catch(() => undefined);
    });
  } catch {
    // No app-state events here: counts still go out on the timer.
  }
}

/**
 * The account signed in on this device (null when nobody is). Call it where
 * the app learns its account and whenever that changes. Counts made while
 * nobody is signed in are dropped; an account's unsent counts wait on the
 * device under its own key and are only ever sent while it is signed in.
 * Also counts app_opened, once per device per day.
 */
export function setUsageAccount(userId: string | null | undefined): void {
  listen();
  counter.setAccount(userId);
}

/** Count one use of a feature (or n). Never throws, never waits. */
export function countUse(feature: UsageFeature, n = 1): void {
  counter.countUse(feature, n);
}

/**
 * Send what is waiting now. Resolves when it is sent, could not be, or after
 * timeoutMs, whichever comes first; never rejects. Before sign-out:
 * `await flushUsage(3000)`.
 */
export function flushUsage(timeoutMs = 0): Promise<void> {
  const sent = counter.flush().catch(() => undefined);
  if (!(timeoutMs > 0)) return sent;
  return new Promise<void>((resolve) => {
    const timer = setTimeout(resolve, timeoutMs);
    void sent.then(() => {
      clearTimeout(timer);
      resolve();
    });
  });
}

/** What is waiting to be sent for the signed-in account (for a debug screen or a test). */
export function pendingUsage(): UsageCounts {
  return counter.pending();
}
