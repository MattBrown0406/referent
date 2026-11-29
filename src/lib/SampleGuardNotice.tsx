import React from 'react';
import { Alert, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { sampleSendBlock, type SampleBlockTarget, type SampleBlockedAction, type SampleIndex } from './sample-data';

// Nothing is sent for a sample row (docs/SAMPLE_WORKSPACE.md). The server
// refuses it. The app says why first, in one of two ways:
//
//   - blockedForSample(...) at the top of the handler that would open a
//     sheet or send something: it shows an alert and returns true, and the
//     handler stops;
//   - <SampleGuardNotice message={...} /> in place of a button or a form.

/**
 * True when the action is about a sample row: the alert has been shown and
 * the caller returns without sending.
 */
export function blockedForSample(action: SampleBlockedAction, target: SampleBlockTarget, index?: SampleIndex): boolean {
  const message = sampleSendBlock(action, target, index);
  if (!message) return false;
  Alert.alert('Sample data', `${message}.`);
  return true;
}

type Props = {
  /** From sampleSendBlock(...): nothing renders when it is null. */
  message: string | null;
  style?: StyleProp<ViewStyle>;
};

export default function SampleGuardNotice({ message, style }: Props) {
  if (!message) return null;
  return (
    <View style={[styles.card, style]} accessibilityRole="text">
      <Text style={styles.text}>{message}.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#C9D9EA',
    backgroundColor: '#EAF1F8',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  text: { fontSize: 14, lineHeight: 20, color: '#2F5D8A' },
});
