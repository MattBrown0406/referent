import { captureInteractionScope } from '../../lib/interaction-scope';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Linking, Platform } from 'react-native';
import { formatMoney } from '../../data';
import { describeError } from '../../lib/errors';
import { type OutreachSheetRequest } from '../../lib/OutreachSheet';
import { initialCaseFollowUp } from '../../lib/outreach';
import { parseWholeDollars, WHOLE_DOLLARS_HINT } from '../../lib/business';
import { openCallOrText, outcomeSuffix, untilAppInFront } from '../../lib/phone-actions';
import { IS_WEB } from '../../lib/web-layout';
import { FollowUp, isServerUnreachable, loadCaseFile, loadCaseList, logContactActivity } from '../../lib/store';
import { countUse } from '../../lib/usage';
import { blockedForSample } from '../../lib/SampleGuardNotice';
import { openStepCount, skipFollowUpsOnCaseClose } from '../../lib/today';
import * as ImagePicker from 'expo-image-picker';
import {
  CaseContact,
  CaseDocument,
  CaseEvent,
  CaseEventKind,
  CaseRecord,
  CaseSearchResult,
  CaseStatus,
  createCaseBundle,
  createCaseFileSignedUrl,
  saveDocumentWithEvent,
  deleteContact,
  deleteDocumentRow,
  isOpenCase,
  logCaseEvent,
  newDocumentId,
  PaymentStatus,
  recordCasePayment,
  removeCaseFile,
  restoreDocumentRow,
  saveContactAtomic,
  updateCase,
  updateCaseBusinessDetailsWithEvent,
  updateCaseDetailsWithEvent,
  updateCasePaymentWithEvent,
  updateCaseWithEvent,
  uploadCaseFile,
} from '../../lib/cases';
import { sameAttachTarget } from '../../lib/case-hub';
import { type ScrollMemory } from '../components/RememberedScrollView';
import { paymentStatusAfter, pendingCaseEdits, type CaseFieldEdit, type PendingCaseFields } from '../../lib/case-fields';
import type { CachedCopyState, CaseContactFormState, CaseEditFormState, CaseBusinessFormState, CasePaymentFormState, CaseRetry } from '../types';
import { LIST_ROWS_SHOWN } from '../constants';
import { makeEmptyCaseForm, matchFormSignature } from '../helpers/forms';
import { localDateStamp } from '../helpers/dates';
import { makeId, isRetryable } from '../helpers/async';
import type { NetworkStateModel } from './network';
import type { SessionStateModel, SnapshotSyncModel, ServerRefreshModel } from './session';
import type { BenefitsStateModel } from './benefits';
import type { TodayStateModel } from './today';
import type { MatchFormStateModel } from './match';
import type { ShellStateModel } from './shell';
import type { PacketStateModel } from './packets';
import type { ReferralStateModel } from './referrals';
import type { DirectoryStateModel } from './directory';
import type { WorkspaceStateModel } from './workspace';
import type { LeadStateModel } from './leads';
import type { RecordingsModel } from './recordings';
import type { SampleStateModel } from './samples';

// Cases and the open case file: contacts, events, documents, the case forms,
// and the follow-up outreach sheet.
export function useCaseState(networkState: NetworkStateModel) {
  const { selectedPartner } = networkState;
  // Case files (v3): the family file behind the ledger. Loaded after sign-in
  // from the cases tables; contacts/events/documents are per-case overlays
  // fetched when a case file is opened (kept server-side until then).
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [activeCaseId, setActiveCaseId] = useState<string | null>(null);
  // The case file open right now, for work that finishes after an await: an
  // upload, an RPC, or a refresh started while another case was open must
  // never land in this one.
  const activeCaseIdRef = useRef<string | null>(null);
  activeCaseIdRef.current = activeCaseId;
  // Case-file fields that save when editing ends (summary, quote, paid). A
  // value still being typed when the file closes or another editor opens is
  // saved first instead of being lost with the keyboard.
  const pendingCaseFieldsRef = useRef<{ caseId: string; summary?: string; quoted?: string; paid?: string } | null>(null);
  // Fields that were left (or whose file closed) while another save was
  // running, waiting their turn, per case. Kept apart from what is being
  // typed now, so a waiting save never takes a field half-typed and a new
  // case's typing never throws away another case's waiting text.
  const deferredCaseFieldsRef = useRef<Map<string, PendingCaseFields>>(new Map());
  // Where the open case file is scrolled to, so it comes back there after a
  // form opened from it closes (RememberedScrollView). A newly opened case
  // file starts at the top.
  const caseFileScrollRef = useRef<ScrollMemory>({ key: '', y: 0 });
  // Every contact in the workspace, loaded with the case list so each case
  // card can show the family's primary name and phone. The open file's own
  // contact list is derived below; edits replace that case's slice in here.
  const [allCaseContacts, setAllCaseContacts] = useState<CaseContact[]>([]);
  // Follow-up outreach sheet. `origin` is where it renders: inside the case
  // file or partner profile when opened there (iOS presents a modal only from
  // the topmost one), otherwise at the root.
  const [outreach, setOutreach] = useState<(OutreachSheetRequest & { origin: 'root' | 'case' | 'partner' }) | null>(null);
  // A sheet opened inside the case file or partner profile closes with it,
  // so it can never reappear later over a different case, partner, or account.
  useEffect(() => {
    setOutreach((current) => {
      if (!current) return current;
      if (current.origin === 'case' && (current.target.kind !== 'case' || current.target.caseId !== activeCaseId)) return null;
      if (current.origin === 'partner' && (current.target.kind !== 'partner' || current.target.partnerId !== selectedPartner?.id)) return null;
      return current;
    });
  }, [activeCaseId, selectedPartner?.id]);
  const caseContacts = useMemo(
    () => (activeCaseId ? allCaseContacts.filter((item) => item.caseId === activeCaseId) : []),
    [allCaseContacts, activeCaseId],
  );
  const setCaseContacts = useCallback((caseId: string, next: CaseContact[]) => {
    setAllCaseContacts((current) => [...current.filter((item) => item.caseId !== caseId), ...next]);
  }, []);
  const [caseEvents, setCaseEvents] = useState<CaseEvent[]>([]);
  const [caseDocuments, setCaseDocuments] = useState<CaseDocument[]>([]);
  const [caseListSource, setCaseListSource] = useState<CachedCopyState | null>(null);
  const [caseFileSource, setCaseFileSource] = useState<CachedCopyState | null>(null);
  const [showNewCase, setShowNewCase] = useState(false);
  const [showClosedCases, setShowClosedCases] = useState(false);
  // Long lists show this many rows, then "Show more" (search reaches them all):
  // a large practice's closed cases and referral history ran to thousands of
  // rows rendered at once, again on every keystroke anywhere in the app.
  const [closedCaseLimit, setClosedCaseLimit] = useState(LIST_ROWS_SHOWN);
  const [caseSearch, setCaseSearch] = useState('');
  const [caseSearchResults, setCaseSearchResults] = useState<CaseSearchResult[] | null>(null);
  const [pendingCaseMatchId, setPendingCaseMatchId] = useState<string | null>(null);
  const [caseSearching, setCaseSearching] = useState(false);
  const [caseForm, setCaseForm] = useState(makeEmptyCaseForm);
  const [caseContactForm, setCaseContactForm] = useState<CaseContactFormState | null>(null);
  const [caseEditForm, setCaseEditForm] = useState<CaseEditFormState | null>(null);
  const [caseBusinessForm, setCaseBusinessForm] = useState<CaseBusinessFormState | null>(null);
  const [casePaymentForm, setCasePaymentForm] = useState<CasePaymentFormState | null>(null);
  const [timelineDraft, setTimelineDraft] = useState('');
  const [timelineKind, setTimelineKind] = useState<CaseEventKind>('note');
  const [quickNoteContact, setQuickNoteContact] = useState<{ contact: CaseContact; kind: 'call' | 'text' | 'email' } | null>(null);
  const [quickNoteText, setQuickNoteText] = useState('');
  const [docLabel, setDocLabel] = useState('');
  const [docUploading, setDocUploading] = useState(false);
  const [docView, setDocView] = useState<{ url: string; mimeType: string; label: string } | null>(null);
  const [caseNextStepCaseId, setCaseNextStepCaseId] = useState<string | null>(null); // Case-file next-step editor
  const [caseCloseLoopSaving, setCaseCloseLoopSaving] = useState(false);
  const caseLoadGenerationRef = useRef(0);
  const latestCasesRef = useRef<CaseRecord[]>([]);

  return {
    cases, setCases, activeCaseId, setActiveCaseId, activeCaseIdRef, pendingCaseFieldsRef, deferredCaseFieldsRef, caseFileScrollRef, allCaseContacts, setAllCaseContacts, outreach,
    setOutreach, caseContacts, setCaseContacts, caseEvents, setCaseEvents, caseDocuments, setCaseDocuments, caseListSource, setCaseListSource,
    caseFileSource, setCaseFileSource, showNewCase, setShowNewCase, showClosedCases, setShowClosedCases, closedCaseLimit, setClosedCaseLimit,
    caseSearch, setCaseSearch, caseSearchResults, setCaseSearchResults, pendingCaseMatchId, setPendingCaseMatchId, caseSearching, setCaseSearching,
    caseForm, setCaseForm, caseContactForm, setCaseContactForm, caseEditForm, setCaseEditForm, caseBusinessForm, setCaseBusinessForm,
    casePaymentForm, setCasePaymentForm, timelineDraft, setTimelineDraft, timelineKind, setTimelineKind, quickNoteContact, setQuickNoteContact,
    quickNoteText, setQuickNoteText, docLabel, setDocLabel, docUploading, setDocUploading, docView, setDocView, caseNextStepCaseId,
    setCaseNextStepCaseId, caseCloseLoopSaving, setCaseCloseLoopSaving, caseLoadGenerationRef, latestCasesRef,
  };
}

export type CaseStateModel = ReturnType<typeof useCaseState>;

// How long a flush of the case file's typed fields waits for a save that is
// running, and how many times it looks again (about 16 seconds in all).
const FLUSH_RETRY_MS = 400;
const FLUSH_RETRY_TRIES = 40;

// Opening and closing a case file, and the fields that save when editing
// ends.
export function useCaseFile(
  sessionState: SessionStateModel,
  networkState: NetworkStateModel,
  caseState: CaseStateModel,
  benefitsState: BenefitsStateModel,
  todayState: TodayStateModel,
  matchFormState: MatchFormStateModel,
  snapshotSync: SnapshotSyncModel,
) {
  const { activeUserId, activeUserIdRef, localChangeSerialRef, afterSheetCloses, mutationActiveRef } = sessionState;
  const { partners, referrals, referralMatches, touches, followUps, scorecards } = networkState;
  const {
    cases, setCases, activeCaseId, setActiveCaseId, activeCaseIdRef, pendingCaseFieldsRef, deferredCaseFieldsRef, caseFileScrollRef, setAllCaseContacts, setCaseEvents, setCaseDocuments,
    setCaseListSource, setCaseFileSource, setCaseContactForm, setCaseEditForm, setCaseBusinessForm, setCasePaymentForm, setTimelineDraft,
    setTimelineKind, setQuickNoteContact, setDocLabel, setDocView, setCaseNextStepCaseId, caseLoadGenerationRef,
  } = caseState;
  const { setBenefitsForm, setVobForm, setVobAnswerForm, loadCaseBenefits } = benefitsState;
  const { setStepForm } = todayState;
  const { setAssessmentCaseId, setFamilyAssessmentCaseId, setLevelOfCareSeed } = matchFormState;
  const { settleOptimisticWrite, mutationSlotAvailable } = snapshotSync;
  // ─── Case files ─────────────────────────────────────────────────────────
  // Every case mutation: optimistic local update first, then the server
  // write; on failure the local update is rolled back and an alert explains.
  // (Case data is deliberately not queued offline — see src/lib/cases.ts.)

  const activeCase = cases.find((item) => item.id === activeCaseId) || null;

  // Open a case file: refresh the list + contacts and fetch the timeline and
  // documents for just this case (those stay server-side until a file opens).
  // With no signal both fall back to their saved copies; the two loads are
  // independent so a list that cannot refresh never hides a saved timeline.
  function openCase(caseId: string) {
    // Another case file is being left: what was still being typed in it is
    // saved first (every field, not only the one with the keyboard).
    if (pendingCaseFieldsRef.current && pendingCaseFieldsRef.current.caseId !== caseId) flushPendingCaseFields();
    const userId = activeUserId;
    const generation = ++caseLoadGenerationRef.current;
    const stillCurrent = () => Boolean(userId) && activeUserIdRef.current === userId && caseLoadGenerationRef.current === generation;
    setActiveCaseId(caseId);
    activeCaseIdRef.current = caseId;
    caseFileScrollRef.current = { key: caseId, y: 0 }; // a case file opens at the top
    setCaseEvents([]);
    setCaseDocuments([]);
    setDocView(null);
    // An editor left over from another case file (a late rollback) must
    // never open over this one: it would save to this case.
    setFamilyAssessmentCaseId(null);
    setLevelOfCareSeed(null);
    setCaseContactForm(null);
    setCaseEditForm(null);
    setCaseBusinessForm(null);
    setCasePaymentForm(null);
    setCaseNextStepCaseId(null);
    setQuickNoteContact(null);
    setBenefitsForm(null);
    setVobForm(null);
    setVobAnswerForm(null);
    setAssessmentCaseId(null);
    setCaseFileSource(null);
    setTimelineDraft('');
    setTimelineKind('note');
    setDocLabel('');
    loadCaseList(userId)
      .then((load) => {
        if (!stillCurrent()) return;
        setCases(load.list.cases);
        setAllCaseContacts(load.list.contacts);
        setCaseListSource({ userId, source: load.source, savedAt: load.savedAt, truncated: false });
      })
      .catch(() => undefined); // no server and no saved copy: keep the list already on screen
    loadCaseFile(userId, caseId)
      .then((load) => {
        if (!stillCurrent()) return;
        setCaseEvents(load.file.events);
        setCaseDocuments(load.file.documents);
        setCaseFileSource({ userId, source: load.source, savedAt: load.savedAt, truncated: load.truncated });
      })
      .catch(() => {
        if (!stillCurrent()) return;
        setCaseEvents([]);
        setCaseDocuments([]);
        setCaseFileSource({ userId, source: 'unavailable', savedAt: '', truncated: false });
      });
    void loadCaseBenefits(caseId);
  }

  function notePendingCaseField(caseId: string, field: 'summary' | 'quoted' | 'paid', text: string) {
    const current = pendingCaseFieldsRef.current;
    // Typing in another case never throws away what was left in the last one: it waits its turn.
    if (current && current.caseId !== caseId) deferCaseFields(current);
    pendingCaseFieldsRef.current = { ...(current && current.caseId === caseId ? current : { caseId }), [field]: text };
  }

  /** Moves fields out of "being typed" into the waiting queue for their case (newer text wins per field). */
  function deferCaseFields(pending: { caseId: string } & PendingCaseFields) {
    const { caseId, ...fields } = pending;
    const queue = deferredCaseFieldsRef.current;
    queue.set(caseId, { ...(queue.get(caseId) ?? {}), ...fields });
  }

  // Save whatever is still being typed in a case file: EVERY pending field
  // (summary, then quoted, then paid), not only the first. A field is left
  // by tapping into the next one, and in a browser nothing saved it then
  // (React Native Web never sends onEndEditing), so two or three can be
  // waiting when the file closes; committing one used to discard the rest.
  //
  // Called when a field is left (blur and end-editing: the second of the
  // two finds nothing left to save), when the file closes or another case
  // opens, when the app goes to the background, and when a browser tab is
  // hidden or closed. While another save is running it waits for it rather
  // than dropping what was typed (one save at a time, session.ts).
  //
  // What is pending at the moment of the call is taken then (a snapshot)
  // and queued per case; the waiting retry saves only that queue, never a
  // field the person has started typing since (which would save it half
  // typed, and remount the input under their fingers).
  const flushRetryRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Per case and amount field ("<caseId>:quoted"): bumped when what was
  // typed there could not be read as an amount and was not saved. It is part
  // of the input's key, so the input shows the saved amount again rather
  // than the unreadable text (the alert says why).
  const [caseFieldResets, setCaseFieldResets] = useState<Record<string, number>>({});
  function flushPendingCaseFields(tries = 0, takeTyped = true) {
    if (takeTyped && pendingCaseFieldsRef.current) {
      deferCaseFields(pendingCaseFieldsRef.current);
      pendingCaseFieldsRef.current = null;
    }
    const queue = deferredCaseFieldsRef.current;
    const next = queue.entries().next();
    if (next.done) return;
    if (mutationActiveRef.current) {
      if (flushRetryRef.current || tries >= FLUSH_RETRY_TRIES) return;
      flushRetryRef.current = setTimeout(() => {
        flushRetryRef.current = null;
        flushRef.current(tries + 1, false);
      }, FLUSH_RETRY_MS);
      return;
    }
    const [caseId, fields] = next.value;
    queue.delete(caseId);
    const record = cases.find((item) => item.id === caseId);
    if (record) {
      // A field of this case being typed again right now is not taken from
      // the waiting save: the newer text supersedes it and is saved on its
      // own when that field is left. Saving the older text would change the
      // input's key and put it back under the person's fingers.
      const typing = pendingCaseFieldsRef.current?.caseId === caseId ? pendingCaseFieldsRef.current : null;
      const waiting: PendingCaseFields = { ...fields };
      if (typing) for (const field of ['summary', 'quoted', 'paid'] as const) if (typing[field] !== undefined) delete waiting[field];
      const { edits, problems } = pendingCaseEdits(record, waiting, parseWholeDollars);
      if (problems.includes('quoted')) Alert.alert('Check the quote', WHOLE_DOLLARS_HINT);
      if (problems.includes('paid')) Alert.alert('Check the amount paid', WHOLE_DOLLARS_HINT);
      if (problems.length) {
        setCaseFieldResets((current) => {
          const next = { ...current };
          for (const field of problems) next[`${caseId}:${field}`] = (next[`${caseId}:${field}`] ?? 0) + 1;
          return next;
        });
      }
      saveCaseFieldEdits(record, edits);
    }
    // Another case still waiting (rare): its turn comes once this save is done.
    if (queue.size && !flushRetryRef.current) {
      flushRetryRef.current = setTimeout(() => {
        flushRetryRef.current = null;
        flushRef.current(0, false);
      }, FLUSH_RETRY_MS);
    }
  }
  // The newest render's flush, for the timer above and the listeners below.
  const flushRef = useRef(flushPendingCaseFields);
  flushRef.current = flushPendingCaseFields;

  // Backgrounding the app, hiding the tab, or closing it saves what is still
  // being typed. (On the web AppState follows the tab's visibility; pagehide
  // is the last moment before a tab closes or reloads.) Not on "inactive":
  // that is a notification pulled down or a system prompt over the app, and
  // saving then would take the keyboard away mid-sentence.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => { if (state === 'background') flushRef.current(); });
    if (!IS_WEB || typeof window === 'undefined') return () => subscription.remove();
    const onPageHide = () => flushRef.current();
    // A save started as the page goes away never reaches the server (the
    // browser drops it), so while something typed is not saved yet the
    // browser asks first ("Leave site? Changes you made may not be saved").
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      if (!pendingCaseFieldsRef.current && !deferredCaseFieldsRef.current.size) return;
      flushRef.current();
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      subscription.remove();
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('beforeunload', onBeforeUnload);
    };
  }, []);

  // One changed field goes through its own save, as it always has. Several
  // are saved under ONE save, one write after another in order (the app
  // allows one save at a time, so three separate saves would refuse two),
  // each amount with its own timeline entry as when saved one by one. If a
  // write is refused, the ones before it stay and the rest are put back.
  function saveCaseFieldEdits(record: CaseRecord, edits: CaseFieldEdit[]) {
    if (!edits.length) return;
    if (edits.length === 1) {
      const only = edits[0];
      if (only.field === 'summary') saveCaseSummary(record, only.summary);
      else if (only.field === 'quoted') saveCasePayment(record, { quotedAmount: only.quotedAmount });
      else saveCasePayment(record, { paidAmount: only.paidAmount });
      return;
    }
    if (!mutationSlotAvailable('The case update')) return;
    const previous = cases;
    type Step = { after: CaseRecord; event: CaseEvent | null; write: () => Promise<Awaited<ReturnType<typeof updateCasePaymentWithEvent>> | null> };
    const steps: Step[] = [];
    let working = record;
    for (const edit of edits) {
      const stamp = new Date().toISOString();
      if (edit.field === 'summary') {
        const after: CaseRecord = { ...working, summary: edit.summary, updatedAt: stamp };
        steps.push({ after, event: null, write: async () => { await updateCase(after); return null; } });
        working = after;
        continue;
      }
      const patch = edit.field === 'quoted' ? { quotedAmount: edit.quotedAmount } : { paidAmount: edit.paidAmount };
      const after: CaseRecord = { ...working, ...patch, paymentStatus: paymentStatusAfter(working, patch), updatedAt: stamp };
      const body = edit.field === 'quoted'
        ? `Quoted ${edit.quotedAmount != null ? formatMoney(edit.quotedAmount) : '—'}`
        : `Paid ${formatMoney(edit.paidAmount)}`;
      const event: CaseEvent = { id: makeId('e'), caseId: record.id, kind: 'payment', body, occurredAt: stamp };
      steps.push({ after, event, write: () => updateCasePaymentWithEvent(record.id, event.id, patch) });
      working = after;
    }
    const next = previous.map((item) => (item.id === record.id ? working : item));
    setCases(next);
    for (const step of steps) if (step.event) applyCaseEvent(step.event);
    let done = 0;
    const confirmed: (Awaited<ReturnType<typeof updateCasePaymentWithEvent>> | null)[] = [];
    void settleOptimisticWrite(
      async () => {
        for (const step of steps) {
          confirmed.push(await step.write());
          done += 1;
        }
      },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        // What was saved before the refused write stays on screen.
        const kept = done > 0 ? steps[done - 1].after : record;
        const undone = new Set(steps.slice(done).map((step) => step.event?.id).filter(Boolean));
        setCases((current) => current.map((item) => (item.id === record.id ? kept : item)));
        setCaseEvents((current) => current.filter((item) => !undone.has(item.id)));
      },
      'The case update', next, previous,
    ).then((saved) => {
      if (!saved) return;
      // The server's own amounts, status and wording, as for a single save.
      const last = confirmed.filter(Boolean).pop();
      if (last) {
        setCases((current) => current.map((item) => item.id === record.id ? {
          ...item, paidAmount: last.paidAmount, paymentStatus: last.paymentStatus, quotedAmount: last.quotedAmount, updatedAt: last.occurredAt,
        } : item));
      }
      const byEvent = new Map(steps.map((step, index) => [step.event?.id, confirmed[index]] as const));
      setCaseEvents((current) => current.map((item) => {
        const result = byEvent.get(item.id);
        return result ? { ...item, body: result.eventBody, occurredAt: result.occurredAt } : item;
      }));
    });
  }

  function closeCase() {
    flushPendingCaseFields();
    caseLoadGenerationRef.current += 1;
    setActiveCaseId(null);
    activeCaseIdRef.current = null;
    caseFileScrollRef.current = { key: '', y: 0 };
    setCaseEvents([]);
    setCaseDocuments([]);
    setCaseFileSource(null);
    setCaseContactForm(null);
    setCaseEditForm(null);
    setCaseBusinessForm(null);
    setCasePaymentForm(null);
    setCaseNextStepCaseId(null);
    setQuickNoteContact(null);
    setDocView(null);
    setBenefitsForm(null);
    setVobForm(null);
    setVobAnswerForm(null);
    setAssessmentCaseId(null);
    setFamilyAssessmentCaseId(null);
    setLevelOfCareSeed(null);
  }

  // Insert or replace an event in the local timeline and reflect the
  // activity on the case's updated_at ordering.
  function applyCaseEvent(event: CaseEvent) {
    localChangeSerialRef.current += 1;
    if (activeCaseIdRef.current === event.caseId) {
      setCaseEvents((current) => [event, ...current.filter((item) => item.id !== event.id)]);
    }
    // Mirror the server's first-touch trigger: the first logged call, text,
    // email, or meeting stamps first_touch_at once, which is what takes a
    // lead off NEW LEADS and feeds speed to lead. The next refresh re-reads
    // the authoritative value either way.
    // A family's reply logged here ("Log a reply") reaches the family but is
    // not the practice's own attempt: it is no first touch (as the server's
    // trigger, migration 20261203100000).
    const familyReply = event.kind === 'text' && event.body === 'Confirmed two-way contact: family replied';
    const isTouch = !familyReply && (event.kind === 'call' || event.kind === 'text' || event.kind === 'email' || event.kind === 'meeting');
    setCases((current) => current.map((item) => item.id === event.caseId
      ? { ...item, updatedAt: event.occurredAt, firstReachedAt: item.firstReachedAt || (event.contactId && ((event.kind === 'call' && event.body.endsWith(' — talked')) || (event.kind === 'text' && event.body === 'Confirmed two-way contact: family replied')) ? event.occurredAt : undefined), firstTouchAt: isTouch && !item.firstTouchAt ? event.occurredAt : item.firstTouchAt }
      : item));
  }

  function saveCasePayment(record: CaseRecord, patch: { paymentStatus?: PaymentStatus; quotedAmount?: number | null; paidAmount?: number }) {
    if (!mutationSlotAvailable('The payment change')) return;
    const derivedStatus: PaymentStatus = patch.paymentStatus || (
      patch.paidAmount !== undefined || patch.quotedAmount !== undefined ? paymentStatusAfter(record, patch) : record.paymentStatus
    );
    const updated: CaseRecord = { ...record, ...patch, paymentStatus: derivedStatus, updatedAt: new Date().toISOString() };
    const previous = cases;
    const next = previous.map((item) => (item.id === record.id ? updated : item));
    setCases(next);
    const bits: string[] = [];
    if (patch.paymentStatus && patch.paymentStatus !== record.paymentStatus) bits.push(`Payment: ${record.paymentStatus} → ${patch.paymentStatus}`);
    if (patch.quotedAmount !== undefined && patch.quotedAmount !== record.quotedAmount) bits.push(`Quoted ${patch.quotedAmount != null ? formatMoney(patch.quotedAmount) : '—'}`);
    if (patch.paidAmount !== undefined && patch.paidAmount !== record.paidAmount) bits.push(`Paid ${formatMoney(patch.paidAmount)}`);
    const body = bits.join(' · ') || 'Payment updated';
    const eventId = makeId('e');
    const event: CaseEvent = { id: eventId, caseId: record.id, kind: 'payment', body, occurredAt: updated.updatedAt };
    let confirmedPayment: Awaited<ReturnType<typeof updateCasePaymentWithEvent>> | null = null;
    applyCaseEvent(event);
    void settleOptimisticWrite(
      async () => { confirmedPayment = await updateCasePaymentWithEvent(record.id, eventId, patch); },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        setCases(previous);
        setCaseEvents((current) => current.filter((item) => item.id !== eventId));
      },
      'The payment change', next, previous,
    ).then((saved) => {
      if (!saved || !confirmedPayment) return;
      const confirmed = confirmedPayment as Awaited<ReturnType<typeof updateCasePaymentWithEvent>>;
      setCases((current) => current.map((item) => item.id === record.id ? {
        ...item,
        paidAmount: confirmed.paidAmount,
        paymentStatus: confirmed.paymentStatus,
        quotedAmount: confirmed.quotedAmount,
        updatedAt: confirmed.occurredAt,
      } : item));
      setCaseEvents((current) => current.map((item) => item.id === eventId ? {
        ...item,
        body: confirmed.eventBody,
        occurredAt: confirmed.occurredAt,
      } : item));
    });
  }

  function saveCaseSummary(record: CaseRecord, summary: string) {
    if (!mutationSlotAvailable('The case summary')) return;
    const updated: CaseRecord = { ...record, summary: summary.trim(), updatedAt: new Date().toISOString() };
    const previous = cases;
    const next = previous.map((item) => (item.id === record.id ? updated : item));
    setCases(next);
    void settleOptimisticWrite(
      () => updateCase(updated),
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => setCases(previous),
      'The case summary', next, previous,
    );
  }

  function openCaseById(caseId: string) {
    if (activeCaseId === caseId) return;
    openCase(caseId);
  }

  // A step completed on a path other than the Done sheet (a VOB answered, an
  // outcome recorded) that left an open case with no open step: ask for the
  // next one once the screen is clear. "Later" leaves it under NEEDS A NEXT
  // STEP on Today until one is set.
  function promptNextStepIfNone(record: CaseRecord, list: FollowUp[]) {
    if (!isOpenCase(record) || openStepCount(list, record.id) > 0) return;
    afterSheetCloses(() => {
      Alert.alert(
        'Set the next step',
        `${record.title} has no open step now. Set what comes next so it stays on Today, or close the case.`,
        [
          { text: 'Later', style: 'cancel' },
          { text: 'Set next step', onPress: () => openNextStepForCase(record) },
        ],
      );
    }, { ifScreenBusy: 'wait' });
  }

  function openCaseNextStep(record: CaseRecord) {
    setStepForm({ kind: 'follow_up', when: 'tomorrow', customDate: '', time: '', timePeriod: 'AM', waitingOn: '', note: '' });
    setCaseNextStepCaseId(record.id);
  }

  // From Today (NEEDS A NEXT STEP) or a prompt: the next-step editor lives
  // inside the case file, so open the file first (same render batch).
  function openNextStepForCase(record: CaseRecord) {
    if (activeCaseIdRef.current !== record.id) openCase(record.id);
    openCaseNextStep(record);
  }

  return {
    activeCase, openCase, notePendingCaseField, flushPendingCaseFields, caseFieldResets,
    closeCase, applyCaseEvent, saveCasePayment, openCaseById, promptNextStepIfNone, openCaseNextStep, openNextStepForCase,
  };
}

export type CaseFileModel = ReturnType<typeof useCaseFile>;

// Creating a case and changing its status, details, payments and contacts.
export function useCaseEdits(
  shellState: ShellStateModel,
  sessionState: SessionStateModel,
  networkState: NetworkStateModel,
  caseState: CaseStateModel,
  packetState: PacketStateModel,
  referralState: ReferralStateModel,
  directoryState: DirectoryStateModel,
  workspaceState: WorkspaceStateModel,
  todayState: TodayStateModel,
  leadState: LeadStateModel,
  matchFormState: MatchFormStateModel,
  recordings: RecordingsModel,
  snapshotSync: SnapshotSyncModel,
  caseFile: CaseFileModel,
  serverRefresh: ServerRefreshModel,
) {
  const { anySheetOpenRef, sheetOpenedCountRef } = shellState;
  const {
    session, rejectedList, refreshInFlightRef, notifPrePromptVisible, welcomeVisible, authGenerationRef, members, activeUserId, activeUserIdRef,
    afterSheetCloses,
  } = sessionState;
  const {
    partners, referrals, referralMatches, touches, selectedPartner, showAddPartner, showAddReferral, touchPartner, followUps, setFollowUps,
    scorecards, latestSnapshotRef,
  } = networkState;
  const {
    cases, setCases, activeCaseId, activeCaseIdRef, outreach, caseContacts, setCaseContacts, setCaseEvents, showNewCase, setShowNewCase, caseForm,
    setCaseForm, caseContactForm, setCaseContactForm, caseEditForm, setCaseEditForm, caseBusinessForm, setCaseBusinessForm, casePaymentForm,
    setCasePaymentForm, latestCasesRef,
  } = caseState;
  const { packetTarget } = packetState;
  const { showHandoffs, outcomeFollowUp } = referralState;
  const { showOrgProfile, showGlobalDirectory, showPartnerImport } = directoryState;
  const { showBusinessDashboard, showWorkspace } = workspaceState;
  const { doneCard, nextStepCard, snoozeCard, showQuickAdd, contactPick, todayQuickNote } = todayState;
  const { showNewLead, caseRetries, setCaseRetries, caseFormRetry, setCaseFormRetry, caseRetriesRef } = leadState;
  const {
    showMatchExplanation, selectedMatchId, currentMatchFormRef, matchClientLabel, matchType, matchInsurance, matchNetworkPreferences, matchState,
    matchBudget, matchTherapies, matchPopulation, matchLocationPreference, matchMustHave, placementSheet, placementCompareId, attachCase,
    setAttachCase, attachAfterNewCaseRef, attachMatchRef,
  } = matchFormState;
  const { showDayReview } = recordings;
  const { refreshBusiness, settleOptimisticWrite, mutationSlotAvailable } = snapshotSync;
  const { activeCase, openCase, closeCase, applyCaseEvent, saveCasePayment } = caseFile;
  const { refreshFromServer } = serverRefresh;
  function failCaseChange(message: string, rollback: () => void) {
    if (message.includes('Account changed before the case operation completed')) return;
    rollback();
    Alert.alert('Case file', message);
  }

  function saveNewCase() {
    if (!caseForm.title.trim()) {
      Alert.alert('Name the case', 'A title is required — the family name and who the case is about works well.');
      return;
    }
    if (!mutationSlotAvailable('The case')) return;
    // A retry of a case that did not save sends the same ids again (only
    // from the form opened for that retry).
    const retrying = caseFormRetry;
    const ids = retrying?.ids ?? { caseId: makeId('c'), contactId: makeId('cc'), followUpId: makeId('f') };
    const submittedForm = caseForm;
    // Case hub: this case is being created for a match ("New case" on "Which
    // case is this for?"). The match is attached once the case has saved.
    // A retry of such a case keeps its match with it.
    const attachTarget = attachAfterNewCaseRef.current ?? retrying?.attachTarget ?? null;
    attachAfterNewCaseRef.current = null;
    if (retrying) setCaseRetries((current) => current.filter((item) => item !== retrying));
    setCaseFormRetry(null);
    const now = new Date().toISOString();
    const record: CaseRecord = {
      id: ids.caseId,
      title: caseForm.title.trim(),
      status: caseForm.status,
      summary: caseForm.summary.trim(),
      leadSource: caseForm.leadSource,
      leadSourceDetail: caseForm.leadSourceDetail.trim(),
      lostReason: '',
      stageChangedAt: now,
      paymentStatus: 'none',
      quotedAmount: null,
      paidAmount: 0,
      createdAt: now,
      updatedAt: now,
    };
    const hasPrimaryContact = Boolean(caseForm.contactName.trim() || caseForm.contactPhone.trim() || caseForm.contactEmail.trim());
    const primaryContact: CaseContact | null = hasPrimaryContact ? {
      id: ids.contactId,
      caseId: record.id,
      name: caseForm.contactName.trim(),
      relationship: caseForm.contactRelationship.trim(),
      phone: caseForm.contactPhone.trim(),
      email: caseForm.contactEmail.trim(),
      isPrimary: true,
      note: '',
    } : null;
    const previous = cases;
    setCases([record, ...cases]);
    setShowNewCase(false);
    setCaseForm(makeEmptyCaseForm());
    let nextFollowUps = followUps;
    let firstCall: FollowUp | null = null;
    if (record.status === 'inquiry') {
      // AUTO-CREATE (v4): a new inquiry is a new lead — the first call goes
      // on today's list automatically. Case-linked, due today.
      firstCall = {
        id: ids.followUpId,
        caseId: record.id,
        kind: 'first_call',
        title: `First call — ${record.title}`,
        dueOn: localDateStamp(),
        status: 'open',
        note: '',
      };
    } else {
      // Follow-up timeline: any other open case starts with a follow-up 48
      // hours out (closed and lost cases get none).
      firstCall = initialCaseFollowUp(ids.followUpId, record, new Date());
    }
    if (firstCall) {
      nextFollowUps = [firstCall, ...followUps];
      setFollowUps(nextFollowUps);
    }
    void settleOptimisticWrite(
      () => createCaseBundle(record, primaryContact, firstCall, activeUserId),
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        setCases(previous);
        setFollowUps(followUps);
      },
      'The case',
      [record, ...previous],
      previous,
      {
        // The form closed and reset before the write. Bring it back filled
        // in, with the reason and the same ids, once it has finished closing.
        onRejected: (error) => {
          const retryable = isRetryable(error);
          // The form is filled back in only when it reopens for this retry:
          // it may be open on another case by now.
          const retry: CaseRetry = {
            ids,
            retryable,
            form: submittedForm,
            attachTarget,
            message: retryable
              ? 'The case did not reach the server (no connection). Nothing is lost: tap Retry when you have signal.'
              : `The case was not saved: ${describeError(error)}`,
          };
          caseRetriesRef.current = [...caseRetriesRef.current, retry];
          setCaseRetries((current) => [...current, retry]);
          // As for a lead: a file opened on the unsaved case closes with it.
          if (activeCaseIdRef.current === ids.caseId) closeCase();
          afterSheetCloses(() => { setCaseForm(retry.form); setCaseFormRetry(retry); setShowNewCase(true); }, { ifScreenBusy: 'wait', stillWanted: () => caseRetriesRef.current.includes(retry) });
          return true;
        },
      },
    ).then((saved) => {
      if (!saved) return;
      countUse('case_created');
      // Made for a match: the match is saved to the new case and the screen
      // stays where it was (the Match screen, or Home). Otherwise the new
      // case file opens.
      if (attachTarget) attachMatchRef.current(attachTarget, record.id);
      else afterSheetCloses(() => openCase(record.id));
    });
  }

  function openNewCaseForm() {
    // A case still waiting for its retry (the oldest) opens with its draft,
    // not blank (and a reopen still pending for it then finds it taken or
    // done). A draft that was made for a match keeps that match with it
    // (saveNewCase); one made for the match form attaches only if the form
    // still holds that match (attachMatchToCase).
    const waiting = caseRetries[0] ?? null;
    setCaseFormRetry(waiting);
    setCaseForm(waiting ? waiting.form : makeEmptyCaseForm());
    setShowNewCase(true);
    // Opened on its own (not for a match): no match waits for this case.
    attachAfterNewCaseRef.current = null;
  }

  // Case hub: "New case" on "Which case is this for?". The usual New case
  // form opens once that sheet has closed, titled from the match; saving it
  // creates the case as always and then attaches the match (saveNewCase).
  // It opens blank: a draft waiting for its retry is another family's case
  // and stays waiting (this match would be saved to it otherwise). The one
  // exception is a draft that was made for this very match: that is this
  // family's case, so it comes back instead of a second one being typed.
  function openNewCaseForAttach(title: string) {
    const request = attachCase;
    if (!request) return;
    setAttachCase(null);
    afterSheetCloses(() => {
      const waiting = caseRetriesRef.current.find((item) => sameAttachTarget(item.attachTarget, request.target)) ?? null;
      setCaseFormRetry(waiting);
      setCaseForm(waiting ? waiting.form : { ...makeEmptyCaseForm(), title: title.trim() });
      setShowNewCase(true);
      attachAfterNewCaseRef.current = request.target;
    });
  }

  function closeNewCaseForm() {
    // Cancelling a retry's form discards that draft; cancelling a new case
    // leaves one still waiting for its retry alone.
    const session = caseFormRetry;
    if (session) setCaseRetries((current) => current.filter((item) => item !== session));
    attachAfterNewCaseRef.current = null;
    setCaseFormRetry(null);
    setShowNewCase(false);
  }

  function changeCaseStatus(record: CaseRecord, status: CaseStatus) {
    if (status === record.status) return;
    if (!mutationSlotAvailable('The case status change')) return;
    const changedAt = new Date().toISOString();
    const updated: CaseRecord = { ...record, status, stageChangedAt: changedAt, updatedAt: changedAt };
    const previous = cases;
    const next = previous.map((item) => (item.id === record.id ? updated : item));
    setCases(next);
    // Closed or lost: its open steps are skipped (check-ins stay), as the
    // server's close trigger does, so they leave Today now.
    const nextFollowUps = skipFollowUpsOnCaseClose(followUps, record.id, record.status, status, changedAt);
    if (nextFollowUps !== followUps) setFollowUps(nextFollowUps);
    const eventId = makeId('e');
    const event: CaseEvent = {
      id: eventId,
      caseId: record.id,
      kind: 'status_change',
      body: `${record.status} → ${status}`,
      occurredAt: updated.updatedAt,
    };
    applyCaseEvent(event);
    // Reopened from closed or lost: the server brings back the steps that
    // close skipped (the app never loads skipped steps), so read them back.
    const inactive = (value: CaseStatus) => value === 'closed' || value === 'lost';
    const reopening = inactive(record.status) && !inactive(status);
    void settleOptimisticWrite(
      () => updateCaseWithEvent(updated, event),
      { partners, referrals, referralMatches, touches, followUps: nextFollowUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        setCases(previous);
        if (nextFollowUps !== followUps) setFollowUps(followUps);
        setCaseEvents((current) => current.filter((item) => item.id !== eventId));
      },
      'The case status change', next, previous,
    ).then((saved) => {
      if (saved && inactive(status) && !inactive(record.status)) countUse('case_closed');
      if (saved && reopening) readBackReopenedCase();
    });
  }

  // A closed or lost case was reopened: the server put back the steps its
  // close skipped, and this device never loads skipped steps, so read them
  // back. A refresh already running began before the reopen (it finds the
  // change and keeps nothing it read), so a fresh one follows it.
  function readBackReopenedCase() {
    const userId = activeUserIdRef.current;
    const generation = authGenerationRef.current;
    const running = refreshInFlightRef.current;
    void (running ? running.catch(() => 'ok' as const) : Promise.resolve('ok' as const))
      .then(() => {
        if (activeUserIdRef.current !== userId || authGenerationRef.current !== generation) return 'ok' as const;
        return refreshFromServer('pull');
      })
      .catch(() => undefined);
  }

  function selectCasePaymentStatus(record: CaseRecord, status: PaymentStatus) {
    if (status === record.paymentStatus) return;

    if (status === 'quoted' && record.paidAmount === 0 && record.quotedAmount == null) {
      // iOS and the web app's dialog both take a typed amount; Android's Alert cannot.
      if (Platform.OS === 'android') {
        Alert.alert('Enter the quote first', 'Add the quoted amount. The payment status will change to quoted automatically.');
        return;
      }
      Alert.prompt(
        'Enter quoted amount',
        'A case can only be marked quoted when it has a quote. Enter the whole-dollar amount and both will be saved together.',
        (value) => {
          if (value == null || value.trim() === '') return;
          const normalized = value.trim();
          if (!/^\$?(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(normalized)) {
            Alert.alert('Enter a valid quote', 'Use a positive whole-dollar amount, such as 7500 or $7,500.');
            return;
          }
          const quotedAmount = Number(normalized.replace(/[$,]/g, ''));
          if (!Number.isSafeInteger(quotedAmount) || quotedAmount <= 0 || quotedAmount > 10000000) {
            Alert.alert('Enter a valid quote', 'The quote must be between $1 and $10,000,000.');
            return;
          }
          saveCasePayment(record, { paymentStatus: 'quoted', quotedAmount });
        },
        'plain-text',
        '',
        'number-pad',
      );
      return;
    }

    if (status === 'quoted' && record.paidAmount > 0) {
      Alert.alert('Payment already recorded', 'Quoted status requires a zero paid total. Correct the paid amount first, or keep the current payment status.');
      return;
    }
    if (status === 'none' && (record.paidAmount > 0 || record.quotedAmount != null)) {
      Alert.alert('Clear payment amounts first', 'None requires both the quoted amount and paid total to be empty or zero.');
      return;
    }
    if ((status === 'deposit' || status === 'partial') && record.paidAmount <= 0) {
      Alert.alert('Record a payment first', 'Deposit and partial statuses require a paid amount greater than zero.');
      return;
    }
    if (status === 'partial' && record.quotedAmount != null && record.paidAmount >= record.quotedAmount) {
      Alert.alert('Already fully paid', 'The paid total meets or exceeds the quote, so this case cannot be marked partial.');
      return;
    }
    if (status === 'paid' && (record.paidAmount <= 0 || (record.quotedAmount != null && record.paidAmount < record.quotedAmount))) {
      Alert.alert('Paid total is too low', 'Paid status requires a positive paid total that meets or exceeds the quote.');
      return;
    }

    saveCasePayment(record, { paymentStatus: status });
  }

  function saveCaseDetails() {
    if (!activeCase || !caseEditForm) return;
    const title = caseEditForm.title.trim();
    const summary = caseEditForm.summary.trim();
    if (!title) {
      Alert.alert('Name the case', 'A case name is required.');
      return;
    }
    if (title === activeCase.title && summary === activeCase.summary) {
      setCaseEditForm(null);
      return;
    }
    if (!mutationSlotAvailable('The case details')) return;
    const detailsPatch: { title?: string; summary?: string } = {};
    if (title !== activeCase.title) detailsPatch.title = title;
    if (summary !== activeCase.summary) detailsPatch.summary = summary;
    const updated: CaseRecord = { ...activeCase, ...detailsPatch, updatedAt: new Date().toISOString() };
    const previous = cases;
    const next = previous.map((item) => (item.id === activeCase.id ? updated : item));
    const changes: string[] = [];
    if (detailsPatch.title !== undefined) changes.push(`Case name: ${activeCase.title} → ${title}`);
    if (detailsPatch.summary !== undefined) changes.push('Summary updated');
    const event: CaseEvent = {
      id: makeId('e'),
      caseId: activeCase.id,
      kind: 'system',
      body: changes.join(' · '),
      occurredAt: updated.updatedAt,
    };
    let confirmedDetails: Awaited<ReturnType<typeof updateCaseDetailsWithEvent>> | null = null;
    setCases(next);
    setCaseEditForm(null);
    applyCaseEvent(event);
    void settleOptimisticWrite(
      async () => {
        confirmedDetails = await updateCaseDetailsWithEvent(activeCase.id, event.id, detailsPatch, event.body);
      },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        setCases(previous);
        setCaseEvents((current) => current.filter((item) => item.id !== event.id));
      },
      'The case details', next, previous,
    ).then((saved) => {
      if (!saved || !confirmedDetails) return;
      const confirmed = confirmedDetails as Awaited<ReturnType<typeof updateCaseDetailsWithEvent>>;
      setCases((current) => current.map((item) => item.id === activeCase.id ? {
        ...item,
        ...(detailsPatch.title !== undefined ? { title: confirmed.title } : {}),
        ...(detailsPatch.summary !== undefined ? { summary: confirmed.summary } : {}),
        updatedAt: confirmed.occurredAt,
      } : item));
      setCaseEvents((current) => current.map((item) => item.id === event.id ? {
        ...item,
        body: confirmed.eventBody,
        occurredAt: confirmed.occurredAt,
      } : item));
    });
  }

  function saveCaseBusinessDetails() {
    if (!activeCase || !caseBusinessForm) return;
    const leadSource = caseBusinessForm.leadSource.trim() || 'Unspecified';
    const leadSourceDetail = caseBusinessForm.leadSourceDetail.trim();
    const lostReason = caseBusinessForm.lostReason.trim();
    if (leadSource === activeCase.leadSource
      && leadSourceDetail === activeCase.leadSourceDetail
      && lostReason === activeCase.lostReason) {
      setCaseBusinessForm(null);
      return;
    }
    if (!mutationSlotAvailable('The case business details')) return;
    const updatedAt = new Date().toISOString();
    const updated: CaseRecord = { ...activeCase, leadSource, leadSourceDetail, lostReason, updatedAt };
    const previous = cases;
    const next = previous.map((item) => item.id === activeCase.id ? updated : item);
    const changes: string[] = [];
    if (leadSource !== activeCase.leadSource) changes.push(`Lead source: ${activeCase.leadSource} → ${leadSource}`);
    if (leadSourceDetail !== activeCase.leadSourceDetail) changes.push('Lead-source detail updated');
    if (lostReason !== activeCase.lostReason) changes.push(lostReason ? 'Lost reason updated' : 'Lost reason cleared');
    const event: CaseEvent = {
      id: makeId('e'),
      caseId: activeCase.id,
      kind: 'system',
      body: changes.join(' · ') || 'Business details updated',
      occurredAt: updatedAt,
    };
    let confirmed: Awaited<ReturnType<typeof updateCaseBusinessDetailsWithEvent>> | null = null;
    setCases(next);
    setCaseBusinessForm(null);
    applyCaseEvent(event);
    void settleOptimisticWrite(
      async () => {
        confirmed = await updateCaseBusinessDetailsWithEvent(activeCase.id, event.id, {
          leadSource,
          leadSourceDetail,
          lostReason,
        }, event.body);
      },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        setCases(previous);
        setCaseEvents((current) => current.filter((item) => item.id !== event.id));
      },
      'The case business details', next, previous,
    ).then((saved) => {
      if (!saved || !confirmed) return;
      const result = confirmed as Awaited<ReturnType<typeof updateCaseBusinessDetailsWithEvent>>;
      setCases((current) => current.map((item) => item.id === activeCase.id ? {
        ...item,
        leadSource: result.leadSource,
        leadSourceDetail: result.leadSourceDetail,
        lostReason: result.lostReason,
        updatedAt: result.occurredAt,
      } : item));
      setCaseEvents((current) => current.map((item) => item.id === event.id ? {
        ...item,
        body: result.eventBody,
        occurredAt: result.occurredAt,
      } : item));
      void refreshBusiness();
    });
  }

  function addCasePayment() {
    if (!activeCase || !casePaymentForm) return;
    const paymentForm = casePaymentForm;
    const amount = parseWholeDollars(casePaymentForm.amount) ?? 0;
    if (!Number.isSafeInteger(amount) || amount <= 0 || amount > 10000000) {
      Alert.alert('Enter a payment', 'Add the amount received in whole dollars, up to $10,000,000.');
      return;
    }
    if (!mutationSlotAvailable('The additional payment')) return;
    const paidAmount = activeCase.paidAmount + amount;
    const paymentStatus: PaymentStatus = activeCase.quotedAmount != null && paidAmount >= activeCase.quotedAmount ? 'paid' : 'partial';
    const updated: CaseRecord = { ...activeCase, paidAmount, paymentStatus, updatedAt: new Date().toISOString() };
    const note = paymentForm.note.trim();
    const event: CaseEvent = {
      id: paymentForm.eventId,
      caseId: activeCase.id,
      kind: 'payment',
      body: `Payment received: ${formatMoney(amount)}${note ? ` · ${note}` : ''} · Total paid: ${formatMoney(paidAmount)}`,
      occurredAt: updated.updatedAt,
    };
    const previous = cases;
    const next = previous.map((item) => (item.id === activeCase.id ? updated : item));
    const paymentCaseId = activeCase.id;
    let confirmedPayment: Awaited<ReturnType<typeof recordCasePayment>> | null = null;
    setCases(next);
    setCasePaymentForm(null);
    applyCaseEvent(event);
    void settleOptimisticWrite(
      async () => { confirmedPayment = await recordCasePayment(activeCase.id, event.id, amount, note); },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => {
        setCases(previous);
        // Reopened only over its own case file: shown in another one, Save
        // would record this payment on the wrong family.
        if (activeCaseIdRef.current === paymentCaseId) setCasePaymentForm(paymentForm);
        setCaseEvents((current) => current.filter((item) => item.id !== event.id));
      },
      'The additional payment', next, previous,
    ).then((saved) => {
      if (!saved || !confirmedPayment) return;
      const confirmed = confirmedPayment as Awaited<ReturnType<typeof recordCasePayment>>;
      setCases((current) => current.map((item) => item.id === activeCase.id ? {
        ...item,
        paidAmount: confirmed.paidAmount,
        paymentStatus: confirmed.paymentStatus,
        updatedAt: confirmed.occurredAt,
      } : item));
      setCaseEvents((current) => current.map((item) => item.id === event.id ? {
        ...item,
        body: confirmed.eventBody,
        occurredAt: confirmed.occurredAt,
      } : item));
    });
  }

  function saveCaseContact() {
    if (!caseContactForm || !activeCase) return;
    if (!caseContactForm.name.trim()) {
      Alert.alert('Name the contact', 'Add at least a name so you know who this is later.');
      return;
    }
    if (!mutationSlotAvailable('The case contact')) return;
    const form = caseContactForm;
    const existing = caseContacts.find((item) => item.id === form.id) || null;
    const contact: CaseContact = {
      id: form.id || makeId('cc'),
      caseId: activeCase.id,
      name: form.name.trim(),
      relationship: form.relationship.trim(),
      phone: form.phone.trim(),
      email: form.email.trim(),
      note: form.note.trim(),
      isPrimary: form.isPrimary || (!existing && caseContacts.length === 0),
    };
    // Exactly one primary: the RPC demotes the old primary and upserts this
    // contact in one transaction; the same result is mirrored optimistically.
    const previousContacts = caseContacts;
    const baseContacts = contact.isPrimary
      ? caseContacts.map((item) => ({ ...item, isPrimary: false }))
      : caseContacts;
    const nextContacts = existing
      ? baseContacts.map((item) => item.id === contact.id ? contact : item)
      : [...baseContacts, contact];
    setCaseContacts(activeCase.id, nextContacts);
    setCaseContactForm(null);
    void settleOptimisticWrite(
      () => saveContactAtomic(contact),
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      { partners, referrals, referralMatches, touches, followUps, scorecards },
      () => setCaseContacts(activeCase.id, previousContacts),
      'The case contact', cases, cases,
    );
  }

  function removeCaseContact(contact: CaseContact) {
    Alert.alert('Remove contact?', `${contact.name} will be removed from this case file.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => {
        if (!mutationSlotAvailable('The contact removal')) return;
        const previousContacts = caseContacts;
        const nextContacts = caseContacts.filter((item) => item.id !== contact.id);
        setCaseContacts(contact.caseId, nextContacts);
        void settleOptimisticWrite(
          () => deleteContact(contact.id),
          { partners, referrals, referralMatches, touches, followUps, scorecards },
          { partners, referrals, referralMatches, touches, followUps, scorecards },
          () => setCaseContacts(contact.caseId, previousContacts),
          'The contact removal', cases, cases,
        );
      } },
    ]);
  }

  // ─── Follow-up outreach ─────────────────────────────────────────────────
  // Draft (by hand or with AI), send from the phone's own Messages / Mail /
  // dialer, and — once it is sent or the call is logged — close the step it
  // came from and set the next follow-up 48 hours out (src/lib/outreach.ts).

  // Who signs a draft: the member name, or (offline, before members load) the
  // name given at sign-up.
  const senderName = members.find((member) => member.userId === activeUserId.toLowerCase())?.displayName
    || (typeof session?.user?.user_metadata?.display_name === 'string' ? session.user.user_metadata.display_name : '')
    || '';
  latestSnapshotRef.current = { partners, referrals, referralMatches, touches, followUps, scorecards };
  currentMatchFormRef.current = matchFormSignature([
    selectedMatchId, matchClientLabel, matchType, matchState, matchInsurance, matchNetworkPreferences,
    matchBudget, matchTherapies, matchMustHave, matchPopulation, matchLocationPreference,
  ]);
  latestCasesRef.current = cases;
  const sheetOpenNow = Boolean(
    selectedPartner || showAddPartner || showAddReferral || touchPartner || packetTarget || outcomeFollowUp
    || activeCaseId || showNewCase || showNewLead || showOrgProfile || showBusinessDashboard || showGlobalDirectory || showPartnerImport || showDayReview || showMatchExplanation
    || showWorkspace || doneCard || nextStepCard || snoozeCard || showQuickAdd || contactPick || todayQuickNote
    || outreach || rejectedList || welcomeVisible || notifPrePromptVisible
    || placementSheet || placementCompareId || showHandoffs || attachCase,
  );
  if (sheetOpenNow && !anySheetOpenRef.current) sheetOpenedCountRef.current += 1;
  anySheetOpenRef.current = sheetOpenNow;

  return {
    failCaseChange, saveNewCase, openNewCaseForm, openNewCaseForAttach, closeNewCaseForm, changeCaseStatus, readBackReopenedCase, selectCasePaymentStatus, saveCaseDetails,
    saveCaseBusinessDetails, addCasePayment, saveCaseContact, removeCaseContact, senderName,
  };
}

export type CaseEditsModel = ReturnType<typeof useCaseEdits>;

// Calls, texts and emails from a case file, notes on its timeline, and its
// documents.
export function useCaseTimeline(
  sessionState: SessionStateModel,
  caseState: CaseStateModel,
  sampleState: SampleStateModel,
  caseFile: CaseFileModel,
  caseEdits: CaseEditsModel,
) {
  const { session } = sessionState;
  const { sampleIdx } = sampleState;
  const {
    activeCaseIdRef, caseEvents, setCaseEvents, setCaseDocuments, timelineDraft, setTimelineDraft, timelineKind, setTimelineKind, quickNoteContact,
    setQuickNoteContact, quickNoteText, setQuickNoteText, docLabel, setDocLabel, setDocUploading, setDocView,
  } = caseState;
  const { activeCase, applyCaseEvent } = caseFile;
  const { failCaseChange } = caseEdits;
  // One-tap contact action: open the dialer/messages/mail AND log the
  // timeline event, then offer the skippable quick note.
  async function confirmReply(contact: CaseContact) {
    if(!activeCase || activeCase.id !== contact.caseId)return;
    const current = captureInteractionScope(sessionState);
    const event: CaseEvent = {id:makeId('e'),caseId:activeCase.id,kind:'text',body:'Confirmed two-way contact: family replied',contactId:contact.id,occurredAt:new Date().toISOString()};
    try { await logContactActivity(event,null,sessionState.activeUserId); if (current()) applyCaseEvent(event); }
    catch(e){ if (current()) Alert.alert('Reply not saved',describeError(e)); }
  }
  async function contactAction(contact: CaseContact, kind: 'call' | 'text' | 'email') {
    if (!activeCase || activeCase.id !== contact.caseId) return;
    const current = captureInteractionScope(sessionState);
    const viewing = () => current() && activeCaseIdRef.current === activeCase.id;
    const target = kind === 'call' ? contact.phone.replace(/[^\d+]/g, '') : kind === 'text' ? contact.phone.replace(/[^\d+]/g, '') : contact.email;
    if (!target) {
      Alert.alert('Nothing to send to', kind === 'email' ? 'This contact has no email address.' : 'This contact has no phone number.');
      return;
    }
    let suffix = '';
    if (kind === 'email') {
      try {
        const url = `mailto:${target}`;
        const supported = await Linking.canOpenURL(url);
        if (!viewing()) return;
        if (!supported) throw new Error('Unsupported contact action');
        await Linking.openURL(url);
      } catch {
        Alert.alert('Unable to open', 'This device could not open that action. Nothing was logged.');
        return;
      }
      // A browser says nothing about whether a mail app opened (a computer
      // may have none): ask, as for a call or a text, once ReferralFit is
      // in front again (an alert shown behind Mail can be dropped on iOS).
      {
        await untilAppInFront();
        if (!viewing()) return;
        const sent = await new Promise<boolean>((resolve) => {
          Alert.alert(`Email ${contact.name}`, `${target}\n\nYour email app should open. Log it here once it is sent.`, [
            { text: 'Not now', style: 'cancel', onPress: () => resolve(false) },
            { text: 'I emailed', onPress: () => resolve(true) },
          ], { cancelable: true, onDismiss: () => resolve(false) });
        });
        if (!sent) return;
      }
    } else {
      const opened = await openCallOrText(kind, contact.phone, contact.name, viewing);
      if (!viewing()) return;
      suffix = outcomeSuffix(opened);
      if (opened === 'declined') return;
      if (opened === 'failed') {
        Alert.alert('Unable to open', 'This device could not open that action. Nothing was logged.');
        return;
      }
    }
    if (!viewing()) return;
    const verbs = { call: 'Called', text: 'Texted', email: 'Emailed' } as const;
    const eventId = makeId('e');
    const event: CaseEvent = {
      id: eventId,
      caseId: activeCase.id,
      kind,
      body: `${verbs[kind]} ${contact.name}${contact.relationship ? ` (${contact.relationship})` : ''}${suffix}`,
      contactId: contact.id,
      occurredAt: new Date().toISOString(),
    };
    // Do not take a family off New Leads until the contact log is saved or durably queued.
    try { await logContactActivity(event, null, sessionState.activeUserId); }
    catch (error) { if (current()) Alert.alert('Contact not logged', describeError(error)); return; }
    if (!current()) return;
    applyCaseEvent(event);
    if (!viewing()) return;
    setQuickNoteContact({ contact, kind });
    setQuickNoteText('');
  }

  function saveQuickNote() {
    if (!quickNoteContact || !activeCase || !quickNoteText.trim()) {
      setQuickNoteContact(null);
      setQuickNoteText('');
      return;
    }
    const { contact } = quickNoteContact;
    const eventId = makeId('e');
    const event: CaseEvent = {
      id: eventId,
      caseId: activeCase.id,
      kind: 'note',
      body: quickNoteText.trim(),
      contactId: contact.id,
      occurredAt: new Date().toISOString(),
    };
    applyCaseEvent(event);
    setQuickNoteContact(null);
    setQuickNoteText('');
    logCaseEvent(activeCase.id, 'note', event.body, { contactId: contact.id }, eventId)
      .catch((error) => failCaseChange(`The note could not be saved: ${error.message}`, () => {
        setCaseEvents((current) => current.filter((item) => item.id !== eventId));
      }));
  }

  function addTimelineEntry() {
    if (!activeCase || !timelineDraft.trim()) return;
    const eventId = makeId('e');
    const event: CaseEvent = {
      id: eventId,
      caseId: activeCase.id,
      kind: timelineKind,
      body: timelineDraft.trim(),
      occurredAt: new Date().toISOString(),
    };
    applyCaseEvent(event);
    setTimelineDraft('');
    setTimelineKind('note');
    logCaseEvent(activeCase.id, event.kind, event.body, {}, eventId)
      .catch((error) => failCaseChange(`The entry could not be saved: ${error.message}`, () => {
        setCaseEvents((current) => current.filter((item) => item.id !== eventId));
      }));
  }

  // ─── Case documents (private bucket, signed URLs only) ───────────────────

  async function pickCaseDocument() {
    if (!activeCase || !session?.user?.id) return;
    // No file is kept on a sample case: it would be lost when the samples go.
    if (blockedForSample('document', { case: activeCase }, sampleIdx)) return;
    let result: ImagePicker.ImagePickerResult;
    try {
      result = await ImagePicker.launchImageLibraryAsync({ quality: 0.8, allowsMultipleSelection: false });
    } catch {
      Alert.alert('Photos unavailable', 'The photo library could not be opened. Case documents need a development build (expo-image-picker is a native module).');
      return;
    }
    if (result.canceled || !result.assets?.length) return;
    const asset = result.assets[0];
    const documentId = newDocumentId();
    const fileName = asset.fileName || `photo-${Date.now()}.jpg`;
    const mimeType = asset.mimeType || 'image/jpeg';
    const label = docLabel.trim() || fileName.replace(/\.[^.]+$/, '');
    setDocUploading(true);
    let uploadedPath: string | null = null;
    let metadataSaved = false;
    try {
      const { storagePath } = await uploadCaseFile({
        ownerId: session.user.id,
        caseId: activeCase.id,
        documentId,
        localUri: asset.uri,
        fileName,
        mimeType,
        sizeBytes: asset.fileSize ?? null,
      });
      uploadedPath = storagePath;
      const document: CaseDocument = {
        id: documentId,
        caseId: activeCase.id,
        label,
        storagePath,
        mimeType,
        sizeBytes: asset.fileSize ?? null,
        createdAt: new Date().toISOString(),
      };
      const eventId = makeId('e');
      const event: CaseEvent = {
        id: eventId,
        caseId: activeCase.id,
        kind: 'document',
        body: `Added document: ${label}`,
        documentId: document.id,
        occurredAt: new Date().toISOString(),
      };
      await saveDocumentWithEvent(document, event);
      metadataSaved = true;
      if (activeCaseIdRef.current === document.caseId) setCaseDocuments((current) => [...current, document]);
      setDocLabel('');
      applyCaseEvent(event);
    } catch (error) {
      let cleanupWarning = '';
      if (uploadedPath && !metadataSaved) {
        try {
          await removeCaseFile(uploadedPath);
        } catch (cleanupError) {
          cleanupWarning = ` The uploaded file also needs cleanup: ${describeError(cleanupError)}`;
        }
      }
      Alert.alert('Upload failed', `The document could not be uploaded: ${describeError(error)}.${cleanupWarning}`);
    } finally {
      setDocUploading(false);
    }
  }

  async function viewCaseDocument(document: CaseDocument) {
    try {
      const url = await createCaseFileSignedUrl(document.storagePath);
      if (document.mimeType.startsWith('image/')) {
        setDocView({ url, mimeType: document.mimeType, label: document.label });
      } else {
        Linking.openURL(url).catch(() => Alert.alert('Unable to open', 'This device could not open that document.'));
      }
    } catch (error) {
      // Documents open through a 60-second signed link, so unlike the saved
      // timeline they cannot be shown from the offline copy.
      if (isServerUnreachable(error)) {
        Alert.alert('Connection needed', 'Documents open through a short-lived signed link, so this one needs a connection. The saved copy lists it but cannot open it.');
        return;
      }
      Alert.alert('Could not open', describeError(error));
    }
  }

  function removeCaseDocument(document: CaseDocument) {
    Alert.alert('Delete document?', `"${document.label}" will be permanently removed.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: async () => {
        const linkedEventIds = caseEvents.filter((event) => event.documentId === document.id).map((event) => event.id);
        setCaseDocuments((current) => current.filter((item) => item.id !== document.id));
        try {
          await deleteDocumentRow(document.id);
          try {
            await removeCaseFile(document.storagePath);
          } catch (storageError) {
            try {
              await restoreDocumentRow(document, linkedEventIds);
            } catch (restoreError) {
              throw new Error(`File deletion failed (${describeError(storageError)}) and document metadata recovery also failed (${describeError(restoreError)}). Refresh the case before retrying.`);
            }
            throw storageError;
          }
        } catch (error) {
          // Put the document back only into its own case file: another one
          // may be open by now, and its saved copy would take this list.
          failCaseChange(`The document could not be deleted: ${describeError(error)}`, () => {
            if (activeCaseIdRef.current !== document.caseId) return;
            setCaseDocuments((current) => (current.some((item) => item.id === document.id) ? current : [...current, document]));
          });
        }
      } },
    ]);
  }

  return {
    confirmReply, contactAction, saveQuickNote, addTimelineEntry, pickCaseDocument, viewCaseDocument, removeCaseDocument,
  };
}

export type CaseTimelineModel = ReturnType<typeof useCaseTimeline>;
