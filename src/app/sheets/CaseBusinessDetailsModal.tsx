import { KeyboardAvoidingView, Modal, Platform, SafeAreaView, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { LEAD_SOURCES } from '../../lib/business';
import { styles } from '../styles';
import { AppIcon } from '../components/AppIcon';
import { FormField } from '../components/FormField';
import { DropdownField } from '../components/DropdownField';
import type { AppModel } from '../useAppModel';

export function CaseBusinessDetailsModal({ app }: { app: AppModel }) {
  const { caseBusinessForm, setCaseBusinessForm, activeCase, saveCaseBusinessDetails } = app;
  if (!caseBusinessForm || !activeCase) return null;
  const close = () => setCaseBusinessForm(null);
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaView style={styles.modalPage}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalHeader}>
            <TouchableOpacity accessibilityLabel="Close business details form" onPress={close} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
            <Text style={styles.modalHeaderTitle}>Business details</Text>
            <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={saveCaseBusinessDetails}><Text style={styles.saveText}>Save</Text></TouchableOpacity>
          </View>
          {/* Its own scroll view (the key): it shares one native sheet with the case file, and without a key it would open scrolled to wherever the case file was. */}
          <ScrollView key="case-business" contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.formIntro}>Attribution and loss reasons feed the Business dashboard. Keep PHI out of these reporting fields.</Text>
            <DropdownField
              label="LEAD SOURCE"
              value={caseBusinessForm.leadSource}
              icon="trending-up-outline"
              onChange={(leadSource) => setCaseBusinessForm((current) => current ? { ...current, leadSource } : current)}
              options={LEAD_SOURCES.map((source) => ({ label: source, value: source }))}
            />
            <FormField label="SOURCE DETAIL" value={caseBusinessForm.leadSourceDetail} onChangeText={(leadSourceDetail) => setCaseBusinessForm((current) => current ? { ...current, leadSourceDetail } : current)} placeholder="Specific person, organization, campaign, or event" />
            <FormField label="LOST REASON" value={caseBusinessForm.lostReason} onChangeText={(lostReason) => setCaseBusinessForm((current) => current ? { ...current, lostReason } : current)} placeholder="No response, price, chose another provider…" multiline />
            <TouchableOpacity style={styles.primaryButton} onPress={saveCaseBusinessDetails}><Text style={styles.primaryButtonText}>Save business details</Text></TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
