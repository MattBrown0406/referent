import React, { useState } from 'react';
import { ActivityIndicator, Alert, StyleSheet, Text, TouchableOpacity, View, type StyleProp, type ViewStyle } from 'react-native';

import {
  SAMPLE_BANNER_TEXT,
  SAMPLE_REMOVE_CONFIRM_BODY,
  SAMPLE_REMOVE_CONFIRM_TITLE,
  SAMPLE_REMOVE_LABEL,
  removeSampleData,
  type SampleRemoval,
} from './sample-data';

// The Home banner of a workspace that still has its sample rows
// (docs/SAMPLE_WORKSPACE.md): one line, and "Remove sample data" with a
// confirm. Removing needs the server. A failure (offline, changes still
// waiting to send) is said in the banner in plain words and nothing is
// removed; the button can be pressed again.

type Props = {
  /** Show it: hasSampleData(...) over what is loaded. Nothing renders otherwise. */
  visible: boolean;
  userId: string;
  /**
   * The samples are gone on the server. The app drops them from the screen
   * (withoutSamples), reloads, and counts the use (countUse('sample_removed')).
   */
  onRemoved: (removed: SampleRemoval) => void | Promise<void>;
  style?: StyleProp<ViewStyle>;
};

export default function SampleBanner({ visible, userId, onRemoved, style }: Props) {
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  if (!visible) return null;

  async function remove() {
    if (busy) return;
    setBusy(true);
    setProblem(null);
    try {
      const removed = await removeSampleData(userId);
      await onRemoved(removed);
    } catch (error) {
      setProblem((error as Error)?.message || 'The sample data could not be removed. Try again.');
    } finally {
      setBusy(false);
    }
  }

  function ask() {
    if (busy) return;
    Alert.alert(SAMPLE_REMOVE_CONFIRM_TITLE, SAMPLE_REMOVE_CONFIRM_BODY, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Remove', style: 'destructive', onPress: () => { void remove(); } },
    ]);
  }

  return (
    <View style={[styles.card, style]}>
      <Text style={styles.text}>{SAMPLE_BANNER_TEXT}</Text>
      {problem ? <Text style={styles.problem} accessibilityLiveRegion="polite">{problem}</Text> : null}
      <TouchableOpacity
        onPress={ask}
        disabled={busy}
        accessibilityRole="button"
        accessibilityLabel={SAMPLE_REMOVE_LABEL}
        accessibilityState={{ disabled: busy, busy }}
        style={styles.button}
      >
        {busy ? <ActivityIndicator size="small" color="#2F5D8A" /> : <Text style={styles.buttonText}>{SAMPLE_REMOVE_LABEL}</Text>}
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#C9D9EA',
    backgroundColor: '#EAF1F8',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 8,
  },
  text: { fontSize: 15, lineHeight: 21, color: '#16352E' },
  problem: { fontSize: 14, lineHeight: 20, color: '#8E3B28' },
  button: { alignSelf: 'flex-start', minHeight: 32, justifyContent: 'center', paddingVertical: 4 },
  buttonText: { fontSize: 15, fontWeight: '700', color: '#2F5D8A' },
});
