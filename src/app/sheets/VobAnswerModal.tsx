import { KeyboardAvoidingView, Modal, Platform, SafeAreaView, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { shortDate } from '../../data';
import { VOB_STATUSES, vobStatusLabel } from '../../lib/insurance';
import { TRISTATE_OPTIONS, VOB_COST_FIELDS } from '../../lib/family-cost-form';
import { CaseRecord } from '../../lib/cases';
import { localDayOf } from '../helpers/dates';
import { styles } from '../styles';
import { AppIcon } from '../components/AppIcon';
import { FormField } from '../components/FormField';
import { Pill } from '../components/Pill';
import type { AppModel } from '../useAppModel';

export function VobAnswerModal(app: AppModel, record: CaseRecord) {
  const { vobsByCase, vobAnswerForm, setVobAnswerForm, vobSaving, benefitCostsAvailable, saveVobAnswer } = app;
  if (!vobAnswerForm) return null;
  const close = () => setVobAnswerForm(null);
  const request = (vobsByCase[record.id] || []).find((item) => item.id === vobAnswerForm.requestId);
  if (!request) return null;
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaView style={styles.modalPage}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to case file" onPress={close} style={styles.closeButton}><AppIcon name="arrow-back" size={21} /></TouchableOpacity>
            <Text style={styles.modalHeaderTitle}>VOB answer</Text>
            <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={() => saveVobAnswer(record)} disabled={vobSaving}><Text style={[styles.saveText, vobSaving && { opacity: 0.45 }]}>Save</Text></TouchableOpacity>
          </View>
          {/* Its own scroll view (the key): it shares one native sheet with the case file, and without a key it would open scrolled to wherever the case file was. */}
          <ScrollView key="case-vob-answer" contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.formIntro}>{request.programName}, asked {shortDate(localDayOf(request.requestedAt))}. What did they say?</Text>
            <Text style={styles.fieldLabel}>STATUS</Text>
            <View style={[styles.wrapPills, { marginBottom: 14 }]}>
              {VOB_STATUSES.map((status) => (
                <Pill key={status} label={vobStatusLabel(status)} active={vobAnswerForm.status === status} onPress={() => setVobAnswerForm((current) => (current ? { ...current, status } : current))} />
              ))}
            </View>
            <FormField label="WHO ANSWERED (OPTIONAL)" value={vobAnswerForm.answeredBy} onChangeText={(answeredBy) => setVobAnswerForm((current) => (current ? { ...current, answeredBy } : current))} placeholder="Maria in admissions" />
            <FormField label="QUOTED OUT OF POCKET, DOLLARS (OPTIONAL)" value={vobAnswerForm.quoted} onChangeText={(quoted) => setVobAnswerForm((current) => (current ? { ...current, quoted } : current))} placeholder="500" keyboardType="number-pad" />
            {benefitCostsAvailable ? (
              <>
                {/* The program's rates feed the family's cost estimate (family-cost.ts). */}
                {VOB_COST_FIELDS.map((field) => (
                  <FormField key={field.key} label={field.label} value={vobAnswerForm.costs[field.key]} onChangeText={(value) => setVobAnswerForm((current) => (current ? { ...current, costs: { ...current.costs, [field.key]: value } } : current))} placeholder={field.placeholder} keyboardType="number-pad" />
                ))}
                <Text style={styles.fieldLabel}>PRE-AUTHORIZATION REQUIRED?</Text>
                <View style={[styles.wrapPills, { marginBottom: 14 }]}>
                  {TRISTATE_OPTIONS.map((option) => (
                    <Pill key={option.label} label={option.label} active={vobAnswerForm.costs.precertRequired === option.value} onPress={() => setVobAnswerForm((current) => (current ? { ...current, costs: { ...current.costs, precertRequired: option.value } } : current))} />
                  ))}
                </View>
              </>
            ) : null}
            <FormField label="NOTES" value={vobAnswerForm.note} onChangeText={(note) => setVobAnswerForm((current) => (current ? { ...current, note } : current))} placeholder={benefitCostsAvailable ? 'What the family was told, anything the fields above do not cover' : 'Deductible, coinsurance, authorization needed, what the family was told'} multiline />
            <TouchableOpacity accessibilityRole="button" style={[styles.primaryButton, vobSaving && { opacity: 0.45 }]} onPress={() => saveVobAnswer(record)} disabled={vobSaving}>
              <Text style={styles.primaryButtonText}>{vobSaving ? 'Saving…' : 'Save answer'}</Text>
            </TouchableOpacity>
            <Text style={styles.casePaymentHint}>A status change is written to the timeline with your name. An answer also closes the reminder to check on it. This applies to this family only and never changes the partner's own network listing.{benefitCostsAvailable ? ' The daily rates feed the family’s cost estimate on this case only; the program never sees it.' : ''}</Text>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
