import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import type { AppModel } from '../useAppModel';

// Same skippable quick-note the case file offers after a call/text.
export function TodayQuickNoteSheet({ app }: { app: AppModel }) {
  const { quickNoteText, setQuickNoteText, todayQuickNote, setTodayQuickNote, saveTodayQuickNote } = app;
  if (!todayQuickNote) return null;
  const close = () => { setTodayQuickNote(null); setQuickNoteText(''); };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={styles.dropdownOverlay} onPress={close}>
          <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
            <View style={styles.dropdownSheetHandle} />
            <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.prePromptBody} keyboardShouldPersistTaps="handled">
              <View style={styles.prePromptIcon}><AppIcon name={todayQuickNote.action === 'call' ? 'call' : 'chatbubble'} size={24} color={COLORS.forest} /></View>
              <Text style={styles.prePromptTitle}>Add a note about this {todayQuickNote.action}?</Text>
              <TextInput
                value={quickNoteText}
                onChangeText={setQuickNoteText}
                placeholder={`What came out of it?${todayQuickNote.contact ? ` (${todayQuickNote.contact.name})` : ''}`}
                placeholderTextColor="#99A6A1"
                multiline
                style={[styles.formInput, styles.multilineInput, { minHeight: 80 }]}
              />
              <TouchableOpacity style={styles.primaryButton} onPress={saveTodayQuickNote}><Text style={styles.primaryButtonText}>Save note</Text></TouchableOpacity>
              <TouchableOpacity onPress={close} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Skip</Text></TouchableOpacity>
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}
