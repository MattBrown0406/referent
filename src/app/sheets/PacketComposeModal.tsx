import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { labelLooksLikeFullName, PacketAudience } from '../../lib/packet';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import { PacketSendConfirmModal } from './PacketSendConfirmModal';
import type { AppModel } from '../useAppModel';

export function PacketComposeModal({ app }: { app: AppModel }) {
  const {
    packetTarget, packetAudience, packetText, setPacketText, packetBriefBusy, packetDisclosureRestored, switchPacketAudience, addCaseBriefToPacket,
    sharePacketText, closePacketComposer,
  } = app;
  if (!packetTarget) return null;
  const labelWarning = labelLooksLikeFullName(packetTarget.match.clientLabel);
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={closePacketComposer}>
      <SafeAreaView style={styles.modalPage}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <TouchableOpacity accessibilityLabel="Close match packet" onPress={closePacketComposer} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
            <Text style={styles.modalHeaderTitle}>Match packet</Text>
            <View style={styles.closeButton} />
          </View>
          <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.formIntro}>
              A de-identified recommendation for {packetTarget.partner.organization}. Sending logs the referral, updates last contact, and sets a check-in follow-up.
            </Text>
            <Text style={styles.fieldLabel}>SENDING TO</Text>
            <View style={styles.segmented}>
              {(['family', 'partner'] as PacketAudience[]).map((audience) => (
                <TouchableOpacity key={audience} disabled={packetBriefBusy} onPress={() => switchPacketAudience(audience)} style={[styles.segment, packetAudience === audience && styles.segmentActive]}>
                  <AppIcon name={audience === 'family' ? 'people' : 'business'} size={16} color={packetAudience === audience ? COLORS.white : COLORS.inkSoft} />
                  <Text style={[styles.segmentText, packetAudience === audience && styles.segmentTextActive]}>{audience === 'family' ? 'Sending to family' : 'Sending to partner'}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {labelWarning ? (
              <Text style={styles.packetReminder}><AppIcon name="lock-closed" size={13} color={COLORS.coral} /> Reminder: keep labels de-identified</Text>
            ) : null}
            <Text style={styles.fieldLabel}>PACKET TEXT</Text>
            <TextInput
              value={packetText}
              onChangeText={setPacketText}
              multiline
              placeholderTextColor="#99A6A1"
              style={[styles.formInput, styles.packetEditor]}
            />
            {packetAudience === 'partner' && packetTarget.match.caseId ? (
              <TouchableOpacity accessibilityRole="button" accessibilityState={{ busy: packetBriefBusy }} disabled={packetBriefBusy} onPress={() => { void addCaseBriefToPacket(); }} style={styles.sheetSecondaryButton}>
                {packetBriefBusy ? <ActivityIndicator color={COLORS.forest} accessibilityLabel="Reading the assessment" /> : <Text style={styles.sheetSecondaryButtonText}>Add the case brief</Text>}
              </TouchableOpacity>
            ) : null}
            {packetDisclosureRestored ? (
              <Text accessibilityRole="alert" style={styles.packetReminder}><AppIcon name="information-circle-outline" size={13} color={COLORS.coral} /> The financial-relationship disclosure was missing, so it was added back to the end of the packet. Every packet for this program carries it.</Text>
            ) : null}
            <TouchableOpacity style={styles.primaryButton} onPress={sharePacketText}>
              <Text style={styles.primaryButtonText}>Share packet…</Text>
            </TouchableOpacity>
            <Text style={styles.packetShareHint}>Opens the native share sheet — Messages, Mail, or anything else. After it closes we'll confirm it went out, then log everything.</Text>
          </ScrollView>
        </KeyboardAvoidingView>
        {/* Shown over the composer (nested) so iOS can present it. */}
        {PacketSendConfirmModal({ app })}
      </SafeAreaView>
    </Modal>
  );
}
