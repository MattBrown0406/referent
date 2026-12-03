import { Text, View } from 'react-native';
import { afterDays, type PartnerPurposeDraft } from '../../lib/partner-purpose';
import { styles } from '../styles';
import { FormField } from './FormField';
import { Pill } from './Pill';

export function PartnerPurposeFields({ draft, onChange }: { draft: PartnerPurposeDraft; onChange: (value: PartnerPurposeDraft) => void }) {
  return <View style={styles.formField}>
    <FormField label="What would make your next call useful? (optional)" placeholder="Ask how the new family group is going" value={draft.reason} onChangeText={reason => onChange({ ...draft, reason })} />
    {draft.reason.trim() ? <>
      <Text style={styles.infoLabel}>Keep this about the partner, without family or client details. {Array.from(draft.reason.trim()).length}/180 characters</Text>
      <View style={styles.cadenceRow}>
        <Pill label="Something to ask" active={draft.kind === 'partner_topic'} onPress={() => onChange({ ...draft, kind: 'partner_topic' })} />
        <Pill label="I promised to do this" active={draft.kind === 'partner_promise'} onPress={() => onChange({ ...draft, kind: 'partner_promise' })} />
      </View>
      <FormField label="Remind me on" value={draft.date} placeholder="YYYY-MM-DD" onChangeText={date => onChange({ ...draft, date })} />
      <View style={styles.cadenceRow}>{[1, 7, 30].map(days => <Pill key={days} label={days === 1 ? 'Tomorrow' : 'In ' + days + ' days'} active={draft.date === afterDays(days)} onPress={() => onChange({ ...draft, date: afterDays(days) })} />)}</View>
    </> : null}
  </View>;
}
