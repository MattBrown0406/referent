import { useRef, useState } from 'react';
import { PartnerPurposeFields } from '../components/PartnerPurposeFields';
import { KeyboardAvoidingView, Modal, Platform, SafeAreaView, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { TouchKind } from '../../lib/store';
import { styles } from '../styles';
import { AppIcon } from '../components/AppIcon';
import { FormField } from '../components/FormField';
import { Pill } from '../components/Pill';
import type { AppModel } from '../useAppModel';

export function LogTouchModal({ app }: { app: AppModel }) {
  const { touchPartner, setTouchPartner, touchKind, setTouchKind, touchNote, setTouchNote, saveTouch } = app;
  const lock = useRef(false);
  const [saving, setSaving] = useState(false);
  const close = () => { if (!lock.current) setTouchPartner(null); };
  const save = async () => {
    if (lock.current) return;
    lock.current = true;
    setSaving(true);
    try { await saveTouch(); } finally { lock.current = false; setSaving(false); }
  };
  if (!touchPartner) return null;
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaView style={styles.modalPage}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <TouchableOpacity accessibilityLabel="Close touch logger" onPress={close} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
            <Text style={styles.modalHeaderTitle}>Log a touch</Text>
            <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} disabled={saving} onPress={save}><Text style={styles.saveText}>Save</Text></TouchableOpacity>
          </View>
          {saving ? <Text accessibilityLiveRegion="polite" style={styles.formIntro}>Saving touch…</Text> : <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.formIntro}>Record contact with {touchPartner.name} at {touchPartner.organization}. This updates their last-contact date and resets the cadence clock.</Text>
            <Text style={styles.fieldLabel}>KIND</Text>
            <View style={styles.cadenceRow}>
              {(['call', 'text', 'email', 'meeting'] as TouchKind[]).map((kind) => (
                <Pill key={kind} label={kind.charAt(0).toUpperCase() + kind.slice(1)} active={touchKind === kind} onPress={() => setTouchKind(kind)} />
              ))}
            </View>
            <FormField label="NOTE (OPTIONAL)" value={touchNote} onChangeText={setTouchNote} placeholder="Quick note about the conversation" multiline />
            <PartnerPurposeFields draft={app.touchPurpose} onChange={app.setTouchPurpose} />
            <TouchableOpacity style={styles.primaryButton} disabled={saving} onPress={save}><Text style={styles.primaryButtonText}>Save touch</Text></TouchableOpacity>
          </ScrollView>}
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
