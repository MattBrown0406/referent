import { KeyboardAvoidingView, Modal, Platform, SafeAreaView, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { formatMoney } from '../../data';
import { parseWholeDollars } from '../../lib/business';
import { styles } from '../styles';
import { AppIcon } from '../components/AppIcon';
import { FormField } from '../components/FormField';
import type { AppModel } from '../useAppModel';

export function AddCasePaymentModal({ app }: { app: AppModel }) {
  const { casePaymentForm, setCasePaymentForm, activeCase, addCasePayment } = app;
  if (!casePaymentForm || !activeCase) return null;
  const close = () => setCasePaymentForm(null);
  const amount = parseWholeDollars(casePaymentForm.amount) || 0;
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaView style={styles.modalPage}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalHeader}>
            <TouchableOpacity accessibilityLabel="Close payment form" onPress={close} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
            <Text style={styles.modalHeaderTitle}>Add payment</Text>
            <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={addCasePayment}><Text style={styles.saveText}>Save</Text></TouchableOpacity>
          </View>
          {/* Its own scroll view (the key): it shares one native sheet with the case file, and without a key it would open scrolled to wherever the case file was. */}
          <ScrollView key="case-payment" contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.formIntro}>Record each new coaching session or installment separately so the case timeline and total revenue stay current.</Text>
            <View style={styles.paymentTotalCard}>
              <Text style={styles.infoLabel}>CURRENTLY PAID</Text>
              <Text style={styles.paymentTotalValue}>{formatMoney(activeCase.paidAmount)}</Text>
              {amount > 0 ? <Text style={styles.paymentTotalPreview}>New total: {formatMoney(activeCase.paidAmount + amount)}</Text> : null}
            </View>
            <FormField label="PAYMENT AMOUNT *" value={casePaymentForm.amount} onChangeText={(amountText) => setCasePaymentForm((current) => (current ? { ...current, amount: amountText.replace(/[^\d.,$]/g, '') } : current))} placeholder="$150" keyboardType="number-pad" />
            <FormField label="WHAT WAS THIS FOR? (OPTIONAL)" value={casePaymentForm.note} onChangeText={(note) => setCasePaymentForm((current) => (current ? { ...current, note } : current))} placeholder="Coaching session 2, second installment…" />
            <TouchableOpacity style={styles.primaryButton} onPress={addCasePayment}><Text style={styles.primaryButtonText}>Add {amount > 0 ? formatMoney(amount) : 'payment'}</Text></TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
