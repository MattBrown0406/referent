import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, SafeAreaView, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { InsuranceNetworkPreference, Partner, partnerTypes, therapyOptions } from '../../data';
import { directoryCostLabel, isIndividualProfessional } from '../../lib/directory-submission';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import { FormField } from '../components/FormField';
import { MultiSelectDropdown } from '../components/MultiSelectDropdown';
import type { AppModel } from '../useAppModel';

export function OrgProfileModal({ app }: { app: AppModel }) {
  const {
    showOrgProfile, orgProfileForm, setOrgProfileForm, orgProfileExisting, orgProfileSaving, orgProfileInsuranceOptions, closeOrgProfileForm,
    saveOrgProfile,
  } = app;
  const isEditing = Boolean(orgProfileExisting);
  return (
    <Modal visible={showOrgProfile} animationType="slide" presentationStyle="pageSheet" onRequestClose={closeOrgProfileForm}>
      <SafeAreaView style={styles.modalPage}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalHeader}>
            <TouchableOpacity accessibilityLabel="Close directory profile form" onPress={closeOrgProfileForm} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
            <Text style={styles.modalHeaderTitle}>{isEditing ? 'Edit your profile' : 'Your directory profile'}</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: orgProfileSaving, busy: orgProfileSaving }} disabled={orgProfileSaving} style={styles.modalHeaderAction} onPress={() => { void saveOrgProfile(); }}><Text style={styles.saveText}>{isEditing ? 'Update' : 'Publish'}</Text></TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.formIntro}>{isEditing ? 'Your edits publish immediately and keep your listing verified.' : 'This is what other practices see in the Directory. It is public, verified, and yours to keep current.'}</Text>
            <FormField label="CONTACT NAME *" value={orgProfileForm.name} onChangeText={(name) => setOrgProfileForm((current) => ({ ...current, name }))} placeholder="Who should practices ask for?" />
            <FormField label="PRACTICE OR PROGRAM *" value={orgProfileForm.organization} onChangeText={(organization) => setOrgProfileForm((current) => ({ ...current, organization }))} placeholder="Program or practice" />
            <MultiSelectDropdown
              label="LISTING TYPES *"
              values={orgProfileForm.types}
              options={partnerTypes}
              icon="layers-outline"
              onChange={(types) => setOrgProfileForm((current) => ({ ...current, types: types as Partner['type'][] }))}
              emptyLabel="Select listing types"
              selectedNoun="types"
            />
            <View style={styles.formRow}><View style={{ flex: 2 }}><FormField label="CITY" value={orgProfileForm.city} onChangeText={(city) => setOrgProfileForm((current) => ({ ...current, city }))} placeholder="City" /></View><View style={{ flex: 1 }}><FormField label="STATE" value={orgProfileForm.state} onChangeText={(state) => setOrgProfileForm((current) => ({ ...current, state }))} placeholder="CA" /></View></View>
            <FormField label="PHONE" value={orgProfileForm.phone} onChangeText={(phone) => setOrgProfileForm((current) => ({ ...current, phone }))} placeholder="Phone number" keyboardType="phone-pad" />
            <FormField label="EMAIL" value={orgProfileForm.email} onChangeText={(email) => setOrgProfileForm((current) => ({ ...current, email }))} placeholder="name@practice.com" keyboardType="email-address" />
            <FormField label="WEBSITE" value={orgProfileForm.website} onChangeText={(website) => setOrgProfileForm((current) => ({ ...current, website }))} placeholder="https://practice.com" keyboardType="url" />
            <FormField label={directoryCostLabel(orgProfileForm.types).toUpperCase()} value={orgProfileForm.monthlyCost} onChangeText={(monthlyCost) => setOrgProfileForm((current) => ({ ...current, monthlyCost }))} placeholder={isIndividualProfessional(orgProfileForm.types) ? '$0' : '$0 per month'} keyboardType="number-pad" />
            <MultiSelectDropdown
              label="INSURANCES ACCEPTED"
              values={orgProfileForm.insurance}
              options={orgProfileInsuranceOptions}
              onChange={(insurance) => setOrgProfileForm((current) => ({
                ...current,
                insurance,
                insuranceNetworks: Object.fromEntries(insurance.map((plan) => [plan, current.insuranceNetworks[plan]?.length ? current.insuranceNetworks[plan] : ['In-network']])),
              }))}
              icon="shield-checkmark-outline"
              emptyLabel="Select accepted insurance plans"
              selectedNoun="plans"
            />
            {orgProfileForm.insurance.map((plan) => (
              <View key={plan} style={styles.networkPlanRow}>
                <Text style={styles.networkPlanName}>{plan}</Text>
                {(['In-network', 'Out-of-network'] as InsuranceNetworkPreference[]).map((status) => {
                  const checked = orgProfileForm.insuranceNetworks[plan]?.includes(status) ?? false;
                  return (
                    <TouchableOpacity
                      key={status}
                      accessibilityRole="checkbox"
                      accessibilityLabel={`${plan} ${status}`}
                      accessibilityState={{ checked }}
                      style={[styles.networkCheck, checked && styles.networkCheckActive]}
                      onPress={() => setOrgProfileForm((current) => {
                        const statuses = current.insuranceNetworks[plan] || [];
                        const nextStatuses = statuses.includes(status) ? statuses.filter((item) => item !== status) : [...statuses, status];
                        return { ...current, insuranceNetworks: { ...current.insuranceNetworks, [plan]: nextStatuses } };
                      })}
                    >
                      <AppIcon name={checked ? 'checkbox' : 'square-outline'} size={18} color={checked ? COLORS.forest : COLORS.gray} />
                      <Text style={[styles.networkCheckText, checked && styles.networkCheckTextActive]}>{status === 'In-network' ? 'IN' : 'OON'}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            ))}
            <MultiSelectDropdown
              label="THERAPEUTIC NEEDS SERVED"
              values={orgProfileForm.therapies}
              options={therapyOptions}
              onChange={(therapies) => setOrgProfileForm((current) => ({ ...current, therapies }))}
              icon="medkit-outline"
              emptyLabel="Select therapeutic needs"
            />
            <FormField label="PUBLIC DESCRIPTION" value={orgProfileForm.description} onChangeText={(description) => setOrgProfileForm((current) => ({ ...current, description }))} placeholder="Who you serve, how you work, and what makes a good referral" multiline />
            <Text style={styles.privacyHint}><AppIcon name="lock-closed" size={13} color={COLORS.gray} /> Everything here is public. Keep client details out of it.</Text>
            <TouchableOpacity style={styles.primaryButton} disabled={orgProfileSaving} onPress={() => { void saveOrgProfile(); }}>
              {orgProfileSaving ? <ActivityIndicator color={COLORS.white} /> : <Text style={styles.primaryButtonText}>{isEditing ? 'Update profile' : 'Publish verified profile'}</Text>}
            </TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
