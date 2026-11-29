import { KeyboardAvoidingView, Modal, Platform, SafeAreaView, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { type PartnerPlanStatus, isVobAnswered, planStatusLine, sortPlanStatuses } from '../../lib/insurance';
import { CaseRecord } from '../../lib/cases';
import SampleBadge from '../../lib/SampleBadge';
import { caseIsSample, partnerIsSample, partnersForMatch } from '../../lib/sample-data';
import { LIST_ROWS_SHOWN } from '../constants';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import { FormField } from '../components/FormField';
import { ShowMoreButton } from '../screens/chrome';
import type { AppModel } from '../useAppModel';

export function VobRequestModal(app: AppModel, record: CaseRecord) {
  const {
    partners: allPartners, referralMatches, benefitsByCase, vobsByCase, vobForm, setVobForm, vobRowLimit, setVobRowLimit, planStatuses, partnerById,
    planStatusFor, submitVobRequest, sampleIdx,
  } = app;
  if (!vobForm) return null;
  // Sample workspace: a real family is never offered a sample program here,
  // and a sample case sees only sample programs (the server refuses the mix).
  const partners = partnersForMatch(allPartners, caseIsSample(record, sampleIdx));
  const close = () => setVobForm(null);
  const plan = benefitsByCase[record.id] ?? null;
  const linked = referralMatches.find((item) => item.id === record.matchProfileId) || referralMatches.find((item) => item.caseId === record.id);
  const state = linked?.state || 'ANY';
  const requests = vobsByCase[record.id] || [];
  const suggestions = plan?.carrier
    ? sortPlanStatuses(partners.map((partner) => planStatusFor(partner, plan.carrier, state)))
    : partners.slice().sort((a, b) => a.organization.localeCompare(b.organization)).map((partner): PartnerPlanStatus => ({ partnerId: partner.id, organization: partner.organization, networkStatus: 'unknown', source: 'none', sameState: null }));
  const serverAnswered = Boolean(plan?.carrier && planStatuses[`${plan.carrier}|${state}`]);
  // The first rows (in-network first), plus the chosen one wherever it is.
  const shownSuggestions = suggestions.filter((item, index) => index < vobRowLimit || item.partnerId === vobForm.partnerId);
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaView style={styles.modalPage}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to case file" onPress={close} style={styles.closeButton}><AppIcon name="arrow-back" size={21} /></TouchableOpacity>
            <Text style={styles.modalHeaderTitle}>Request VOB</Text>
            <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={() => submitVobRequest(vobForm)}><Text style={styles.saveText}>Request</Text></TouchableOpacity>
          </View>
          {/* Its own scroll view (the key): it shares one native sheet with the case file, and without a key it would open scrolled to wherever the case file was. */}
          <ScrollView key="case-vob-request" contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.formIntro}>
              {plan?.carrier
                ? `Partners that report taking ${plan.carrier} are listed first. The label is what each program says about itself${serverAnswered ? '' : ' (checking the directory)'}; the VOB is how you find out for sure.`
                : 'Add the family’s plan on the Benefits card to see which partners report taking it. You can still ask any program now.'}
            </Text>
            <Text style={styles.fieldLabel}>WHICH PROGRAM</Text>
            <View style={styles.followUpCard}>
              {shownSuggestions.map((item, index) => {
                const selected = vobForm.partnerId === item.partnerId;
                const partner = partnerById.get(item.partnerId);
                const line = plan?.carrier ? planStatusLine(item.networkStatus, requests, item.partnerId) : null;
                const open = requests.find((request) => request.partnerId === item.partnerId && !isVobAnswered(request.status));
                return (
                  <TouchableOpacity
                    key={item.partnerId}
                    accessibilityRole="button"
                    accessibilityState={{ selected }}
                    onPress={() => setVobForm((current) => (current ? { ...current, partnerId: selected ? null : item.partnerId, programName: '' } : current))}
                    style={[styles.caseNextStepRow, index === shownSuggestions.length - 1 && { borderBottomWidth: 0 }]}
                  >
                    <View style={[styles.followUpIcon, { width: 30, height: 30 }]}><AppIcon name={selected ? 'radio-button-on' : 'radio-button-off'} size={17} color={selected ? COLORS.forest : COLORS.gray} /></View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.touchLogTitle}>{item.organization}</Text>
                      <SampleBadge sample={partnerIsSample(partner, sampleIdx)} style={styles.sampleBadgeBelow} />
                      <Text style={styles.touchLogNote}>
                        {[partner ? `${partner.city}, ${partner.state}` : '', line ? line.text : '', open ? 'VOB already open' : ''].filter(Boolean).join(' · ')}
                      </Text>
                    </View>
                  </TouchableOpacity>
                );
              })}
              {!suggestions.length ? <Text style={styles.caseEmptyNote}>No partners in your network yet. Type the program below.</Text> : null}
            </View>
            {suggestions.length > shownSuggestions.length ? ShowMoreButton(suggestions.length - shownSuggestions.length, 'programs', () => setVobRowLimit((limit) => limit + LIST_ROWS_SHOWN)) : null}
            <FormField label="OR A PROGRAM BY NAME" value={vobForm.programName} onChangeText={(programName) => setVobForm((current) => (current ? { ...current, programName, partnerId: programName.trim() ? null : current.partnerId } : current))} placeholder="A program outside your network" />
            <FormField label="NOTE (OPTIONAL)" value={vobForm.note} onChangeText={(note) => setVobForm((current) => (current ? { ...current, note } : current))} placeholder="Who you spoke with, fax or portal used, what they need from you" multiline />
            <TouchableOpacity accessibilityRole="button" style={styles.primaryButton} onPress={() => submitVobRequest(vobForm)}>
              <Text style={styles.primaryButtonText}>Request VOB</Text>
            </TouchableOpacity>
            <Text style={styles.casePaymentHint}>A reminder to check on it lands on your Today list the next business day. The request is logged on the timeline.</Text>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
