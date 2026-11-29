// Privacy-safe usage counts: the rules (docs/USAGE_COUNTS.md). What is kept
// on the device, when it is sent, and what happens when it cannot be. No
// React, AsyncStorage or Supabase here: src/lib/usage.ts supplies them, and
// scripts/usage-test.mjs runs this file in plain node with stand-ins.
//
// A count is a feature key from src/lib/usage-features.ts and a number.
// Nothing else is kept or sent: no name, no id of a case, client, partner or
// program, no text a person typed.
//
// The promises this file makes:
//   * countUse() never throws, never waits, and does no I/O in the caller's
//     turn.
//   * Counts are sent at most every FLUSH_INTERVAL_MS, when the app goes to
//     the background, and before sign-out.
//   * Unsent counts are kept per account on the device (one small key each,
//     at most MAX_UNSENT_PER_FEATURE per feature) and sent later.
//   * One account's counts are never sent under another: a send goes only
//     while that account is the one signed in, and names it, so the server
//     refuses it if the sign-in changed on the way.
//   * A server without the function (before the migration is applied) gets
//     nothing kept for it: counts are dropped, and the app asks again after
//     MISSING_RECHECK_MS.
//   * A batch is sent at most once: it leaves the device's copy before the
//     request goes, and comes back only when the request is known to have
//     failed. An app closed mid-send loses that batch rather than sending
//     it twice.

import { isUsageFeature, type UsageFeature } from './usage-features';

export const USAGE_KEY_PREFIX = 'referralfit-usage-v1:';
/** Counts go out at most this often while the app is open. */
export const FLUSH_INTERVAL_MS = 30_000;
/** The most kept unsent per feature (the server takes at most this many per call). */
export const MAX_UNSENT_PER_FEATURE = 500;
/** After the server says it has no count_use yet: nothing kept or sent for this long. */
export const MISSING_RECHECK_MS = 10 * 60_000;
/** After the server refuses a send (not the network): none sent for this long. */
export const REFUSED_WAIT_MS = 10 * 60_000;
/** A change is written to the device this long after it is made (sooner on the way to the background). */
export const PERSIST_DELAY_MS = 2_000;

export function usageKey(userId: string): string {
  return `${USAGE_KEY_PREFIX}${userId.toLowerCase()}`;
}

export type UsageCounts = Partial<Record<UsageFeature, number>>;

/** What one account has waiting on this device. */
export type StoredUsage = {
  counts: UsageCounts;
  /** The UTC day ("2026-11-28") app_opened was last counted for on this device. */
  openedDay: string;
};

type StoredEnvelope = { version: 1; userId: string; counts: UsageCounts; openedDay: string };

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

/** The server's day for a moment: its date in UTC. */
export function utcDay(nowMs: number): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function whole(value: unknown): number {
  return typeof value === 'number' && Number.isFinite(value) ? Math.floor(value) : 0;
}

/** Only listed keys with a whole number from 1 to the cap. Anything else is left out. */
export function cleanCounts(raw: unknown): UsageCounts {
  const out: UsageCounts = {};
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out;
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!isUsageFeature(key)) continue;
    const n = Math.min(whole(value), MAX_UNSENT_PER_FEATURE);
    if (n >= 1) out[key] = n;
  }
  return out;
}

/** Two sets of counts added together, each feature capped. */
export function addCounts(a: UsageCounts, b: UsageCounts): UsageCounts {
  const out: UsageCounts = { ...a };
  for (const key of Object.keys(b) as UsageFeature[]) {
    out[key] = Math.min((out[key] ?? 0) + (b[key] ?? 0), MAX_UNSENT_PER_FEATURE);
  }
  return out;
}

export function hasCounts(counts: UsageCounts): boolean {
  return Object.keys(counts).length > 0;
}

/** What was stored for `userId`, made safe. A copy kept for another account, or unreadable, reads as nothing. */
export function parseStoredUsage(raw: string | null, userId: string): StoredUsage {
  const empty: StoredUsage = { counts: {}, openedDay: '' };
  if (!raw) return empty;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return empty;
  }
  if (!parsed || typeof parsed !== 'object') return empty;
  const envelope = parsed as Partial<StoredEnvelope>;
  if (envelope.version !== 1 || typeof envelope.userId !== 'string' || envelope.userId.toLowerCase() !== userId.toLowerCase()) return empty;
  return {
    counts: cleanCounts(envelope.counts),
    openedDay: typeof envelope.openedDay === 'string' && DAY_RE.test(envelope.openedDay) ? envelope.openedDay : '',
  };
}

export function serializeStoredUsage(userId: string, usage: StoredUsage): string {
  const envelope: StoredEnvelope = { version: 1, userId: userId.toLowerCase(), counts: cleanCounts(usage.counts), openedDay: usage.openedDay };
  return JSON.stringify(envelope);
}

/** The server has no count_use yet (PostgREST: not in the schema cache; Postgres: undefined function). */
export function isMissingCountUse(error: { code?: unknown } | null | undefined): boolean {
  const code = error?.code;
  return code === 'PGRST202' || code === '42883';
}

/** The server answered with an error of its own (a Postgres or PostgREST code), not the network. */
export function isServerRefusal(error: { code?: unknown } | null | undefined): boolean {
  const code = typeof error?.code === 'string' ? error.code.trim().toUpperCase() : '';
  return (/^[0-9A-Z]{5}$/.test(code) || /^PGRST\d{3}$/.test(code)) && !isMissingCountUse({ code });
}

export type UsageSendError = { code?: unknown; message?: unknown };

export type UsageDeps = {
  now: () => number;
  storage: {
    getItem: (key: string) => Promise<string | null>;
    setItem: (key: string, value: string) => Promise<void>;
    removeItem: (key: string) => Promise<void>;
  };
  /** The id of the account signed in on this device right now, or null. */
  signedInUserId: () => Promise<string | null>;
  /** Sends one account's counts. Resolves to null when the server took them, else to the error. */
  send: (userId: string, counts: Record<string, number>) => Promise<UsageSendError | null>;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
};

type Bucket = {
  userId: string;
  counts: UsageCounts;
  openedDay: string;
  /** Resolves once what was stored for this account has been read and joined in. */
  ready: Promise<void>;
  /** Storage writes for this account, one after another. */
  io: Promise<void>;
  persistTimer: unknown;
  /** No send for this account before this time (after one failed or was refused). */
  notBefore: number;
};

export type UsageCounter = {
  setAccount: (userId: string | null | undefined) => void;
  countUse: (feature: UsageFeature, n?: number) => void;
  noteAppOpened: () => void;
  flush: () => Promise<void>;
  toBackground: () => Promise<void>;
  /** For tests and the debug screen: what is waiting for the active account. */
  pending: () => UsageCounts;
  /** Resolves when nothing is being read, written or sent. */
  idle: () => Promise<void>;
};

export function createUsageCounter(deps: UsageDeps): UsageCounter {
  const buckets = new Map<string, Bucket>();
  let active: string | null = null;
  let missingSince = 0;
  let flushTimer: unknown = null;
  let flushing: Promise<void> | null = null;

  const quiet = <T>(work: () => Promise<T>, otherwise: T): Promise<T> => {
    try {
      return work().catch(() => otherwise);
    } catch {
      return Promise.resolve(otherwise);
    }
  };

  function knownMissing(): boolean {
    return missingSince > 0 && deps.now() - missingSince < MISSING_RECHECK_MS;
  }

  function bucketFor(userId: string): Bucket {
    const existing = buckets.get(userId);
    if (existing) return existing;
    const bucket: Bucket = { userId, counts: {}, openedDay: '', ready: Promise.resolve(), io: Promise.resolve(), persistTimer: null, notBefore: 0 };
    // What a previous run left unsent joins what this run has counted so far.
    bucket.ready = quiet(() => deps.storage.getItem(usageKey(userId)), null).then((raw) => {
      const stored = parseStoredUsage(raw, userId);
      bucket.counts = knownMissing() ? {} : addCounts(stored.counts, bucket.counts);
      if (stored.openedDay > bucket.openedDay) bucket.openedDay = stored.openedDay;
    });
    buckets.set(userId, bucket);
    return bucket;
  }

  function persist(bucket: Bucket): Promise<void> {
    if (bucket.persistTimer !== null) {
      deps.clearTimer(bucket.persistTimer);
      bucket.persistTimer = null;
    }
    bucket.io = bucket.io.then(() => bucket.ready).then(() => quiet(async () => {
      if (!hasCounts(bucket.counts) && !bucket.openedDay) await deps.storage.removeItem(usageKey(bucket.userId));
      else await deps.storage.setItem(usageKey(bucket.userId), serializeStoredUsage(bucket.userId, bucket));
    }, undefined));
    return bucket.io;
  }

  function persistSoon(bucket: Bucket): void {
    if (bucket.persistTimer !== null) return;
    bucket.persistTimer = deps.setTimer(() => {
      bucket.persistTimer = null;
      void persist(bucket);
    }, PERSIST_DELAY_MS);
  }

  function scheduleFlush(delayMs = FLUSH_INTERVAL_MS): void {
    if (flushTimer !== null) return;
    flushTimer = deps.setTimer(() => {
      flushTimer = null;
      void flush();
    }, Math.max(delayMs, 0));
  }

  function add(bucket: Bucket, feature: UsageFeature, n: number): void {
    bucket.counts = addCounts(bucket.counts, { [feature]: n });
    persistSoon(bucket);
    scheduleFlush(Math.max(FLUSH_INTERVAL_MS, bucket.notBefore - deps.now()));
  }

  function countUse(feature: UsageFeature, n = 1): void {
    try {
      if (!active || !isUsageFeature(feature) || knownMissing()) return;
      const amount = Math.min(whole(n), MAX_UNSENT_PER_FEATURE);
      if (amount < 1) return;
      add(bucketFor(active), feature, amount);
    } catch {
      // A count is never worth an error in the app.
    }
  }

  // Once per device per day (UTC, the server's day) for the account signed in.
  function noteAppOpened(): void {
    try {
      const userId = active;
      if (!userId) return;
      const bucket = bucketFor(userId);
      void bucket.ready.then(() => {
        const today = utcDay(deps.now());
        if (active !== userId || bucket.openedDay >= today || knownMissing()) return;
        bucket.openedDay = today;
        add(bucket, 'app_opened', 1);
      }).catch(() => undefined);
    } catch {
      // As countUse.
    }
  }

  function setAccount(userId: string | null | undefined): void {
    try {
      const next = typeof userId === 'string' && userId.trim() ? userId.trim().toLowerCase() : null;
      if (next === active) return;
      const previous = active ? buckets.get(active) : undefined;
      active = next;
      // What the account before had waiting stays on the device, under its own key.
      if (previous) void persist(previous);
      if (next) {
        bucketFor(next);
        noteAppOpened();
      }
    } catch {
      // As countUse.
    }
  }

  async function sendBucket(bucket: Bucket): Promise<void> {
    await bucket.ready;
    if (!hasCounts(bucket.counts)) return;
    if (knownMissing()) {
      bucket.counts = {};
      await persist(bucket);
      return;
    }
    if (deps.now() < bucket.notBefore) return;
    // Only for the account signed in on this device now.
    const signedIn = await quiet(deps.signedInUserId, null);
    if (!signedIn || signedIn.toLowerCase() !== bucket.userId) return;
    const batch = bucket.counts;
    // Off the device's copy before the request goes: sent at most once.
    bucket.counts = {};
    await persist(bucket);
    const error = await quiet<UsageSendError | null>(() => deps.send(bucket.userId, batch as Record<string, number>), { message: 'failed' });
    if (!error) {
      missingSince = 0;
      bucket.notBefore = 0;
      return;
    }
    if (isMissingCountUse(error)) {
      // No function on the server yet: nothing is kept for it (and today's
      // open is counted again once the function is there).
      missingSince = deps.now();
      bucket.counts = {};
      bucket.openedDay = '';
      await persist(bucket);
      return;
    }
    // Not taken: back with whatever was counted meanwhile, to go later.
    bucket.counts = addCounts(batch, bucket.counts);
    bucket.notBefore = deps.now() + (isServerRefusal(error) ? REFUSED_WAIT_MS : FLUSH_INTERVAL_MS);
    await persist(bucket);
  }

  function flush(): Promise<void> {
    if (flushing) return flushing;
    const userId = active;
    if (!userId) return Promise.resolve();
    if (flushTimer !== null) {
      deps.clearTimer(flushTimer);
      flushTimer = null;
    }
    const bucket = bucketFor(userId);
    flushing = quiet(() => sendBucket(bucket), undefined).then(() => {
      flushing = null;
      // Still something to send (it failed, or more was counted meanwhile): try again later.
      if (active === userId && hasCounts(bucket.counts) && !knownMissing()) {
        scheduleFlush(Math.max(FLUSH_INTERVAL_MS, bucket.notBefore - deps.now()));
      }
    });
    return flushing;
  }

  // On the way to the background: written to the device first (the app may
  // not be given time to finish a request), then sent.
  async function toBackground(): Promise<void> {
    const userId = active;
    if (!userId) return;
    const bucket = buckets.get(userId);
    if (bucket) await persist(bucket);
    await flush();
  }

  function pending(): UsageCounts {
    const bucket = active ? buckets.get(active) : undefined;
    return bucket ? { ...bucket.counts } : {};
  }

  async function idle(): Promise<void> {
    for (let round = 0; round < 5; round += 1) {
      if (flushing) await flushing;
      for (const bucket of [...buckets.values()]) {
        await bucket.ready;
        await bucket.io;
      }
    }
  }

  return { setAccount, countUse, noteAppOpened, flush, toBackground, pending, idle };
}
