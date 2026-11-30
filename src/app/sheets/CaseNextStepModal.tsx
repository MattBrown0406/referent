import { KeyboardAvoidingView, Modal, Platform, SafeAreaView, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { CaseRecord } from '../../lib/cases';
import { styles } from '../styles';
import { AppIcon } from '../components/AppIcon';
import { StepFormFields } from './StepFormFields';
import type { AppModel } from '../useAppModel';

export function CaseNextStepModal(app: AppModel, record: CaseRecord) {
  const { setCaseNextStepCaseId, saveCaseNextStep } = app;
  const close = () => setCaseNextStepCaseId(null);
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaView style={styles.modalPage}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to case file" onPress={close} style={styles.closeButton}><AppIcon name="arrow-back" size={21} /></TouchableOpacity>
            <Text style={styles.modalHeaderTitle}>Schedule next step</Text>
            <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={() => saveCaseNextStep(record)}><Text style={styles.saveText}>Save</Text></TouchableOpacity>
          </View>
          {/* Its own scroll view (the key): it shares one native sheet with the case file, and without a key it would open scrolled to wherever the case file was. */}
          <ScrollView key="case-next-step" contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.formIntro}>Set the next action for {record.title}. It will appear on Today when due.</Text>
            {StepFormFields({ app })}
            <TouchableOpacity accessibilityRole="button" style={styles.primaryButton} onPress={() => saveCaseNextStep(record)}>
              <Text style={styles.primaryButtonText}>Schedule next step</Text>
            </TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
