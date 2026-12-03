import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';

import {
  approveDialog,
  confirmListingWebsite,
  confirmWebsiteDialog,
  decideProgramClaimRequest,
  fetchProgramClaimActivity,
  fetchProgramClaimRequests,
  howProved,
  proofLine,
  proofWhere,
  QUEUE_HELP,
  removeProgramManager,
  requestedAgo,
  setListingAutoClaims,
  UNCONFIRMED_SIGN_IN_LABEL,
  type ProgramClaimActivity,
  type ProgramClaimRequest,
} from './claim-requests';
import { describeError, isServerUnreachable } from './errors';

// ReferralFit's queue of programs asking to manage their directory listing
// (migration 20261108150000). Rendered inside the Workspace sheet like the
// other admin queues: no second modal. Showing it is only a convenience:
// list_program_claim_requests and decide_program_claim_request re-check
// platform-admin status on the server. Approving binds the account to the
// listing exactly as a claim code does; the program is emailed either way.
//
// Since 20261128130000 (docs/PROGRAM_INVITES.md) the screen also has:
//   * what each person proved, in green only when they proved an address
//     (a code, or an emailed invitation link). The account's sign-in email
//     is not confirmed, so it is shown as that and never as a match;
//   * "Website confirmed" on a request whose listing's website a practice
//     set (confirm_listing_website);
//   * "Approved without you": every automatic approval that still stands,
//     with "Remove this manager" (remove_program_manager);
//   * "Automatic claims are off": those listings, with "Allow automatic
//     claims again" (set_listing_auto_claims).

type Props = {
  onBack: () => void;
  onCountChange: (count: number) => void;
};

const COLORS = {
  ink: '#101828',
  gray: '#667085',
  line: '#EAECF0',
  bg: '#F8FAFC',
  card: '#FFFFFF',
  blue: '#175CD3',
  blueSoft: '#EFF4FF',
  coral: '#D92D20',
  coralSoft: '#FEF3F2',
  green: '#067647',
  greenSoft: '#ECFDF3',
  amber: '#93370D',
  amberSoft: '#FFFAEB',
};

function open(url: string) {
  Linking.openURL(url).catch(() => Alert.alert('Could not open it', url));
}

function websiteUrl(website: string): string {
  const value = website.trim();
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

export const DECLINE_NOTE_LABEL = 'The program reads this note in its email and in the portal';

export default function ClaimRequestQueue({ onBack, onCountChange }: Props) {
  const [items, setItems] = useState<ProgramClaimRequest[] | null>(null);
  const [activity, setActivity] = useState<ProgramClaimActivity[]>([]);
  const [loadError, setLoadError] = useState('');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [decliningId, setDecliningId] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const onCountChangeRef = useRef(onCountChange);
  onCountChangeRef.current = onCountChange;

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const [next, recent] = await Promise.all([fetchProgramClaimRequests(), fetchProgramClaimActivity()]);
      setItems(next || []);
      setActivity(recent || []);
      onCountChangeRef.current((next || []).length);
    } catch (error) {
      setLoadError(isServerUnreachable(error) ? "Claim requests load when you're online." : describeError(error));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function decide(item: ProgramClaimRequest, approve: boolean, decisionNote = '') {
    if (busyId) return;
    setBusyId(item.id);
    try {
      await decideProgramClaimRequest(item.id, approve, decisionNote);
      setDecliningId(null);
      setNote('');
    } catch (error) {
      Alert.alert(approve ? 'Could not approve' : 'Could not decline', describeError(error));
    } finally {
      setBusyId(null);
      await load();
    }
  }

  function confirmApprove(item: ProgramClaimRequest) {
    const dialog = approveDialog(item);
    Alert.alert(dialog.title, dialog.body, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Approve', onPress: () => { void decide(item, true); } },
    ]);
  }

  // A staff action on a listing (not a decision on a request): run it, say
  // what went wrong in the server's own words, and load everything again.
  async function act(id: string, failed: string, run: () => Promise<unknown>) {
    if (busyId) return;
    setBusyId(id);
    try {
      await run();
    } catch (error) {
      Alert.alert(failed, describeError(error));
    } finally {
      setBusyId(null);
      await load();
    }
  }

  function confirmWebsite(item: ProgramClaimRequest) {
    const dialog = confirmWebsiteDialog(item);
    Alert.alert(dialog.title, dialog.body, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Website confirmed', onPress: () => { void act(item.id, 'Could not confirm the website', () => confirmListingWebsite(item.globalPartnerId, item.website)); } },
    ]);
  }

  function confirmRemove(entry: ProgramClaimActivity) {
    Alert.alert(
      `Remove the manager of ${entry.listingName}?`,
      'The account loses the listing and is emailed. Automatic claims for this listing are turned off, so nobody claims it again without you. The listing keeps what that account wrote on it: check it afterwards.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Remove this manager', style: 'destructive', onPress: () => { void act(`remove-${entry.globalPartnerId}`, 'Could not remove the manager', () => removeProgramManager(entry.globalPartnerId, '')); } },
      ],
    );
  }

  function confirmAllowAgain(entry: ProgramClaimActivity) {
    Alert.alert(
      `Allow automatic claims for ${entry.listingName} again?`,
      'A person who proves an email address at the website on the listing will manage it without you.',
      [
        { text: 'Cancel', style: 'cancel' },
        { text: 'Allow', onPress: () => { void act(`allow-${entry.globalPartnerId}`, 'Could not change automatic claims', () => setListingAutoClaims(entry.globalPartnerId, true)); } },
      ],
    );
  }

  const approvedWithoutStaff = activity.filter((entry) => entry.kind === 'auto_approved');
  const automaticOff = activity.filter((entry) => entry.kind === 'auto_off');

  return (
    <>
      <View style={styles.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to workspace" onPress={onBack} style={styles.closeButton}>
          <Text style={styles.closeText}>Back</Text>
        </TouchableOpacity>
        <Text style={styles.headerTitle}>Program claim requests</Text>
        <View style={styles.headerSpacer} />
      </View>

      {loadError ? (
        <View style={styles.centered}>
          <Text accessibilityRole="alert" style={styles.errorText}>{loadError}</Text>
          <TouchableOpacity accessibilityRole="button" style={styles.retryButton} onPress={() => void load()}>
            <Text style={styles.retryText}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : items === null ? (
        <View style={styles.centered}><ActivityIndicator color={COLORS.blue} /></View>
      ) : items.length === 0 && activity.length === 0 ? (
        <View style={styles.centered}>
          <Text style={styles.emptyTitle}>Nothing waiting</Text>
          <Text style={styles.helpText}>When a program asks to manage its listing in the program portal, it shows up here and you get an email.</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" automaticallyAdjustKeyboardInsets>
          <Text style={styles.helpText}>{QUEUE_HELP}</Text>
          <Text style={styles.helpText}>
            A program that proves an email address at the website on its listing is approved without you, when ReferralFit set or confirmed that website. You get an email each time, and it is listed below. Each request here says why it needs you.
          </Text>
          {items.length === 0 ? <Text style={styles.sectionEmpty}>No request is waiting.</Text> : null}
          {items.map((item) => {
            const busy = busyId === item.id;
            const proved = proofLine(item);
            return (
              <View key={item.id} style={styles.card}>
                <Text style={styles.title}>{item.listingName}</Text>
                {item.place ? <Text style={styles.subtle}>{item.place}</Text> : null}
                {proved ? (
                  <>
                    <View style={styles.matchBadge}><Text style={styles.matchText}>{proved}</Text></View>
                    <Text style={styles.subtle}>{proofWhere(item)}</Text>
                  </>
                ) : (
                  <View style={styles.noMatchBadge}><Text style={styles.noMatchText}>Nothing proved: check first</Text></View>
                )}
                {item.reviewLabel ? (
                  <View style={styles.reasonBox}>
                    <Text style={styles.reasonLabel}>Why it needs you</Text>
                    <Text style={styles.reasonText}>{item.reviewLabel}</Text>
                  </View>
                ) : null}
                {item.autoClaimsOff ? <Text style={styles.subtle}>Automatic claims are off for this listing.</Text> : null}
                <View style={styles.fieldList}>
                  <View style={styles.fieldRow}><Text style={styles.fieldLabel}>{UNCONFIRMED_SIGN_IN_LABEL}</Text><Text style={styles.fieldValue}>{item.requesterEmail}</Text></View>
                  {item.invitedBy ? <View style={styles.fieldRow}><Text style={styles.fieldLabel}>Invited by</Text><Text style={styles.fieldValue}>{item.invitedBy}</Text></View> : null}
                  <View style={styles.fieldRow}>
                    <Text style={styles.fieldLabel}>Name</Text>
                    <Text style={styles.fieldValue}>{item.contactRole ? `${item.contactName}, ${item.contactRole}` : item.contactName}</Text>
                  </View>
                  {item.contactPhone ? <View style={styles.fieldRow}><Text style={styles.fieldLabel}>Their phone</Text><Text style={styles.fieldValue}>{item.contactPhone}</Text></View> : null}
                  {item.note ? <View style={styles.fieldRow}><Text style={styles.fieldLabel}>Note</Text><Text style={styles.fieldValue}>{item.note}</Text></View> : null}
                  <View style={styles.fieldRow}><Text style={styles.fieldLabel}>Asked</Text><Text style={styles.fieldValue}>{requestedAgo(item.createdAt)}</Text></View>
                </View>
                <View style={styles.linkRow}>
                  {item.website ? (
                    <TouchableOpacity accessibilityRole="link" onPress={() => open(websiteUrl(item.website))} style={styles.linkButton}>
                      <Text style={styles.linkText}>Program website</Text>
                    </TouchableOpacity>
                  ) : null}
                  {item.listingPhone ? (
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Call ${item.listingName}'s main number`} onPress={() => open(`tel:${item.listingPhone.replace(/[^0-9+]/g, '')}`)} style={styles.linkButton}>
                      <Text style={styles.linkText} selectable>Call the program's main number: {item.listingPhone}</Text>
                    </TouchableOpacity>
                  ) : null}
                  {item.websiteUnconfirmed && item.website ? (
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Confirm that this is ${item.listingName}'s real website`} accessibilityState={{ disabled: Boolean(busyId) }} disabled={Boolean(busyId)} onPress={() => confirmWebsite(item)} style={styles.linkButton}>
                      <Text style={styles.linkText}>Website confirmed</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
                {item.listingClaimed ? (
                  <Text style={styles.warning}>Another account already manages this listing. Decline this request.</Text>
                ) : null}
                {decliningId === item.id ? (
                  <View style={styles.rejectBox}>
                    <Text style={styles.rejectLabel}>{DECLINE_NOTE_LABEL}</Text>
                    <TextInput
                      accessibilityLabel="Note to the program (optional)"
                      value={note}
                      onChangeText={setNote}
                      placeholder="Optional, for example: Please ask again from your program's email address."
                      placeholderTextColor={COLORS.gray}
                      multiline
                      maxLength={500}
                      style={styles.noteInput}
                    />
                    <View style={styles.buttonRow}>
                      <TouchableOpacity accessibilityRole="button" disabled={Boolean(busyId)} onPress={() => { setDecliningId(null); setNote(''); }} style={styles.ghostButton}>
                        <Text style={styles.ghostButtonText}>Cancel</Text>
                      </TouchableOpacity>
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Decline the request for ${item.listingName}`} disabled={Boolean(busyId)} onPress={() => void decide(item, false, note)} style={styles.dangerButton}>
                        {busy ? <ActivityIndicator color={COLORS.coral} /> : <Text style={styles.dangerButtonText}>Decline</Text>}
                      </TouchableOpacity>
                    </View>
                  </View>
                ) : (
                  <View style={styles.buttonRow}>
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Decline the request for ${item.listingName}`} disabled={Boolean(busyId)} onPress={() => { setDecliningId(item.id); setNote(''); }} style={styles.dangerButton}>
                      <Text style={styles.dangerButtonText}>Decline</Text>
                    </TouchableOpacity>
                    {item.listingClaimed ? null : (
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Approve the request for ${item.listingName}`} accessibilityState={{ disabled: Boolean(busyId), busy }} disabled={Boolean(busyId)} onPress={() => confirmApprove(item)} style={styles.primaryButton}>
                        {busy ? <ActivityIndicator color="#fff" /> : <Text style={styles.primaryButtonText}>Approve</Text>}
                      </TouchableOpacity>
                    )}
                  </View>
                )}
              </View>
            );
          })}

          {approvedWithoutStaff.length ? (
            <>
              <Text style={styles.sectionTitle}>Approved without you</Text>
              <Text style={styles.helpText}>
                Each of these proved an email address at the website on the listing, in the last 90 days. If one looks wrong, remove the manager: it also turns automatic claims off for that listing.
              </Text>
              {approvedWithoutStaff.map((entry) => (
                <View key={`approved-${entry.globalPartnerId}-${entry.happenedAt}`} style={styles.card}>
                  <Text style={styles.title}>{entry.listingName}</Text>
                  {entry.place ? <Text style={styles.subtle}>{entry.place}</Text> : null}
                  <View style={styles.fieldList}>
                    <View style={styles.fieldRow}><Text style={styles.fieldLabel}>Proved by</Text><Text style={styles.fieldValue}>{howProved(entry)}</Text></View>
                    <View style={styles.fieldRow}><Text style={styles.fieldLabel}>{UNCONFIRMED_SIGN_IN_LABEL}</Text><Text style={styles.fieldValue}>{entry.accountEmail}</Text></View>
                    <View style={styles.fieldRow}><Text style={styles.fieldLabel}>Approved</Text><Text style={styles.fieldValue}>{requestedAgo(entry.happenedAt)}</Text></View>
                  </View>
                  <View style={styles.linkRow}>
                    {entry.website ? (
                      <TouchableOpacity accessibilityRole="link" onPress={() => open(websiteUrl(entry.website))} style={styles.linkButton}>
                        <Text style={styles.linkText}>Program website</Text>
                      </TouchableOpacity>
                    ) : null}
                    {entry.listingPhone ? (
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Call ${entry.listingName}'s main number`} onPress={() => open(`tel:${entry.listingPhone.replace(/[^0-9+]/g, '')}`)} style={styles.linkButton}>
                        <Text style={styles.linkText} selectable>Call the program's main number: {entry.listingPhone}</Text>
                      </TouchableOpacity>
                    ) : null}
                  </View>
                  {entry.stillManaged ? (
                    <View style={styles.buttonRow}>
                      <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Remove the manager of ${entry.listingName}`} accessibilityState={{ disabled: Boolean(busyId), busy: busyId === `remove-${entry.globalPartnerId}` }} disabled={Boolean(busyId)} onPress={() => confirmRemove(entry)} style={styles.dangerButton}>
                        {busyId === `remove-${entry.globalPartnerId}` ? <ActivityIndicator color={COLORS.coral} /> : <Text style={styles.dangerButtonText}>Remove this manager</Text>}
                      </TouchableOpacity>
                    </View>
                  ) : <Text style={styles.subtle}>This account no longer manages the listing.</Text>}
                </View>
              ))}
            </>
          ) : null}

          {automaticOff.length ? (
            <>
              <Text style={styles.sectionTitle}>Automatic claims are off</Text>
              <Text style={styles.helpText}>
                Every claim of these listings waits for you, whatever is proved. A listing is added when you remove its manager.
              </Text>
              {automaticOff.map((entry) => (
                <View key={`off-${entry.globalPartnerId}`} style={styles.card}>
                  <Text style={styles.title}>{entry.listingName}</Text>
                  {entry.place ? <Text style={styles.subtle}>{entry.place}</Text> : null}
                  <Text style={styles.subtle}>
                    Turned off {requestedAgo(entry.happenedAt)}. {entry.stillManaged ? 'An account manages the listing now.' : 'Nobody manages the listing now.'}
                  </Text>
                  <View style={styles.buttonRow}>
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Allow automatic claims for ${entry.listingName} again`} accessibilityState={{ disabled: Boolean(busyId), busy: busyId === `allow-${entry.globalPartnerId}` }} disabled={Boolean(busyId)} onPress={() => confirmAllowAgain(entry)} style={styles.ghostButton}>
                      {busyId === `allow-${entry.globalPartnerId}` ? <ActivityIndicator color={COLORS.blue} /> : <Text style={styles.ghostButtonText}>Allow automatic claims again</Text>}
                    </TouchableOpacity>
                  </View>
                </View>
              ))}
            </>
          ) : null}
        </ScrollView>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
    backgroundColor: COLORS.card,
  },
  headerTitle: { fontSize: 18, fontWeight: '700', color: COLORS.ink },
  headerSpacer: { width: 52 },
  closeButton: { paddingVertical: 4, paddingHorizontal: 8, minWidth: 52 },
  closeText: { fontSize: 16, fontWeight: '600', color: COLORS.blue },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  errorText: { fontSize: 15, color: COLORS.coral, textAlign: 'center' },
  retryButton: { paddingVertical: 8, paddingHorizontal: 16, backgroundColor: COLORS.blueSoft, borderRadius: 8 },
  retryText: { color: COLORS.blue, fontWeight: '600' },
  emptyTitle: { fontSize: 17, fontWeight: '700', color: COLORS.ink },
  content: { padding: 16, gap: 16 },
  helpText: { fontSize: 14, color: COLORS.gray, lineHeight: 20, textAlign: 'left' },
  card: { backgroundColor: COLORS.card, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, padding: 16, gap: 8 },
  title: { fontSize: 18, fontWeight: '700', color: COLORS.ink },
  subtle: { fontSize: 13, color: COLORS.gray },
  matchBadge: { alignSelf: 'flex-start', backgroundColor: COLORS.greenSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  matchText: { color: COLORS.green, fontSize: 13, fontWeight: '700' },
  noMatchBadge: { alignSelf: 'flex-start', backgroundColor: COLORS.amberSoft, borderRadius: 999, paddingHorizontal: 10, paddingVertical: 4 },
  noMatchText: { color: COLORS.amber, fontSize: 13, fontWeight: '700' },
  warning: { fontSize: 14, color: COLORS.coral, fontWeight: '600' },
  reasonBox: { backgroundColor: COLORS.amberSoft, borderRadius: 8, padding: 10, gap: 2 },
  reasonLabel: { fontSize: 12, fontWeight: '700', color: COLORS.amber },
  reasonText: { fontSize: 14, color: COLORS.ink, lineHeight: 19 },
  fieldList: { gap: 6 },
  fieldRow: { flexDirection: 'row', gap: 10 },
  fieldLabel: { width: 104, fontSize: 13, fontWeight: '600', color: COLORS.gray },
  fieldValue: { flex: 1, fontSize: 14, color: COLORS.ink, lineHeight: 19 },
  linkRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  linkButton: { minHeight: 36, flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.blueSoft, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 },
  linkText: { color: COLORS.blue, fontSize: 13, fontWeight: '700' },
  sectionTitle: { fontSize: 17, fontWeight: '700', color: COLORS.ink, marginTop: 8 },
  sectionEmpty: { fontSize: 15, fontWeight: '600', color: COLORS.ink },
  rejectBox: { gap: 10 },
  rejectLabel: { fontSize: 12, fontWeight: '700', color: COLORS.gray, marginBottom: 4 },
  noteInput: {
    minHeight: 72,
    borderWidth: 1,
    borderColor: COLORS.line,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
    color: COLORS.ink,
    backgroundColor: COLORS.bg,
    textAlignVertical: 'top',
  },
  buttonRow: { flexDirection: 'row', gap: 10, marginTop: 2 },
  primaryButton: { flex: 1, minHeight: 44, backgroundColor: COLORS.blue, borderRadius: 10, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  primaryButtonText: { color: '#fff', fontSize: 16, fontWeight: '700' },
  dangerButton: { flex: 1, minHeight: 44, backgroundColor: COLORS.coralSoft, borderRadius: 10, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  dangerButtonText: { color: COLORS.coral, fontSize: 16, fontWeight: '700' },
  ghostButton: { flex: 1, minHeight: 44, backgroundColor: COLORS.blueSoft, borderRadius: 10, paddingVertical: 12, alignItems: 'center', justifyContent: 'center' },
  ghostButtonText: { color: COLORS.blue, fontSize: 16, fontWeight: '700' },
});
