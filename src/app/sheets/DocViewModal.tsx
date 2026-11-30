import { Image, Modal, Pressable, Text, TouchableOpacity, View } from 'react-native';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import type { AppModel } from '../useAppModel';

// In-app viewer for image documents (signed URL, 60s expiry).
export function DocViewModal({ app }: { app: AppModel }) {
  const { docView, setDocView } = app;
  if (!docView) return null;
  return (
    <Modal visible transparent animationType="fade" onRequestClose={() => setDocView(null)}>
      <Pressable style={styles.docViewOverlay} onPress={() => setDocView(null)}>
        <View style={styles.docViewHeader}>
          <Text style={styles.docViewTitle} numberOfLines={1}>{docView.label}</Text>
          <TouchableOpacity accessibilityLabel="Close document" onPress={() => setDocView(null)} style={styles.closeButton}><AppIcon name="close" size={24} color={COLORS.white} /></TouchableOpacity>
        </View>
        <Image source={{ uri: docView.url }} style={styles.docViewImage} resizeMode="contain" />
      </Pressable>
    </Modal>
  );
}
