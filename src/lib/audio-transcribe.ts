// A recording chosen in Review notes (or shared from Voice Memos or a
// recorder's app), turned into text ON THIS IPHONE by Apple's speech
// recognizer (expo-speech-recognition, reading the file). Only where the
// iPhone can do it on the phone (requiresOnDeviceRecognition): Apple's
// servers stop after about a minute of a file, and a conversation with a
// family is not sent there. The sound is never uploaded or kept; the copy
// made to read it is deleted by conversation-file.ts. iPhone only (the web
// app reads transcripts, not recordings). docs/DAY_REVIEW.md.
import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';
import type { ExpoSpeechRecognitionErrorEvent, ExpoSpeechRecognitionResultEvent } from 'expo-speech-recognition';

import { CONTEXT_WORDS, joinSpoken, onDeviceFor, speechNative } from './voice-note';

// The language recordings are read in; on-device support is checked for this one.
const LANG = 'en-US';

/** This build can turn a recording into text (iPhone, with the speech module in it). */
export const recordingsSupported = Platform.OS === 'ios' && Boolean(speechNative());

/** Whether this iPhone turns speech into text on the phone (needed for a recording). */
export function recordingsOnDevice(): boolean {
  return onDeviceFor(LANG);
}

// Nothing heard back for this long: the recognizer is stuck, or the rest is
// silence. Stop and keep what is there. Long: the file is read faster than
// real time, but a slow phone on a long silent stretch can go minutes
// without a word.
const STALL_MS = 8 * 60_000;
// Stop asked for, but iOS never said it ended: give up waiting.
const STOP_GRACE_MS = 5_000;

type KeepAwake = { activate(tag: string): Promise<boolean>; deactivate(tag: string): Promise<boolean> };
const KEEP_AWAKE_TAG = 'referralfit-recording';

function keepAwake(): KeepAwake | null {
  try {
    return requireOptionalNativeModule<KeepAwake>('ExpoKeepAwake');
  } catch {
    return null;
  }
}

export type TranscriptionOutcome = {
  text: string;
  /** How it ended: done (the whole file), stopped (Stop tapped, or it stalled), or failed partway. */
  ending: 'done' | 'stopped' | 'failed';
  /** For the sheet, when it did not simply finish. */
  notice: string | null;
};

export type Transcription = {
  done: Promise<TranscriptionOutcome>;
  /** Stop now and keep what has been turned into text. */
  stop: () => void;
  /** Stop now and keep nothing (the sheet is closing). */
  cancel: () => void;
};

export type StartProblem = 'unsupported' | 'not-on-device' | 'not-allowed' | 'unavailable' | 'busy';

let running = false;

/**
 * Asks for speech recognition. No microphone: the sound comes from the file
 * (the build's patched module skips its microphone check for a file).
 */
export async function prepareRecordingTranscription(): Promise<StartProblem | null> {
  const native = speechNative();
  if (!recordingsSupported || !native) return 'unsupported';
  if (running) return 'busy';
  if (!recordingsOnDevice()) return 'not-on-device';
  let permission;
  try {
    permission = await native.requestSpeechRecognizerPermissionsAsync();
  } catch {
    permission = null;
  }
  if (!permission?.granted) return 'not-allowed';
  let available = false;
  try { available = native.isRecognitionAvailable(); } catch { available = false; }
  return available ? null : 'unavailable';
}

/** A file:// address the recognizer can open as is (no spaces or other characters to escape). */
export function safeFileUri(uri: string): boolean {
  return /^file:\/\/\/[A-Za-z0-9/._~-]+$/.test(uri);
}

/**
 * Turns the recording at `uri` (a copy made for this, with a plain name) into
 * text. `onProgress` gets everything so far each time more is heard. Call
 * prepareRecordingTranscription() first.
 */
export function transcribeRecording(uri: string, onProgress: (text: string) => void): Transcription {
  const native = speechNative();
  if (!native || running || !safeFileUri(uri)) {
    return { done: Promise.resolve({ text: '', ending: 'failed', notice: 'The recording could not be opened. Try choosing it again.' }), stop: () => undefined, cancel: () => undefined };
  }
  running = true;
  const awake = keepAwake();
  void awake?.activate(KEEP_AWAKE_TAG).catch(() => undefined);

  let committed = '';
  let interim = '';
  let lastFinal = '';
  let ended = false;
  let stopping = false;
  let cancelled = false;
  let problem: string | null = null;
  let incomplete = false;
  let stallTimer: ReturnType<typeof setTimeout> | null = null;
  let graceTimer: ReturnType<typeof setTimeout> | null = null;
  let resolve!: (outcome: TranscriptionOutcome) => void;
  const done = new Promise<TranscriptionOutcome>((r) => { resolve = r; });

  const subscriptions: { remove(): void }[] = [];
  const finish = () => {
    if (ended) return;
    ended = true;
    running = false;
    if (stallTimer) clearTimeout(stallTimer);
    if (graceTimer) clearTimeout(graceTimer);
    subscriptions.forEach((subscription) => subscription.remove());
    void awake?.deactivate(KEEP_AWAKE_TAG).catch(() => undefined);
    const text = cancelled ? '' : joinSpoken(committed, interim);
    resolve({
      text,
      ending: problem ? 'failed' : stopping ? 'stopped' : 'done',
      notice: problem
        ?? (stopping && !cancelled ? 'Stopped. What was turned into text so far is in the box.' : null)
        ?? (incomplete ? 'The reading stopped at a long silence, so the end of the recording may be missing. Check the end of the text.' : null),
    });
  };
  const armStall = () => {
    if (stallTimer) clearTimeout(stallTimer);
    stallTimer = setTimeout(() => {
      if (ended) return;
      problem = joinSpoken(committed, interim)
        ? 'Nothing more was heard for a few minutes, so ReferralFit stopped. What was turned into text is in the box.'
        : 'No words were found in this recording.';
      stopNative();
    }, STALL_MS);
  };
  const stopNative = () => {
    if (ended) return;
    try { native.stop(); } catch { finish(); return; }
    if (graceTimer) clearTimeout(graceTimer);
    graceTimer = setTimeout(() => {
      try { native.abort(); } catch { /* already ended */ }
      finish();
    }, STOP_GRACE_MS);
  };

  subscriptions.push(
    native.addListener('result', ((event: ExpoSpeechRecognitionResultEvent) => {
      if (ended) return;
      armStall();
      const heard = event.results?.[0]?.transcript ?? '';
      // A final piece is kept; the next pieces are new words after it (iOS 18
      // sends each stretch of speech as its own final piece, and can send the
      // last one twice).
      if (event.isFinal) {
        const piece = heard.trim();
        if (piece && committed && piece.length > committed.length && piece.startsWith(committed)) {
          // The whole text so far, again with more (the recognizer answered cumulatively): take it whole.
          committed = piece;
        } else if (piece && !(piece === lastFinal && !interim) && !(piece.length > 40 && committed.endsWith(piece))) {
          committed = joinSpoken(committed, piece);
        }
        if (piece) lastFinal = piece;
        interim = '';
      } else {
        interim = heard;
      }
      if (!cancelled) onProgress(joinSpoken(committed, interim));
    }) as (payload: never) => void),
    native.addListener('error', ((event: ExpoSpeechRecognitionErrorEvent) => {
      if (ended) return;
      const code = event?.error;
      if (code === 'aborted') return;
      const some = Boolean(joinSpoken(committed, interim));
      const keep = some ? ' What was turned into text before that is in the box.' : '';
      // A long silence can end the reading before the file does: say the end may be missing.
      if (code === 'no-speech' && some) incomplete = true;
      problem = code === 'no-speech'
        ? (some ? null : 'No words were found in this recording.')
        : code === 'not-allowed'
          ? 'ReferralFit is not allowed to use speech recognition. Turn it on in Settings > Apps > ReferralFit.'
          : code === 'audio-capture' || code === 'bad-grammar'
            ? `This recording could not be read. Export it as .m4a or .mp3 (or export the transcript) and choose that.${keep}`
            : code === 'interrupted'
              ? `It stopped when another app took the audio (a call or Siri).${keep}`
              : `It stopped partway.${keep} If you left ReferralFit, keep it open while a recording is turned into text.`;
      // An error ends the session: the 'end' event follows (or the grace timer does it).
      if (graceTimer) clearTimeout(graceTimer);
      graceTimer = setTimeout(finish, STOP_GRACE_MS);
    }) as (payload: never) => void),
    native.addListener('end', (() => { finish(); }) as (payload: never) => void),
  );

  try {
    native.start({
      lang: LANG,
      interimResults: true,
      continuous: true,
      maxAlternatives: 1,
      addsPunctuation: true,
      requiresOnDeviceRecognition: true,
      contextualStrings: CONTEXT_WORDS,
      audioSource: { uri },
    });
    armStall();
  } catch {
    problem = 'The recording could not be read here. Export the transcript from your recorder\'s app, and choose that file.';
    finish();
  }

  return {
    done,
    stop: () => { if (!ended && !stopping) { stopping = true; stopNative(); } },
    cancel: () => {
      if (ended) return;
      cancelled = true;
      stopping = true;
      try { native.abort(); } catch { /* already ended */ }
      finish();
    },
  };
}
