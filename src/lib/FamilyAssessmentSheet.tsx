// The family assessment on a case (docs/FAMILY_ASSESSMENT.md): send the
// family a private link in the practice's name (ReferralFit emails it, or
// the practitioner texts it), see where it stands, and once it is finished,
// read the answers by section, see the card photos and the signed consent,
// and rate the level of care: by hand with the family's answers under each
// area, or starting from an AI suggestion on the practitioner's own key.
// With a key, the card photos can also be read into the case's Benefits
// (read_card): the Benefits form opens filled in, to check before saving.
// Shown inside the case file's own modal (App.tsx CaseDetailModal swaps it in).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Image,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  ScrollView,
  Share,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';


import { AssistUnavailableError, requestCardReading, requestLevelSuggestion } from './ai-assist-api';
import { cardSides, type CardReading } from './card-reading';
import { assessmentNames, caseBriefText, shareBriefProblem, type BriefInput } from './case-brief';
import { copyForSure } from './web-share';
import {
  answerSections,
  assessmentAlerts,
  currentAssessment,
  dimensionHints,
  dsmLine,
  isOpen,
  levelOfCareFacts,
  linkMessage,
  statusLine,
  type FamilyAssessment,
} from './family-assessment';
import {
  cardPhotoUrls,
  deleteFamilyAssessment,
  listFamilyAssessments,
  revokeFamilyAssessment,
  sendFamilyAssessment,
} from './family-assessment-api';
import type { LevelOfCareSeed } from './LevelOfCareSheet';
import type { DimensionKey } from './level-of-care';
import { aiKeysSupported, fetchPracticeName, getAnthropicKey } from './outreach-api';
import { countUse } from './usage';
import { shareHappened } from './share-result';
import { WEB_PAGE } from './web-layout';

const COLORS = {
  ink: '#16352E',
  inkSoft: '#38564F',
  forest: '#1F5A49',
  mintPale: '#EDF4EF',
  cream: '#F6F4EE',
  white: '#FFFFFF',
  coral: '#B4513A',
  coralPale: '#F7E7E1',
  coralText: '#8E3B28',
  gold: '#8A6A1F',
  goldPale: '#F6EFD9',
  muted: '#55645F',
  gray: '#73827D',
  line: '#DDE4DF',
};

type Props = {
  caseId: string;
  userId: string;
  /** The case's primary contact, to send to. */
  recipient: { name: string; email: string };
  onClose: () => void;
  /** Rate the level of care, starting from what the assessment says. */
  onRateLevel: (seed: LevelOfCareSeed) => void;
  /** Open Match filled in from the family's answers (src/lib/assessment-match.ts). */
  onMatch?: (answers: FamilyAssessment['answers']) => void;
  /** For the case brief (src/lib/case-brief.ts): the carrier on Benefits and the level-of-care rating. */
  planCarrier?: string;
  rated?: BriefInput['rated'];
  /** The case's title and contact names: an edited brief may not mention them. */
  caseNames?: string[];
  /** The app's carrier names for this case (the Benefits form's list), for the card reading. */
  carriers: string[];
  /** Why the Benefits form cannot open right now (still loading, offline), or null. */
  benefitsBlock: { title: string; message: string } | null;
  /** The card was read: open this case's Benefits form with it. */
  onCardRead: (caseId: string, reading: CardReading) => void;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export default function FamilyAssessmentSheet({ caseId, userId, recipient, onClose, onRateLevel, onMatch, planCarrier, rated, caseNames, carriers, benefitsBlock, onCardRead }: Props) {
  const [practiceName, setPracticeName] = useState('Your practice');
  const [list, setList] = useState<FamilyAssessment[] | null>(null);
  const [loadError, setLoadError] = useState('');
  const [name, setName] = useState(recipient.name);
  const [email, setEmail] = useState(recipient.email);
  const [busy, setBusy] = useState<'' | 'email' | 'share' | 'stop' | 'delete' | 'ai' | 'card'>('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  // `ready`: the links were asked for (so "cannot be shown" never flashes while they load).
  const [photos, setPhotos] = useState<{ front: string | null; back: string | null; ready?: boolean }>({ front: null, back: null });
  const [openSection, setOpenSection] = useState<string | null>(null);
  const [showConsent, setShowConsent] = useState(false);
  const [hasKey, setHasKey] = useState(false);
  // An earlier assessment the practitioner opened (the newest is shown otherwise).
  const [shownId, setShownId] = useState<string | null>(null);
  // In a browser: the link just made, shown with its own Copy and Share
  // buttons. Safari allows the share sheet and the clipboard only during a
  // tap, never after the wait for the server, so the web never shares or
  // copies on the tap that made the link.
  const [webLink, setWebLink] = useState<string | null>(null);
  const mountedRef = useRef(true);
  // One action at a time, even with two quick taps before a re-render.
  const busyRef = useRef(false);
  useEffect(() => () => { mountedRef.current = false; }, []);

  const load = useCallback(async () => {
    try {
      const rows = await listFamilyAssessments(caseId);
      if (mountedRef.current) { setList(rows); setLoadError(''); }
    } catch (error) {
      if (mountedRef.current) setLoadError(error instanceof Error ? error.message : 'The family assessment could not be loaded.');
    }
  }, [caseId]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    void fetchPracticeName().then((value) => { if (mountedRef.current && value.trim()) setPracticeName(value.trim()); });
  }, []);
  useEffect(() => {
    if (!aiKeysSupported) return;
    void getAnthropicKey(userId).then((key) => { if (mountedRef.current) setHasKey(Boolean(key)); });
  }, [userId]);

  const newest = useMemo(() => (list ? currentAssessment(list) : null), [list]);
  const current = useMemo(() => (list && shownId ? list.find((item) => item.id === shownId) ?? newest : newest), [list, shownId, newest]);
  const earlier = useMemo(() => (list && newest ? list.filter((item) => item.id !== newest.id) : []), [list, newest]);
  const finished = current?.status === 'submitted' ? current : null;
  const live = current && current.id === newest?.id && isOpen(current) ? current : null;
  // The case brief for programs, as built from the answers; the practitioner's edits replace it until another assessment shows.
  const builtBrief = useMemo(() => (finished ? caseBriefText({ answers: finished.answers, planCarrier, rated }) : ''), [finished, planCarrier, rated]);
  const [briefEdit, setBriefEdit] = useState<{ id: string; text: string } | null>(null);
  const brief = briefEdit && finished && briefEdit.id === finished.id ? briefEdit.text : builtBrief;

  // Danger in answers saved before the family finished: the alerts show (the answers do not, until they send it).
  // Only on the newest assessment: an old stopped or expired one is history, not "reach out today".
  const earlyAlerts = current && current.id === newest?.id && !finished && current.status !== 'revoked' && Object.keys(current.answers).length ? assessmentAlerts(current) : [];

  // Card photos: short-lived links, fetched when a finished assessment has them.
  useEffect(() => {
    if (!finished || (!finished.cardFront && !finished.cardBack)) { setPhotos({ front: null, back: null }); return; }
    let active = true;
    void cardPhotoUrls(finished).then((urls) => { if (active) setPhotos({ ...urls, ready: true }); });
    return () => { active = false; };
  }, [finished]);

  // From the form: the name and address typed. Again for a live link: the
  // family member it was sent to (the form is hidden then), so sending
  // again never switches who it is for; a link to text keeps the address.
  async function send(how: 'email' | 'share', again: FamilyAssessment | null = null) {
    if (busyRef.current) return;
    const typed = email.trim();
    // A link to text from the form keeps a valid typed address for later; a mistyped one never blocks the text.
    const address = how === 'share' ? (again || !EMAIL.test(typed) ? '' : typed) : (again ? again.recipientEmail : typed).trim();
    const who = again ? again.recipientName : name;
    if (how === 'email' && !EMAIL.test(address)) { setMessage({ ok: false, text: 'Add the family member’s email address.' }); return; }
    busyRef.current = true;
    setBusy(how);
    setMessage(null);
    try {
      const sent = await sendFamilyAssessment(caseId, who, address, how === 'email');
      countUse('assessment_sent');
      setShownId(null);
      if (how === 'share' && sent.link && Platform.OS === 'web') {
        setWebLink(linkMessage(practiceName, sent.link));
        setMessage({ ok: true, text: 'The new link is below. Copy it or share it. It works for 30 days; only the ten newest links work.' });
      } else if (how === 'share' && sent.link) {
        const shared = await Share.share({ message: linkMessage(practiceName, sent.link) });
        setMessage(shared?.action === Share.dismissedAction
          ? { ok: true, text: 'Not sent. The new link was made anyway; only the ten newest links work.' }
          : { ok: true, text: 'The link is ready to send. It works for 30 days; only the ten newest links work.' });
      } else {
        setMessage({ ok: true, text: `Emailed to ${address} in your practice’s name. Replies come to you.` });
      }
    } catch (error) {
      setMessage({ ok: false, text: error instanceof Error ? error.message : 'The assessment could not be sent.' });
    } finally {
      busyRef.current = false;
      if (mountedRef.current) { setBusy(''); void load(); }
    }
  }

  function stop() {
    if (!live || busy) return;
    Alert.alert('Stop this link?', 'The family can no longer open it. If you send a new link afterwards, they continue where they left off; the stopped link stays stopped.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Stop the link',
        style: 'destructive',
        onPress: () => {
          setBusy('stop');
          void revokeFamilyAssessment(live.id)
            .then(() => load())
            .catch((error) => setMessage({ ok: false, text: error instanceof Error ? error.message : 'The link could not be stopped.' }))
            .finally(() => { if (mountedRef.current) setBusy(''); });
        },
      },
    ]);
  }

  function remove() {
    if (!current || busy) return;
    Alert.alert('Delete this assessment?', 'The answers, the card photos and the signed consent are deleted for good. This cannot be undone.', [
      { text: 'Keep it', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          setBusy('delete');
          void deleteFamilyAssessment(current)
            .then(() => { setShownId(null); setMessage({ ok: true, text: 'Deleted.' }); return load(); })
            .catch((error) => setMessage({ ok: false, text: error instanceof Error ? error.message : 'It could not be deleted.' }))
            .finally(() => { if (mountedRef.current) setBusy(''); });
        },
      },
    ]);
  }

  function rateByHand() {
    if (!finished) return;
    onRateLevel({ fromAi: false, hints: dimensionHints(finished.answers) });
  }

  function suggest() {
    if (!finished || busy) return;
    Alert.alert(
      'Suggest ratings with AI?',
      'This sends the family’s answers to Anthropic on your own key, without names, contact details, the birth date or insurance numbers. Written answers may still mention people. Nothing is stored by ReferralFit, and you confirm every rating.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Suggest', onPress: () => { void runSuggestion(finished); } },
      ],
    );
  }

  function readCard() {
    if (!finished || busy || busyRef.current || !cardSides(finished).length) return;
    // A reading the form could not take is a call paid for nothing: say so first.
    if (benefitsBlock) { Alert.alert(benefitsBlock.title, benefitsBlock.message); return; }
    Alert.alert(
      'Read the card into Benefits?',
      'The card photos go to Anthropic on your own key to be read. ReferralFit keeps nothing from the reading. The Benefits form then opens filled in, and nothing is saved until you check it and tap Save.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Read the card', onPress: () => { void runCardReading(finished); } },
      ],
    );
  }

  async function runCardReading(assessment: FamilyAssessment) {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy('card');
    setMessage(null);
    try {
      const key = await getAnthropicKey(userId);
      if (!key) { setHasKey(false); setMessage({ ok: false, text: 'Add your Anthropic key in Workspace and settings, AI drafts.' }); return; }
      const reading = await requestCardReading(assessment.id, cardSides(assessment), carriers, key);
      countUse('card_read');
      if (!mountedRef.current) return;
      // Deleted while it was being read (here or on another phone): nothing is filled in.
      // Offline now: the reading stands, and the practitioner checks every field anyway.
      try {
        const rows = await listFamilyAssessments(caseId);
        if (!mountedRef.current) return;
        setList(rows);
        if (!rows.some((item) => item.id === assessment.id)) {
          setShownId(null);
          setMessage({ ok: false, text: 'This assessment was deleted while the card was being read, so nothing was filled in.' });
          return;
        }
      } catch {
        // keep going
      }
      if (!mountedRef.current) return;
      onCardRead(assessment.caseId, reading);
    } catch (error) {
      if (!mountedRef.current) return;
      if (error instanceof AssistUnavailableError && error.reason === 'key') setHasKey(false);
      if (error instanceof AssistUnavailableError && error.reason === 'gone') { setShownId(null); void load(); }
      setMessage({ ok: false, text: error instanceof Error ? error.message : 'The card could not be read right now.' });
    } finally {
      busyRef.current = false;
      if (mountedRef.current) setBusy('');
    }
  }

  async function runSuggestion(assessment: FamilyAssessment) {
    setBusy('ai');
    setMessage(null);
    try {
      const key = await getAnthropicKey(userId);
      if (!key) { setHasKey(false); setMessage({ ok: false, text: 'Add your Anthropic key in Workspace and settings, AI drafts.' }); return; }
      const suggestion = await requestLevelSuggestion(levelOfCareFacts(assessment.answers), key);
      // An AI suggestion came back: counted with the other AI drafts.
      countUse('ai_draft');
      if (!mountedRef.current) return;
      const ratings: LevelOfCareSeed['ratings'] = {};
      const notes: LevelOfCareSeed['notes'] = {};
      const evidence: LevelOfCareSeed['evidence'] = {};
      for (const item of suggestion) {
        ratings[item.dimension as DimensionKey] = item.rating;
        if (item.reason) notes[item.dimension as DimensionKey] = item.reason;
        if (item.evidence) evidence[item.dimension as DimensionKey] = item.evidence;
      }
      onRateLevel({ fromAi: true, ratings, notes, evidence, hints: dimensionHints(assessment.answers) });
    } catch (error) {
      if (error instanceof AssistUnavailableError && error.reason === 'key') setHasKey(false);
      setMessage({ ok: false, text: error instanceof Error ? error.message : 'The suggestion is unavailable right now.' });
    } finally {
      if (mountedRef.current) setBusy('');
    }
  }

  // The brief goes only where the practitioner sends it (the share sheet or
  // a copy). The same check as every text programs read, line by line.
  function briefReady(): string | null {
    if (!finished) return null;
    const body = brief.trim();
    if (!body) { setMessage({ ok: false, text: 'The brief is empty. Use “Start over” to build it again.' }); return null; }
    const problem = shareBriefProblem(body, [...(caseNames || []), recipient.name, ...assessmentNames(finished.answers)]);
    if (problem) { Alert.alert('Check the brief', problem); return null; }
    return body;
  }

  async function shareBrief() {
    const body = briefReady();
    if (!body) return;
    try {
      // Counted only when it went, not when the share sheet was closed without sending.
      const shared = await Share.share({ message: body });
      if (shareHappened(shared)) countUse('case_brief_shared');
    } catch {
      setMessage({ ok: false, text: 'The brief could not be shared. Copy it instead.' });
    }
  }

  async function copyBrief() {
    const body = briefReady();
    if (!body) return;
    try {
      // Counted, and shown as copied, only when it really was copied.
      if (!(await copyForSure(body))) throw new Error('not copied');
      countUse('case_brief_shared');
      setMessage({ ok: true, text: 'Brief copied. Paste it into your message to the program.' });
    } catch {
      setMessage({ ok: false, text: 'The brief could not be copied. Select the text and copy it.' });
    }
  }

  const sendForm = (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>{current ? 'Send a new assessment' : 'Send the family assessment'}</Text>
      <Text style={styles.body}>
        The family gets a private link to a full intake assessment in {practiceName}’s name, with your logo. It saves as they go, asks for one consent to share with other ethical providers to find the best fit, and comes back to this case.
      </Text>
      <Text style={styles.label}>FAMILY MEMBER</Text>
      <TextInput value={name} onChangeText={setName} placeholder="Name" placeholderTextColor={COLORS.gray} accessibilityLabel="Family member's name" maxLength={120} style={styles.input} />
      <Text style={styles.label}>EMAIL</Text>
      <TextInput value={email} onChangeText={setEmail} placeholder="Email address" placeholderTextColor={COLORS.gray} accessibilityLabel="Family member's email" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} maxLength={254} style={styles.input} />
      <TouchableOpacity accessibilityRole="button" accessibilityState={{ busy: busy === 'email' }} disabled={Boolean(busy)} onPress={() => { void send('email'); }} style={[styles.primaryButton, busy && styles.off]}>
        {busy === 'email' ? <ActivityIndicator color={COLORS.white} accessibilityLabel="Sending" /> : <Text style={styles.primaryButtonText}>Email the link</Text>}
      </TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" disabled={Boolean(busy)} onPress={() => { void send('share'); }} style={[styles.secondaryButton, busy && styles.off]}>
        <Text style={styles.secondaryButtonText}>{busy === 'share' ? 'Getting the link…' : 'Text or copy the link instead'}</Text>
      </TouchableOpacity>
    </View>
  );

  async function copyWebLink() {
    if (!webLink) return;
    try {
      if (!(await copyForSure(webLink))) throw new Error('not copied');
      setMessage({ ok: true, text: 'Link copied. Paste it into a text or an email to the family.' });
    } catch {
      setMessage({ ok: false, text: 'This browser did not copy it. Select the link in the box and copy it.' });
    }
  }

  const webLinkCard = webLink ? (
    <View style={styles.card}>
      <Text style={styles.cardTitle}>The family’s link</Text>
      <TextInput value={webLink} editable={false} multiline selectTextOnFocus accessibilityLabel="The message with the family's link" style={[styles.input, styles.briefInput, { minHeight: 90 }]} />
      <TouchableOpacity accessibilityRole="button" onPress={() => { void copyWebLink(); }} style={styles.primaryButton}>
        <Text style={styles.primaryButtonText}>Copy the link</Text>
      </TouchableOpacity>
      <TouchableOpacity accessibilityRole="button" onPress={() => { void Share.share({ message: webLink }).catch(() => undefined); }} style={styles.secondaryButton}>
        <Text style={styles.secondaryButtonText}>Share the link</Text>
      </TouchableOpacity>
    </View>
  ) : null;

  return (
    <SafeAreaView style={styles.page}>
      <View style={styles.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to case file" disabled={busy === 'ai' || busy === 'card'} onPress={onClose} style={styles.headerButton}>
          <Text style={styles.headerButtonText}>Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle} accessibilityRole="header">Family assessment</Text>
        <View style={styles.headerButton} />
      </View>
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
          {message ? (
            <View style={[styles.notice, message.ok && styles.noticeOk]} accessibilityRole="alert" accessibilityLiveRegion="polite">
              <Text style={[styles.noticeText, message.ok && styles.noticeTextOk]}>{message.text}</Text>
            </View>
          ) : null}
          {!list && !loadError ? <ActivityIndicator style={styles.loading} color={COLORS.forest} accessibilityLabel="Loading" /> : null}
          {loadError ? (
            <View style={styles.notice}>
              <Text style={styles.noticeText}>{loadError}</Text>
              <TouchableOpacity accessibilityRole="button" onPress={() => { void load(); }} style={styles.secondaryButton}><Text style={styles.secondaryButtonText}>Try again</Text></TouchableOpacity>
            </View>
          ) : null}

          {webLinkCard}

          {list && current ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>{current.id === newest?.id ? 'Status' : 'An earlier assessment'}</Text>
              <Text style={styles.body}>{statusLine(current)}</Text>
              {current.id !== newest?.id ? (
                <TouchableOpacity accessibilityRole="button" disabled={Boolean(busy)} onPress={() => setShownId(null)} style={styles.textButton}>
                  <Text style={styles.textButtonText}>Back to the newest assessment</Text>
                </TouchableOpacity>
              ) : null}
              {live ? (
                <>
                  <TouchableOpacity accessibilityRole="button" disabled={Boolean(busy)} onPress={() => { void send('share', live); }} style={[styles.secondaryButton, busy && styles.off]}>
                    <Text style={styles.secondaryButtonText}>Text or copy a new link</Text>
                  </TouchableOpacity>
                  {live.recipientEmail ? (
                    <TouchableOpacity accessibilityRole="button" disabled={Boolean(busy)} onPress={() => { void send('email', live); }} style={[styles.secondaryButton, busy && styles.off]}>
                      <Text style={styles.secondaryButtonText}>Email it again to {live.recipientEmail}</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity accessibilityRole="button" disabled={Boolean(busy)} onPress={stop} style={styles.textButton}>
                    <Text style={styles.dangerText}>Stop the link</Text>
                  </TouchableOpacity>
                </>
              ) : null}
            </View>
          ) : null}

          {earlyAlerts.length ? (
            <>
              {earlyAlerts.map((alert) => (
                <View key={alert.text} style={[styles.alert, alert.severity === 'medical' && styles.alertMedical]} accessibilityRole="alert">
                  <Text style={[styles.alertText, alert.severity === 'medical' && styles.alertTextMedical]}>{alert.text}</Text>
                </View>
              ))}
              {earlyAlerts.some((alert) => alert.severity === 'urgent') ? (
                <Text style={styles.urgentNote}>The family has not finished, but an answer they saved suggests someone may be in danger. Reach out today. If someone may be in danger, call 911; for a mental health crisis, call or text 988.</Text>
              ) : null}
            </>
          ) : null}

          {finished ? (
            <>
              {assessmentAlerts(finished).map((alert) => (
                <View key={alert.text} style={[styles.alert, alert.severity === 'medical' && styles.alertMedical]} accessibilityRole="alert">
                  <Text style={[styles.alertText, alert.severity === 'medical' && styles.alertTextMedical]}>{alert.text}</Text>
                </View>
              ))}
              {assessmentAlerts(finished).some((alert) => alert.severity === 'urgent') ? (
                <Text style={styles.urgentNote}>Reach out to the family today. If someone may be in danger, call 911; for a mental health crisis, call or text 988.</Text>
              ) : null}
              <View style={styles.card}>
                <Text style={styles.cardTitle}>Level of care</Text>
                <Text style={styles.body}>{dsmLine(finished.answers)}</Text>
                <TouchableOpacity accessibilityRole="button" disabled={Boolean(busy)} onPress={rateByHand} style={[styles.primaryButton, busy && styles.off]}>
                  <Text style={styles.primaryButtonText}>Rate the level of care</Text>
                </TouchableOpacity>
                <Text style={styles.hint}>The family’s answers show under each of the six areas.</Text>
                {aiKeysSupported && hasKey ? (
                  <TouchableOpacity accessibilityRole="button" accessibilityState={{ busy: busy === 'ai' }} disabled={Boolean(busy)} onPress={suggest} style={[styles.secondaryButton, busy && styles.off]}>
                    {busy === 'ai' ? <ActivityIndicator color={COLORS.forest} accessibilityLabel="Reading the answers" /> : <Text style={styles.secondaryButtonText}>Start from an AI suggestion</Text>}
                  </TouchableOpacity>
                ) : null}
              </View>

              {onMatch ? (
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Find programs</Text>
                  <Text style={styles.body}>Open Match filled in from these answers: who your loved one is, how the family pays, what they asked for, and the level of care you rated. The ranked programs and a draft for the family are one tap away.</Text>
                  <TouchableOpacity accessibilityRole="button" disabled={Boolean(busy)} onPress={() => onMatch(finished.answers)} style={[styles.primaryButton, busy && styles.off]}>
                    <Text style={styles.primaryButtonText}>See matches from these answers</Text>
                  </TouchableOpacity>
                  <Text style={styles.hint}>Nothing is saved until you save the match. You check every field first.</Text>
                </View>
              ) : null}

              {builtBrief ? (
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Case brief for programs</Text>
                  <Text style={styles.body}>A short summary for a program’s admissions team, from the family’s choices and your level-of-care rating. It leaves out names, contact details, dates, ID and phone numbers, money and anything the family typed in their own words. Read it, change what you like, then send it with a referral.</Text>
                  <TextInput
                    value={brief}
                    onChangeText={(value) => finished && setBriefEdit({ id: finished.id, text: value })}
                    multiline
                    maxLength={3000}
                    accessibilityLabel="The case brief"
                    style={[styles.input, styles.briefInput]}
                  />
                  <TouchableOpacity accessibilityRole="button" disabled={Boolean(busy)} onPress={() => { void shareBrief(); }} style={[styles.primaryButton, busy && styles.off]}>
                    <Text style={styles.primaryButtonText}>Share the brief</Text>
                  </TouchableOpacity>
                  <TouchableOpacity accessibilityRole="button" disabled={Boolean(busy)} onPress={() => { void copyBrief(); }} style={[styles.secondaryButton, busy && styles.off]}>
                    <Text style={styles.secondaryButtonText}>Copy the brief</Text>
                  </TouchableOpacity>
                  {briefEdit && finished && briefEdit.id === finished.id ? (
                    <TouchableOpacity accessibilityRole="button" onPress={() => setBriefEdit(null)} style={styles.textButton}>
                      <Text style={styles.textButtonText}>Start over from the answers</Text>
                    </TouchableOpacity>
                  ) : null}
                  <Text style={styles.hint}>Sending to a partner from Match? “Add the case brief” puts it in the program’s copy of the packet.</Text>
                </View>
              ) : null}

              {finished.cardFront || finished.cardBack ? (
                <View style={styles.card}>
                  <Text style={styles.cardTitle}>Insurance card</Text>
                  {photos.front ? <Image source={{ uri: photos.front }} style={styles.photo} resizeMode="contain" accessibilityLabel="Front of the insurance card" /> : null}
                  {photos.back ? <Image source={{ uri: photos.back }} style={styles.photo} resizeMode="contain" accessibilityLabel="Back of the insurance card" /> : null}
                  <Text style={styles.hint}>{photos.front || photos.back ? 'Private: these links stop working after five minutes.' : photos.ready ? 'The photos cannot be shown right now. Open this again to try once more.' : 'Loading the photos…'}</Text>
                  {aiKeysSupported && hasKey ? (
                    <>
                      <TouchableOpacity accessibilityRole="button" accessibilityState={{ busy: busy === 'card' }} disabled={Boolean(busy)} onPress={readCard} style={[styles.secondaryButton, busy && styles.off]}>
                        {busy === 'card' ? <ActivityIndicator color={COLORS.forest} accessibilityLabel="Reading the card" /> : <Text style={styles.secondaryButtonText}>Read the card into Benefits</Text>}
                      </TouchableOpacity>
                      <Text style={styles.hint}>Fills in the carrier, plan name and last four of the member ID for you to check. Only empty fields are filled.</Text>
                    </>
                  ) : aiKeysSupported ? (
                    <Text style={styles.hint}>Add your Anthropic key (Workspace and settings, AI drafts) and the app can read this card into Benefits for you.</Text>
                  ) : null}
                </View>
              ) : null}

              <Text style={styles.sectionLabel}>THE FAMILY’S ANSWERS</Text>
              {answerSections(finished.answers).map((section) => {
                const expanded = openSection === section.id;
                return (
                  <View key={section.id} style={styles.card}>
                    <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded }} onPress={() => setOpenSection(expanded ? null : section.id)}>
                      <Text style={styles.cardTitle}>{section.title}</Text>
                      <Text style={styles.hint}>{expanded ? 'Hide' : `${section.lines.length} ${section.lines.length === 1 ? 'answer' : 'answers'} · Show`}</Text>
                    </TouchableOpacity>
                    {expanded ? section.lines.map((line) => (
                      <View key={line.label} style={styles.answer}>
                        <Text style={styles.answerLabel}>{line.label}</Text>
                        <Text style={styles.answerValue} selectable>{line.value}</Text>
                      </View>
                    )) : null}
                  </View>
                );
              })}

              <View style={styles.card}>
                <Text style={styles.cardTitle}>Consent</Text>
                <Text style={styles.body}>
                  Signed by {finished.consentName || 'the family'}{finished.consentAt ? ` on ${new Date(finished.consentAt).toLocaleString()}` : ''} (version {finished.consentVersion || 'unknown'}): one consent to share with other ethical, licensed providers to find the best fit.
                </Text>
                <TouchableOpacity accessibilityRole="button" accessibilityState={{ expanded: showConsent }} onPress={() => setShowConsent(!showConsent)} style={styles.textButton}>
                  <Text style={styles.textButtonText}>{showConsent ? 'Hide the words they signed' : 'Show the words they signed'}</Text>
                </TouchableOpacity>
                {showConsent ? <Text style={styles.consent} selectable>{finished.consentText}</Text> : null}
              </View>
            </>
          ) : null}

          {list && !live && current?.id === newest?.id ? sendForm : null}

          {current ? (
            <TouchableOpacity accessibilityRole="button" disabled={Boolean(busy)} onPress={remove} style={styles.textButton}>
              <Text style={styles.dangerText}>{busy === 'delete' ? 'Deleting…' : 'Delete this assessment'}</Text>
            </TouchableOpacity>
          ) : null}

          {earlier.length && current?.id === newest?.id ? (
            <View style={styles.card}>
              <Text style={styles.cardTitle}>Earlier assessments</Text>
              {earlier.map((item) => (
                <TouchableOpacity key={item.id} accessibilityRole="button" disabled={Boolean(busy)} onPress={() => { setOpenSection(null); setShowConsent(false); setShownId(item.id); }} style={styles.textButton}>
                  <Text style={styles.textButtonText}>{statusLine(item)} · Open</Text>
                </TouchableOpacity>
              ))}
            </View>
          ) : null}
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  page: { flex: 1, backgroundColor: COLORS.cream, ...WEB_PAGE },
  flex: { flex: 1, minWidth: 0 },
  header: { minHeight: 58, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: COLORS.line, backgroundColor: COLORS.white },
  headerTitle: { flex: 1, textAlign: 'center', fontSize: 16, fontWeight: '800', color: COLORS.ink },
  headerButton: { minWidth: 64, minHeight: 44, justifyContent: 'center', paddingHorizontal: 6 },
  headerButtonText: { fontSize: 15, fontWeight: '700', color: COLORS.inkSoft },
  content: { padding: 18, paddingBottom: 56, gap: 12 },
  loading: { marginTop: 40 },
  card: { backgroundColor: COLORS.white, borderRadius: 14, borderWidth: 1, borderColor: COLORS.line, padding: 14, gap: 6 },
  cardTitle: { fontSize: 15, fontWeight: '800', color: COLORS.ink },
  body: { fontSize: 14, lineHeight: 20, color: COLORS.inkSoft },
  hint: { fontSize: 12, lineHeight: 17, color: COLORS.muted },
  label: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8, color: COLORS.muted, marginTop: 8 },
  sectionLabel: { fontSize: 11, fontWeight: '800', letterSpacing: 0.8, color: COLORS.muted, marginTop: 6 },
  input: { minHeight: 44, borderWidth: 1, borderColor: COLORS.line, borderRadius: 10, backgroundColor: COLORS.white, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: COLORS.ink },
  briefInput: { minHeight: 220, maxHeight: 420, textAlignVertical: 'top', fontSize: 14, lineHeight: 20, marginTop: 10 },
  primaryButton: { minHeight: 50, borderRadius: 14, backgroundColor: COLORS.forest, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  primaryButtonText: { color: COLORS.white, fontSize: 16, fontWeight: '800' },
  secondaryButton: { minHeight: 46, borderRadius: 12, borderWidth: 1, borderColor: COLORS.forest, alignItems: 'center', justifyContent: 'center', marginTop: 8, paddingHorizontal: 14 },
  secondaryButtonText: { color: COLORS.forest, fontSize: 15, fontWeight: '800', textAlign: 'center' },
  textButton: { minHeight: 44, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  textButtonText: { color: COLORS.forest, fontSize: 14, fontWeight: '700' },
  dangerText: { color: COLORS.coralText, fontSize: 14, fontWeight: '700' },
  notice: { backgroundColor: COLORS.coralPale, borderRadius: 12, padding: 12 },
  noticeOk: { backgroundColor: COLORS.mintPale },
  noticeText: { fontSize: 13, lineHeight: 19, color: COLORS.coralText, fontWeight: '600' },
  noticeTextOk: { color: COLORS.forest },
  alert: { backgroundColor: COLORS.coral, borderRadius: 12, padding: 12 },
  alertMedical: { backgroundColor: COLORS.goldPale },
  alertText: { color: COLORS.white, fontSize: 14, fontWeight: '800' },
  alertTextMedical: { color: COLORS.gold },
  urgentNote: { fontSize: 13, lineHeight: 19, color: COLORS.coralText, fontWeight: '700' },
  photo: { width: '100%', height: 200, borderRadius: 10, backgroundColor: COLORS.mintPale },
  answer: { borderTopWidth: 1, borderTopColor: COLORS.line, paddingTop: 8, marginTop: 6 },
  answerLabel: { fontSize: 12, color: COLORS.muted },
  answerValue: { fontSize: 15, lineHeight: 21, color: COLORS.ink, marginTop: 2 },
  consent: { fontSize: 13, lineHeight: 19, color: COLORS.inkSoft },
  off: { opacity: 0.5 },
});
