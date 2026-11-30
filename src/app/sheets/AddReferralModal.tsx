import { FlatList, KeyboardAvoidingView, Modal, Platform, SafeAreaView, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { financialRelationshipLabel, placementReasonOptions, ReferralDirection } from '../../data';
import { hasFinancialRelationship } from '../../lib/matching';
import SampleBadge from '../../lib/SampleBadge';
import { matchIsSample, partnerIsSample, partnersForMatch } from '../../lib/sample-data';
import { ASSIGN_REFERRAL_OUTCOMES, LOG_REFERRAL_OUTCOMES } from '../constants';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import { Initials } from '../components/Initials';
import { FormField } from '../components/FormField';
import { Pill } from '../components/Pill';
import type { AppModel } from '../useAppModel';

export function AddReferralModal({ app }: { app: AppModel }) {
  const {
    partners: allPartners, referralMatches, showAddReferral, setShowAddReferral, activeReferralMatchId, setActiveReferralMatchId, referralForm,
    setReferralForm, pendingPlacement, placementReason, setPlacementReason, placementReasonNote, setPlacementReasonNote, placementRankFor,
    addReferral, sampleIdx,
  } = app;
  const matchedReferral = referralMatches.find((item) => item.id === activeReferralMatchId);
  // Sample workspace: assigning a match offers programs of its own kind only
  // (a real family is never assigned a sample program). A referral logged by
  // hand may name any partner.
  const partners = matchedReferral ? partnersForMatch(allPartners, matchIsSample(matchedReferral, sampleIdx)) : allPartners;
  const closeReferralModal = () => {
    setShowAddReferral(false);
    setActiveReferralMatchId(null);
  };
  return (
    <Modal visible={showAddReferral} animationType="slide" presentationStyle="pageSheet" onRequestClose={closeReferralModal}>
      <SafeAreaView style={styles.modalPage}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalHeader}>
            <TouchableOpacity accessibilityLabel="Close referral form" onPress={closeReferralModal} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
            <Text style={styles.modalHeaderTitle}>{matchedReferral ? 'Assign referral' : 'Log a referral'}</Text>
            <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={() => addReferral()}><Text style={styles.saveText}>Save</Text></TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            {matchedReferral ? (
              <View style={styles.matchedReferralBanner}>
                <View style={styles.matchedReferralIcon}><AppIcon name="paper-plane" size={18} color={COLORS.forest} /></View>
                <View style={{ flex: 1 }}><Text style={styles.matchedReferralTitle}>Outbound referral for {matchedReferral.clientLabel}</Text><Text style={styles.matchedReferralBody}>Choose the referent receiving this client, then save it to the Referrals tab.</Text></View>
              </View>
            ) : (
              <>
                <Text style={styles.fieldLabel}>DIRECTION</Text>
                <View style={styles.segmented}>
                  {(['Inbound', 'Outbound'] as ReferralDirection[]).map((direction) => <TouchableOpacity key={direction} accessibilityRole="button" accessibilityState={{ selected: referralForm.direction === direction }} onPress={() => setReferralForm({ ...referralForm, direction })} style={[styles.segment, referralForm.direction === direction && styles.segmentActive]}><AppIcon name={direction === 'Inbound' ? 'arrow-down' : 'arrow-up'} size={16} color={referralForm.direction === direction ? COLORS.white : COLORS.inkSoft} /><Text style={[styles.segmentText, referralForm.direction === direction && styles.segmentTextActive]}>{direction}</Text></TouchableOpacity>)}
                </View>
                <Text style={styles.directionExplainer}>{referralForm.direction === 'Inbound' ? 'A professional or program sent a family to you.' : 'You sent a client or family to a professional or program.'}</Text>
              </>
            )}
            <Text style={styles.fieldLabel}>{matchedReferral ? 'ASSIGN REFERENT' : 'PARTNER'}</Text>
            {/* Virtualized: a large network is thousands of picks. */}
            <FlatList
              horizontal
              data={partners.slice().sort((a, b) => Number(b.id === referralForm.partnerId) - Number(a.id === referralForm.partnerId))}
              keyExtractor={(partner) => partner.id}
              renderItem={({ item: partner }) => <TouchableOpacity onPress={() => setReferralForm({ ...referralForm, partnerId: partner.id })} style={[styles.partnerPick, referralForm.partnerId === partner.id && styles.partnerPickActive]}><Initials name={partner.organization} size={34} /><Text numberOfLines={2} style={[styles.partnerPickText, referralForm.partnerId === partner.id && styles.partnerPickTextActive]}>{partner.organization}</Text><SampleBadge sample={partnerIsSample(partner, sampleIdx)} style={styles.sampleBadgeInRow} /></TouchableOpacity>}
              initialNumToRender={8}
              maxToRenderPerBatch={8}
              windowSize={5}
              showsHorizontalScrollIndicator={false}
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={styles.partnerPicker}
            />
            {matchedReferral && referralForm.partnerId ? (() => {
              const chosen = partners.find((item) => item.id === referralForm.partnerId);
              const rank = placementRankFor(matchedReferral.id, referralForm.partnerId);
              return (
                <>
                  {chosen && hasFinancialRelationship(chosen) ? (
                    <View style={[styles.disclosureBadge, { alignSelf: 'flex-start', marginBottom: 12 }]}><AppIcon name="information-circle-outline" size={12} color={COLORS.coral} /><Text style={styles.disclosureBadgeText}>Disclosed relationship · {financialRelationshipLabel(chosen.financialRelationship)} · one more confirmation on save</Text></View>
                  ) : null}
                  {rank > 1 ? (
                    <View style={styles.placementReasonBlock}>
                      <Text style={styles.fieldLabel}>WHY THIS PROGRAM?</Text>
                      <Text style={styles.placementReasonHint}>{rank <= (pendingPlacement?.rankedIds.length ?? 0) ? `It ranked #${rank} on the match.` : 'It was not on the match list.'} The reason goes on the placement record, not to the family.</Text>
                      <View style={styles.wrapPills}>{placementReasonOptions.map((option) => <Pill key={option.value} label={option.label} active={placementReason === option.value} onPress={() => setPlacementReason(option.value)} />)}</View>
                      {placementReason === 'other' ? (
                        <TextInput value={placementReasonNote} onChangeText={setPlacementReasonNote} placeholder="A few words" placeholderTextColor="#99A6A1" style={[styles.formInput, { marginTop: 10 }]} />
                      ) : null}
                    </View>
                  ) : null}
                </>
              );
            })() : null}
            <FormField label="CLIENT / FAMILY LABEL *" value={referralForm.clientLabel} onChangeText={(clientLabel) => setReferralForm({ ...referralForm, clientLabel })} placeholder="Use initials or a private label" />
            <Text style={styles.privacyHint}><AppIcon name="lock-closed" size={13} color={COLORS.gray} /> Keep this de-identified; avoid clinical details or protected health information.</Text>
            <Text style={styles.fieldLabel}>OUTCOME</Text>
            {/* Assigning from a match: admission is recorded by the admit check on Today, not here. */}
            <View style={styles.wrapPills}>{(matchedReferral ? ASSIGN_REFERRAL_OUTCOMES : LOG_REFERRAL_OUTCOMES).map((outcome) => <Pill key={outcome} label={outcome} active={referralForm.outcome === outcome} onPress={() => setReferralForm({ ...referralForm, outcome })} />)}</View>
            {matchedReferral ? <Text style={styles.privacyHint}>A check-in goes on Today in 3 days to record whether they admitted.</Text> : null}
            <FormField label="NOTE" value={referralForm.note} onChangeText={(note) => setReferralForm({ ...referralForm, note })} placeholder="Optional relationship note" multiline />
            <TouchableOpacity style={styles.primaryButton} onPress={() => addReferral()}><Text style={styles.primaryButtonText}>{matchedReferral ? 'Save to referrals' : 'Save referral'}</Text></TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
