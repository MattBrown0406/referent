import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { placementReasonOptions } from '../../data';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import { Pill } from '../components/Pill';
import type { AppModel } from '../useAppModel';

// One-tap confirm shown after the share sheet closes. iOS's share sheet
// can't reliably tell us whether the user actually sent, so we ask instead
// of logging phantom referrals.
export function PacketSendConfirmModal({ app }: { app: AppModel }) {
  const {
    packetTarget, packetDisclosureRestored, packetSendConfirm, setPacketSendConfirm, placementReason, setPlacementReason, placementReasonNote,
    setPlacementReasonNote, placementRankFor, finalizePacketSend,
  } = app;
  if (!packetSendConfirm || !packetTarget) return null;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => setPacketSendConfirm(false)}>
      {/* The "Other" reason field and the Sent button sit at the bottom:
          keep them above the keyboard, as the other bottom sheets do. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <Pressable style={styles.dropdownOverlay} onPress={() => setPacketSendConfirm(false)}>
        <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
          <View style={styles.dropdownSheetHandle} />
          <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.prePromptBody} keyboardShouldPersistTaps="handled">
            <View style={styles.prePromptIcon}><AppIcon name="paper-plane" size={24} color={COLORS.forest} /></View>
            <Text style={styles.prePromptTitle}>Did you send it?</Text>
            <Text style={styles.prePromptText}>iOS can't always tell us whether the packet actually went out. Confirming logs the referral, records the touch, and sets the check-in follow-up.</Text>
            {packetDisclosureRestored ? (
              <Text style={styles.prePromptText}>The financial-relationship disclosure was added back to the end of what you shared.</Text>
            ) : null}
            {packetTarget.assignOnSend && placementRankFor(packetTarget.match.id, packetTarget.partner.id) > 1 ? (
              <View style={styles.placementReasonBlock}>
                <Text style={styles.fieldLabel}>WHY THIS PROGRAM?</Text>
                <Text style={styles.placementReasonHint}>It was not the top match. The reason goes on the placement record, not to the family.</Text>
                <View style={styles.wrapPills}>{placementReasonOptions.map((option) => <Pill key={option.value} label={option.label} active={placementReason === option.value} onPress={() => setPlacementReason(option.value)} />)}</View>
                {placementReason === 'other' ? (
                  <TextInput value={placementReasonNote} onChangeText={setPlacementReasonNote} placeholder="A few words" placeholderTextColor="#99A6A1" style={[styles.formInput, { marginTop: 10 }]} />
                ) : null}
              </View>
            ) : null}
            <TouchableOpacity style={styles.primaryButton} onPress={() => finalizePacketSend()}><Text style={styles.primaryButtonText}>Sent — log it</Text></TouchableOpacity>
            <TouchableOpacity onPress={() => setPacketSendConfirm(false)} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Cancel — don't log</Text></TouchableOpacity>
          </ScrollView>
        </Pressable>
      </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}
