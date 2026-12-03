import { Text, TouchableOpacity, View } from 'react-native';
import type { TimePeriod } from '../types';
import { formatTwelveHourInput } from '../helpers/dates';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import { FormField } from '../components/FormField';
import { DropdownField } from '../components/DropdownField';
import { Pill } from '../components/Pill';
import type { AppModel } from '../useAppModel';

// Kind + when + (waiting-on text / consult time) + optional note. Shared by
// Done → "Next step…" (completes current, creates next) and Set Next Step
// (reschedules/retypes current without completing).
export function StepFormFields({ app }: { app: AppModel }) {
  const { stepForm, setStepForm, WHEN_OPTIONS, STEP_KIND_OPTIONS, customDateOptions } = app;
  const currentPurpose = app.nextStepCard?.followUp;
  const options = currentPurpose && (currentPurpose.kind === 'partner_topic' || currentPurpose.kind === 'partner_promise')
    ? [{ label: currentPurpose.kind === 'partner_promise' ? 'Keep this promise' : 'Keep this topic', value: currentPurpose.kind, hint: currentPurpose.title }, ...STEP_KIND_OPTIONS] : STEP_KIND_OPTIONS;
  return (
    <>
      <Text style={styles.fieldLabel}>WHAT'S THE NEXT STEP?</Text>
      <View style={styles.dropdownOptions}>
        {options.map((option) => {
          const active = stepForm.kind === option.value;
          return (
            <TouchableOpacity key={option.value} onPress={() => setStepForm((current) => ({ ...current, kind: option.value }))} style={[styles.dropdownOption, active && styles.dropdownOptionActive]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.dropdownOptionText, active && styles.dropdownOptionTextActive]}>{option.label}</Text>
                <Text style={styles.dropdownOptionDetail}>{option.hint}</Text>
              </View>
              {active ? <AppIcon name="checkmark-circle" size={20} color={COLORS.forest} /> : null}
            </TouchableOpacity>
          );
        })}
      </View>
      {stepForm.kind === 'promised_call' && (app.caseNextStepCaseId || app.nextStepCard?.caseId || app.doneCard?.caseId) ? (
        <DropdownField label="PERSON TO CALL" value={stepForm.contactId || ''} icon="person-outline" onChange={contactId => setStepForm(current => ({ ...current, contactId }))} options={[{value: '',label: 'Choose a case contact'}, ...app.allCaseContacts.filter(c => c.caseId === (app.caseNextStepCaseId || app.nextStepCard?.caseId || app.doneCard?.caseId)).map(c => ({ value: c.id, label: c.name }))]} />
      ) : null}
      {stepForm.kind === 'waiting_on' ? (
        <FormField label="WAITING ON" value={stepForm.waitingOn} onChangeText={(waitingOn) => setStepForm((current) => ({ ...current, waitingOn }))} placeholder="insurance verification, the wife's answer…" />
      ) : null}
      <Text style={styles.fieldLabel}>WHEN</Text>
      <View style={styles.cadenceRow}>
        {WHEN_OPTIONS.map((option) => (
          <Pill key={option.value} label={option.label} active={stepForm.when === option.value} onPress={() => setStepForm((current) => ({ ...current, when: option.value }))} />
        ))}
      </View>
      {stepForm.when === 'custom' ? (
        <DropdownField label="DATE" value={stepForm.customDate || customDateOptions[0]?.value || ''} icon="calendar-outline" onChange={(customDate) => setStepForm((current) => ({ ...current, customDate }))} options={customDateOptions} />
      ) : null}
      {['consult','promised_call'].includes(stepForm.kind) ? (
        <View style={styles.timeEntryRow}>
          <View style={styles.timeInputField}>
            <FormField label="TIME (OPTIONAL)" value={stepForm.time} onChangeText={(time) => setStepForm((current) => ({ ...current, time: formatTwelveHourInput(time) }))} placeholder="9:00" keyboardType="number-pad" />
          </View>
          <View style={styles.timePeriodField}>
            <Text style={styles.fieldLabel}>AM OR PM</Text>
            <View style={styles.timePeriodRow}>
              {(['AM', 'PM'] as TimePeriod[]).map((period) => (
                <Pill key={period} label={period} active={stepForm.timePeriod === period} onPress={() => setStepForm((current) => ({ ...current, timePeriod: period }))} />
              ))}
            </View>
          </View>
        </View>
      ) : null}
      <FormField label="NOTE (OPTIONAL)" value={stepForm.note} onChangeText={(note) => setStepForm((current) => ({ ...current, note }))} placeholder="Anything to remember when this comes due" multiline />
    </>
  );
}
