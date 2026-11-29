import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { openStepCount } from '../../lib/today';
import { CASE_STATUSES } from '../constants';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import { Pill } from '../components/Pill';
import { StepFormFields } from './StepFormFields';
import type { AppModel } from '../useAppModel';

// "Done — what's next?" — completing anything forces a decision:
// (a) Next step… / (b) Close the loop. No bare done for linked items.
export function DoneSheet({ app }: { app: AppModel }) {
  const {
    followUps, cases, doneCard, setDoneCard, nextStepCard, setNextStepCard, doneStatusPicker, setDoneStatusPicker, caseCloseLoopSaving,
    openDoneNextStepFlow, confirmDoneNextStep, confirmDoneCloseLoop, closeLoopWithStatus,
  } = app;
  if (!doneCard) return null;
  const close = () => {
    if (caseCloseLoopSaving) return;
    setNextStepCard(null);
    setDoneCard(null);
    setDoneStatusPicker(false);
  };
  const referralAwaiting = Boolean(doneCard.referralId && doneCard.context.referralAwaitingAnswer);
  const linkedCase = doneCard.caseId ? cases.find((item) => item.id === doneCard.caseId) : undefined;
  const showingDoneNextStep = nextStepCard?.id === doneCard.id;
  // The case's last open step: only a next step or a close completes it.
  const lastOpenStep = Boolean(linkedCase && doneCard.followUp && openStepCount(followUps, linkedCase.id, doneCard.followUp.id) === 0);
  const pickerStatuses = lastOpenStep ? CASE_STATUSES.filter((status) => status === 'closed' || status === 'lost') : CASE_STATUSES;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      {/* Next step's note and time fields sit low in the sheet: keep them,
          and the save button, above the keyboard. */}
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
      <Pressable style={styles.dropdownOverlay} onPress={close}>
        <Pressable style={[styles.dropdownSheet, showingDoneNextStep && styles.stepFormSheet]} onPress={(event) => event.stopPropagation()}>
          <View style={styles.dropdownSheetHandle} />
          <ScrollView
            style={[styles.keyboardSheetScroll, showingDoneNextStep && styles.stepFormScroll]}
            contentContainerStyle={[styles.prePromptBody, showingDoneNextStep && styles.stepFormContent]}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={showingDoneNextStep}
          >
            {showingDoneNextStep ? (
              <>
                <Text style={styles.prePromptTitle}>Done — set the next step</Text>
                <Text style={styles.prePromptText}>{doneCard.title} — completing this and creating what comes after.</Text>
                <Text style={styles.stepFormScrollHint}>Choose the next step, then scroll to set when it should happen and save.</Text>
                {StepFormFields({ app })}
                <TouchableOpacity style={styles.primaryButton} onPress={confirmDoneNextStep}>
                  <Text style={styles.primaryButtonText}>Complete & schedule next</Text>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => setNextStepCard(null)} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Back</Text></TouchableOpacity>
              </>
            ) : doneStatusPicker && linkedCase ? (
              <>
              <Text style={styles.prePromptTitle}>Close the loop — {linkedCase.title}</Text>
              <Text style={styles.prePromptText}>
                {lastOpenStep
                  ? `This is the last open step on this case. Set what comes next, or close the case. An open case with nothing scheduled would drop off Today.`
                  : `Complete this item${doneCard.title ? ` (“${doneCard.title}”)` : ''} and set the case status. The change lands on the case timeline.`}
              </Text>
              {lastOpenStep ? (
                <TouchableOpacity accessibilityRole="button" disabled={caseCloseLoopSaving} style={[styles.primaryButton, caseCloseLoopSaving && { opacity: 0.55 }]} onPress={() => { setDoneStatusPicker(false); openDoneNextStepFlow(doneCard); }}>
                  <Text style={styles.primaryButtonText}>Set the next step</Text>
                </TouchableOpacity>
              ) : null}
              {lastOpenStep ? <Text style={[styles.prePromptText, { marginTop: 8 }]}>Or close the case:</Text> : null}
              <View style={[styles.cadenceRow, caseCloseLoopSaving && { opacity: 0.55 }]}>
                {pickerStatuses.map((status) => (
                  <Pill key={status} label={status} active={status === linkedCase.status} disabled={caseCloseLoopSaving} onPress={() => closeLoopWithStatus(status)} />
                ))}
              </View>
              {lastOpenStep && caseCloseLoopSaving ? <Text accessibilityLiveRegion="polite" style={[styles.prePromptText, { textAlign: 'center', marginTop: 8 }]}>Saving…</Text> : null}
              {lastOpenStep ? null : (
              <TouchableOpacity accessibilityRole="button" accessibilityState={{ disabled: caseCloseLoopSaving, busy: caseCloseLoopSaving }} disabled={caseCloseLoopSaving} style={[styles.modalHeaderAction, caseCloseLoopSaving && { opacity: 0.55 }]} onPress={() => closeLoopWithStatus('keep')}>
                <Text style={styles.saveText}>{caseCloseLoopSaving ? 'Saving…' : `Just complete — keep “${linkedCase.status}”`}</Text>
              </TouchableOpacity>
              )}
              {caseCloseLoopSaving ? <Text accessibilityLiveRegion="polite" style={[styles.prePromptText, { textAlign: 'center', marginTop: 8 }]}>Saving the follow-up and case status…</Text> : null}
              </>
            ) : (
              <>
            <View style={styles.prePromptIcon}><AppIcon name="checkmark-done" size={24} color={COLORS.forest} /></View>
            <Text style={styles.prePromptTitle}>Done — what's next?</Text>
            <Text style={styles.prePromptText}>{doneCard.title}{doneCard.context.caseTitle ? ` — ${doneCard.context.caseTitle}` : doneCard.context.partnerName ? ` — ${doneCard.context.partnerName}` : ''}</Text>
            <TouchableOpacity style={styles.primaryButton} onPress={() => openDoneNextStepFlow(doneCard)}>
              <Text style={styles.primaryButtonText}>Next step…</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.sheetSecondaryButton} onPress={confirmDoneCloseLoop}>
              <Text style={styles.sheetSecondaryButtonText}>{doneCard.kind === 'check_in' && doneCard.referralId ? 'Close the loop — record the check-in' : referralAwaiting ? 'Close the loop — record the outcome' : doneCard.caseId ? 'Close the loop — complete & set case status' : 'Close the loop — just complete'}</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={close} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Not yet</Text></TouchableOpacity>
              </>
            )}
          </ScrollView>
        </Pressable>
      </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}
