import { KeyboardAvoidingView, Modal, Platform, SafeAreaView, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { insuranceProvidersForState, stateCodeInText, stateOptions } from '../../data';
import { type SubscriberRelationship, SUBSCRIBER_RELATIONSHIPS, memberIdLast4 } from '../../lib/insurance';
import { NETWORK_BENEFIT_FIELDS, TRISTATE_OPTIONS } from '../../lib/family-cost-form';
import { CaseRecord } from '../../lib/cases';
import { styles } from '../styles';
import { AppIcon } from '../components/AppIcon';
import { FormField } from '../components/FormField';
import { DropdownField } from '../components/DropdownField';
import { Pill } from '../components/Pill';
import type { AppModel } from '../useAppModel';

export function CaseBenefitsModal(app: AppModel, record: CaseRecord) {
  const { referralMatches, benefitsForm, setBenefitsForm, benefitCostsAvailable, takeCardReading, setBenefitsCost, saveBenefits } = app;
  if (!benefitsForm) return null;
  const close = () => setBenefitsForm(null);
  const linked = referralMatches.find((item) => item.id === record.matchProfileId) || referralMatches.find((item) => item.caseId === record.id);
  // Regional and Medicaid plans are listed by state. The state is the one
  // picked here, else the case's match, else a state the case's title or
  // summary names; so a new case's plan (a Regence family in Oregon) can be
  // entered before any match exists.
  const hintedState = linked?.state && linked.state !== 'ANY' ? linked.state : stateCodeInText(`${record.title} ${record.summary}`);
  const planState = benefitsForm.planState ?? hintedState;
  const carriers = insuranceProvidersForState(planState).filter((plan) => plan !== 'Cash pay');
  const carrierOptions = [
    { label: 'Not set', value: '' },
    ...(benefitsForm.carrier && !carriers.includes(benefitsForm.carrier) ? [{ label: benefitsForm.carrier, value: benefitsForm.carrier }] : []),
    ...carriers.map((plan) => ({ label: plan, value: plan })),
  ];
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaView style={styles.modalPage}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to case file" onPress={close} style={styles.closeButton}><AppIcon name="arrow-back" size={21} /></TouchableOpacity>
            <Text style={styles.modalHeaderTitle}>Insurance plan</Text>
            <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={() => saveBenefits(record)}><Text style={styles.saveText}>Save</Text></TouchableOpacity>
          </View>
          {/* Its own scroll view (the key): it shares one native sheet with the case file, and without a key it would open scrolled to wherever the case file was. */}
          <ScrollView key="case-benefits" contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.formIntro}>Just enough to ask a program for a VOB{benefitCostsAvailable ? ', and the plan’s numbers for an estimate of what the family would pay' : ''}. Only the last four of the member id are kept; no date of birth, no SSN. Keep the card photo under Documents.</Text>
            {benefitsForm.fromCard ? (
              <View style={styles.cardReadNotice} accessibilityRole="summary">
                <Text style={styles.cardReadTitle}>Read from the card: check each field before saving.</Text>
                <Text style={styles.cardReadText}>
                  {benefitsForm.fromCard.filled.length
                    ? `Filled in: ${benefitsForm.fromCard.filled.join(', ')}.`
                    : benefitsForm.fromCard.differences.length
                      ? 'Nothing was filled in: these fields already had something.'
                      : benefitsForm.fromCard.cardCarrier && benefitsForm.fromCard.cardCarrier !== benefitsForm.carrier
                        ? 'Nothing was filled in: the card’s insurer is not one of the app’s carrier names. Choose the carrier below.'
                        : 'The card matches what this case already has.'}
                </Text>
                {benefitsForm.fromCard.cardCarrier && benefitsForm.fromCard.cardCarrier !== benefitsForm.carrier && !benefitsForm.fromCard.differences.some((item) => item.read === benefitsForm.fromCard?.cardCarrier) ? (
                  <Text style={styles.cardReadText}>The card says “{benefitsForm.fromCard.cardCarrier}”.</Text>
                ) : null}
                {benefitsForm.fromCard.differences.map((difference) => (
                  <View key={difference.field} style={styles.cardReadDifference}>
                    <Text style={styles.cardReadText}>{difference.label}: you have “{difference.current}”; the card reads “{difference.read}”.</Text>
                    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Use the card's ${difference.label.toLowerCase()}`} onPress={() => takeCardReading(difference)} style={styles.cardReadButton}>
                      <Text style={styles.cardReadButtonText}>Use the card’s</Text>
                    </TouchableOpacity>
                  </View>
                ))}
                {benefitsForm.fromCard.note ? <Text style={styles.cardReadText}>Unclear: {benefitsForm.fromCard.note}</Text> : null}
              </View>
            ) : null}
            <DropdownField
              label="FAMILY’S STATE (FOR ITS REGIONAL PLANS)"
              value={planState}
              icon="location-outline"
              onChange={(next) => setBenefitsForm((current) => (current ? { ...current, planState: next } : current))}
              options={[{ label: 'Not set: national plans only', value: 'ANY' }, ...stateOptions.map((state) => ({ label: state.name, value: state.code }))]}
            />
            <DropdownField label="CARRIER" value={benefitsForm.carrier} icon="shield-checkmark-outline" onChange={(carrier) => setBenefitsForm((current) => (current ? { ...current, carrier } : current))} options={carrierOptions} />
            <FormField label="PLAN NAME (OPTIONAL)" value={benefitsForm.planName} onChangeText={(planName) => setBenefitsForm((current) => (current ? { ...current, planName } : current))} placeholder="PPO Choice, HMO, Medicaid plan name" />
            <FormField label="MEMBER ID, LAST FOUR ONLY" value={benefitsForm.memberIdLast4} onChangeText={(value) => setBenefitsForm((current) => (current ? { ...current, memberIdLast4: memberIdLast4(value) } : current))} placeholder="1234" />
            <DropdownField label="SUBSCRIBER" value={benefitsForm.subscriberRelationship} icon="person-outline" onChange={(value) => setBenefitsForm((current) => (current ? { ...current, subscriberRelationship: value as SubscriberRelationship } : current))} options={SUBSCRIBER_RELATIONSHIPS.map((item) => ({ label: item.label, value: item.value }))} />
            {benefitCostsAvailable ? (
              <>
                {/* True cost to the family: the plan's cost sharing (family-cost-form.ts). */}
                <Text style={styles.infoTitleStandalone}>In-network benefits</Text>
                <Text style={[styles.casePaymentHint, { marginBottom: 12 }]}>Whole dollars, from the VOB or the plan documents. Leave anything you do not know blank: the estimate says unknown instead of guessing.</Text>
                {NETWORK_BENEFIT_FIELDS.map((field) => (
                  <FormField key={`in-${field.key}`} label={field.label} value={benefitsForm.costs.inNetwork[field.key]} onChangeText={(value) => setBenefitsCost('inNetwork', field.key, value)} placeholder={field.placeholder} keyboardType="number-pad" />
                ))}
                <Text style={styles.infoTitleStandalone}>Out-of-network benefits</Text>
                <Text style={[styles.fieldLabel, { marginTop: 10 }]}>DOES THE PLAN PAY ANYTHING OUT-OF-NETWORK?</Text>
                <View style={[styles.wrapPills, { marginBottom: 14 }]}>
                  {TRISTATE_OPTIONS.map((option) => (
                    <Pill key={option.label} label={option.label} active={benefitsForm.costs.oonBenefits === option.value} onPress={() => setBenefitsForm((current) => (current ? { ...current, costs: { ...current.costs, oonBenefits: option.value } } : current))} />
                  ))}
                </View>
                {benefitsForm.costs.oonBenefits === false ? (
                  <Text style={[styles.casePaymentHint, { marginBottom: 14 }]}>Then an out-of-network program costs the family its full price. The out-of-network amounts are cleared when you save.</Text>
                ) : NETWORK_BENEFIT_FIELDS.map((field) => (
                  <FormField key={`oon-${field.key}`} label={field.label} value={benefitsForm.costs.outOfNetwork[field.key]} onChangeText={(value) => setBenefitsCost('outOfNetwork', field.key, value)} placeholder={field.placeholder} keyboardType="number-pad" />
                ))}
              </>
            ) : null}
            <TouchableOpacity accessibilityRole="button" style={styles.primaryButton} onPress={() => saveBenefits(record)}>
              <Text style={styles.primaryButtonText}>Save plan</Text>
            </TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
