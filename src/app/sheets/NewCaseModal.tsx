import { KeyboardAvoidingView, Modal, Platform, SafeAreaView, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { LEAD_SOURCES } from '../../lib/business';
import { CaseStatus } from '../../lib/cases';
import { CASE_STATUSES } from '../constants';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import { FormField } from '../components/FormField';
import { DropdownField } from '../components/DropdownField';
import type { AppModel } from '../useAppModel';

export function NewCaseModal({ app }: { app: AppModel }) {
  const { showNewCase, caseForm, setCaseForm, caseFormRetry, saveNewCase, closeNewCaseForm } = app;
  return (
    <Modal visible={showNewCase} animationType="slide" presentationStyle="pageSheet" onRequestClose={closeNewCaseForm}>
      <SafeAreaView style={styles.modalPage}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalHeader}>
            <TouchableOpacity accessibilityLabel="Close new case form" onPress={closeNewCaseForm} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
            <Text style={styles.modalHeaderTitle}>New case</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel={caseFormRetry?.retryable ? 'Retry saving case' : 'Save case'} style={styles.modalHeaderAction} onPress={saveNewCase}><Text style={styles.saveText}>{caseFormRetry?.retryable ? 'Retry' : 'Save'}</Text></TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            {caseFormRetry ? (
              <View accessibilityRole="alert" style={[styles.refreshNotice, styles.rejectedNotice]}>
                <AppIcon name="alert-circle-outline" size={15} color={COLORS.coral} />
                <Text style={styles.refreshNoticeText}>{caseFormRetry.message}</Text>
              </View>
            ) : null}
            <Text style={styles.formIntro}>One family, one file. Everything else — more contacts, notes, documents, payments — gets added from the case file itself.</Text>
            <FormField label="CASE TITLE *" value={caseForm.title} onChangeText={(title) => setCaseForm((current) => ({ ...current, title }))} placeholder="Henderson family — son Jake, 24" />
            <DropdownField
              label="STATUS"
              value={caseForm.status}
              icon="flag-outline"
              onChange={(status) => setCaseForm((current) => ({ ...current, status: status as CaseStatus }))}
              options={CASE_STATUSES.map((status) => ({ label: status, value: status }))}
            />
            <DropdownField
              label="LEAD SOURCE"
              value={caseForm.leadSource}
              icon="trending-up-outline"
              onChange={(leadSource) => setCaseForm((current) => ({ ...current, leadSource }))}
              options={LEAD_SOURCES.map((source) => ({ label: source, value: source }))}
            />
            <FormField label="SOURCE DETAIL (OPTIONAL)" value={caseForm.leadSourceDetail} onChangeText={(leadSourceDetail) => setCaseForm((current) => ({ ...current, leadSourceDetail }))} placeholder="Person, organization, campaign, or event" />
            <FormField label="SUMMARY (OPTIONAL)" value={caseForm.summary} onChangeText={(summary) => setCaseForm((current) => ({ ...current, summary }))} placeholder="The situation in a few lines" multiline />
            <Text style={styles.fieldLabel}>PRIMARY CONTACT</Text>
            <FormField label="NAME" value={caseForm.contactName} onChangeText={(contactName) => setCaseForm((current) => ({ ...current, contactName }))} placeholder="Mom, dad, referent…" />
            <FormField label="RELATIONSHIP" value={caseForm.contactRelationship} onChangeText={(contactRelationship) => setCaseForm((current) => ({ ...current, contactRelationship }))} placeholder="mother, stepdad, referent" />
            <FormField label="PHONE" value={caseForm.contactPhone} onChangeText={(contactPhone) => setCaseForm((current) => ({ ...current, contactPhone }))} placeholder="(541) 555-0142" keyboardType="phone-pad" />
            <FormField label="EMAIL" value={caseForm.contactEmail} onChangeText={(contactEmail) => setCaseForm((current) => ({ ...current, contactEmail }))} placeholder="name@email.com" keyboardType="email-address" />
            <TouchableOpacity style={styles.primaryButton} onPress={saveNewCase}><Text style={styles.primaryButtonText}>{caseFormRetry?.retryable ? 'Retry creating case file' : 'Create case file'}</Text></TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
