import { Modal, Pressable, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { FollowUp } from '../../lib/store';
import { styles } from '../styles';
import { Pill } from '../components/Pill';
import type { AppModel } from '../useAppModel';

// The ⋯ overflow: Snooze (+1/+2/next week) and Set Next Step.
export function SnoozeSheet({ app }: { app: AppModel }) {
  const { snoozeCard, setSnoozeCard, afterSheetCloses, teamWorkspace, pickFollowUpAssignee, openNextStepSheet, confirmSnooze } = app;
  if (!snoozeCard) return null;
  const close = () => setSnoozeCard(null);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <Pressable style={styles.dropdownOverlay} onPress={close}>
        <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
          <View style={styles.dropdownSheetHandle} />
          <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.prePromptBody} keyboardShouldPersistTaps="handled">
            <Text style={styles.prePromptTitle}>{snoozeCard.title}</Text>
            <Text style={styles.prePromptText}>{snoozeCard.virtual ? 'Partner cadence — snoozing only affects this device; logging a touch resets it everywhere.' : 'Snooze hides it from Today until then.'}</Text>
            <View style={styles.cadenceRow}>
              <Pill label="+1 day" onPress={() => confirmSnooze('plus1')} />
              <Pill label="+2 days" onPress={() => confirmSnooze('plus2')} />
              <Pill label="Next week" onPress={() => confirmSnooze('nextweek')} />
            </View>
            {teamWorkspace && snoozeCard.followUp ? (
              <TouchableOpacity style={styles.sheetSecondaryButton} onPress={() => { const followUp = snoozeCard.followUp as FollowUp; setSnoozeCard(null); afterSheetCloses(() => pickFollowUpAssignee(followUp)); }}>
                <Text style={styles.sheetSecondaryButtonText}>Assign to…</Text>
              </TouchableOpacity>
            ) : null}
            <TouchableOpacity style={styles.sheetSecondaryButton} onPress={() => { const card = snoozeCard; setSnoozeCard(null); afterSheetCloses(() => openNextStepSheet(card)); }}>
              <Text style={styles.sheetSecondaryButtonText}>Set next step…</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={close} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Cancel</Text></TouchableOpacity>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
