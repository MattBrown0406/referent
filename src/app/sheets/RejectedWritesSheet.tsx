import { ActivityIndicator, Alert, Modal, SafeAreaView, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { relativeActivity } from '../helpers/dates';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import type { AppModel } from '../useAppModel';

export function RejectedWritesSheet({ app }: { app: AppModel }) {
  const { rejectedList, setRejectedList, rejectedBusy, resolveRejectedWrite } = app;
  if (!rejectedList) return null;
  const close = () => setRejectedList(null);
  return (
    <Modal visible animationType="slide" presentationStyle="pageSheet" onRequestClose={close}>
      <SafeAreaView style={styles.modalPage}>
        <View style={styles.modalHandle} />
        <View style={styles.modalHeader}>
          <TouchableOpacity accessibilityLabel="Close" onPress={close} style={styles.closeButton}><AppIcon name="close" size={22} /></TouchableOpacity>
          <Text style={styles.modalHeaderTitle}>Changes not saved</Text>
          <View style={{ width: 44 }} />
        </View>
        <ScrollView contentContainerStyle={styles.modalContent}>
          <Text style={styles.formIntro}>These changes were made without a connection and could not be saved: the server refused them, or they need a record that never reached it. Everything else has synced. Retry one if the problem is fixed, or discard it.</Text>
          {rejectedList.map((item) => (
            <View key={item.id} style={styles.infoCard}>
              <Text style={styles.touchLogTitle}>{item.summary}</Text>
              <Text style={styles.touchLogNote}>{item.status === 'waiting' ? `Waiting for a record that has not reached the server. ${item.reason}` : item.reason}</Text>
              <Text style={styles.touchLogNote}>{relativeActivity(item.rejectedAt)}{item.heldChanges > 0 ? ` · +${item.heldChanges} related ${item.heldChanges === 1 ? 'change' : 'changes'}` : ''}</Text>
              <View style={[styles.caseSectionActions, { marginTop: 8 }]}>
                {item.status === 'rejected' ? (
                  <TouchableOpacity accessibilityRole="button" disabled={rejectedBusy} onPress={() => { void resolveRejectedWrite('retry', item); }} style={styles.caseSectionAction}>
                    <AppIcon name="refresh" size={15} color={COLORS.forest} /><Text style={styles.caseSectionActionText}>Retry</Text>
                  </TouchableOpacity>
                ) : null}
                <TouchableOpacity accessibilityRole="button" disabled={rejectedBusy} onPress={() => { void resolveRejectedWrite('discard', item); }} style={styles.caseSectionAction}>
                  <AppIcon name="trash-outline" size={15} color={COLORS.coral} /><Text style={[styles.caseSectionActionText, { color: COLORS.coral }]}>Discard</Text>
                </TouchableOpacity>
              </View>
            </View>
          ))}
          {rejectedList.length > 1 ? (
            <TouchableOpacity
              accessibilityRole="button"
              disabled={rejectedBusy}
              onPress={() => Alert.alert('Discard all?', 'These changes will not be saved.', [
                { text: 'Cancel', style: 'cancel' },
                { text: 'Discard all', style: 'destructive', onPress: () => { void resolveRejectedWrite('discard_all'); } },
              ])}
              style={styles.textButtonCenter}
            >
              <Text style={[styles.caseSectionActionText, { color: COLORS.coral }]}>Discard all</Text>
            </TouchableOpacity>
          ) : null}
          {rejectedBusy ? <ActivityIndicator color={COLORS.forest} /> : null}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
