import { Text, TouchableOpacity, View } from 'react-native';
import { financialRelationshipLabel, Partner } from '../../data';
import { hasFinancialRelationship } from '../../lib/matching';
import { ShieldChip } from '../../lib/CredentialsCard';
import { type ProgramIntegrity } from '../../lib/integrity';
import SampleBadge from '../../lib/SampleBadge';
import { styles } from '../styles';
import { Initials } from './Initials';
import { AppIcon } from './AppIcon';
import { COLORS } from '../theme';
import { partnerTypeLabel, partnerActivityLine } from '../helpers/partners';

export function PartnerCard({
  partner,
  onPress,
  onShare,
  compact = false,
  lastReferralOn,
  integrity,
  sample,
}: {
  partner: Partner;
  onPress: () => void;
  onShare?: () => void;
  compact?: boolean;
  lastReferralOn?: string;
  // Credentials on file (Program Integrity Watch); undefined hides the chip.
  integrity?: ProgramIntegrity;
  // A fictional sample program (docs/SAMPLE_WORKSPACE.md): shown with the "Sample" badge.
  sample?: boolean;
}) {
  const insurancePlanCount = partner.insurance.filter((plan) => plan !== 'Cash pay').length;
  return (
    <View style={[styles.partnerCard, compact && styles.partnerCardCompact]}>
      <TouchableOpacity activeOpacity={0.84} onPress={onPress}>
        <View style={styles.partnerCardTop}>
          <Initials name={partner.organization} size={compact ? 44 : 50} />
          <View style={styles.partnerCardIdentity}>
            <Text style={styles.partnerOrg} numberOfLines={1}>{partner.organization}</Text>
            <Text style={styles.partnerName} numberOfLines={1}>{partner.name}</Text>
            <SampleBadge sample={sample} style={styles.sampleBadgeBelow} />
          </View>
          {partner.favorite ? <AppIcon name="heart" size={18} color={COLORS.coral} /> : <AppIcon name="chevron-forward" size={18} color={COLORS.gray} />}
        </View>
        <View style={styles.metaRow}>
          <View style={[styles.typeBadge, styles.partnerTypeBadge]}><Text numberOfLines={1} style={styles.typeBadgeText}>{partnerTypeLabel(partner)}</Text></View>
          <Text numberOfLines={1} style={styles.metaText}>{partner.city}, {partner.state}</Text>
        </View>
        {!compact ? (
          <View style={styles.tagRow}>
            {partner.therapies.slice(0, 3).map((therapy) => <View key={therapy} style={styles.miniTag}><Text style={styles.miniTagText}>{therapy}</Text></View>)}
            {partner.therapies.length > 3 ? <Text style={styles.moreTags}>+{partner.therapies.length - 3}</Text> : null}
          </View>
        ) : null}
      </TouchableOpacity>
      {!compact ? (
        <View style={styles.partnerFooter}>
            <View style={{ flex: 1, flexShrink: 1 }}>
              <Text style={styles.partnerFooterText}>{insurancePlanCount ? `${insurancePlanCount} insurance ${insurancePlanCount === 1 ? 'plan' : 'plans'}` : 'Cash pay only'} · {partnerActivityLine(partner, lastReferralOn)}</Text>
              {hasFinancialRelationship(partner) ? (
                <View style={[styles.disclosureBadge, { alignSelf: 'flex-start', marginTop: 6 }]}><AppIcon name="information-circle-outline" size={12} color={COLORS.coral} /><Text style={styles.disclosureBadgeText}>Disclosed relationship · {financialRelationshipLabel(partner.financialRelationship)}</Text></View>
              ) : null}
              {integrity ? <View style={styles.credentialChipRow}><ShieldChip integrity={integrity} /></View> : null}
            </View>
            {onShare ? (
              <TouchableOpacity accessibilityLabel={`Share ${partner.organization}`} accessibilityRole="button" onPress={onShare} style={styles.cardShareButton}>
                <AppIcon name="share-outline" size={17} color={COLORS.forest} />
              </TouchableOpacity>
            ) : null}
        </View>
      ) : null}
    </View>
  );
}
