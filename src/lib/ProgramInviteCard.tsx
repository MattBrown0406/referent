// Partner profile: "Their directory listing". Shows where the partner's
// program stands in the shared directory (not listed, under review, not
// claimed yet, or claimed with its beds confirmed N days ago) and lets the
// practice invite the program to claim its listing and keep it current
// (docs/PROGRAM_INVITES.md).
//
// Two ways to invite, both from here:
//   * ReferralFit emails the program, after a confirmation that shows
//     exactly what is sent and to which address;
//   * a link the practice sends itself (a text, its own email), shown with
//     Copy and Share. It is always offered. It is the only way when
//     ReferralFit does not email for this practice yet (a practice under a
//     week old, or with no case and fewer than three partners of its own),
//     when the address is not one ReferralFit emails, or when ReferralFit
//     cannot email the address (the card never says why: that would tell a
//     practice what the program or another practice did).
//
// An invitation names the practice and the program's own listing and says
// nothing about a client. It never affects matching or ranking. Renders
// nothing for an interventionist or therapist (they keep their own profile),
// or on a server without the feature.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Share, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import type { Partner } from '../data';
import { describeError, isServerUnreachable } from './errors';
import {
  canEmailInvite,
  canInvite,
  emailBlockedReason,
  inviteConfirm,
  inviteHistory,
  inviteLinkMessage,
  listingStatus,
  partnerIsProgram,
  type ProgramInviteState,
} from './program-invites';
import { fetchProgramInviteState, sendProgramInvite } from './program-invites-api';
import { copyForSure } from './web-share';

const COLORS = {
  ink: '#16352E',
  gray: '#667085',
  line: '#DDE4DF',
  card: '#FFFFFF',
  forest: '#1F5A49',
  forestSoft: '#EDF4EF',
  green: '#067647',
  greenSoft: '#ECFDF3',
  amber: '#93370D',
  amberSoft: '#FFFAEB',
  coral: '#B42318',
};

type Props = {
  partner: Pick<Partner, 'id' | 'organization' | 'name' | 'email' | 'type' | 'types' | 'globalPartnerId' | 'globalListingStatus'>;
  /** After an invitation went out or its link was made (for a usage count). */
  onInvited?: (channel: 'email' | 'link') => void;
};

export default function ProgramInviteCard({ partner, onInvited }: Props) {
  const isProgram = partnerIsProgram(partner.types?.length ? partner.types : [partner.type]);
  const [state, setState] = useState<ProgramInviteState | null>(null);
  const [offline, setOffline] = useState(false);
  const [busy, setBusy] = useState<'' | 'email' | 'link'>('');
  // The message to send by hand, once a link is made.
  const [linkMessage, setLinkMessage] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);
  const mounted = useRef(true);
  const loadId = useRef(0);
  // An invitation being made: known at once, not at the next render, so a
  // second tap before the button turns busy makes no second invitation
  // ("Get a link to send yourself" has no confirm in between).
  const sending = useRef(false);

  useEffect(() => () => { mounted.current = false; }, []);

  const load = useCallback(async () => {
    if (!isProgram) return;
    const id = loadId.current + 1;
    loadId.current = id;
    try {
      const next = await fetchProgramInviteState(partner.id);
      if (!mounted.current || id !== loadId.current) return;
      setState(next);
      setOffline(false);
    } catch (error) {
      if (!mounted.current || id !== loadId.current) return;
      setOffline(isServerUnreachable(error));
    }
  }, [isProgram, partner.id]);

  // Again when the partner is submitted, approved or linked elsewhere on the page.
  useEffect(() => {
    setLinkMessage('');
    setNote(null);
    void load();
  }, [load, partner.globalPartnerId, partner.globalListingStatus, partner.email]);

  if (!isProgram) return null;
  if (!state) {
    return offline ? (
      <View style={styles.card}>
        <Text style={styles.title}>Their directory listing</Text>
        <Text style={styles.detail}>The listing's status loads when you are online.</Text>
      </View>
    ) : null;
  }

  const programName = state.listingName || partner.organization || partner.name;
  // The practice's name as the server will write it in the invitation.
  const practiceName = state.practiceName;
  const status = listingStatus(state);
  const history = inviteHistory(state);
  const blocked = emailBlockedReason(state);

  async function send(channel: 'email' | 'link') {
    if (sending.current) return;
    sending.current = true;
    setBusy(channel);
    setNote(null);
    try {
      const sent = await sendProgramInvite(partner.id, channel === 'email');
      if (!mounted.current) return;
      if (channel === 'link' && sent.link) {
        setLinkMessage(inviteLinkMessage(practiceName, programName, sent.link));
        setNote({ ok: true, text: 'The invitation is below. Copy it or share it. The link works for 30 days.' });
      } else {
        setNote({ ok: true, text: `Invitation sent to ${partner.email.trim()}. You will see here when they claim the listing.` });
      }
      onInvited?.(channel);
    } catch (error) {
      if (mounted.current) setNote({ ok: false, text: isServerUnreachable(error) ? 'You are offline. Try again when you have a connection.' : describeError(error, 'The invitation could not be sent.') });
    } finally {
      sending.current = false;
      if (mounted.current) { setBusy(''); void load(); }
    }
  }

  function confirmEmail() {
    const confirm = inviteConfirm(practiceName, programName, partner.email);
    Alert.alert(confirm.title, confirm.body, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Send invitation', onPress: () => { void send('email'); } },
    ]);
  }

  async function copyLink() {
    if (await copyForSure(linkMessage)) setNote({ ok: true, text: 'Copied. Paste it into a text or an email to the program.' });
    else setNote({ ok: false, text: 'It could not be copied. Select the text above and copy it.' });
  }

  const badgeStyle = state.listing === 'claimed' ? styles.badgeGood : state.listing === 'unclaimed' ? styles.badgeOpen : styles.badgeQuiet;
  const badgeTextStyle = state.listing === 'claimed' ? styles.badgeGoodText : state.listing === 'unclaimed' ? styles.badgeOpenText : styles.badgeQuietText;

  return (
    <View style={styles.card}>
      <Text style={styles.title}>Their directory listing</Text>
      <View style={[styles.badge, badgeStyle]}><Text style={[styles.badgeText, badgeTextStyle]}>{status.badge}</Text></View>
      <Text style={styles.detail}>{status.detail}</Text>
      {history ? <Text style={styles.history}>{history}</Text> : null}
      {canInvite(state) ? (
        <>
          {canEmailInvite(state) ? (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={`Invite ${programName} to keep their listing current`}
              accessibilityState={{ disabled: Boolean(busy), busy: busy === 'email' }}
              disabled={Boolean(busy)}
              onPress={confirmEmail}
              style={[styles.primaryButton, busy ? styles.buttonBusy : null]}
            >
              {busy === 'email' ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryButtonText}>Invite them to keep their listing current</Text>}
            </TouchableOpacity>
          ) : blocked ? <Text style={styles.detail}>{blocked}</Text> : null}
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`Get an invitation link for ${programName} to send yourself`}
            accessibilityState={{ disabled: Boolean(busy), busy: busy === 'link' }}
            disabled={Boolean(busy)}
            onPress={() => { void send('link'); }}
            style={[styles.secondaryButton, busy ? styles.buttonBusy : null]}
          >
            {busy === 'link' ? <ActivityIndicator color={COLORS.forest} /> : <Text style={styles.secondaryButtonText}>{linkMessage ? 'Make a new invitation link' : 'Get a link to send yourself'}</Text>}
          </TouchableOpacity>
          {linkMessage ? (
            <View style={styles.linkBox}>
              <Text selectable style={styles.linkText}>{linkMessage}</Text>
              <View style={styles.row}>
                <TouchableOpacity accessibilityRole="button" onPress={() => { void copyLink(); }} style={styles.smallButton}>
                  <Text style={styles.smallButtonText}>Copy</Text>
                </TouchableOpacity>
                <TouchableOpacity accessibilityRole="button" onPress={() => { Share.share({ message: linkMessage }).catch(() => undefined); }} style={styles.smallButton}>
                  <Text style={styles.smallButtonText}>Share</Text>
                </TouchableOpacity>
              </View>
            </View>
          ) : null}
          <Text style={styles.footnote}>An invitation names your practice and their listing. It says nothing about any client or family, and it never changes how programs are ranked.</Text>
        </>
      ) : null}
      {note ? <Text accessibilityRole={note.ok ? undefined : 'alert'} style={[styles.note, note.ok ? styles.noteOk : styles.noteBad]}>{note.text}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { backgroundColor: COLORS.card, borderRadius: 14, borderWidth: 1, borderColor: COLORS.line, padding: 16, gap: 10, marginBottom: 12 },
  title: { fontSize: 15, fontWeight: '800', color: COLORS.ink },
  badge: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  badgeText: { fontSize: 13, fontWeight: '700' },
  badgeGood: { backgroundColor: COLORS.greenSoft },
  badgeGoodText: { color: COLORS.green },
  badgeOpen: { backgroundColor: COLORS.amberSoft },
  badgeOpenText: { color: COLORS.amber },
  badgeQuiet: { backgroundColor: COLORS.forestSoft },
  badgeQuietText: { color: COLORS.forest },
  detail: { fontSize: 14, lineHeight: 20, color: COLORS.ink },
  history: { fontSize: 14, lineHeight: 20, color: COLORS.gray },
  primaryButton: { minHeight: 46, backgroundColor: COLORS.forest, borderRadius: 12, paddingVertical: 12, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  primaryButtonText: { color: '#fff', fontSize: 16, fontWeight: '700', textAlign: 'center' },
  secondaryButton: { minHeight: 44, backgroundColor: COLORS.forestSoft, borderRadius: 12, paddingVertical: 11, paddingHorizontal: 14, alignItems: 'center', justifyContent: 'center' },
  secondaryButtonText: { color: COLORS.forest, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  buttonBusy: { opacity: 0.6 },
  linkBox: { borderWidth: 1, borderColor: COLORS.line, borderRadius: 10, padding: 12, gap: 10 },
  linkText: { fontSize: 14, lineHeight: 20, color: COLORS.ink },
  row: { flexDirection: 'row', gap: 8 },
  smallButton: { minHeight: 40, backgroundColor: COLORS.forestSoft, borderRadius: 10, paddingVertical: 9, paddingHorizontal: 16, alignItems: 'center', justifyContent: 'center' },
  smallButtonText: { color: COLORS.forest, fontSize: 14, fontWeight: '700' },
  footnote: { fontSize: 12, lineHeight: 17, color: COLORS.gray },
  note: { fontSize: 14, lineHeight: 20 },
  noteOk: { color: COLORS.green },
  noteBad: { color: COLORS.coral },
});
