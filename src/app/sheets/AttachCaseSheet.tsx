import { Modal, Pressable, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { attachReasonLine, casesToAttach } from '../../lib/case-hub';
import { relativeActivity } from '../helpers/dates';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import type { AppModel } from '../useAppModel';

// The most recently worked open cases listed before "search in Cases".
const ATTACH_CASES_SHOWN = 40;

// Case hub: "Which case is this for?" A saved match belongs to a case, so a
// Quick match picks one when it is saved (or before a packet, a referral or a
// request to programs), and an older match with no case picks one from Home.
// Pick an open case, or make a new one the usual way (the New case form).
export function AttachCaseSheet({ app }: { app: AppModel }) {
  const { attachCase, setAttachCase, cases, referralMatches, matchClientLabel, primaryContactByCase, confirmAttachCase, openNewCaseForAttach } = app;
  if (!attachCase) return null;
  const close = () => setAttachCase(null);
  const target = attachCase.target;
  const savedMatch = target.kind === 'saved' ? referralMatches.find((item) => item.id === target.matchId) : undefined;
  const matchLabel = (target.kind === 'saved' ? savedMatch?.clientLabel : matchClientLabel) || '';
  const options = casesToAttach(cases, referralMatches);
  const picked = options.find((record) => record.id === attachCase.caseId) ?? null;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <Pressable style={styles.dropdownOverlay} onPress={close}>
        <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
          <View style={styles.dropdownSheetHandle} />
          <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.prePromptBody} keyboardShouldPersistTaps="handled">
            <Text accessibilityRole="header" style={styles.prePromptTitle}>Which case is this for?</Text>
            <Text style={styles.prePromptText}>{attachReasonLine(attachCase.reason)}</Text>
            {matchLabel.trim() ? <Text style={styles.attachCaseMatch}>Match: {matchLabel.trim()}</Text> : null}
            {options.length ? (
              <View accessibilityRole="radiogroup" accessibilityLabel="Open cases">
                {options.slice(0, ATTACH_CASES_SHOWN).map((record) => {
                  const selected = record.id === attachCase.caseId;
                  const primary = primaryContactByCase.get(record.id);
                  return (
                    <TouchableOpacity
                      key={record.id}
                      accessibilityLabel={`Case: ${record.title}`}
                      accessibilityRole="radio"
                      accessibilityState={{ selected }}
                      onPress={() => setAttachCase({ ...attachCase, caseId: record.id })}
                      style={[styles.contactPickRow, selected && styles.attachCaseRowPicked]}
                    >
                      <AppIcon name={selected ? 'radio-button-on' : 'radio-button-off'} size={20} color={selected ? COLORS.forest : COLORS.gray} />
                      <View style={{ flex: 1 }}>
                        <Text numberOfLines={2} style={styles.contactPickName}>{record.title}</Text>
                        <Text numberOfLines={1} style={styles.contactPickMeta}>{[record.status, primary?.name, `active ${relativeActivity(record.updatedAt)}`].filter(Boolean).join(' · ')}</Text>
                      </View>
                    </TouchableOpacity>
                  );
                })}
                {options.length > ATTACH_CASES_SHOWN ? (
                  <Text style={styles.attachCaseHint}>Showing the {ATTACH_CASES_SHOWN} most recently active cases. For an older one, open it in Cases and tap Find programs.</Text>
                ) : null}
              </View>
            ) : (
              <Text style={styles.attachCaseHint}>No open case is waiting for a match. Start a new case below.</Text>
            )}
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel={picked ? `Attach this match to ${picked.title}` : 'Attach to this case. Pick a case first.'}
              accessibilityState={{ disabled: !picked }}
              disabled={!picked}
              onPress={confirmAttachCase}
              style={[styles.primaryButton, !picked && styles.attachCaseButtonOff]}
            >
              <Text style={styles.primaryButtonText}>Attach to this case</Text>
            </TouchableOpacity>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="New case: create a case for this match"
              onPress={() => openNewCaseForAttach(matchLabel)}
              style={styles.sheetSecondaryButton}
            >
              <Text style={styles.sheetSecondaryButtonText}>New case</Text>
            </TouchableOpacity>
            <Text style={styles.attachCaseHint}>A case that already has a match is not listed: open that case and tap Find programs.</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Cancel. Nothing is saved." onPress={close} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Cancel</Text></TouchableOpacity>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
