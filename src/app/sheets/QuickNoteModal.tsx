import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import { caseEventIcon } from '../helpers/icons';
import type { AppModel } from '../useAppModel';

// Skippable quick note after a one-tap call/text/email action.
export function QuickNoteModal({ app }: { app: AppModel }) {
  const { quickNoteContact, setQuickNoteContact, quickNoteText, setQuickNoteText, saveQuickNote } = app;
  if (!quickNoteContact) return null;
  const { contact, kind } = quickNoteContact;
  const skip = () => { setQuickNoteContact(null); setQuickNoteText(''); };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={skip}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={styles.dropdownOverlay} onPress={skip}>
          <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
            <View style={styles.dropdownSheetHandle} />
            <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.prePromptBody} keyboardShouldPersistTaps="handled">
              <View style={styles.prePromptIcon}><AppIcon name={caseEventIcon(kind)} size={24} color={COLORS.forest} /></View>
              <Text style={styles.prePromptTitle}>Add a note about this {kind}?</Text>
              <TextInput
                value={quickNoteText}
                onChangeText={setQuickNoteText}
                placeholder={`What came out of the ${kind} with ${contact.name}?`}
                placeholderTextColor="#99A6A1"
                multiline
                style={[styles.formInput, styles.multilineInput, { minHeight: 80 }]}
              />
              <TouchableOpacity style={styles.primaryButton} onPress={saveQuickNote}><Text style={styles.primaryButtonText}>Save note</Text></TouchableOpacity>
              <TouchableOpacity onPress={skip} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Skip</Text></TouchableOpacity>
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}
