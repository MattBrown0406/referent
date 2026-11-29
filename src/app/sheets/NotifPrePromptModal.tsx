import AsyncStorage from '@react-native-async-storage/async-storage';
import { Alert, Linking, Modal, Pressable, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { describeError } from '../../lib/errors';
import { getNotificationPermissionState, requestNotificationPermission, rescheduleNotifications } from '../../lib/notifications';
import { notificationScheduleKey, notificationPromptKey } from '../constants';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import type { AppModel } from '../useAppModel';

export function NotifPrePromptModal({ app }: { app: AppModel }) {
  const {
    partners, referrals, referralMatches, session, followUps, cases, notifPrePromptVisible, setNotifPrePromptVisible, authGenerationRef,
    activeUserIdRef,
  } = app;
  if (!notifPrePromptVisible || !session) return null;
  const userId = session.user.id;
  const generation = authGenerationRef.current;
  const accountIsCurrent = () => activeUserIdRef.current === userId && authGenerationRef.current === generation;
  const dismiss = async () => {
    setNotifPrePromptVisible(false);
    try {
      if (!accountIsCurrent()) return;
      await AsyncStorage.setItem(notificationPromptKey(userId), 'dismissed');
      if (!accountIsCurrent()) return;
    } catch (error) {
      if (accountIsCurrent()) Alert.alert('Preference not saved', `Notification preference could not be saved: ${describeError(error)}`);
    }
  };
  const enable = async () => {
    setNotifPrePromptVisible(false);
    if (!accountIsCurrent()) return;
    const granted = await requestNotificationPermission();
    if (!accountIsCurrent()) return;
    if (!granted) {
      const permission = await getNotificationPermissionState();
      if (!accountIsCurrent()) return;
      if (permission === 'blocked') {
        Alert.alert('Notifications are off', 'You can enable ReferralFit notifications in your device settings.', [
          { text: 'Not now', style: 'cancel' },
          { text: 'Open Settings', onPress: () => Linking.openSettings().catch((error) => Alert.alert('Settings unavailable', describeError(error))) },
        ]);
      }
      return;
    }
    try {
      if (!accountIsCurrent()) return;
      await AsyncStorage.setItem(notificationScheduleKey(userId), 'enabled');
      if (!accountIsCurrent()) return;
      await rescheduleNotifications({ partners, referrals, referralMatches, followUps, cases }, userId);
      if (!accountIsCurrent()) return;
    } catch (error) {
      if (accountIsCurrent()) Alert.alert('Notifications not scheduled', describeError(error));
    }
  };
  return (
    <Modal visible transparent animationType="fade" onRequestClose={dismiss}>
      <Pressable style={styles.dropdownOverlay} onPress={dismiss}>
        <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
          <View style={styles.dropdownSheetHandle} />
          <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.prePromptBody} keyboardShouldPersistTaps="handled">
            <View style={styles.prePromptIcon}><AppIcon name="notifications-outline" size={24} color={COLORS.forest} /></View>
            <Text style={styles.prePromptTitle}>Stay ahead of cold relationships</Text>
            <Text style={styles.prePromptText}>ReferralFit can send a 7 AM briefing, a nudge when a partner passes their stay-in-touch cadence, and an alert when a new lead or a program's answer comes in. Alerts never show a client's name or case details.</Text>
            <TouchableOpacity style={styles.primaryButton} onPress={enable}><Text style={styles.primaryButtonText}>Enable notifications</Text></TouchableOpacity>
            <TouchableOpacity onPress={dismiss} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Not now</Text></TouchableOpacity>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
