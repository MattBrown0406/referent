import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { countNewRecordings, recordersHere, RECORDERS, type RecorderId } from '../../lib/fieldy-api';
import { aiKeysSupported, getAnthropicKey, onAnthropicKeyChange } from '../../lib/outreach-api';
import { setDayReviewWaiting } from '../../lib/notifications';
import type { SessionStateModel } from './session';

// Recorders (Fieldy, Plaud): how many new recordings wait for the day
// review.
export function useRecordings(sessionState: SessionStateModel) {
  const { activeUserId, activeUserIdRef } = sessionState;
  // Day review: notes from the day (a recorder's summary, call notes) read by
  // AI on the user's own key, approved row by row (docs/DAY_REVIEW.md).
  const [showDayReview, setShowDayReview] = useState(false);
  // Recorders connected (Fieldy, Plaud): new recordings waiting (counted,
  // never reviewed until the user opens them), and which one the review
  // opened to read.
  const [recordingsWaiting, setRecordingsWaiting] = useState<Record<RecorderId, number>>({ fieldy: 0, plaud: 0 });
  const [dayReviewRecorder, setDayReviewRecorder] = useState<RecorderId | null>(null);
  // Recorders connected: new recordings are counted when the app opens and
  // comes back (at most every 15 minutes), on this phone, straight from each
  // recorder; the Today card and the day review reminder follow the count.
  const fieldyCountRef = useRef({ at: 0, userId: '' });
  const fieldyCountGenerationRef = useRef(0);
  const recordingsWaitingRef = useRef<{ userId: string; counts: Record<RecorderId, number> }>({ userId: '', counts: { fieldy: 0, plaud: 0 } });
  const refreshFieldyWaiting = useCallback(async (force = false) => {
    const userId = activeUserIdRef.current;
    if (!userId || !recordersHere || !aiKeysSupported) return;
    const last = fieldyCountRef.current;
    if (!force && last.userId === userId && Date.now() - last.at < 15 * 60_000) return;
    fieldyCountRef.current = { at: Date.now(), userId };
    // Only the latest count counts: one started earlier that finishes later is dropped.
    const generation = ++fieldyCountGenerationRef.current;
    // Without an Anthropic key nothing can be reviewed: no card, no reminder.
    const key = await getAnthropicKey(userId).catch(() => null);
    const counts = key ? await Promise.all(RECORDERS.map((recorder) => countNewRecordings(recorder, userId))) : RECORDERS.map(() => 0);
    if (activeUserIdRef.current !== userId || generation !== fieldyCountGenerationRef.current) return;
    // A count that could not be read (offline, recorder down) keeps the last one
    // rather than saying nothing waits.
    const previous: Record<RecorderId, number> = recordingsWaitingRef.current.userId === userId ? recordingsWaitingRef.current.counts : { fieldy: 0, plaud: 0 };
    const next = { ...previous };
    RECORDERS.forEach((recorder, index) => { next[recorder.id] = counts[index] ?? previous[recorder.id]; });
    recordingsWaitingRef.current = { userId, counts: next };
    setRecordingsWaiting(next);
    void setDayReviewWaiting(RECORDERS.reduce((sum, recorder) => sum + next[recorder.id], 0), userId).catch(() => undefined);
  }, []);
  // Recordings just marked reviewed on this phone: the count (and with it the
  // reminder) drops at once. The recount that follows only confirms it, and
  // may fail or never answer.
  const lowerRecordingsWaiting = useCallback((recorder: RecorderId, reviewed: number) => {
    const userId = activeUserIdRef.current;
    if (!userId || reviewed <= 0 || recordingsWaitingRef.current.userId !== userId) return;
    const counts = { ...recordingsWaitingRef.current.counts };
    counts[recorder] = Math.max(0, counts[recorder] - reviewed);
    recordingsWaitingRef.current = { userId, counts };
    setRecordingsWaiting(counts);
    void setDayReviewWaiting(RECORDERS.reduce((sum, item) => sum + counts[item.id], 0), userId).catch(() => undefined);
  }, []);
  const fieldyWaiting = recordingsWaiting.fieldy + recordingsWaiting.plaud;
  const waitingRecorderRef = useRef<RecorderId | null>(null);
  // The recorder a "From your day" tap reads first: the one with the most waiting.
  const waitingRecorder: RecorderId | null = fieldyWaiting
    ? (recordingsWaiting.plaud > recordingsWaiting.fieldy ? 'plaud' : 'fieldy')
    : null;
  waitingRecorderRef.current = waitingRecorder;
  const waitingLine = recordingsWaiting.fieldy && recordingsWaiting.plaud
    ? `${fieldyWaiting} new recordings from Fieldy and Plaud`
    : recordingsWaiting.plaud
      ? `${recordingsWaiting.plaud} new Plaud ${recordingsWaiting.plaud === 1 ? 'recording' : 'recordings'}`
      : `${recordingsWaiting.fieldy} new Fieldy ${recordingsWaiting.fieldy === 1 ? 'conversation' : 'conversations'}`;
  useEffect(() => {
    if (!activeUserId) return undefined;
    void refreshFieldyWaiting(true);
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') void refreshFieldyWaiting(); });
    // The key added or removed: with none nothing can be reviewed, so the
    // card and the reminder go at once (and come back with a key).
    const unsubscribeKey = onAnthropicKeyChange((userId) => { if (userId === activeUserIdRef.current) void refreshFieldyWaiting(true); });
    return () => { subscription.remove(); unsubscribeKey(); };
  }, [activeUserId, refreshFieldyWaiting]);

  return {
    showDayReview, setShowDayReview, setRecordingsWaiting, dayReviewRecorder, setDayReviewRecorder, recordingsWaitingRef, refreshFieldyWaiting,
    lowerRecordingsWaiting, fieldyWaiting, waitingRecorderRef, waitingRecorder, waitingLine,
  };
}

export type RecordingsModel = ReturnType<typeof useRecordings>;
