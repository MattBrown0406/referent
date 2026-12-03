import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Partner } from '../../data';
import { CaseRecord, isOpenCase } from '../../lib/cases';
import SampleBadge from '../../lib/SampleBadge';
import { caseIsSample, partnerIsSample } from '../../lib/sample-data';
import type { TimePeriod } from '../types';
import { formatTwelveHourInput } from '../helpers/dates';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import { FormField } from '../components/FormField';
import { DropdownField } from '../components/DropdownField';
import { Pill } from '../components/Pill';
import type { AppModel } from '../useAppModel';

// "I need to…" — the 5-second capture.
export function QuickAddSheet({ app }: { app: AppModel }) {
  const {
    partners, cases, showQuickAdd, setShowQuickAdd, quickAddForm, setQuickAddForm, saveQuickAdd, WHEN_OPTIONS, STEP_KIND_OPTIONS,
    customDateOptions, sampleIdx,
  } = app;
  if (!showQuickAdd) return null;
  const close = () => setShowQuickAdd(false);
  const needle = quickAddForm.targetSearch.trim().toLowerCase();
  const caseOptions = cases.filter(isOpenCase).filter((record) => !needle || record.title.toLowerCase().includes(needle)).slice(0, 4);
  const partnerOptions = partners.filter((partner) => !needle || `${partner.organization} ${partner.name}`.toLowerCase().includes(needle)).slice(0, 4);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={styles.dropdownOverlay} onPress={close}>
          <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
          <View style={styles.dropdownSheetHandle} />
          <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.prePromptTitle}>I need to…</Text>
            <FormField label="WHAT *" value={quickAddForm.title} onChangeText={(title) => setQuickAddForm((current) => ({ ...current, title }))} placeholder="I promised Sarah I'd call Thursday" />
            <Text style={styles.fieldLabel}>KIND</Text>
            <View style={styles.cadenceRow}>
              {STEP_KIND_OPTIONS.map((option) => (
                <Pill key={option.value} label={option.label} active={quickAddForm.kind === option.value} onPress={() => setQuickAddForm((current) => ({ ...current, kind: option.value }))} />
              ))}
            </View>
            {quickAddForm.kind === 'waiting_on' ? (
              <FormField label="WAITING ON" value={quickAddForm.waitingOn} onChangeText={(waitingOn) => setQuickAddForm((current) => ({ ...current, waitingOn }))} placeholder="insurance verification…" />
            ) : null}
            <Text style={styles.fieldLabel}>WHO (OPTIONAL)</Text>
            <View style={styles.cadenceRow}>
              {(['none', 'case', 'partner'] as const).map((targetType) => (
                <Pill key={targetType} label={targetType === 'none' ? 'No one' : targetType === 'case' ? 'A case' : 'A partner'} active={quickAddForm.targetType === targetType} onPress={() => setQuickAddForm((current) => ({ ...current, targetType, targetId: '', targetSearch: '', contactId: undefined }))} />
              ))}
            </View>
            {quickAddForm.targetType !== 'none' ? (
              <>
                <View style={styles.searchBox}>
                  <AppIcon name="search" size={17} color={COLORS.gray} />
                  <TextInput value={quickAddForm.targetSearch} onChangeText={(targetSearch) => setQuickAddForm((current) => ({ ...current, targetSearch }))} placeholder={quickAddForm.targetType === 'case' ? 'Search cases' : 'Search partners'} placeholderTextColor="#91A09B" style={styles.searchInput} />
                </View>
                <View style={{ marginTop: 8, marginBottom: 8 }}>
                  {(quickAddForm.targetType === 'case' ? caseOptions : partnerOptions).map((option) => {
                    const id = (option as CaseRecord).id;
                    const label = quickAddForm.targetType === 'case' ? (option as CaseRecord).title : `${(option as Partner).organization} — ${(option as Partner).name}`;
                    const active = quickAddForm.targetId === id;
                    return (
                      <TouchableOpacity key={id} onPress={() => setQuickAddForm((current) => ({ ...current, targetId: id, contactId: undefined }))} style={[styles.dropdownOption, active && styles.dropdownOptionActive]}>
                        <Text numberOfLines={1} style={[styles.dropdownOptionText, active && styles.dropdownOptionTextActive, { flex: 1 }]}>{label}</Text>
                        <SampleBadge sample={quickAddForm.targetType === 'case' ? caseIsSample(option as CaseRecord, sampleIdx) : partnerIsSample(option as Partner, sampleIdx)} style={styles.sampleBadgeInRow} />
                        {active ? <AppIcon name="checkmark-circle" size={18} color={COLORS.forest} /> : null}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ) : null}
            {quickAddForm.kind === 'promised_call' && quickAddForm.targetType === 'case' && quickAddForm.targetId ? (
              <DropdownField label="PERSON TO CALL" icon="person-outline" value={quickAddForm.contactId || ''} onChange={contactId=>setQuickAddForm(current=>({...current,contactId}))} options={[{value:'',label:'Choose a case contact'},...app.allCaseContacts.filter(c=>c.caseId===quickAddForm.targetId).map(c=>({value:c.id,label:c.name}))]}/>
            ) : null}
            <Text style={styles.fieldLabel}>WHEN</Text>
            <View style={styles.cadenceRow}>
              {WHEN_OPTIONS.map((option) => (
                <Pill key={option.value} label={option.label} active={quickAddForm.when === option.value} onPress={() => setQuickAddForm((current) => ({ ...current, when: option.value }))} />
              ))}
            </View>
            {quickAddForm.when === 'custom' ? (
              <DropdownField label="DATE" value={quickAddForm.customDate || customDateOptions[0]?.value || ''} icon="calendar-outline" onChange={(customDate) => setQuickAddForm((current) => ({ ...current, customDate }))} options={customDateOptions} />
            ) : null}
            {['consult','promised_call'].includes(quickAddForm.kind) ? (
              <View style={styles.timeEntryRow}>
                <View style={styles.timeInputField}>
                  <FormField label="TIME (OPTIONAL)" value={quickAddForm.time} onChangeText={(time) => setQuickAddForm((current) => ({ ...current, time: formatTwelveHourInput(time) }))} placeholder="9:00" keyboardType="number-pad" />
                </View>
                <View style={styles.timePeriodField}>
                  <Text style={styles.fieldLabel}>AM OR PM</Text>
                  <View style={styles.timePeriodRow}>
                    {(['AM', 'PM'] as TimePeriod[]).map((period) => (
                      <Pill key={period} label={period} active={quickAddForm.timePeriod === period} onPress={() => setQuickAddForm((current) => ({ ...current, timePeriod: period }))} />
                    ))}
                  </View>
                </View>
              </View>
            ) : null}
            <TouchableOpacity style={styles.primaryButton} onPress={saveQuickAdd}><Text style={styles.primaryButtonText}>Add to the list</Text></TouchableOpacity>
            <TouchableOpacity onPress={close} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Cancel</Text></TouchableOpacity>
          </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}
