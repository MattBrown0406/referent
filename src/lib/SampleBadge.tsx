import React from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { SAMPLE_BADGE_LABEL } from './sample-data';

// The small "Sample" mark on a fictional row (docs/SAMPLE_WORKSPACE.md): next
// to a case's title, a program's name, a Today card, a referral, a saved
// match. It renders nothing for a real row, so a list can pass every row.

type Props = {
  /** Show the badge. Pass the row's own answer (caseIsSample, partnerIsSample, followUpIsSample, ...). */
  sample: boolean | undefined;
  style?: StyleProp<ViewStyle>;
};

export default function SampleBadge({ sample, style }: Props) {
  if (!sample) return null;
  return (
    <View style={[styles.badge, style]} accessibilityRole="text" accessibilityLabel="Sample record">
      <Text style={styles.text} numberOfLines={1}>{SAMPLE_BADGE_LABEL}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    alignSelf: 'flex-start',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: '#C9D9EA',
    backgroundColor: '#EAF1F8',
  },
  text: { fontSize: 11, lineHeight: 14, fontWeight: '700', letterSpacing: 0.3, color: '#2F5D8A' },
});
