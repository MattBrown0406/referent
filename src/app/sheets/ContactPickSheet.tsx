import { captureInteractionScope } from '../../lib/interaction-scope';
import { Alert, Modal, Pressable, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { openCallOrText } from '../../lib/phone-actions';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import type { AppModel } from '../useAppModel';

// Several contacts have numbers — pick who to reach.
export function ContactPickSheet({ app }: { app: AppModel }) {
  const { contactPick, setContactPick, logCardContactRef } = app;
  if (!contactPick) return null;
  const close = () => setContactPick(null);
  return (
    <Modal visible transparent animationType="fade" onRequestClose={close}>
      <Pressable style={styles.dropdownOverlay} onPress={close}>
        <Pressable style={styles.dropdownSheet} onPress={(event) => event.stopPropagation()}>
          <View style={styles.dropdownSheetHandle} />
          <ScrollView style={styles.keyboardSheetScroll} contentContainerStyle={styles.prePromptBody} keyboardShouldPersistTaps="handled">
            <Text style={styles.prePromptTitle}>{contactPick.action === 'call' ? 'Call' : 'Text'} who?</Text>
            {contactPick.contacts.map((contact) => (
              <TouchableOpacity key={contact.id} style={styles.contactPickRow} onPress={async () => {
                const current = captureInteractionScope(app);
                const pick = contactPick;
                setContactPick(null);
                const opened = await openCallOrText(pick.action, contact.phone, contact.name, current);
                if (!current()) return;
                if (opened !== 'declined' && opened !== 'failed') logCardContactRef.current(pick.card, pick.action, contact, { deferNoteSheet: true, result: opened });
                else if (opened === 'failed') Alert.alert('Unable to open', 'This device could not open that action. Nothing was logged.');
              }}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.contactPickName}>{contact.name}{contact.isPrimary ? ' · primary' : ''}</Text>
                  <Text style={styles.contactPickMeta}>{[contact.relationship, contact.phone].filter(Boolean).join(' · ')}</Text>
                </View>
                <AppIcon name={contactPick.action === 'call' ? 'call' : 'chatbubble'} size={18} color={COLORS.forest} />
              </TouchableOpacity>
            ))}
            <TouchableOpacity onPress={close} style={styles.prePromptNotNow}><Text style={styles.prePromptNotNowText}>Cancel</Text></TouchableOpacity>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}
