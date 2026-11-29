import { KeyboardAvoidingView, Modal, Platform, SafeAreaView, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { financialRelationshipOptions, InsuranceNetworkPreference, Partner, partnerTypes, therapyOptions } from '../../data';
import { directoryCostLabel, isIndividualProfessional } from '../../lib/directory-submission';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import { FormField } from '../components/FormField';
import { Pill } from '../components/Pill';
import { MultiSelectDropdown } from '../components/MultiSelectDropdown';
import type { AppModel } from '../useAppModel';

export function AddPartnerModal({ app }: { app: AppModel }) {
  const { showAddPartner, editingPartnerId, partnerForm, setPartnerForm, partnerInsuranceOptions, closePartnerForm, savePartner } = app;
  const isEditing = Boolean(editingPartnerId);
  return (
    <Modal visible={showAddPartner} animationType="slide" presentationStyle="pageSheet" onRequestClose={closePartnerForm}>
      <SafeAreaView style={styles.modalPage}>
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          <View style={styles.modalHeader}>
            <TouchableOpacity accessibilityLabel="Close partner form" onPress={closePartnerForm} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
            <Text style={styles.modalHeaderTitle}>{isEditing ? 'Edit partner' : 'Add a partner'}</Text>
            <TouchableOpacity accessibilityRole="button" style={styles.modalHeaderAction} onPress={savePartner}><Text style={styles.saveText}>{isEditing ? 'Update' : 'Save'}</Text></TouchableOpacity>
          </View>
          <ScrollView contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.formIntro}>{isEditing ? 'Update this record so future searches use the latest program details.' : 'Build a useful relationship record now. You can fill in more details as you learn them.'}</Text>
            <FormField label="CONTACT NAME *" value={partnerForm.name} onChangeText={(name) => setPartnerForm((current) => ({ ...current, name }))} placeholder="Contact name" />
            <FormField label="ORGANIZATION *" value={partnerForm.organization} onChangeText={(organization) => setPartnerForm((current) => ({ ...current, organization }))} placeholder="Program or practice" />
            <MultiSelectDropdown
              label="PARTNER TYPES *"
              values={partnerForm.types}
              options={partnerTypes}
              icon="layers-outline"
              onChange={(types) => setPartnerForm((current) => ({ ...current, types: types as Partner['type'][] }))}
              emptyLabel="Select partner types"
              selectedNoun="types"
            />
            <View style={styles.formRow}><View style={{ flex: 2 }}><FormField label="CITY" value={partnerForm.city} onChangeText={(city) => setPartnerForm((current) => ({ ...current, city }))} placeholder="City" /></View><View style={{ flex: 1 }}><FormField label="STATE" value={partnerForm.state} onChangeText={(state) => setPartnerForm((current) => ({ ...current, state }))} placeholder="CA" /></View></View>
            <FormField label="PHONE" value={partnerForm.phone} onChangeText={(phone) => setPartnerForm((current) => ({ ...current, phone }))} placeholder="Phone number" keyboardType="phone-pad" />
            <FormField label="EMAIL" value={partnerForm.email} onChangeText={(email) => setPartnerForm((current) => ({ ...current, email }))} placeholder="name@program.com" keyboardType="email-address" />
            <FormField label="WEBSITE" value={partnerForm.website} onChangeText={(website) => setPartnerForm((current) => ({ ...current, website }))} placeholder="https://program.com" keyboardType="url" />
            <FormField label={directoryCostLabel(partnerForm.types).toUpperCase()} value={partnerForm.monthlyCost} onChangeText={(monthlyCost) => setPartnerForm((current) => ({ ...current, monthlyCost }))} placeholder={isIndividualProfessional(partnerForm.types) ? '$0' : '$0 per month'} keyboardType="number-pad" />
            <MultiSelectDropdown
              label="INSURANCES ACCEPTED"
              values={partnerForm.insurance}
              options={partnerInsuranceOptions}
              onChange={(insurance) => setPartnerForm((current) => ({
                ...current,
                insurance,
                insuranceNetworks: Object.fromEntries(insurance.map((plan) => [plan, current.insuranceNetworks[plan]?.length ? current.insuranceNetworks[plan] : ['In-network']])),
                privatePayOnly: insurance.length ? false : current.privatePayOnly,
              }))}
              icon="shield-checkmark-outline"
              emptyLabel="Select accepted insurance plans"
              selectedNoun="plans"
            />
            {partnerForm.insurance.map((plan) => (
              <View key={plan} style={styles.networkPlanRow}>
                <Text style={styles.networkPlanName}>{plan}</Text>
                {(['In-network', 'Out-of-network'] as InsuranceNetworkPreference[]).map((status) => {
                  const checked = partnerForm.insuranceNetworks[plan]?.includes(status) ?? false;
                  return (
                    <TouchableOpacity
                      key={status}
                      accessibilityRole="checkbox"
                      accessibilityLabel={`${plan} ${status}`}
                      accessibilityState={{ checked }}
                      style={[styles.networkCheck, checked && styles.networkCheckActive]}
                      onPress={() => setPartnerForm((current) => {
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
            {partnerForm.insurance.length === 0 ? (
              <TouchableOpacity
                accessibilityRole="checkbox"
                accessibilityLabel="Private pay only, no insurance accepted"
                accessibilityState={{ checked: partnerForm.privatePayOnly }}
                style={styles.networkPlanRow}
                onPress={() => setPartnerForm((current) => ({ ...current, privatePayOnly: !current.privatePayOnly }))}
              >
                <AppIcon name={partnerForm.privatePayOnly ? 'checkbox' : 'square-outline'} size={18} color={partnerForm.privatePayOnly ? COLORS.forest : COLORS.gray} />
                <Text style={styles.networkPlanName}>Private pay only — no insurance accepted</Text>
              </TouchableOpacity>
            ) : null}
            <MultiSelectDropdown
              label="THERAPEUTIC NEEDS"
              values={partnerForm.therapies}
              options={therapyOptions}
              onChange={(therapies) => setPartnerForm((current) => ({ ...current, therapies }))}
              icon="medkit-outline"
              emptyLabel="Select therapeutic needs"
            />
            <FormField label="NOTES" value={partnerForm.note} onChangeText={(note) => setPartnerForm((current) => ({ ...current, note }))} placeholder="Relationship and program notes" multiline />
            <Text style={styles.fieldLabel}>FINANCIAL RELATIONSHIP</Text>
            <View style={[styles.wrapPills, { marginBottom: 8 }]}>
              {financialRelationshipOptions.map((option) => (
                <Pill key={option.value} label={option.label} active={partnerForm.financialRelationship === option.value} onPress={() => setPartnerForm((current) => ({ ...current, financialRelationship: option.value }))} />
              ))}
            </View>
            <Text style={styles.matchFieldHint}>Any money that moves between your practice and this program. It is disclosed on cards and in every family packet, stays private to your workspace, and never changes a match.</Text>
            {partnerForm.financialRelationship !== 'none' ? (
              <FormField label="DISCLOSURE NOTE (OPTIONAL)" value={partnerForm.financialRelationshipNote} onChangeText={(financialRelationshipNote) => setPartnerForm((current) => ({ ...current, financialRelationshipNote }))} placeholder="A few words families will see" />
            ) : null}
            <Text style={styles.fieldLabel}>STAY IN TOUCH EVERY ___ DAYS</Text>
            <View style={styles.cadenceRow}>
              {['7', '30', '60', '90'].map((preset) => (
                <Pill key={preset} label={preset} active={partnerForm.touchCadence === preset} onPress={() => setPartnerForm((current) => ({ ...current, touchCadence: preset }))} />
              ))}
              <Pill label="None" active={partnerForm.touchCadence === ''} onPress={() => setPartnerForm((current) => ({ ...current, touchCadence: '' }))} />
            </View>
            <TextInput
              value={partnerForm.touchCadence}
              onChangeText={(touchCadence) => setPartnerForm((current) => ({ ...current, touchCadence: touchCadence.replace(/[^\d]/g, '').slice(0, 3) }))}
              keyboardType="number-pad"
              placeholder="Custom days (optional)"
              placeholderTextColor="#99A6A1"
              style={[styles.formInput, { marginBottom: 15 }]}
            />
            <TouchableOpacity style={styles.primaryButton} onPress={savePartner}><Text style={styles.primaryButtonText}>{isEditing ? 'Update partner' : 'Save partner'}</Text></TouchableOpacity>
          </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    </Modal>
  );
}
