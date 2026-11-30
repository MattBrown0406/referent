// Day review: paste notes from the day (a recorder's summary from Fieldy or
// Plaud, call notes, text shared from another app, a voice note, a
// transcript or recording file from any recorder: "Add a conversation"), and
// ReferralFit lists what belongs in it: new leads,
// case and partner notes, follow-ups, referrals, new partners. Each row is
// matched to a case or partner on this phone; nothing is saved until the
// practitioner taps Approve. Uses the practitioner's own Anthropic key, like
// AI drafts. docs/DAY_REVIEW.md.
import * as Clipboard from 'expo-clipboard';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AppState,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Linking,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';

import type { Partner, Referral } from '../data';
import { createCaseBundle, leadCallerRelationship, newUuid, type CaseContact, type CaseRecord } from './cases';
import { initialCaseFollowUp } from './outreach';
import {
  addDays,
  blocksInNotes,
  buildRows,
  carriedLine,
  carriedUrgent,
  caseLabel,
  choosePartner,
  chooseCase,
  comparable,
  countLine,
  destination,
  failedAloneLine,
  KIND_LABEL,
  kindChoices,
  leadFor,
  markSavedBefore,
  NARROWED_READS,
  narrowedMessage,
  notesBesides,
  olderHalf,
  readAgainLine,
  recordingsDoneOnRead,
  recordingsHeld,
  nextReadLabel,
  RECORDINGS_PER_REVIEW,
  rowProblem,
  rowReady,
  laterSignatures,
  rowSignatures,
  saveOrder,
  sameFinding,
  savedLine,
  signatureHash,
  stoppedAtCapMessage,
  switchKind,
  waitingLine,
  NEW_CASE_STATUS,
  withPendingCases,
  withPendingLeads,
  suggestedCaseTitle,
  type FoundItem,
  type PendingCase,
  type ReviewRow,
  type RowContext,
  type Workspace,
} from './day-review';
import { failedForLength, requestDayReview, ReviewUnavailableError, saveReviewRow, type SaveResult } from './day-review-api';
import { fetchGlobalDirectory } from './directory';
import { blocksFor, RECORDERS, type FieldyBlock, type Recorder, type RecorderId } from './fieldy';
import {
  connectRecorder,
  disconnectRecorder,
  FieldyError,
  fieldySupported,
  markRecordingsReviewed,
  recorderOnWeb,
  readNewRecordings,
  recorderStatus,
  rememberReviewFailed,
  rememberSaved,
  reviewCameBack,
  savedFrom,
} from './fieldy-api';
import { loadDayReviewReminder, saveDayReviewReminder } from './day-review-reminder';
import { DAY_REVIEW_DEFAULT_TIME, DAY_REVIEW_REMINDER_OFF, dayReviewReminderLabel, getNotificationPermissionState, stepDayReviewReminderTime } from './notifications';
import { licenseConcernAlert, licenseOverrideNote, type LicenseConcern } from './integrity';
import { aiKeysSupported, getAnthropicKey } from './outreach-api';
import { directoryIndex, IMPORT_TYPES, type DirectoryIndex, type ImportType } from './partner-import';
import { appendToNotes, REVIEW_TEXT_MAX, sharedNoteMessage, type SharedNote } from './share-intake';
import { withoutSamples } from './sample-data';
import { shareToAppSupported } from './share-receiver';
import type { FollowUp } from './store';
import { countUse } from './usage';
import { useVoiceNote } from './voice-note';
import { prepareRecordingTranscription, recordingsOnDevice, recordingsSupported, transcribeRecording, type Transcription } from './audio-transcribe';
import {
  copyRecordingForReading, discardCopy, discardFile, filePickingSupported, kindOf, pickConversationFile, readTranscriptFile,
  type ConversationFile,
} from './conversation-file';
import {
  fileLabel, fileTooLarge, partFits, partForBox, partInBoxMessage, splitTranscript, unreadableFileMessage, type ImportQueue,
} from './conversation-import';
import { IS_WEB, WEB_PAGE } from './web-layout';

const COLORS = {
  ink: '#16352E',
  inkSoft: '#38564F',
  forest: '#1F5A49',
  mint: '#DCEAE0',
  mintPale: '#EDF4EF',
  cream: '#F6F4EE',
  white: '#FFFFFF',
  coral: '#B4513A',
  coralPale: '#F7E7E1',
  coralText: '#8E3B28',
  blue: '#2F5D8A',
  bluePale: '#EAF1F8',
  gray: '#73827D',
  // Small print on white or cream: darker than gray, for contrast.
  muted: '#55645F',
  line: '#DDE4DF',
};

type Props = {
  visible: boolean;
  userId: string;
  cases: CaseRecord[];
  contacts: CaseContact[];
  partners: Partner[];
  followUps: FollowUp[];
  referrals: Referral[];
  /** The workspace reads the Directory (new partners are matched to it). */
  directoryEntitled: boolean;
  /** The practice's lead response target, for a new lead's first call (as the New lead form). */
  leadResponseMinutes: number;
  /** A program's license problem, if any (App.tsx licenseConcernFor), checked before a referral is saved. */
  licenseConcernFor: (partnerId: string) => LicenseConcern | null;
  onClose: () => void;
  /** Something was saved: the app reloads. */
  onSaved: () => void;
  /** Opened from "From your day" (the Today card or the evening reminder): read this recorder at once. */
  startWithRecorder?: RecorderId | null;
  /**
   * A recorder was read, connected or disconnected: the Today card counts
   * again. With `reviewed`, that many of the recorder's recordings were just
   * marked done: the count drops by them at once, before the recount answers.
   */
  onRecordersChanged?: (reviewed?: { recorder: RecorderId; count: number }) => void;
  /**
   * Text shared to ReferralFit from another app (App.tsx keeps it until it is
   * taken). It goes into the notes box, below anything already there, and
   * waits for Find; a review in progress keeps it until it is done.
   */
  incomingShare?: (SharedNote & { id: string }) | null;
  /** The share is in the notes box now: App.tsx lets it go. */
  onIncomingShareTaken?: (id: string) => void;
};

type Phase = 'paste' | 'finding' | 'review' | 'saving' | 'done';

type RecorderState = { state: 'checking' | 'off' | 'on' | 'busy' | 'leaving'; email: string };
const CLOSED_STATUSES = new Set(['closed', 'lost']);
const RECORDERS_CHECKING: Record<RecorderId, RecorderState> = { fieldy: { state: 'checking', email: '' }, plaud: { state: 'checking', email: '' } };

function localDay(date = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// A new lead's first call is due within the practice's response target,
// today; past midnight it is due today with no time (as the New lead form).
function leadDueTime(minutes: number, now = new Date()): string | null {
  const due = new Date(now.getTime() + Math.max(0, minutes) * 60000);
  if (due.getDate() !== now.getDate()) return null;
  return `${String(due.getHours()).padStart(2, '0')}:${String(due.getMinutes()).padStart(2, '0')}`;
}

const SWITCH_LABEL: Partial<Record<ReviewRow['kind'], string>> = {
  new_lead: 'New lead',
  case_note: 'Note on a case',
  new_partner: 'New partner',
  partner_note: 'Note on a partner',
};

export default function DayReviewSheet({
  visible, userId, cases: allCases, contacts: allContacts, partners: allPartners, followUps: allFollowUps, referrals: allReferrals,
  directoryEntitled, leadResponseMinutes, licenseConcernFor, onClose, onSaved,
  startWithRecorder = null, onRecordersChanged, incomingShare = null, onIncomingShareTaken,
}: Props) {
  // Sample rows (docs/SAMPLE_WORKSPACE.md) are never offered here: what was
  // said about a real family must not be saved on a sample case or program,
  // where "Remove sample data" would delete it.
  const { cases = [], contacts = [], partners = [], followUps = [], referrals = [] } = useMemo(
    () => withoutSamples({ cases: allCases, contacts: allContacts, partners: allPartners, followUps: allFollowUps, referrals: allReferrals }),
    [allCases, allContacts, allPartners, allFollowUps, allReferrals],
  );
  const [phase, setPhase] = useState<Phase>('paste');
  const [notes, setNotes] = useState('');
  const [rows, setRows] = useState<ReviewRow[]>([]);
  const [today, setToday] = useState(localDay());
  const [keyState, setKeyState] = useState<'checking' | 'ready' | 'missing'>('checking');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const [saved, setSaved] = useState<Record<string, SaveResult>>({});
  const [picker, setPicker] = useState<{ key: string; what: 'case' | 'partner'; query: string } | null>(null);
  // "New case" on a row: cases made in this review for a family not in
  // ReferralFit yet, created only when a row on them is approved; and the
  // row whose name-the-case form is open.
  const [newCases, setNewCases] = useState<PendingCase[]>([]);
  const [caseDraft, setCaseDraft] = useState<{ key: string; title: string } | null>(null);
  const [index, setIndex] = useState<DirectoryIndex | null>(null);
  // Bumped on every open and close: a review or save finishing afterwards changes nothing.
  const openingRef = useRef(0);
  // Set synchronously, so a second tap on Approve cannot start a second save.
  const savingRef = useRef(false);
  // What this opening has saved, so reading the same notes again does not offer it twice.
  const savedSignaturesRef = useRef<Set<string>>(new Set());
  const savedCountRef = useRef(0);
  // Each recorder (Fieldy, Plaud): connected or not; and the recordings this
  // review was read from (committed as read once something from them is
  // saved, or nothing was found).
  const [recorders, setRecorders] = useState<Record<RecorderId, RecorderState>>(RECORDERS_CHECKING);
  // The day review reminder: the time this account picked ('off' for none),
  // and whether this phone lets ReferralFit send one at all.
  const [reminder, setReminder] = useState(DAY_REVIEW_DEFAULT_TIME);
  const [remindersAllowed, setRemindersAllowed] = useState(true);
  // One save at a time, in the order tapped: the last tap is the one kept.
  const reminderSaveRef = useRef<Promise<unknown>>(Promise.resolve());
  const reminderChangeRef = useRef(0);
  // The recordings this review was read from (those still in the box), which
  // recording each row came from, and those skipped for having no text.
  // `everyId`: every recording of the read, where an item whose quote is in
  // none of them is remembered once saved (one edited in the box may be its
  // source). `held`: read again next time whatever happens here (the review
  // stopped at its cap and listed nothing from them). `waiting`: recordings
  // of this recorder left for the next read (beyond this one, or set aside).
  // `carried`: urgent items found in recordings set aside (each tied to
  // those only), with `carriedFrom`, the recordings set aside: kept so that
  // "Back to the notes", then Find again, shows them again.
  const recorderReadRef = useRef<{
    recorder: Recorder; blocks: FieldyBlock[]; everyId: string[]; rowIds: Map<string, string[]>; skipped: string[]; held: string[]; waiting: number;
    carried?: { found: FoundItem; ids: string[] }[]; carriedFrom?: FieldyBlock[];
  } | null>(null);
  // The read in progress (a recorder's, while it is fetched or reviewed, or
  // the box's): Cancel asks about it, never about the review it replaces.
  const inFlightRef = useRef<{ recorder: Recorder | null; blocks: FieldyBlock[] } | null>(null);
  // The last recorder read failed: its recordings can be let go ("Done with these").
  const [failedRead, setFailedRead] = useState(false);
  // Rows the practitioner switched off: set aside (one off from the start, unchecked, is not).
  const switchedOffRef = useRef<Set<string>>(new Set());
  // This opening has read the key and the recorders (and started a recorder
  // read when it was opened for one): a share can go into the box now.
  const [openReady, setOpenReady] = useState(false);
  // The share last put in the box, and the one last told about while a review was on screen.
  const takenShareRef = useRef<string | null>(null);
  const noticedShareRef = useRef<string | null>(null);
  // A voice note writes after what was in the box when it started.
  const voiceBaseRef = useRef('');
  const voice = useVoiceNote({
    onText: (spoken) => {
      const base = voiceBaseRef.current;
      setNotes(spoken ? (base ? `${base}\n\n${spoken}` : spoken) : base);
    },
    onNotice: (text, ok) => setMessage({ ok, text }),
  });
  // A file being read (a recording being turned into text, which can take minutes).
  const [importing, setImporting] = useState<{ name: string; audio: boolean; words: number; stopping: boolean } | null>(null);
  const transcriptionRef = useRef<Transcription | null>(null);
  // Which reading is current: bumped when one is dropped, so a reading that
  // finishes after it was stopped (or the sheet closed) changes nothing.
  const importIdRef = useRef(0);
  // Stop tapped before the reading had started (still asking or copying): it stops as soon as it starts.
  const stopRequestedRef = useRef(false);
  // The file chooser is open: a second tap does nothing.
  const pickingRef = useRef(false);
  // A long transcript's parts still to go into the box (one review reads one part).
  const [importQueue, setImportQueue] = useState<ImportQueue | null>(null);
  const importQueueRef = useRef<ImportQueue | null>(null);
  // The last part put in the box, as put: "Read part 2" replaces it only when it is still unchanged there.
  const lastPartRef = useRef('');
  const voiceOn = voice.state !== 'idle';
  // Something is writing to the box (a voice note, or a file being read): the box and Find wait.
  const voiceActive = voiceOn || importing !== null;
  const setRecorder = (id: RecorderId, value: RecorderState | ((current: RecorderState) => RecorderState)) =>
    setRecorders((current) => ({ ...current, [id]: typeof value === 'function' ? value(current[id]) : value }));

  const workspace: Workspace = useMemo(() => ({
    cases, contacts, partners, followUps, referrals, directory: index,
  }), [cases, contacts, partners, followUps, referrals, index]);
  // The review is built after the network call: from the workspace as it is
  // then, not as it was when Find was tapped.
  const workspaceRef = useRef(workspace);
  workspaceRef.current = workspace;

  function clearReview() {
    setPhase('paste');
    setNotes('');
    setRows([]);
    setSaved({});
    setPicker(null);
    setNewCases([]);
    setCaseDraft(null);
    setMessage(null);
    savedSignaturesRef.current = new Set();
    savedCountRef.current = 0;
    savingRef.current = false;
    recorderReadRef.current = null;
    inFlightRef.current = null;
    setFailedRead(false);
    switchedOffRef.current = new Set();
  }

  // A fresh sheet each time it opens, and for each account; nothing from a
  // closed review is kept in memory.
  useEffect(() => {
    openingRef.current += 1;
    clearReview();
    voice.cancel();
    dropImport();
    setOpenReady(false);
    if (!visible) return;
    setToday(localDay());
    setKeyState('checking');
    const opening = openingRef.current;
    setRecorders(RECORDERS_CHECKING);
    void reminderSaveRef.current.then(() => loadDayReviewReminder(userId)).then((time) => { if (opening === openingRef.current) setReminder(time); });
    void Promise.all([getAnthropicKey(userId), ...RECORDERS.map((recorder) => recorderStatus(recorder, userId))]).then(([key, ...statuses]) => {
      if (opening !== openingRef.current) return;
      setKeyState(key ? 'ready' : 'missing');
      setOpenReady(true);
      const next = { ...RECORDERS_CHECKING };
      RECORDERS.forEach((recorder, index) => {
        const status = statuses[index] as { connected: boolean; email: string };
        next[recorder.id] = { state: status.connected ? 'on' : 'off', email: status.email };
      });
      setRecorders(next);
      // Opened from the Today card or the reminder: the recorder named, else
      // another one connected (the counts may not be in yet at launch), and
      // when the first has nothing new, the other.
      if (!startWithRecorder || !key) return;
      const connected = RECORDERS.filter((recorder) => next[recorder.id].state === 'on');
      const [first, ...rest] = [...connected.filter((recorder) => recorder.id === startWithRecorder), ...connected.filter((recorder) => recorder.id !== startWithRecorder)];
      if (first) void readRecorder(first, opening, rest[0]);
    }).catch(() => {
      // The key could not be read: Find stays off, but a share can still go in the box.
      if (opening === openingRef.current) setOpenReady(true);
    });
    // readRecorder is this opening's own; startWithRecorder is read once, as the sheet opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, userId]);

  // The Directory, once per opening, so a new partner can be matched to it.
  useEffect(() => {
    if (!visible || !directoryEntitled) { setIndex(null); return; }
    let live = true;
    fetchGlobalDirectory()
      .then((listings) => { if (live) setIndex(directoryIndex(listings)); })
      .catch(() => { if (live) setIndex(null); });
    return () => { live = false; };
  }, [visible, directoryEntitled, userId]);

  // The workspace with this review's new leads in it: a follow-up about a
  // caller who is new today can go on the case the lead will create.
  const view = useMemo(() => withPendingCases(withPendingLeads(workspace, rows), newCases), [workspace, rows, newCases]);
  const context: RowContext = { rows, licenseConcern: (partnerId) => Boolean(licenseConcernFor(partnerId)) };
  const isSaved = (row: ReviewRow) => saved[row.key]?.saved === true;
  const pending = rows.filter((row) => !isSaved(row));
  const ready = pending.filter((row) => rowReady(row, context));
  const waiting = pending.filter((row) => row.include && !rowReady(row, context)).length;
  const busy = phase === 'finding' || phase === 'saving';
  const locked = phase === 'saving' || phase === 'done';

  // A recording is done once every item from it is decided: saved; switched
  // off by the practitioner; or off for a reason the app gave (already a
  // follow-up, already in the referral history, found saved before as the
  // review was built). An item off only because it could not be checked against the
  // notes, never looked at, is not decided: closing asks about it. An item
  // still on and unsaved whose quote is in no one recording could be from
  // any: until it is decided, none is done (one off and unchecked, tied to
  // no recording, holds none). Saved before: as markSavedBefore found it
  // (one saved item marks one row), never worked out again here, where a
  // quote two items share could take one for the other.
  function rowDecided(row: ReviewRow, results: Record<string, SaveResult>): boolean {
    if (results[row.key]?.saved === true) return true;
    if (row.include) return false;
    return switchedOffRef.current.has(row.key) || row.found.verified || row.savedEarlier;
  }

  // An item still undecided that matches no one recording: closing asks, and "read again" holds them all.
  function unmatchedUndecided(results: Record<string, SaveResult>, current: ReviewRow[]): boolean {
    const read = recorderReadRef.current;
    return Boolean(read) && current.some((row) => !(read!.rowIds.get(row.key)?.length) && !rowDecided(row, results));
  }

  function recordingsDone(results: Record<string, SaveResult>, current: ReviewRow[]): string[] {
    const read = recorderReadRef.current;
    if (!read) return [];
    // One rule with the close question: an undecided item from no one recording keeps them all.
    if (unmatchedUndecided(results, current)) return [];
    // One held for the next read (nothing listed from it in a review that
    // stopped at its cap) is never done here.
    return read.blocks.map((block) => block.id)
      .filter((id) => !read.held.includes(id))
      .filter((id) => current.filter((row) => (read.rowIds.get(row.key) ?? []).includes(id)).every((row) => rowDecided(row, results)));
  }

  // Marked on this phone first; the Today card and the reminder drop by
  // that many at once (a recount may fail, or never come back).
  // Answers once the mark is written (never failing), for a read that must not see them again.
  function markReviewed(recorder: Recorder, ids: string[]): Promise<void> {
    return markRecordingsReviewed(recorder, userId, ids)
      .then((count) => onRecordersChanged?.({ recorder: recorder.id, count }))
      .catch(() => undefined);
  }

  function settleRecordings(results: Record<string, SaveResult>, current: ReviewRow[]) {
    const read = recorderReadRef.current;
    if (!read || !current.length) return;
    const done = recordingsDone(results, current);
    if (done.length) markReviewed(read.recorder, done);
  }

  function finish(hold = false) {
    if (!hold && phase !== 'finding' && phase !== 'saving') settleRecordings(saved, rows);
    openingRef.current += 1;
    clearReview();
    voice.cancel();
    dropImport();
    onClose();
  }

  // Nothing of a file is kept once the sheet closes: a recording being read stops, its parts go.
  function dropImport() {
    importIdRef.current += 1;
    stopRequestedRef.current = false;
    transcriptionRef.current?.cancel();
    transcriptionRef.current = null;
    setImporting(null);
    importQueueRef.current = null;
    setImportQueue(null);
    lastPartRef.current = '';
  }

  // Text shared from another app: into the box, below what is there, never
  // sent on its own. Not while a read, a review's save or a voice note is
  // writing to the box; a review on screen keeps it until the practitioner
  // goes back to the notes, or everything is saved (then it starts a new one).
  useEffect(() => {
    if (!visible || !incomingShare || !openReady || takenShareRef.current === incomingShare.id || voiceActive) return;
    if (phase === 'review') {
      if (noticedShareRef.current !== incomingShare.id) {
        noticedShareRef.current = incomingShare.id;
        setMessage({ ok: true, text: 'You shared something to ReferralFit. It goes into the notes box when you tap Back to the notes, or once this review is saved.' });
      }
      return;
    }
    if (phase !== 'paste' && phase !== 'done') return;
    takenShareRef.current = incomingShare.id;
    if (incomingShare.file) {
      // A transcript or recording shared from another app: read like a chosen file.
      onIncomingShareTaken?.(incomingShare.id);
      if (phase === 'done') {
        settleRecordings(saved, rows);
        openingRef.current += 1;
        clearReview();
      }
      void importFile({ ...incomingShare.file, owned: true }, phase === 'done' ? '' : notes);
      return;
    }
    let before = notes;
    if (phase === 'done') {
      // Everything from that review is saved: a new review for what was shared.
      settleRecordings(saved, rows);
      openingRef.current += 1;
      clearReview();
      before = '';
    }
    const next = appendToNotes(before, incomingShare.text);
    setNotes(next);
    setMessage({ ok: true, text: sharedNoteMessage(incomingShare, { appended: Boolean(before.trim()), totalLength: next.length }) });
    onIncomingShareTaken?.(incomingShare.id);
    // notes, saved and rows are read as they are when the share is taken.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, incomingShare, openReady, phase, voiceActive]);

  function startVoiceNote() {
    if (busy || voiceActive) return;
    const base = notes.trimEnd();
    voiceBaseRef.current = base;
    setMessage({
      ok: true,
      text: `Listening. Say what happened; the words appear in the box. Tap Stop when you are done. ${voice.onDevice ? 'Your voice stays on this phone.' : 'Apple turns your voice into text; the sound is not saved.'}`,
    });
    void voice.start(REVIEW_TEXT_MAX - (base ? base.length + 2 : 0));
  }

  // `importStopped`: "Stop and close" already stopped the reading (this
  // close may be an older render's, where it still shows as running).
  function close(partsAsked = false, importStopped = false) {
    if (phase === 'saving') return;
    if (importing && !importStopped) {
      Alert.alert(
        importing.audio ? 'Stop turning the recording into text?' : 'Stop reading the file?',
        'Closing stops it. Nothing from the file is kept.',
        [
          { text: 'Keep going', style: 'cancel' },
          { text: 'Stop and close', style: 'destructive', onPress: () => { dropImport(); close(true, true); } },
        ],
      );
      return;
    }
    const partsLeft = importQueueRef.current ? importQueueRef.current.parts.length - importQueueRef.current.next : 0;
    if (partsLeft > 0 && !partsAsked) {
      const queue = importQueueRef.current!;
      Alert.alert(
        `${partsLeft} ${partsLeft === 1 ? 'part' : 'parts'} of ${fileLabel(queue.name)} not read`,
        'Closing leaves the rest of the file out. You can choose it again later.',
        [
          { text: 'Keep reviewing', style: 'cancel' },
          { text: 'Close', onPress: () => close(true) },
        ],
      );
      return;
    }
    // What a voice note has heard so far is in the box; the box's own question below covers it.
    if (voiceActive) voice.cancel();
    // A read or a review can be stopped (what comes back late is ignored);
    // notes the practitioner typed, pasted, shared or spoke there (anything
    // in the box besides the recordings) are not thrown away without asking.
    // While a read runs, the question is about that read: a recorder's
    // recordings (still being fetched, or the box just them) close plainly.
    const live = phase === 'finding' ? inFlightRef.current : null;
    const recorderText = live
      ? Boolean(live.recorder) && (!live.blocks.length || !notesBesides(notes, live.blocks))
      : Boolean(recorderReadRef.current) && !notesBesides(notes, recorderReadRef.current?.blocks ?? []);
    if (phase === 'finding' && (!notes.trim() || recorderText)) { finish(); return; }
    const unsaved = phase === 'review'
      ? pending.some((row) => row.include)
      : (phase === 'paste' || phase === 'finding') && notes.trim().length > 0;
    const read = recorderReadRef.current;
    // Recordings with items not decided on (off from the start, never
    // looked at): read again next time, or done with, as the practitioner says.
    // An undecided item tied to no one recording could be from any: all of them are in question.
    const holdAll = Boolean(read && rows.length) && unmatchedUndecided(saved, rows);
    // Those held for the next read come back anyway: they are not in question.
    const inQuestion = read ? read.blocks.length - read.held.length : 0;
    const undecided = read && rows.length ? (holdAll ? inQuestion : inQuestion - recordingsDone(saved, rows).length) : 0;
    if (!unsaved && read && undecided > 0) {
      const noun = undecided === 1 ? read.recorder.noun : `${read.recorder.noun}s`;
      Alert.alert(`Read ${undecided === 1 ? 'this' : 'these'} ${read.recorder.name} ${noun} again?`,
        `${undecided} ${noun} ${undecided === 1 ? 'has items' : 'have items'} you did not save or switch off. ReferralFit can read ${undecided === 1 ? 'it' : 'them'} again next time, or leave ${undecided === 1 ? 'it' : 'them'}.`, [
          // Once everything is saved the rows are locked: nothing to go back to.
          ...(phase === 'done' ? [] : [{ text: 'Keep reviewing', style: 'cancel' as const }]),
          { text: 'Read again next time', onPress: () => finish(holdAll) },
          {
            text: `Done with ${undecided === 1 ? 'it' : 'them'}`,
            onPress: () => {
              markReviewed(read.recorder, read.blocks.map((block) => block.id).filter((id) => !read.held.includes(id)));
              finish();
            },
          },
        ]);
      return;
    }
    if (!unsaved) { finish(); return; }
    const kept = savedCountRef.current;
    // Said as it will happen: Discard settles the recordings whose items are
    // all decided (none while a review is being read); the rest are read again.
    const settling = read && rows.length && phase !== 'finding' ? recordingsDone(saved, rows).length : 0;
    // During a read, the recordings of that read (none for notes alone).
    const asked = live ? (live.recorder ? { recorder: live.recorder, blocks: live.blocks } : null) : read;
    const again = asked ? readAgainLine(asked.blocks.length - settling, asked.recorder) : '';
    const againText = again ? ` ${again}` : '';
    Alert.alert(
      'Discard this review?',
      (kept
        ? `${kept} ${kept === 1 ? 'item you approved stays' : 'items you approved stay'} saved. Nothing else from these notes is saved.`
        : 'Nothing from these notes has been saved yet.') + againText,
      [
        { text: 'Keep reviewing', style: 'cancel' },
        { text: 'Discard', style: 'destructive', onPress: () => finish() },
      ],
    );
  }

  // ─── Add a conversation (a transcript or recording file) ────────────────

  async function chooseFile() {
    if (busy || voiceActive || pickingRef.current) return;
    // On the iPhone one chooser at a time. On the web the chooser settles an
    // earlier one itself (a browser that never says it was cancelled would
    // otherwise leave this held for good).
    pickingRef.current = Platform.OS !== 'web';
    let file: ConversationFile | null = null;
    try {
      file = await pickConversationFile();
    } catch {
      setMessage({ ok: false, text: 'The file could not be opened. Try again.' });
      return;
    } finally {
      pickingRef.current = false;
    }
    if (!file) return;
    void importFile(file, notes);
  }

  // Reads the file into parts and puts the first in the box (below `before`,
  // what the box held). Every copy is deleted once read.
  async function importFile(file: ConversationFile, before: string) {
    const opening = openingRef.current;
    const importId = ++importIdRef.current;
    stopRequestedRef.current = false;
    // Still this reading, in this opening of the sheet.
    const current = () => opening === openingRef.current && importId === importIdRef.current;
    const kind = kindOf(file);
    if (!kind) { void discardFile(file); setMessage({ ok: false, text: unreadableFileMessage(file.name) }); return; }
    if (kind === 'audio' && !recordingsSupported) {
      void discardFile(file);
      setMessage({ ok: false, text: 'A recording is turned into text in the ReferralFit app on your iPhone. Here, choose its transcript (.txt, .docx, .vtt or .srt) from your recorder\'s app.' });
      return;
    }
    if (fileTooLarge(kind, file.size)) {
      void discardFile(file);
      setMessage({ ok: false, text: kind === 'audio' ? 'That recording is too long to read here (over 300 MB). Export its transcript from your recorder\'s app instead.' : 'That file is too large to read here. Export a shorter transcript (a day or a call at a time).' });
      return;
    }
    const name = file.name || 'the file';
    setImporting({ name: fileLabel(name), audio: kind === 'audio', words: 0, stopping: false });
    setMessage(kind === 'audio'
      ? { ok: true, text: 'Turning the recording into text on this iPhone. Keep ReferralFit open: a long recording can take several minutes. The sound never leaves this phone.' }
      : null);
    let text = '';
    let notice: string | null = null;
    let copy: string | null = null;
    let failed: string | null = null;
    try {
      if (kind === 'audio') {
        const problem = await prepareRecordingTranscription();
        if (problem === 'not-allowed') {
          failed = 'ReferralFit needs speech recognition to turn a recording into text. Turn it on in Settings > Apps > ReferralFit.';
          if (current()) {
            Alert.alert('Turn on speech recognition', 'ReferralFit needs speech recognition to turn a recording into text on this iPhone. Turn it on in Settings > Apps > ReferralFit.', [
              { text: 'Not now', style: 'cancel' },
              { text: 'Open Settings', onPress: () => { void Linking.openSettings().catch(() => undefined); } },
            ]);
          }
        } else if (problem === 'not-on-device') {
          failed = 'This iPhone cannot turn a recording into text on the phone (and a family conversation is not sent to Apple to do it). Export the transcript from your recorder\'s app, and choose that file.';
        } else if (problem) {
          failed = 'Turning recordings into text is not available on this iPhone right now. Check that Dictation is on in Settings > General > Keyboard, or choose the transcript instead.';
        } else {
          copy = await copyRecordingForReading(file);
          if (!current()) return;
          const job = transcribeRecording(copy, (soFar) => {
            if (!current()) return;
            const words = soFar ? soFar.split(/\s+/).length : 0;
            setImporting((current) => (current ? { ...current, words } : current));
          });
          transcriptionRef.current = job;
          if (stopRequestedRef.current) job.stop();
          const outcome = await job.done;
          if (transcriptionRef.current === job) transcriptionRef.current = null;
          text = outcome.text;
          notice = outcome.notice;
          if (outcome.ending === 'failed' && !outcome.text) failed = outcome.notice ?? 'The recording could not be turned into text.';
        }
      } else {
        text = await readTranscriptFile(file, kind);
      }
    } catch {
      failed = kind === 'audio'
        ? 'The recording could not be read. Export it as .m4a or .mp3 (or export the transcript) and choose that.'
        : kind === 'docx'
          ? 'That Word file could not be read. Save it again as .docx (or .txt) and choose it.'
          : 'That file could not be read. Export the transcript again as text (.txt) and choose it.';
    } finally {
      void discardCopy(copy);
      void discardFile(file);
      if (current()) setImporting(null);
    }
    if (!current()) return;
    if (failed) { setMessage({ ok: false, text: failed }); return; }
    if (text.trim().length < 20) {
      setMessage({ ok: false, text: kind === 'audio'
        ? (stopRequestedRef.current ? 'Stopped before any words were turned into text.' : notice && notice !== 'Stopped. What was turned into text so far is in the box.' ? notice : 'No words were found in this recording.')
        : 'No words were found in this file. Check that it is the transcript, not just a summary title.' });
      return;
    }
    const { parts, left } = splitTranscript(text);
    countUse('conversation_file');
    placePart({ id: newUuid(), name, parts, next: 0, left, fromAudio: kind === 'audio' }, before, notice);
  }

  // The queue's next part into the box: in place of the last part when that is
  // still there unchanged, else below what is there when it fits; otherwise it
  // waits, and the sheet says why.
  function placePart(queue: ImportQueue, current: string, notice: string | null = null) {
    const index = queue.next;
    const part = partForBox(queue.name, queue.parts, index);
    const replace = !current.trim() || (index > 0 && Boolean(lastPartRef.current) && current.trim() === lastPartRef.current.trim());
    if (!replace && !partFits(current, part)) {
      importQueueRef.current = queue;
      setImportQueue(queue);
      setMessage({ ok: false, text: `${queue.parts.length > 1 ? `Part ${index + 1} of ${fileLabel(queue.name)} is` : `${fileLabel(queue.name)} is`} ready, but the box already holds notes that leave no room for it. Review those first (or tap Clear), then tap "${partButtonLabel(queue)}".` });
      return;
    }
    setNotes(replace ? part : appendToNotes(current, part));
    lastPartRef.current = part;
    const advanced = { ...queue, next: index + 1 };
    const remaining = advanced.next < advanced.parts.length ? advanced : null;
    importQueueRef.current = remaining;
    setImportQueue(remaining);
    setMessage({ ok: true, text: [notice, partInBoxMessage(queue, index, { appended: !replace })].filter(Boolean).join(' ') });
  }

  function partButtonLabel(queue: ImportQueue): string {
    return queue.parts.length > 1 ? `Read part ${queue.next + 1} of ${queue.parts.length}` : 'Put the transcript in the box';
  }

  // "Read part N": after a review, a new review of it; on the notes, in the box.
  function readNextPart() {
    const queue = importQueueRef.current;
    if (!queue || queue.next >= queue.parts.length || busy || voiceActive) return;
    if (phase === 'done' || phase === 'review') {
      settleRecordings(saved, rows);
      openingRef.current += 1;
      clearReview();
      placePart(queue, '');
      return;
    }
    const previous = lastPartRef.current;
    if (queue.next > 0 && previous && notes.trim() === previous.trim()) {
      Alert.alert(
        `Replace part ${queue.next} with part ${queue.next + 1}?`,
        `Part ${queue.next} is still in the box. If you have not tapped Find what's in it for it yet, do that first.`,
        [
          { text: `Keep part ${queue.next}`, style: 'cancel' },
          { text: 'Replace', onPress: () => placePart(queue, notes) },
        ],
      );
      return;
    }
    placePart(queue, notes);
  }

  async function pasteFromClipboard() {
    try {
      const text = await Clipboard.getStringAsync();
      if (text.trim()) setNotes((current) => (current.trim() ? `${current.trim()}\n\n${text.trim()}` : text.trim()));
      else setMessage({ ok: false, text: 'Nothing to paste. Copy the summary in Fieldy or Plaud first.' });
    } catch {
      // A browser can refuse to hand over the clipboard: the keyboard still pastes.
      setMessage({ ok: false, text: Platform.OS === 'web'
        ? 'This browser did not let ReferralFit read what you copied. Click in the box and press Cmd+V (Ctrl+V on Windows).'
        : 'Could not read what you copied. Long-press the box and choose Paste.' });
    }
  }

  async function find(read: { recorder: Recorder; text: string; blocks: FieldyBlock[]; skipped?: string[]; later?: number } | null = null) {
    setCaseDraft(null);
    if ((busy || voiceActive) && !read) return;
    // "Back to the notes", then Find again: still the recordings whose text
    // is in the box, word for word. Notes typed, shared or spoken beside them
    // are read with them; one edited or deleted there is read again next time.
    const linked = read ? null : recorderReadRef.current;
    const kept = linked ? blocksInNotes(notes, linked.blocks) : [];
    let fromRecorder = read
      ? { recorder: read.recorder, blocks: read.blocks, everyId: read.blocks.map((block) => block.id), skipped: read.skipped ?? [] }
      : linked && kept.length ? { recorder: linked.recorder, blocks: kept, everyId: linked.everyId, skipped: linked.skipped } : null;
    let text = (read ? read.text : notes).trim();
    // All of them, as read (before any are set aside below).
    const first = fromRecorder;
    // Recordings waiting beyond this read: counted by the recorder read, or
    // kept from the review this one reads again.
    const waitingBefore = read ? read.later ?? 0 : linked && kept.length ? linked.waiting : 0;
    // Until a new review lands, the one on screen keeps its link (which
    // recording each row came from, and those held), limited to the
    // recordings still in the box: closing after a failed read then settles
    // only what that review decided. A fresh read that failed keeps its
    // recordings; the rows on screen were of other notes, and go. `alone`:
    // the one recording a narrowed read failed on, the others set aside: the
    // box and the link are that one now.
    // Kept before the review runs, so a retry after a failed one is still these recordings.
    const keepLink = (alone: typeof fromRecorder = null, setAsideCount = 0) => {
      if ((read && first) || alone) {
        recorderReadRef.current = { ...(alone ?? first!), rowIds: new Map(), held: [], waiting: waitingBefore + setAsideCount };
        if (alone) setNotes(alone.blocks.map((block) => block.text).join('\n\n'));
        setRows([]);
        setSaved({});
        setPicker(null);
        setNewCases([]);
        return;
      }
      recorderReadRef.current = linked && kept.length
        ? { ...linked, blocks: kept, held: linked.held.filter((id) => kept.some((block) => block.id === id)) }
        : null;
    };
    if (text.length < 20) { keepLink(); setMessage({ ok: false, text: 'Paste a little more: there is not enough here to review.' }); return; }
    const opening = openingRef.current;
    const day = localDay();
    setToday(day);
    setMessage(null);
    setFailedRead(false);
    setPhase('finding');
    // The read in progress, for Cancel: what it would discard or read again.
    inFlightRef.current = { recorder: fromRecorder?.recorder ?? null, blocks: fromRecorder?.blocks ?? [] };
    // Fewer recordings are read only when the box is just the recordings:
    // notes typed beside them are never dropped.
    const onlyRecordings = Boolean(fromRecorder) && !notesBesides(text, fromRecorder!.blocks);
    const firstCount = fromRecorder?.blocks.length ?? 0;
    // Recordings set aside for the next read, and why; urgent items already
    // found in them, shown with this review (each tied to its own recording).
    const setAside: FieldyBlock[] = [];
    let narrowedFor: 'cap' | 'failed' = 'cap';
    // Find again after "Back to the notes": the urgent items carried with the
    // review on screen come back, still tied only to their set-aside recordings.
    const carriedBefore = !read && linked && kept.length ? linked.carried ?? [] : [];
    const carriedFrom = !read && linked && kept.length ? linked.carriedFrom ?? [] : [];
    let carried: { found: FoundItem; ids: string[] }[] = [...carriedBefore];
    // Extra reads, a couple at most, whatever they are for: never a loop of model calls.
    let extra = 0;
    try {
      const key = await getAnthropicKey(userId);
      if (!key) {
        if (opening === openingRef.current) { keepLink(); setKeyState('missing'); setPhase('paste'); }
        return;
      }
      let answer: Awaited<ReturnType<typeof requestDayReview>>;
      try {
        answer = await requestDayReview(text, day, key);
      } catch (error) {
        if (opening !== openingRef.current) return;
        // Several recordings that could not be reviewed together (it came
        // back incomplete, was turned down, took too long): the older half on
        // its own, down to one, the rest set aside for the next read; the
        // same oldest few never block the queue.
        let failure: unknown = error;
        let narrowed: typeof answer | null = null;
        while (!narrowed && onlyRecordings && failedForLength(failure) && extra < NARROWED_READS) {
          const fewer: FieldyBlock[] | null = olderHalf(fromRecorder!.blocks);
          if (!fewer) break;
          extra += 1;
          narrowedFor = 'failed';
          setAside.push(...fromRecorder!.blocks.slice(fewer.length));
          fromRecorder = { ...fromRecorder!, blocks: fewer, everyId: fewer.map((block) => block.id) };
          text = fewer.map((block) => block.text).join('\n\n');
          try {
            narrowed = await requestDayReview(text, day, key);
          } catch (again) {
            failure = again;
          }
          if (opening !== openingRef.current) return;
        }
        if (!narrowed) throw failure;
        answer = narrowed;
      }
      // Once per Find: the first read came back, or a narrowed retry did.
      countUse('day_review_run');
      if (opening !== openingRef.current) return;
      // Several recordings that held more than one review can list: the older
      // half is read again on its own (a few extra reads at most, down to
      // one recording), the rest wait for the next read.
      if (onlyRecordings) {
        for (; answer.truncated && extra < NARROWED_READS; extra += 1) {
          const fewer: FieldyBlock[] | null = olderHalf(fromRecorder!.blocks);
          if (!fewer) break;
          const fewerText = fewer.map((block) => block.text).join('\n\n');
          let narrowed;
          try {
            narrowed = await requestDayReview(fewerText, day, key);
          } catch {
            // That read failed (the day's cap, the network): the review
            // already in hand is shown, its recordings held for the next read.
            if (opening !== openingRef.current) return;
            break;
          }
          if (opening !== openingRef.current) return;
          const readNow = fromRecorder!.blocks;
          const dropped = readNow.slice(fewer.length);
          // What the wider review already found that is urgent, in those set aside, is kept.
          carried = [...carried, ...carriedUrgent(answer.items, dropped.map((block) => block.id),
            (item) => blocksFor(item.evidence, readNow).map((block) => block.id), carried.map((entry) => entry.found))];
          setAside.push(...dropped);
          fromRecorder = { ...fromRecorder!, blocks: fewer, everyId: fewer.map((block) => block.id) };
          text = fewerText;
          answer = narrowed;
        }
      }
      // Not those the narrowed review found again itself.
      const shownItems = answer.items;
      carried = carried.filter((entry) => !shownItems.some((item) => sameFinding(entry.found, item)));
      const carriedIds = new Map(carried.map((entry) => [entry.found, entry.ids]));
      const { truncated } = answer;
      const items = [...answer.items, ...carried.map((entry) => entry.found)];
      const blocks = fromRecorder?.blocks ?? null;
      // Items saved from these recordings in an earlier review are known again
      // (from those set aside too, for the urgent items shown from them).
      if (fromRecorder) {
        const ids = [...new Set([...fromRecorder.blocks.map((block) => block.id), ...carried.flatMap((entry) => entry.ids)])];
        const before = await savedFrom(fromRecorder.recorder, userId, ids).catch(() => [] as string[]);
        if (opening !== openingRef.current) return;
        for (const fingerprint of before) savedSignaturesRef.current.add(fingerprint);
      }
      const built = markSavedBefore(
        buildRows(items, workspaceRef.current, day, newUuid, blocks ? (found) => {
          const from = carriedIds.has(found) ? blocksFor(found.evidence, [...setAside, ...carriedFrom]) : blocksFor(found.evidence, blocks);
          return from.length === 1 ? { label: from[0].label, at: from[0].startTime } : null;
        } : undefined),
        savedSignaturesRef.current,
        workspaceRef.current,
      );
      // The box holds what this review read: those set aside come back on the next read.
      if (setAside.length) setNotes(text);
      setRows(built);
      // Rows are keyed by position: what was switched off in an earlier review is not this one's.
      switchedOffRef.current = new Set();
      setSaved({});
      setPicker(null);
      setPhase('review');
      let held: string[] = [];
      if (fromRecorder) {
        // An urgent item from a recording set aside is tied to that one: its
        // save is remembered there, and that recording is not settled here
        // (it is not one of this read's), so it is read in full next time.
        const rowIds = new Map(built.map((row) => [row.key, carriedIds.get(row.found) ?? blocksFor(row.found.evidence, fromRecorder!.blocks).map((block) => block.id)]));
        const { skipped } = fromRecorder;
        const blockIds = fromRecorder.blocks.map((block) => block.id);
        // The review stopped at its cap: what it left out may be in any of
        // its recordings, so they are read again next time (of one alone,
        // only when nothing was listed from it).
        held = recordingsHeld(blockIds, rowIds.values(), truncated);
        recorderReadRef.current = {
          ...fromRecorder, rowIds, held, waiting: waitingBefore + setAside.length, carried, carriedFrom: [...setAside, ...carriedFrom],
        };
        // Reviewed: one whose review had failed on its own is an ordinary recording again.
        void reviewCameBack(fromRecorder.recorder, userId, blockIds).catch(() => undefined);
        // A recording nothing was found in is done now (unless an item's
        // quote is in none of them: it could be from any; or the review
        // stopped at its cap); so is one with no text a day after it ended.
        const done = recordingsDoneOnRead(blockIds, rowIds.values(), truncated).concat(skipped);
        if (done.length) markReviewed(fromRecorder.recorder, done);
      } else {
        recorderReadRef.current = null;
      }
      const recorder = fromRecorder?.recorder ?? null;
      const parts: string[] = [];
      if (setAside.length && recorder) parts.push(narrowedMessage(firstCount, fromRecorder!.blocks.length, recorder, narrowedFor));
      if (!items.length) {
        parts.push(recorder
          ? `Nothing in ${setAside.length ? (fromRecorder!.blocks.length === 1 ? 'it' : 'them') : `your new ${recorder.name} ${recorder.noun}s`} needs to go into ReferralFit.`
          : 'Nothing in these notes needs to go into ReferralFit.');
      } else if (truncated) {
        const skippedToo = read?.skipped?.length ? ` ${read.skipped.length} with no summary or transcript a day after ending ${read.skipped.length === 1 ? 'was' : 'were'} skipped.` : '';
        parts.push(`${stoppedAtCapMessage(held.length, recorder, fromRecorder?.blocks.length ?? 0)}${skippedToo}`);
      } else if (read?.skipped?.length) {
        parts.push(`${read.skipped.length} ${read.skipped.length === 1 ? read.recorder.noun : `${read.recorder.noun}s`} had no summary or transcript a day after ${read.skipped.length === 1 ? 'it' : 'they'} ended and ${read.skipped.length === 1 ? 'was' : 'were'} skipped.`);
      }
      if (recorder) parts.push(carriedLine(carried.length, recorder));
      // Those waiting (beyond this read, or set aside above) are always said, beside any other line.
      if (recorder) parts.push(waitingLine(waitingBefore + setAside.length, recorder));
      const said = parts.filter(Boolean).join(' ');
      if (said) setMessage({ ok: true, text: said });
    } catch (error) {
      if (opening !== openingRef.current) return;
      // One recording that failed on its own (after the others were set
      // aside, or read alone): it is read alone from now on, only when
      // nothing newer waits, so it never blocks the queue; and it can be let go.
      // The phone giving up waiting on one alone is not held against it (failedForLength's `alone`).
      const alone = fromRecorder && onlyRecordings && fromRecorder.blocks.length === 1 && failedForLength(error, true) ? fromRecorder : null;
      if (alone) void rememberReviewFailed(alone.recorder, userId, alone.blocks[0].id).catch(() => undefined);
      if (alone && setAside.length) keepLink(alone, setAside.length);
      else keepLink();
      if (error instanceof ReviewUnavailableError && error.reason === 'key') setKeyState('missing');
      const recorder = recorderReadRef.current?.recorder ?? null;
      const parts = [error instanceof Error ? error.message : 'Review is unavailable right now.'];
      if (alone && recorder) parts.push(failedAloneLine(recorder));
      if (alone && setAside.length && recorder) parts.push(waitingLine(waitingBefore + setAside.length, recorder));
      setMessage({ ok: false, text: parts.join(' ') });
      // A recorder read that failed can be let go ("Done with these"), so one bad recording never stays stuck.
      setFailedRead(Boolean(recorderReadRef.current?.blocks.length));
      setPhase('paste');
    } finally {
      if (opening === openingRef.current) inFlightRef.current = null;
    }
  }

  // ─── The reminder's time ────────────────────────────────────────────────

  // Whether this phone lets ReferralFit send it: asked as the sheet opens and
  // each time the app comes back (from Settings, where it is turned on).
  useEffect(() => {
    if (!visible) return undefined;
    let current = true;
    const check = () => { void getNotificationPermissionState().then((permission) => { if (current) setRemindersAllowed(permission === 'authorized'); }); };
    check();
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'active') check(); });
    return () => { current = false; subscription.remove(); };
  }, [visible]);

  function changeReminder(next: string) {
    const opening = openingRef.current;
    const change = ++reminderChangeRef.current;
    setReminder(next);
    reminderSaveRef.current = reminderSaveRef.current
      .then(() => saveDayReviewReminder(userId, next))
      .catch(async () => {
        // Not saved: show what is really stored, and say so (unless a later
        // tap is still being saved; its own result is the one shown).
        const stored = await loadDayReviewReminder(userId);
        if (opening !== openingRef.current || change !== reminderChangeRef.current) return;
        setReminder(stored);
        setMessage({ ok: false, text: 'The reminder time could not be saved on this phone. Try again.' });
      });
  }

  // ─── Recorders (Fieldy, Plaud) ───────────────────────────────────────────

  // In a browser the page goes to Fieldy's sign-in and comes back (App.tsx
  // finishes it): said first, with where the sign-in is kept, as for the
  // Anthropic key (this browser, or only this tab).
  function connectAsking(recorder: Recorder) {
    if (!IS_WEB) { void connect(recorder); return; }
    if (busy || recorders[recorder.id].state === 'busy') return;
    const boxNote = notes.trim() ? ' What is in the box now is not kept: copy it first if you need it.' : '';
    Alert.alert(
      `Connect ${recorder.name}`,
      `This page goes to ${recorder.name} for you to sign in, then comes back here.${boxNote} Keep the ${recorder.name} sign-in in this browser, or only in this tab until it closes? Either way it is removed when you sign out.`,
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Only this tab', onPress: () => { void connect(recorder, { tabOnly: true }); } },
        { text: 'This browser', onPress: () => { void connect(recorder); } },
      ],
    );
  }

  async function connect(recorder: Recorder, options: { tabOnly?: boolean } = {}) {
    if (busy || recorders[recorder.id].state === 'busy') return;
    const opening = openingRef.current;
    setRecorder(recorder.id, (current) => ({ ...current, state: 'busy' }));
    setMessage(null);
    try {
      const status = await connectRecorder(recorder, userId, options);
      countUse('recorder_connected');
      if (opening !== openingRef.current) return;
      setRecorder(recorder.id, { state: 'on', email: status.email });
      onRecordersChanged?.();
      setMessage({ ok: true, text: status.email ? `${recorder.name} is connected (${status.email}).` : `${recorder.name} is connected.` });
    } catch (error) {
      if (opening !== openingRef.current) return;
      setRecorder(recorder.id, { state: 'off', email: '' });
      if (!(error instanceof FieldyError && error.reason === 'cancelled')) {
        setMessage({ ok: false, text: error instanceof Error ? error.message : `${recorder.name} could not connect right now.` });
      }
    }
  }

  function disconnect(recorder: Recorder) {
    if (busy || recorders[recorder.id].state !== 'on') return;
    Alert.alert(`Disconnect ${recorder.name}?`, `ReferralFit stops reading your ${recorder.name} ${recorder.noun}s, and its access is removed at ${recorder.name}. Nothing already saved in ReferralFit changes.`, [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Disconnect',
        style: 'destructive',
        onPress: () => {
          setRecorder(recorder.id, (current) => ({ ...current, state: 'leaving' }));
          void disconnectRecorder(recorder, userId).finally(() => {
            setRecorder(recorder.id, { state: 'off', email: '' });
            onRecordersChanged?.();
          });
        },
      },
    ]);
  }

  /** The recordings since the last read, straight into the review. */
  async function readRecorder(recorder: Recorder, opening = openingRef.current, otherwise?: Recorder) {
    if (savingRef.current) return;
    setMessage(null);
    setFailedRead(false);
    setPhase('finding');
    // Being fetched: Cancel closes plainly (the box is replaced by them).
    inFlightRef.current = { recorder, blocks: [] };
    let read;
    try {
      read = await readNewRecordings(recorder, userId);
      // Counted afresh as they are read: the count this review lowers is
      // then the one that matches what it read (a recording may have
      // arrived since the last count).
      onRecordersChanged?.();
    } catch (error) {
      if (opening !== openingRef.current) return;
      inFlightRef.current = null;
      setPhase('paste');
      if (error instanceof FieldyError && error.reason === 'disconnected') {
        setRecorder(recorder.id, { state: 'off', email: '' });
        // Its count and the reminder go with it, now, not at the next recount.
        onRecordersChanged?.();
      }
      setMessage({ ok: false, text: error instanceof Error ? error.message : `${recorder.name} could not be read right now.` });
      return;
    }
    if (opening !== openingRef.current) return;
    if (!read.blocks.length) {
      inFlightRef.current = null;
      setPhase('paste');
      if (read.skipped.length) markReviewed(recorder, read.skipped);
      if (otherwise && !read.later) { await readRecorder(otherwise, opening); return; }
      setMessage({
        ok: true,
        text: read.later
          ? `${recorder.name} is still writing the summary of your latest ${recorder.noun}. Try again in a little while.`
          : read.skipped.length
            ? `${read.skipped.length} ${recorder.noun}${read.skipped.length === 1 ? '' : 's'} had no summary or transcript a day after ending and ${read.skipped.length === 1 ? 'was' : 'were'} skipped. Nothing else is new.`
            : `No new ${recorder.name} ${recorder.noun}s since the last review.`,
      });
      return;
    }
    setNotes(read.text);
    // The review says how many more wait, beside anything else it says.
    await find({ recorder, text: read.text, blocks: read.blocks, skipped: read.skipped, later: read.later });
  }

  // Reading puts the recordings in the box: notes typed or pasted there (or
  // a recording edited there) are not replaced without asking.
  function readRecorderAsking(recorder: Recorder) {
    const linked = recorderReadRef.current;
    const typed = linked ? notesBesides(notes, blocksInNotes(notes, linked.blocks)) : notes.trim();
    if (!typed) { void readRecorder(recorder); return; }
    Alert.alert(`Read your ${recorder.name} ${recorder.noun}s instead?`, `Your ${recorder.noun}s replace the notes in the box. Review those notes first if you want to keep them.`, [
      { text: 'Keep my notes', style: 'cancel' },
      { text: `Read ${recorder.name}`, onPress: () => { void readRecorder(recorder); } },
    ]);
  }

  // The practitioner is done with these recordings (nothing to save, or the
  // review could not be read): they are not read again.
  function markAllReviewed() {
    const read = recorderReadRef.current;
    if (!read || busy) return;
    const { recorder, blocks, held } = read;
    // Said plainly when the review stopped at its cap: some were not read in full.
    const partly = held.length
      ? ` This review stopped at 20 items, so ${held.length === 1 ? `one ${recorder.noun} was` : `${held.length} ${recorder.noun}s were`} not read in full.`
      : '';
    Alert.alert(`Done with these ${recorder.noun}s?`, `ReferralFit will not read these ${blocks.length} ${recorder.name} ${blocks.length === 1 ? recorder.noun : `${recorder.noun}s`} again. Anything you have not saved from them is not saved.${partly}`, [
      { text: 'Keep reviewing', style: 'cancel' },
      {
        text: 'Done with them',
        onPress: () => {
          markReviewed(recorder, blocks.map((block) => block.id));
          finish();
        },
      },
    ]);
  }

  // A recorder read that failed (incomplete, turned down, too slow, or
  // anything else): its recordings can be let go, so a recording that never
  // reviews does not stay in the box and the count for good.
  function doneWithUnread() {
    const read = recorderReadRef.current;
    if (!read || busy || !read.blocks.length) return;
    const opening = openingRef.current;
    const { recorder, blocks } = read;
    const one = blocks.length === 1;
    const noun = one ? recorder.noun : `${recorder.noun}s`;
    Alert.alert(`Done with ${one ? 'this' : `these ${blocks.length}`} ${recorder.name} ${noun}?`,
      `ReferralFit will not offer ${one ? 'it' : 'them'} again. ${one ? 'It' : 'They'} could not be reviewed this time: anything not saved from ${one ? 'it' : 'them'} yet is not saved, so add what you need by hand.`, [
        { text: one ? 'Keep it' : 'Keep them', style: 'cancel' },
        {
          text: `Done with ${one ? 'it' : 'them'}`,
          style: 'destructive',
          onPress: () => {
            if (opening !== openingRef.current || recorderReadRef.current !== read) return;
            markReviewed(recorder, blocks.map((block) => block.id));
            recorderReadRef.current = null;
            setFailedRead(false);
            setRows([]);
            setSaved({});
            setPicker(null);
            setNewCases([]);
            // The recordings leave the box; notes typed beside them stay.
            setNotes((current) => blocks.reduce((rest, block) => rest.split(block.text).join(''), current).replace(/\n{3,}/g, '\n\n').trim());
            const waits = waitingLine(read.waiting, recorder);
            setMessage({ ok: true, text: `ReferralFit will not offer ${one ? 'it' : 'them'} again.${waits ? ` ${waits}` : ''}` });
          },
        },
      ]);
  }

  // Everything in this review is decided and more recordings wait (set
  // aside by a narrowed read, or beyond this one): the next read, now, in
  // this opening. What was decided here is settled first (and written
  // before the next read looks), so it is never read twice; what this
  // opening saved stays known.
  async function readNext() {
    const read = recorderReadRef.current;
    if (!read || busy || savingRef.current) return;
    // Never past an undecided row: it would hold every recording of this read.
    if (!rows.every((row) => rowDecided(row, saved))) return;
    const opening = openingRef.current;
    const done = recordingsDone(saved, rows);
    setMessage(null);
    setPhase('finding');
    inFlightRef.current = { recorder: read.recorder, blocks: [] };
    if (done.length) {
      await markReviewed(read.recorder, done);
      if (opening !== openingRef.current) return;
    }
    recorderReadRef.current = null;
    switchedOffRef.current = new Set();
    setRows([]);
    setSaved({});
    setPicker(null);
    setNewCases([]);
    setCaseDraft(null);
    setNotes('');
    await readRecorder(read.recorder, opening);
  }

  // An edit to a row clears the reason its last save failed.
  function updateRow(key: string, change: (row: ReviewRow) => ReviewRow) {
    if (locked) return;
    setRows((current) => current.map((row) => (row.key === key ? change(row) : row)));
    setSaved((current) => {
      if (!current[key] || current[key].saved) return current;
      const next = { ...current };
      delete next[key];
      return next;
    });
  }

  function patch(key: string, change: Partial<ReviewRow>) {
    updateRow(key, (row) => ({ ...row, ...change }));
  }

  function partnerLabel(id: string): string {
    const partner = partners.find((item) => item.id === id);
    return partner ? partner.organization || partner.name : 'A partner';
  }

  function licenseNoteFor(row: ReviewRow): string {
    if (row.kind !== 'referral' || row.direction !== 'sent' || !row.partnerId) return '';
    const concern = licenseConcernFor(row.partnerId);
    return concern ? licenseOverrideNote(partnerLabel(row.partnerId), concern, 'refer') : '';
  }

  async function approve() {
    if (savingRef.current || busy || !ready.length) return;
    savingRef.current = true;
    const opening = openingRef.current;
    setPhase('saving');
    setMessage(null);
    const results: Record<string, SaveResult> = { ...saved };
    const order = saveOrder(ready);
    const dueTime = leadDueTime(leadResponseMinutes);
    // The day as it is now: a review found before midnight and approved after
    // dates a new lead's first call (and a referral) today, not yesterday.
    const day = localDay();
    if (day !== today) setToday(day);
    let any = false;
    // New cases made in this review, created first: only those a row being
    // saved is on, and each once (a retry sends the same id; a repeat that
    // already landed is taken as done).
    const caseProblems = new Map<string, string>();
    const known = new Set(workspace.cases.map((record) => record.id));
    for (const pending of newCases) {
      if (known.has(pending.id) || !order.some((row) => row.caseId === pending.id)) continue;
      const at = new Date().toISOString();
      const record: CaseRecord = {
        id: pending.id, title: pending.title, status: 'inquiry', summary: '', leadSource: 'Unspecified', leadSourceDetail: '',
        lostReason: '', stageChangedAt: at, paymentStatus: 'none', quotedAmount: null, paidAmount: 0, createdAt: at, updatedAt: at,
      };
      const contact: CaseContact | null = pending.contact ? {
        id: newUuid(), caseId: pending.id, name: pending.contact.name.slice(0, 120),
        relationship: pending.contact.about ? leadCallerRelationship(pending.contact.about) : '',
        phone: pending.contact.phone, email: pending.contact.email, isPrimary: true, note: '',
      } : null;
      // No first call (the conversation in the notes was it), but never no
      // next step: unless a follow-up in this review goes on the case, a
      // follow-up in 48 hours, as the app's own new cases get.
      const hasNextStep = order.some((row) => row.kind === 'follow_up' && row.caseId === pending.id);
      const nextStep = hasNextStep ? null : initialCaseFollowUp(newUuid(), { ...record, status: 'consult' }, new Date());
      try {
        await createCaseBundle(record, contact, nextStep, userId);
        any = true;
      } catch (error) {
        caseProblems.set(pending.id, `The new case “${pending.title}” could not be created${error instanceof Error && error.message ? `: ${error.message}` : ''}. Try Approve again.`);
      }
      if (opening !== openingRef.current) break;
    }
    try {
      // One at a time: new leads first, then what may go on their cases.
      for (const row of order) {
        if (opening !== openingRef.current) break;
        const caseProblem = row.caseId ? caseProblems.get(row.caseId) : undefined;
        if (caseProblem) {
          results[row.key] = { saved: false, message: caseProblem };
          continue;
        }
        const lead = leadFor(row, rows);
        if (lead && !results[lead.key]?.saved) {
          results[row.key] = { saved: false, message: 'This saves once the new lead above is saved.' };
          continue;
        }
        const result = await saveReviewRow(row, userId, { today: day, leadDueTime: dueTime, licenseNote: licenseNoteFor(row) });
        results[row.key] = result;
        if (result.saved) {
          any = true;
          savedCountRef.current += 1;
          const signatures = laterSignatures(row);
          for (const signature of signatures) savedSignaturesRef.current.add(signature);
          // Kept with each recording it came from (every one in this read when
          // its quote is in none), for when that recording is read again.
          // Remembered at once, row by row: if the app is closed or killed
          // part way through, what was saved is still known next time.
          const read = recorderReadRef.current;
          if (read) {
            const from = read.rowIds.get(row.key)?.length ? read.rowIds.get(row.key)! : read.everyId;
            const hashes = signatures.map(signatureHash);
            await rememberSaved(read.recorder, userId, Object.fromEntries(from.map((id) => [id, hashes]))).catch(() => undefined);
          }
        }
        if (opening !== openingRef.current) break;
      }
    } finally {
      savingRef.current = false;
    }
    if (any) onSaved();
    if (any) countUse('day_review_approved');
    settleRecordings(results, rows);
    if (opening !== openingRef.current) return;
    setSaved(results);
    const failed = order.filter((row) => !results[row.key]?.saved);
    const savedKinds = order.filter((row) => results[row.key]?.saved).map((row) => row.kind);
    const notesToAct = order.filter((row) => results[row.key]?.saved && results[row.key].message).length;
    const extra = notesToAct ? ` ${notesToAct} ${notesToAct === 1 ? 'needs' : 'need'} a step by hand; see the row.` : '';
    // "Saved: …" only when something was (never "Saved: Nothing to add.").
    const savedText = savedLine(savedKinds);
    if (failed.length) {
      setPhase('review');
      setMessage({ ok: false, text: `${failed.length} could not be saved; see the rows.${savedText ? ` ${savedText}` : ''}${extra}` });
    } else if (rows.some((row) => !results[row.key]?.saved && row.include)) {
      setPhase('review');
      setMessage({ ok: true, text: `${savedText ? `${savedText} ` : ''}The rest still need a choice.${extra}` });
    } else {
      setPhase('done');
      setMessage({ ok: true, text: savedText ? `${savedText}${extra}` : `Nothing new was saved.${extra}` });
    }
  }

  // ─── Rows ───────────────────────────────────────────────────────────────

  // A case for a family not in ReferralFit yet: chosen for this row now,
  // created at Approve (nothing is saved before), and offered to the other
  // rows of this review like any case.
  function addNewCase(key: string, title: string) {
    const name = title.trim().slice(0, 120);
    if (!name) return;
    // A case of that name already in ReferralFit (or a new lead's above): that one, not a second.
    const existing = view.cases.find((record) => record.status !== NEW_CASE_STATUS && !CLOSED_STATUSES.has(record.status) && comparable(record.title) === comparable(name));
    const closed = view.cases.find((record) => CLOSED_STATUSES.has(record.status) && comparable(record.title) === comparable(name));
    if (!existing && closed) {
      setMessage({ ok: false, text: `“${closed.title}” is a closed case. Reopen it on Cases, or give the new case another name.` });
      return;
    }
    if (existing) {
      updateRow(key, (current) => chooseCase(current, existing.id, view));
      setCaseDraft(null);
      setMessage({ ok: true, text: `“${existing.title}” is already a case, so the row is on it.` });
      return;
    }
    const same = newCases.find((item) => comparable(item.title) === comparable(name));
    // The person the notes name (with their phone or email) becomes the
    // case's contact, as a new lead's caller does.
    // Only when that person is the family: a follow-up about a professional,
    // or a referral (whose phone is often the program's), gives none.
    const row = rows.find((item) => item.key === key);
    const source = row && (row.kind === 'case_note' || (row.kind === 'follow_up' && row.found.regarding === 'family' && !row.found.organization)) ? row.found : undefined;
    const contact = source && source.personName.trim() && (source.phone || source.email)
      ? { name: source.personName.trim(), phone: source.phone, email: source.email, about: source.aboutRelationship }
      : undefined;
    const pending: PendingCase = same ?? { id: newUuid(), title: name, contact };
    const next = same ? newCases : [...newCases, pending];
    if (!same) setNewCases(next);
    const withIt = withPendingCases(view, next);
    updateRow(key, (current) => chooseCase(current, pending.id, withIt));
    setCaseDraft(null);
  }

  function renderChoices(row: ReviewRow, what: 'case' | 'partner') {
    const ids = what === 'case' ? row.caseChoices : row.partnerChoices;
    const chosen = what === 'case' ? row.caseId : row.partnerId;
    const unsure = what === 'case' ? row.caseUnsure : row.partnerUnsure;
    const open = picker?.key === row.key && picker.what === what;
    const query = open ? comparable(picker!.query) : '';
    const searched = open && query
      ? (what === 'case'
        ? view.cases.filter((record) => record.id !== row.ids.caseId && comparable(record.title).includes(query)).map((record) => record.id)
        : partners.filter((partner) => comparable(`${partner.organization} ${partner.name}`).includes(query)).map((partner) => partner.id)
      ).slice(0, 8)
      : [];
    const shown = [...new Set([...(chosen ? [chosen] : []), ...ids, ...searched])];
    const label = (id: string) => (what === 'case' ? caseLabel(view, id) : partnerLabel(id));
    const noun = what === 'case' ? 'case' : 'partner';
    return (
      <View style={styles.choices}>
        <Text style={styles.label}>{row.kind === 'new_partner' ? 'ALREADY IN YOUR NETWORK?' : what === 'case' ? 'CASE' : 'PARTNER'}</Text>
        <View style={styles.pillRow}>
          {shown.map((id) => {
            const on = id === chosen;
            return (
              <TouchableOpacity
                key={id}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${on ? 'Chosen' : 'Choose'} ${noun}: ${label(id)}`}
                onPress={() => updateRow(row.key, (current) => (what === 'case'
                  ? chooseCase(current, on ? null : id, view)
                  : choosePartner(current, on ? null : id)))}
                style={[styles.pill, on && styles.pillOn]}
              >
                <Text style={[styles.pillText, on && styles.pillTextOn]} numberOfLines={1}>{label(id)}</Text>
              </TouchableOpacity>
            );
          })}
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={open ? `Done finding a ${noun}` : `Find another ${noun}`}
            onPress={() => { setCaseDraft(null); setPicker(open ? null : { key: row.key, what, query: '' }); }}
            style={styles.pill}
          >
            <Text style={styles.pillText}>{open ? 'Done' : `Find another ${noun}`}</Text>
          </TouchableOpacity>
          {what === 'case' && row.kind !== 'new_lead' && caseDraft?.key !== row.key ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="New case: make a case for this family"
              onPress={() => { setPicker(null); setCaseDraft({ key: row.key, title: suggestedCaseTitle(row) }); }}
              style={styles.pill}
            >
              <Text style={styles.pillText}>+ New case</Text>
            </TouchableOpacity>
          ) : null}
        </View>
        {what === 'case' && caseDraft?.key === row.key ? (
          <View style={styles.newCaseForm}>
            <Text style={styles.hint}>Name the new case (the family name and who it is about works well). It is created when you approve this row.</Text>
            <TextInput
              value={caseDraft.title}
              onChangeText={(value) => setCaseDraft({ key: row.key, title: value })}
              maxLength={120}
              returnKeyType="done"
              onSubmitEditing={() => { if (caseDraft.title.trim()) addNewCase(row.key, caseDraft.title); }}
              placeholder="Case name, e.g. Rivera family — son Luis"
              placeholderTextColor={COLORS.gray}
              accessibilityLabel="New case name"
              autoFocus
              style={styles.input}
            />
            <View style={styles.pillRow}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityState={{ disabled: !caseDraft.title.trim() }}
                disabled={!caseDraft.title.trim()}
                onPress={() => addNewCase(row.key, caseDraft.title)}
                style={[styles.pill, styles.pillOn, !caseDraft.title.trim() && styles.off]}
              >
                <Text style={[styles.pillText, styles.pillTextOn]}>Use this new case</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityRole="button" onPress={() => setCaseDraft(null)} style={styles.pill}>
                <Text style={styles.pillText}>Cancel</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : null}
        {chosen && unsure ? (
          <View style={styles.confirmRow}>
            <Text style={[styles.hint, styles.flex]}>Matched by name only. Is this the right {noun}?</Text>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`Yes, ${label(chosen)} is the right ${noun}`}
              onPress={() => patch(row.key, what === 'case' ? { caseUnsure: false } : { partnerUnsure: false })}
              style={styles.confirmButton}
            >
              <Text style={styles.confirmButtonText}>Yes, this {noun}</Text>
            </TouchableOpacity>
          </View>
        ) : null}
        {open ? (
          <TextInput
            value={picker!.query}
            onChangeText={(value) => setPicker({ key: row.key, what, query: value })}
            placeholder={what === 'case' ? 'Search cases' : 'Search partners'}
            placeholderTextColor={COLORS.gray}
            accessibilityLabel={what === 'case' ? 'Search cases' : 'Search partners'}
            autoFocus
            style={styles.input}
          />
        ) : null}
      </View>
    );
  }

  function renderKindSwitch(row: ReviewRow) {
    const kinds = kindChoices(row);
    if (!kinds.length) return null;
    return (
      <View style={styles.pillRow}>
        {kinds.map((kind) => {
          const on = row.kind === kind;
          return (
            <TouchableOpacity
              key={kind}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}
              accessibilityLabel={`Save as: ${SWITCH_LABEL[kind] || KIND_LABEL[kind]}`}
              onPress={() => updateRow(row.key, (current) => switchKind(current, kind))}
              style={[styles.pill, on && styles.pillOn]}
            >
              <Text style={[styles.pillText, on && styles.pillTextOn]}>{SWITCH_LABEL[kind] || KIND_LABEL[kind]}</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    );
  }

  function renderLicense(row: ReviewRow) {
    if (row.kind !== 'referral' || row.direction !== 'sent' || !row.partnerId) return null;
    const concern = licenseConcernFor(row.partnerId);
    if (!concern) return null;
    const prompt = licenseConcernAlert(partnerLabel(row.partnerId), concern, 'refer');
    const confirmed = row.licenseConfirmed === row.partnerId;
    return (
      <View style={styles.urgent} accessibilityRole="alert">
        <Text style={styles.urgentText}>{prompt.message}</Text>
        {confirmed ? (
          <Text style={styles.urgentText}>You chose to go ahead. That is noted on the referral.</Text>
        ) : (
          <TouchableOpacity accessibilityRole="button" onPress={() => patch(row.key, { licenseConfirmed: row.partnerId })} style={styles.confirmButton}>
            <Text style={styles.confirmButtonText}>{prompt.proceed}</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  function renderRow(row: ReviewRow) {
    const result = saved[row.key];
    const done = result?.saved === true;
    const readOnly = done || locked;
    const problem = rowProblem(row, context);
    const found = row.found;
    const edit = !readOnly && row.include;
    const showCase = row.kind === 'case_note' || row.kind === 'follow_up' || row.kind === 'referral';
    const showPartner = row.kind === 'partner_note' || row.kind === 'referral' || row.kind === 'follow_up'
      || (row.kind === 'new_partner' && row.partnerChoices.length > 0);
    return (
      <View key={row.key} style={[styles.row, (!row.include || done) && styles.rowOff]}>
        <View style={styles.rowTop}>
          <View style={styles.flex}>
            <Text style={styles.kind}>{KIND_LABEL[row.kind].toUpperCase()}{found.urgent ? ' · URGENT' : ''}</Text>
            <Text style={styles.destination}>{destination(row, view)}</Text>
          </View>
          {done ? <Text style={styles.savedTag}>Saved</Text> : readOnly ? (
            <Text style={styles.offTag}>{row.include ? '' : 'Skipped'}</Text>
          ) : (
            <Switch
              accessibilityLabel={`Include this ${KIND_LABEL[row.kind].toLowerCase()}`}
              value={row.include}
              onValueChange={(include) => {
                if (include) switchedOffRef.current.delete(row.key);
                else switchedOffRef.current.add(row.key);
                patch(row.key, { include });
              }}
              trackColor={{ true: COLORS.forest }}
            />
          )}
        </View>

        {found.urgent && !done ? (
          <View style={styles.urgent} accessibilityRole="alert">
            <Text style={styles.urgentText}>Someone may be in danger. If so, call 911. For a mental-health crisis, call or text 988.</Text>
          </View>
        ) : null}

        {edit ? renderKindSwitch(row) : null}

        {readOnly ? <Text style={styles.body}>{row.text}</Text> : (
          <TextInput
            value={row.text}
            onChangeText={(value) => patch(row.key, { text: value })}
            multiline
            accessibilityLabel={row.kind === 'follow_up' ? 'Task' : 'Note'}
            style={[styles.input, styles.inputMultiline]}
          />
        )}

        {edit && row.kind === 'new_lead' ? (
          <View style={styles.fields}>
            <Text style={styles.fieldLabel}>CALLER</Text>
            <TextInput value={row.callerName} onChangeText={(value) => patch(row.key, { callerName: value })} placeholder="Caller's name" placeholderTextColor={COLORS.gray} accessibilityLabel="Caller's name" style={styles.input} />
            <Text style={styles.fieldLabel}>PHONE</Text>
            <TextInput value={row.phone} onChangeText={(value) => patch(row.key, { phone: value })} placeholder="Required" placeholderTextColor={COLORS.gray} keyboardType="phone-pad" maxLength={40} accessibilityLabel="Phone" style={styles.input} />
            <Text style={styles.fieldLabel}>EMAIL</Text>
            <TextInput value={row.email} onChangeText={(value) => patch(row.key, { email: value })} placeholder="Optional" placeholderTextColor={COLORS.gray} keyboardType="email-address" autoCapitalize="none" accessibilityLabel="Email" style={styles.input} />
            <View style={styles.fieldRow}>
              <View style={styles.flex}>
                <Text style={styles.fieldLabel}>CALLING ABOUT</Text>
                <TextInput value={row.aboutRelationship} onChangeText={(value) => patch(row.key, { aboutRelationship: value })} placeholder="son, wife, self" placeholderTextColor={COLORS.gray} accessibilityLabel="Calling about" style={styles.input} />
              </View>
              <View style={styles.flex}>
                <Text style={styles.fieldLabel}>THEIR FIRST NAME</Text>
                <TextInput value={row.aboutFirstName} onChangeText={(value) => patch(row.key, { aboutFirstName: value })} placeholder="Optional" placeholderTextColor={COLORS.gray} accessibilityLabel="Their first name" style={styles.input} />
              </View>
            </View>
          </View>
        ) : null}

        {edit && row.kind === 'referral' ? (
          <View style={styles.choices}>
            <Text style={styles.label}>WHICH WAY</Text>
            <View style={styles.pillRow}>
              {([['sent', 'You referred them'], ['received', 'Referred to you']] as const).map(([direction, text]) => {
                const on = row.direction === direction;
                return (
                  <TouchableOpacity key={direction} accessibilityRole="button" accessibilityState={{ selected: on }} onPress={() => patch(row.key, { direction })} style={[styles.pill, on && styles.pillOn]}>
                    <Text style={[styles.pillText, on && styles.pillTextOn]}>{text}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
          </View>
        ) : null}

        {edit && showCase ? renderChoices(row, 'case') : null}
        {edit && showPartner ? renderChoices(row, 'partner') : null}

        {edit && row.kind === 'follow_up' && (row.caseChoices.length > 0 || row.partnerChoices.length > 0) ? (
          <View style={styles.pillRow}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ selected: row.noLink }}
              accessibilityLabel="Not linked to a case or partner"
              onPress={() => patch(row.key, row.noLink ? { noLink: false } : { noLink: true, caseId: null, partnerId: null, caseUnsure: false, partnerUnsure: false })}
              style={[styles.pill, row.noLink && styles.pillOn]}
            >
              <Text style={[styles.pillText, row.noLink && styles.pillTextOn]}>Not linked</Text>
            </TouchableOpacity>
          </View>
        ) : null}

        {edit && row.kind === 'follow_up' ? (
          <View style={styles.choices}>
            <Text style={styles.label}>DUE</Text>
            <View style={styles.pillRow}>
              {[...new Set([today, addDays(today, 1), ...(found.dueDate ? [found.dueDate] : [])])].map((day) => {
                const on = row.dueOn === day;
                const label = day === today ? 'Today' : day === addDays(today, 1) ? 'Tomorrow' : day;
                return (
                  <TouchableOpacity key={day} accessibilityRole="button" accessibilityState={{ selected: on }} accessibilityLabel={`Due ${label}`} onPress={() => patch(row.key, { dueOn: day })} style={[styles.pill, on && styles.pillOn]}>
                    <Text style={[styles.pillText, on && styles.pillTextOn]}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <TextInput value={row.dueOn} onChangeText={(value) => patch(row.key, { dueOn: value.trim() })} placeholder="YYYY-MM-DD" placeholderTextColor={COLORS.gray} accessibilityLabel="Due date, year month day" maxLength={10} style={styles.input} />
          </View>
        ) : null}

        {edit && row.kind === 'referral' ? (
          <View style={styles.choices}>
            <Text style={styles.label}>CLIENT LABEL</Text>
            <TextInput value={row.clientLabel} onChangeText={(value) => patch(row.key, { clientLabel: value })} placeholder="Initials or a private label" placeholderTextColor={COLORS.gray} accessibilityLabel="Client label, initials or a private label" maxLength={120} style={styles.input} />
            <Text style={styles.hint}>The referral history stays de-identified: use initials or a private label, not a name.</Text>
          </View>
        ) : null}

        {edit ? renderLicense(row) : null}

        {edit && row.kind === 'new_partner' && row.candidate ? (
          <View style={styles.choices}>
            <Text style={styles.body}>{[row.candidate.organization, row.candidate.name !== row.candidate.organization ? row.candidate.name : '', row.candidate.phone, row.candidate.email].filter(Boolean).join(' · ')}</Text>
            {row.candidate.useListing && row.candidate.match ? null : (
              <View style={styles.pillRow}>
                {IMPORT_TYPES.map((type: ImportType) => {
                  const on = row.candidate!.types.includes(type);
                  return (
                    <TouchableOpacity
                      key={type}
                      accessibilityRole="button"
                      accessibilityState={{ selected: on }}
                      onPress={() => updateRow(row.key, (current) => (current.candidate
                        ? { ...current, candidate: { ...current.candidate, types: on ? current.candidate.types.filter((item) => item !== type) : [...current.candidate.types, type] } }
                        : current))}
                      style={[styles.pill, on && styles.pillOn]}
                    >
                      <Text style={[styles.pillText, on && styles.pillTextOn]}>{type}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            )}
          </View>
        ) : null}

        {found.evidence ? <Text style={styles.quote}>“{found.evidence}”</Text> : null}
        {row.source ? <Text style={styles.hint}>{row.source}</Text> : null}
        {row.hint && !done ? <Text style={styles.hint}>{row.hint}</Text> : null}
        {result?.message ? <Text style={result.saved ? styles.hint : styles.problem}>{result.message}</Text> : null}
        {!readOnly && row.include && problem && !result ? <Text style={styles.problem}>{problem}</Text> : null}
      </View>
    );
  }

  // ─── Screens ────────────────────────────────────────────────────────────

  const keyMissing = keyState === 'missing' || !aiKeysSupported;

  // "Read the next N now": everything in this review is decided and more of
  // its recorder's recordings wait. Only on a tap: never a read by itself.
  // Only once every row is decided, on Done as on the review (an undecided
  // row would hold every recording, and the same ones would be read again).
  // Recordings held by a review that stopped at its cap are read again first:
  // the button says so.
  const nextRead = recorderReadRef.current;
  const allDecided = rows.every((row) => rowDecided(row, saved));
  const heldCount = nextRead ? nextRead.held.length : 0;
  const nextCount = nextRead && (nextRead.waiting > 0 || heldCount > 0) && (phase === 'done' || phase === 'review') && allDecided
    ? Math.min(nextRead.waiting + heldCount, RECORDINGS_PER_REVIEW) : 0;
  // What the read takes, by name: the held ones first (the oldest), then the next waiting, up to RECORDINGS_PER_REVIEW.
  const nextLabel = !nextRead || !nextCount ? '' : nextReadLabel(heldCount, nextRead.waiting, nextRead.recorder.noun);
  const nextButton = nextRead && nextCount ? (
    <TouchableOpacity accessibilityRole="button" onPress={() => { void readNext(); }} style={[styles.secondaryButton, styles.nextButton]}>
      <Text style={styles.secondaryButtonText}>{nextLabel}</Text>
    </TouchableOpacity>
  ) : null;
  // A long transcript's next part, once this review is done with (as the recorder's next read).
  const nextPartButton = importQueue && (phase === 'done' || (phase === 'review' && allDecided)) ? (
    <TouchableOpacity accessibilityRole="button" onPress={readNextPart} style={[styles.secondaryButton, styles.nextButton]}>
      <Text style={styles.secondaryButtonText}>{partButtonLabel(importQueue)}</Text>
    </TouchableOpacity>
  ) : null;
  // After a failed recorder read: let its recordings go.
  const unread = failedRead && phase === 'paste' ? recorderReadRef.current : null;

  const pasteScreen = (
    <View>
      <Text style={styles.intro}>
        {shareToAppSupported || voice.supported
          ? 'Paste notes from your day, choose a transcript or recording from any recorder, share them here from another app (a text thread, an email, a note), or record a voice note after a call. ReferralFit finds new leads, notes, follow-ups and referrals, and you approve each one before anything is saved.'
          : filePickingSupported
            ? 'Paste notes from your day (a summary from Fieldy or Plaud, or your own call notes), or choose a transcript file from any recorder. ReferralFit finds new leads, notes, follow-ups and referrals, and you approve each one before anything is saved.'
            : 'Paste notes from your day: a summary from Fieldy or Plaud, or your own call notes. ReferralFit finds new leads, notes, follow-ups and referrals, and you approve each one before anything is saved.'}
      </Text>
      {fieldySupported || IS_WEB ? RECORDERS.map((recorder) => {
        const status = recorders[recorder.id];
        // Without a key there is nothing to read with, but a connected recorder can always be disconnected.
        if (keyMissing && status.state !== 'on' && status.state !== 'leaving') return null;
        // In a browser: Plaud is phone-only (its server refuses browser
        // pages); Fieldy says "soon" until the web client is registered.
        const onWeb = IS_WEB ? recorderOnWeb(recorder) : 'ready';
        if (onWeb !== 'ready' && status.state !== 'on' && status.state !== 'leaving') {
          return (
            <View key={recorder.id} style={styles.fieldyCard}>
              <Text style={styles.label}>{recorder.name.toUpperCase()}</Text>
              <Text style={styles.hint}>
                {onWeb === 'phone'
                  ? `${recorder.name} connects in the iPhone app.`
                  : `${recorder.name} connects in the browser soon. For now, connect it in the ReferralFit app on your iPhone, or paste its summary here.`}
              </Text>
            </View>
          );
        }
        return (
          <View key={recorder.id} style={styles.fieldyCard}>
            <Text style={styles.label}>{recorder.name.toUpperCase()}</Text>
            {status.state === 'on' ? (
              <>
                <Text style={styles.hint}>Connected{status.email ? ` as ${status.email}` : ''}. ReferralFit reads your new {recorder.noun}s here; you approve each item.</Text>
                {keyMissing ? null : (
                  <TouchableOpacity accessibilityRole="button" disabled={busy || voiceActive} onPress={() => readRecorderAsking(recorder)} style={[styles.primaryButton, (busy || voiceActive) && styles.off]}>
                    <Text style={styles.primaryButtonText}>Read new {recorder.name} {recorder.noun}s</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity accessibilityRole="button" disabled={busy} onPress={() => disconnect(recorder)} style={styles.textButton}>
                  <Text style={styles.hint}>Disconnect {recorder.name}</Text>
                </TouchableOpacity>
              </>
            ) : status.state === 'checking' || status.state === 'leaving' ? (
              <ActivityIndicator color={COLORS.forest} accessibilityLabel={status.state === 'leaving' ? `Disconnecting ${recorder.name}` : `Checking ${recorder.name}`} />
            ) : (
              <>
                <Text style={styles.hint}>Use {recorder.name}? Connect it once and ReferralFit reads your {recorder.noun}s for you: no copying or pasting. You sign in to {recorder.name}; your sign-in stays {IS_WEB ? 'in this browser' : 'on this phone'}.</Text>
                <TouchableOpacity accessibilityRole="button" accessibilityState={{ busy: status.state === 'busy' }} disabled={busy || status.state === 'busy'} onPress={() => connectAsking(recorder)} style={[styles.secondaryButton, (busy || status.state === 'busy') && styles.off]}>
                  {status.state === 'busy' ? <ActivityIndicator color={COLORS.forest} accessibilityLabel="Connecting" /> : <Text style={styles.secondaryButtonText}>Connect {recorder.name}</Text>}
                </TouchableOpacity>
              </>
            )}
          </View>
        );
      }) : null}
      {fieldySupported && !keyMissing && RECORDERS.some((recorder) => recorders[recorder.id].state === 'on') ? (
        <View style={styles.fieldyCard}>
          <Text style={styles.label}>REMINDER</Text>
          <Text style={styles.hint}>
            {reminder === DAY_REVIEW_REMINDER_OFF
              ? 'No reminder. New recordings still show on Today when you open ReferralFit.'
              : `While recordings wait for your review, ReferralFit reminds you at ${dayReviewReminderLabel(reminder)}.`}
          </Text>
          {reminder !== DAY_REVIEW_REMINDER_OFF && !remindersAllowed ? (
            <Text style={styles.problem}>Notifications are off for ReferralFit on this phone, so no reminder is sent.</Text>
          ) : null}
          <View style={styles.reminderRow}>
            {reminder === DAY_REVIEW_REMINDER_OFF ? (
              <TouchableOpacity accessibilityRole="button" onPress={() => changeReminder(DAY_REVIEW_DEFAULT_TIME)} style={styles.secondaryButton}>
                <Text style={styles.secondaryButtonText}>Turn on the reminder</Text>
              </TouchableOpacity>
            ) : (
              <>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Remind me earlier, at ${dayReviewReminderLabel(stepDayReviewReminderTime(reminder, -1))}`} onPress={() => changeReminder(stepDayReviewReminderTime(reminder, -1))} style={styles.secondaryButton}>
                  <Text style={styles.secondaryButtonText}>Earlier</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Remind me later, at ${dayReviewReminderLabel(stepDayReviewReminderTime(reminder, 1))}`} onPress={() => changeReminder(stepDayReviewReminderTime(reminder, 1))} style={styles.secondaryButton}>
                  <Text style={styles.secondaryButtonText}>Later</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" accessibilityLabel="Turn off the reminder" onPress={() => changeReminder(DAY_REVIEW_REMINDER_OFF)} style={styles.secondaryButton}>
                  <Text style={styles.secondaryButtonText}>Turn off</Text>
                </TouchableOpacity>
              </>
            )}
          </View>
        </View>
      ) : null}
      {keyMissing ? (
        <View style={styles.notice} accessibilityRole="alert">
          <Text style={styles.noticeText}>
            {aiKeysSupported
              ? 'Review uses your own Anthropic key, like AI drafts. Add it in Workspace and settings (the gear icon), under AI drafts.'
              : 'Review uses the Anthropic key on your iPhone. Open ReferralFit on your iPhone to review notes.'}
          </Text>
        </View>
      ) : null}
      <View style={styles.sourceRow}>
        <TouchableOpacity accessibilityRole="button" disabled={busy || voiceActive} onPress={() => { void pasteFromClipboard(); }} style={[styles.secondaryButton, voiceActive && styles.off]}>
          <Text style={styles.secondaryButtonText}>Paste</Text>
        </TouchableOpacity>
        {filePickingSupported && !voiceOn ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Choose a file: a transcript or a recording from any recorder"
            disabled={busy || voiceActive}
            onPress={() => { void chooseFile(); }}
            style={[styles.secondaryButton, (busy || voiceActive) && styles.off]}
          >
            <Text style={styles.secondaryButtonText}>Choose a file</Text>
          </TouchableOpacity>
        ) : null}
        {voice.supported && !importing ? (
          voiceOn ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Stop the voice note"
              accessibilityState={{ busy: voice.state !== 'listening' }}
              disabled={voice.state === 'stopping'}
              onPress={voice.stop}
              style={[styles.secondaryButton, styles.stopButton]}
            >
              {voice.state === 'listening' ? (
                <Text style={[styles.secondaryButtonText, styles.stopButtonText]}>Stop</Text>
              ) : <ActivityIndicator color={COLORS.white} accessibilityLabel={voice.state === 'asking' ? 'Starting the voice note' : 'Finishing the voice note'} />}
            </TouchableOpacity>
          ) : (
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Voice note: say your notes and they are typed into the box" disabled={busy} onPress={startVoiceNote} style={styles.secondaryButton}>
              <Text style={styles.secondaryButtonText}>Voice note</Text>
            </TouchableOpacity>
          )
        ) : null}
        {notes && !voiceActive ? (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear the notes" disabled={busy} onPress={() => setNotes('')} style={styles.secondaryButton}>
            <Text style={styles.secondaryButtonText}>Clear</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {importing ? (
        <View style={styles.importRow} accessibilityLiveRegion="polite">
          <ActivityIndicator color={COLORS.forest} accessibilityLabel={importing.audio ? 'Turning the recording into text' : 'Reading the file'} />
          <Text style={[styles.listening, styles.importText]}>
            {importing.audio
              ? importing.stopping
                ? 'Stopping…'
                : `Turning ${importing.name} into text on this iPhone${importing.words ? ` · ${importing.words.toLocaleString('en-US')} words so far` : ''}…`
              : `Reading ${importing.name}…`}
          </Text>
          {importing.audio && !importing.stopping ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Stop and keep what is turned into text so far"
              onPress={() => {
                setImporting((current) => (current ? { ...current, stopping: true } : current));
                stopRequestedRef.current = true;
                transcriptionRef.current?.stop();
              }}
              style={[styles.secondaryButton, styles.stopButton]}
            >
              <Text style={[styles.secondaryButtonText, styles.stopButtonText]}>Stop</Text>
            </TouchableOpacity>
          ) : null}
        </View>
      ) : null}
      {importQueue && !importing ? (
        <View style={styles.fieldyCard}>
          <Text style={styles.label}>{fileLabel(importQueue.name).toUpperCase()}</Text>
          <Text style={styles.hint}>
            {importQueue.parts.length > 1
              ? `Part ${importQueue.next + 1} of ${importQueue.parts.length} is waiting. One review reads one part; review the part in the box first.`
              : 'The transcript is waiting for room in the box.'}
          </Text>
          <TouchableOpacity accessibilityRole="button" disabled={busy || voiceActive} onPress={readNextPart} style={[styles.secondaryButton, styles.nextButton, (busy || voiceActive) && styles.off]}>
            <Text style={styles.secondaryButtonText}>{partButtonLabel(importQueue)}</Text>
          </TouchableOpacity>
        </View>
      ) : null}
      {filePickingSupported && !voiceActive && !notes.trim() ? (
        <Text style={styles.hint}>
          {recordingsSupported
            ? `Choose a file: a transcript from any recorder or meeting app (.txt, .docx, .vtt, .srt, .json), or a recording (.m4a, .mp3, .wav). ${recordingsOnDevice() ? 'A recording is turned into text on this iPhone; the sound never leaves it.' : 'This iPhone cannot turn a recording into text on the phone, so choose its transcript.'}`
            : 'Choose a file: a transcript from any recorder or meeting app (.txt, .docx, .vtt, .srt, .json). Recordings are turned into text in the iPhone app.'}
        </Text>
      ) : null}
      {voice.supported && !voiceActive ? (
        <Text style={styles.hint}>
          Voice note: right after a call, say what happened and it is typed into the box for you to check. {voice.onDevice ? 'Your voice stays on this phone.' : 'Apple turns your voice into text; the sound is not saved.'}
        </Text>
      ) : null}
      {voice.state === 'listening' ? (
        <Text style={styles.listening} accessibilityLiveRegion="polite">Listening… tap Stop when you are done.</Text>
      ) : null}
      <TextInput
        value={notes}
        onChangeText={setNotes}
        multiline
        editable={!busy && !voiceActive}
        placeholder="Paste or type your notes here"
        placeholderTextColor={COLORS.gray}
        accessibilityLabel="Your notes"
        style={[styles.input, styles.notesInput]}
      />
      {unread && unread.blocks.length ? (
        <TouchableOpacity accessibilityRole="button" disabled={busy || voiceActive} onPress={doneWithUnread} style={styles.textButton}>
          <Text style={styles.hint}>
            Done with {unread.blocks.length === 1 ? `this ${unread.recorder.noun}` : `these ${unread.blocks.length} ${unread.recorder.noun}s`}: don't read {unread.blocks.length === 1 ? 'it' : 'them'} again
          </Text>
        </TouchableOpacity>
      ) : null}
      <Text style={styles.hint}>
        Only this text and today's date are sent, to Anthropic on your own key; ReferralFit does not store them. Paste a recording only if everyone in it agreed to be recorded.
      </Text>
    </View>
  );

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => close()}>
      <SafeAreaView style={styles.page}>
        <View style={styles.header}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={phase === 'done' ? 'Done' : 'Close review'} disabled={phase === 'saving'} onPress={() => close()} style={styles.headerButton}>
            <Text style={[styles.headerButtonText, phase === 'saving' && styles.off]}>{phase === 'done' ? 'Done' : 'Cancel'}</Text>
          </TouchableOpacity>
          <Text style={styles.headerTitle} accessibilityRole="header">Review notes</Text>
          <View style={styles.headerButton} />
        </View>
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
            {phase === 'paste' || phase === 'finding' ? pasteScreen : null}
            {phase === 'review' || phase === 'saving' || phase === 'done' ? (
              <View pointerEvents={locked ? 'none' : 'auto'}>
                {rows.length ? <Text style={styles.label}>FROM YOUR NOTES · {countLine(rows.map((row) => row.kind)).replace(/\.$/, '').toUpperCase()}</Text> : null}
                {rows.map(renderRow)}
                {phase === 'review' ? (
                  <TouchableOpacity accessibilityRole="button" onPress={() => { setPhase('paste'); setMessage(null); setPicker(null); }} style={styles.secondaryButton}>
                    <Text style={styles.secondaryButtonText}>Back to the notes</Text>
                  </TouchableOpacity>
                ) : null}
                {phase === 'review' && recorderReadRef.current ? (
                  <TouchableOpacity accessibilityRole="button" onPress={markAllReviewed} style={styles.textButton}>
                    <Text style={styles.hint}>Done with these {recorderReadRef.current.recorder.noun}s: don't read them again</Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            ) : null}
          </ScrollView>
          <View style={styles.footer}>
            {message ? (
              <View style={[styles.notice, styles.footerNotice, message.ok && styles.noticeOk]} accessibilityRole="alert" accessibilityLiveRegion="polite">
                <Text style={[styles.noticeText, message.ok && styles.noticeTextOk]}>{message.text}</Text>
              </View>
            ) : null}
            {phase === 'paste' || phase === 'finding' ? (
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityState={{ disabled: busy || voiceActive || keyMissing, busy }}
                disabled={busy || voiceActive || keyMissing || keyState === 'checking'}
                onPress={() => { void find(); }}
                style={[styles.primaryButton, (busy || voiceActive || keyMissing || keyState === 'checking') && styles.off]}
              >
                {phase === 'finding' ? (
                  <View style={styles.busyRow}>
                    <ActivityIndicator color={COLORS.white} accessibilityLabel="Reading your notes" />
                    <Text style={styles.primaryButtonText}>Reading your notes…</Text>
                  </View>
                ) : <Text style={styles.primaryButtonText}>Find what's in it</Text>}
              </TouchableOpacity>
            ) : phase === 'done' ? (
              <>
                {nextPartButton}
                {nextButton}
                <TouchableOpacity accessibilityRole="button" onPress={() => close()} style={styles.primaryButton}>
                  <Text style={styles.primaryButtonText}>Done</Text>
                </TouchableOpacity>
              </>
            ) : (
              <>
                {nextPartButton}
                {nextButton}
                {waiting ? <Text style={styles.footerHint}>{waiting} {waiting === 1 ? 'needs' : 'need'} a choice before {waiting === 1 ? 'it' : 'they'} can be saved.</Text> : null}
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityState={{ disabled: busy || !ready.length, busy }}
                  disabled={busy || !ready.length}
                  onPress={() => { void approve(); }}
                  style={[styles.primaryButton, (busy || !ready.length) && styles.off]}
                >
                  {phase === 'saving' ? <ActivityIndicator color={COLORS.white} accessibilityLabel="Saving" /> : (
                    <Text style={styles.primaryButtonText}>{!ready.length ? 'Nothing ready to save' : ready.length === pending.filter((row) => row.include).length ? `Approve all (${ready.length})` : `Approve ${ready.length}`}</Text>
                  )}
                </TouchableOpacity>
              </>
            )}
          </View>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: COLORS.cream, ...WEB_PAGE },
  flex: { flex: 1, minWidth: 0 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.line, backgroundColor: COLORS.white },
  headerTitle: { fontSize: 17, fontWeight: '800', color: COLORS.ink },
  headerButton: { minWidth: 64, minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 },
  headerButtonText: { fontSize: 15, fontWeight: '700', color: COLORS.inkSoft },
  content: { padding: 18, paddingBottom: 48 },
  intro: { fontSize: 14, lineHeight: 20, color: COLORS.muted },
  hint: { fontSize: 12, lineHeight: 17, color: COLORS.muted, marginTop: 4 },
  label: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8, color: COLORS.muted, marginTop: 14, marginBottom: 8 },
  sourceRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 14 },
  importRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 10, marginTop: 12 },
  importText: { flex: 1, minWidth: 160, marginTop: 0 },
  newCaseForm: { gap: 8, marginTop: 8 },
  reminderRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  notice: { backgroundColor: COLORS.coralPale, borderRadius: 12, padding: 12, marginTop: 12 },
  fieldyCard: { backgroundColor: COLORS.white, borderRadius: 14, borderWidth: 1, borderColor: COLORS.line, padding: 14, marginTop: 12, gap: 8 },
  textButton: { paddingVertical: 8, alignItems: 'center' },
  noticeOk: { backgroundColor: COLORS.mintPale },
  noticeText: { fontSize: 13, lineHeight: 19, color: COLORS.coralText, fontWeight: '600' },
  noticeTextOk: { color: COLORS.forest },
  input: { minHeight: 44, borderWidth: 1, borderColor: COLORS.line, borderRadius: 10, backgroundColor: COLORS.white, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: COLORS.ink },
  inputMultiline: { minHeight: 64, textAlignVertical: 'top' },
  notesInput: { minHeight: 220, marginTop: 12, textAlignVertical: 'top' },
  fields: { gap: 6 },
  fieldLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 0.8, color: COLORS.muted, marginTop: 4 },
  fieldRow: { flexDirection: 'row', gap: 8 },
  row: { backgroundColor: COLORS.white, borderRadius: 14, borderWidth: 1, borderColor: COLORS.line, padding: 14, marginBottom: 10, gap: 8 },
  rowOff: { opacity: 0.6 },
  rowTop: { flexDirection: 'row', alignItems: 'flex-start', gap: 12 },
  kind: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8, color: COLORS.forest },
  destination: { fontSize: 13, color: COLORS.inkSoft, marginTop: 3 },
  body: { fontSize: 15, lineHeight: 21, color: COLORS.ink },
  savedTag: { fontSize: 13, fontWeight: '800', color: COLORS.forest },
  offTag: { fontSize: 13, fontWeight: '700', color: COLORS.muted },
  confirmRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  confirmButton: { minHeight: 40, paddingHorizontal: 14, borderRadius: 999, backgroundColor: COLORS.forest, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start' },
  confirmButtonText: { color: COLORS.white, fontSize: 13, fontWeight: '800' },
  urgent: { backgroundColor: COLORS.coralPale, borderRadius: 10, padding: 10 },
  urgentText: { fontSize: 13, lineHeight: 18, color: COLORS.coralText, fontWeight: '700' },
  quote: { fontSize: 12, lineHeight: 17, color: COLORS.muted, fontStyle: 'italic' },
  problem: { fontSize: 12, fontWeight: '700', color: COLORS.coralText },
  choices: { gap: 6 },
  pillRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  pill: { minHeight: 36, maxWidth: '100%', paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.white, justifyContent: 'center' },
  pillOn: { backgroundColor: COLORS.forest, borderColor: COLORS.forest },
  pillText: { fontSize: 13, fontWeight: '700', color: COLORS.inkSoft },
  pillTextOn: { color: COLORS.white },
  footer: { padding: 14, gap: 8, borderTopWidth: 1, borderTopColor: COLORS.line, backgroundColor: COLORS.white },
  footerHint: { fontSize: 12, color: COLORS.muted, textAlign: 'center' },
  nextButton: { alignSelf: 'stretch', marginTop: 0 },
  footerNotice: { marginTop: 0 },
  primaryButton: { minHeight: 52, borderRadius: 14, backgroundColor: COLORS.forest, alignItems: 'center', justifyContent: 'center' },
  primaryButtonText: { color: COLORS.white, fontSize: 16, fontWeight: '800' },
  busyRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  secondaryButton: { minHeight: 44, paddingHorizontal: 16, borderRadius: 12, borderWidth: 1, borderColor: COLORS.forest, alignItems: 'center', justifyContent: 'center', alignSelf: 'flex-start', marginTop: 8 },
  secondaryButtonText: { color: COLORS.forest, fontSize: 15, fontWeight: '800' },
  stopButton: { backgroundColor: COLORS.coral, borderColor: COLORS.coral, minWidth: 88 },
  stopButtonText: { color: COLORS.white },
  listening: { fontSize: 13, fontWeight: '700', color: COLORS.coralText, marginTop: 8 },
  off: { opacity: 0.5 },
});
