import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { styles } from '../styles';
import { StepFormFields } from './StepFormFields';
import type { AppModel } from '../useAppModel';

// Set Next Step — reschedule/retype WITHOUT completing the current item.
// Done → Next step is rendered inside DoneSheet so iOS never has to present
// this native Modal over another native Modal.
export function NextStepSheet({ app }: { app: AppModel }) {
  const { doneCard, nextStepCard, setNextStepCard, confirmNextStep } = app;
  if (!nextStepCard || doneCard) return null;
  const close = () => setNextStepCard(null);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={styles.dropdownOverlay} onPress={close}>
          <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
          <View style={styles.dropdownSheetHandle} />
          <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.formContent} keyboardShouldPersistTaps="handled">
            <Text style={styles.prePromptTitle}>Set next step</Text>
            <Text style={styles.prePromptText}>{nextStepCard.title} — rescheduling without completing it.</Text>
            {StepFormFields({ app })}
            <TouchableOpacity style={styles.primaryButton} onPress={confirmNextStep}>
              <Text style={styles.primaryButtonText}>Save next step</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={close} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Cancel</Text></TouchableOpacity>
          </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}
