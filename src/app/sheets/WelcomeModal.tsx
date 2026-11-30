import AsyncStorage from '@react-native-async-storage/async-storage';
import { Modal, Pressable, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { welcomeKey } from '../constants';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import type { AppModel } from '../useAppModel';

export function WelcomeModal({ app }: { app: AppModel }) {
  const { session, welcomeVisible, setWelcomeVisible, authGenerationRef, activeUserIdRef } = app;
  if (!welcomeVisible || !session) return null;
  const userId = session.user.id;
  const generation = authGenerationRef.current;
  const accountIsCurrent = () => activeUserIdRef.current === userId && authGenerationRef.current === generation;
  const dismiss = async () => {
    setWelcomeVisible(false);
    if (!accountIsCurrent()) return;
    try {
      await AsyncStorage.setItem(welcomeKey(userId), 'seen');
    } catch {
      // Best effort: the welcome simply shows again next launch.
    }
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={dismiss}>
      <Pressable style={styles.dropdownOverlay} onPress={dismiss}>
        <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
          <View style={styles.dropdownSheetHandle} />
          <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.prePromptBody} keyboardShouldPersistTaps="handled">
            <View style={styles.prePromptIcon}><AppIcon name="lock-closed-outline" size={24} color={COLORS.forest} /></View>
            <Text style={styles.prePromptTitle}>Welcome to your private workspace</Text>
            <Text style={styles.prePromptText}>
              Cases, contacts, and notes stay in your practice’s workspace. You choose what to share with a program.
              You can manage your practice’s shared directory profile in Workspace.
            </Text>
            <TouchableOpacity style={styles.primaryButton} onPress={dismiss}><Text style={styles.primaryButtonText}>Got it</Text></TouchableOpacity>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
