import { ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { countOf, shortDate } from '../../data';
import SampleBadge from '../../lib/SampleBadge';
import { partnerIsSample, referralIsSample } from '../../lib/sample-data';
import { LIST_ROWS_SHOWN } from '../constants';
import { partnerActivityLine } from '../helpers/partners';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import { EmptyState } from '../components/EmptyState';
import { SectionTitle } from '../components/SectionTitle';
import { renderRefreshControl, renderHeader, renderRefreshNotice, ShowMoreButton } from './chrome';
import type { AppModel } from '../useAppModel';

export function ReferralsScreen({ app }: { app: AppModel }) {
  const {
    partners, referrals, setSelectedPartner, setShowHandoffs, referralSearch, setReferralSearch, referralDirectionFilter,
    setReferralDirectionFilter, referralRowLimit, setReferralRowLimit, totals, lastReferralByPartner, partnerById, recentPartnerActivity,
    filteredReferrals, openReferral, sampleIdx,
  } = app;
  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent} refreshControl={renderRefreshControl({ app })}>
      {renderHeader(app, 'Referral ledger')}
      {renderRefreshNotice({ app })}
      <View style={styles.directoryTitleRow}>
        <View><Text style={styles.screenTitle}>Referrals</Text><Text style={styles.screenSubtitle}>Referral history at a glance</Text></View>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Add inbound referral" style={styles.roundAdd} onPress={() => openReferral('Inbound')}><AppIcon name="add" size={24} color={COLORS.white} /></TouchableOpacity>
      </View>

      <View style={styles.ledgerSummary}>
        <View style={styles.ledgerMetric}>
          <View style={[styles.ledgerIcon, { backgroundColor: COLORS.mint }]}><AppIcon name="arrow-down" size={18} color={COLORS.forest} /></View>
          <Text style={styles.ledgerNumber}>{totals.inbound}</Text><Text style={styles.ledgerLabel}>Inbound</Text>
        </View>
        <View style={styles.ledgerDivider} />
        <View style={styles.ledgerMetric}>
          <View style={[styles.ledgerIcon, { backgroundColor: '#E2EBEE' }]}><AppIcon name="arrow-up" size={18} color={COLORS.blue} /></View>
          <Text style={styles.ledgerNumber}>{totals.outbound}</Text><Text style={styles.ledgerLabel}>Outbound</Text>
        </View>
        <View style={styles.ledgerDivider} />
        <View style={styles.ledgerMetric}>
          <View style={[styles.ledgerIcon, { backgroundColor: COLORS.coralPale }]}><AppIcon name="people" size={18} color={COLORS.coral} /></View>
          <Text style={styles.ledgerNumber}>{totals.active}</Text><Text style={styles.ledgerLabel}>Active partners</Text>
        </View>
      </View>

      <View style={styles.quickLogRow}>
        <TouchableOpacity style={styles.quickLogButton} onPress={() => openReferral('Inbound')}><AppIcon name="arrow-down-circle" size={20} color={COLORS.forest} /><Text style={styles.quickLogText}>Log inbound</Text></TouchableOpacity>
        <TouchableOpacity style={styles.quickLogButton} onPress={() => openReferral('Outbound')}><AppIcon name="arrow-up-circle" size={20} color={COLORS.blue} /><Text style={styles.quickLogText}>Log outbound</Text></TouchableOpacity>
      </View>

      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel="Handoffs: send a program a private link to report each step"
        style={styles.globalDirectoryBanner}
        onPress={() => setShowHandoffs(true)}
      >
        <AppIcon name="paper-plane-outline" size={20} color={COLORS.blue} />
        <View style={styles.globalDirectoryCopy}>
          <Text style={styles.globalDirectoryTitle}>Handoffs</Text>
          <Text style={styles.globalDirectorySubtitle}>Send the program a private link; they mark each step and your reminder follows</Text>
        </View>
        <AppIcon name="chevron-forward" size={18} color={COLORS.gray} />
      </TouchableOpacity>

      <SectionTitle title="Referral history" />
      <View style={styles.searchBox}>
        <AppIcon name="search" size={19} color={COLORS.gray} />
        <TextInput
          value={referralSearch}
          onChangeText={setReferralSearch}
          placeholder="Client label, partner, outcome, or note"
          placeholderTextColor="#91A09B"
          style={styles.searchInput}
        />
        {referralSearch ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear referral search" style={styles.searchClearButton} onPress={() => setReferralSearch('')}><AppIcon name="close-circle" size={18} color={COLORS.gray} /></TouchableOpacity> : null}
      </View>
      <View style={styles.referralFilterRow}>
        {(['All', 'Inbound', 'Outbound'] as const).map((direction) => (
          <TouchableOpacity
            key={direction}
            accessibilityRole="button"
            accessibilityState={{ selected: referralDirectionFilter === direction }}
            onPress={() => setReferralDirectionFilter(direction)}
            style={[styles.referralFilterButton, referralDirectionFilter === direction && styles.referralFilterButtonActive]}
          >
            <Text style={[styles.referralFilterText, referralDirectionFilter === direction && styles.referralFilterTextActive]}>{direction}</Text>
          </TouchableOpacity>
        ))}
        <Text style={styles.referralFilterCount}>{countOf(filteredReferrals.length, 'record')}</Text>
      </View>
      {filteredReferrals.length ? <View style={styles.referralList}>
        {filteredReferrals.slice(0, referralRowLimit).map((referral, index, shown) => {
          const partner = partnerById.get(referral.partnerId);
          if (!partner) return null;
          return (
            <TouchableOpacity key={referral.id} onPress={() => setSelectedPartner(partner)} style={[styles.referralRow, index === shown.length - 1 && { borderBottomWidth: 0 }]}>
              <View style={[styles.referralDirectionLine, { backgroundColor: referral.direction === 'Inbound' ? COLORS.forest : COLORS.blue }]} />
              <View style={{ flex: 1 }}>
                <View style={styles.referralTop}><Text style={styles.referralClient}>{referral.clientLabel}</Text><Text style={styles.referralDate}>{shortDate(referral.date)}</Text></View>
                <Text style={styles.referralPartner}>{referral.direction === 'Inbound' ? 'From' : 'To'} {partner.organization}</Text>
                <SampleBadge sample={referralIsSample(referral, sampleIdx)} style={styles.sampleBadgeBelow} />
                <View style={styles.referralOutcome}><Text style={styles.referralOutcomeText}>{referral.outcome}</Text></View>
              </View>
            </TouchableOpacity>
          );
        })}
      </View> : <EmptyState icon="swap-horizontal-outline" title="No matching referrals" body={referrals.length ? 'Try another search or direction filter.' : 'Add a partner, then log your first inbound or outbound referral.'} />}
      {filteredReferrals.length > referralRowLimit ? ShowMoreButton(filteredReferrals.length - referralRowLimit, 'referrals', () => setReferralRowLimit((limit) => limit + LIST_ROWS_SHOWN)) : null}

      <SectionTitle title="Partner activity" />
      {partners.length ? recentPartnerActivity.map((partner) => (
        <TouchableOpacity key={partner.id} onPress={() => setSelectedPartner(partner)} style={styles.balanceRow}>
          <View style={styles.balanceNameRow}><Text style={styles.balanceName} numberOfLines={1}>{partner.organization}</Text><SampleBadge sample={partnerIsSample(partner, sampleIdx)} style={styles.sampleBadgeInRow} /></View>
          <Text style={styles.balanceNumbers}>{partnerActivityLine(partner, lastReferralByPartner[partner.id])}</Text>
        </TouchableOpacity>
      )) : <EmptyState icon="people-outline" title="No partners yet" body="Referral activity will appear here after you add referral partners." />}
    </ScrollView>
  );
}
