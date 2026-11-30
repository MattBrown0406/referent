import { Text, TouchableOpacity, View } from 'react-native';
import { shortDate } from '../../data';
import { CaseRecord } from '../../lib/cases';
import { answersLine, referralStateLine } from '../../lib/case-hub';
import { requestProgress, requestStatusLine } from '../../lib/placement-requests';
import SampleBadge from '../../lib/SampleBadge';
import { matchIsSample, referralIsSample } from '../../lib/sample-data';
import { localDayOf } from '../helpers/dates';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import type { AppModel } from '../useAppModel';

// Case hub: the case's placement work in one place (src/lib/case-hub.ts).
// "Find programs" opens the Match screen for this case; under it, the saved
// match (level, payment, state, Matching / Referred to a program), the newest
// request to programs with how many answered (opens the comparison), and
// each referral with its packet and admit state. Shown only; the ranking
// never reads any of it.
export function CasePlacementSection(app: AppModel, record: CaseRecord) {
  const { partnerById, referrals, casePlacements, placementAvailable, startMatchForCase, openCaseAnswers, sampleIdx } = app;
  const placement = casePlacements.get(record.id) ?? null;
  const match = placement?.match ?? null;
  const linkedReferrals = referrals.filter((item) => item.caseId === record.id || (match ? item.matchProfileId === match.id : false));
  const request = placementAvailable ? placement?.request ?? null : null;
  const now = new Date();
  return (
    <View style={styles.placementCard}>
      <View style={styles.placementCardHeader}>
        <Text style={styles.infoTitle}>Placement</Text>
        <Text style={styles.caseSectionHint}>Programs for this family, what programs were asked, and where the family was referred.</Text>
      </View>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={match ? `Find programs: open the saved match for ${record.title}` : `Find programs for ${record.title}`}
        onPress={() => startMatchForCase(record)}
        style={styles.findProgramsButton}
      >
        <AppIcon name="sparkles" size={18} color={COLORS.white} />
        <View style={{ flex: 1 }}>
          <Text style={styles.findProgramsTitle}>Find programs</Text>
          <Text style={styles.findProgramsBody}>{match ? 'Open this case’s match: criteria, ranked programs, packet.' : 'Rank programs for this family, starting from this case.'}</Text>
        </View>
        <AppIcon name="chevron-forward" size={16} color={COLORS.white} />
      </TouchableOpacity>
      {placement ? (
        <View style={styles.caseLinkedRow} accessible accessibilityLabel={`Saved match: ${placement.status}. ${placement.criteria}`}>
          <View style={styles.touchLogIcon}><AppIcon name={placement.match.status === 'Referred' ? 'checkmark' : 'person-outline'} size={14} color={COLORS.forest} /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.placementRowTitle}>{placement.status}</Text>
            <Text style={styles.placementRowNote}>Saved match: {placement.criteria}</Text>
            <SampleBadge sample={matchIsSample(placement.match, sampleIdx)} style={styles.sampleBadgeBelow} />
          </View>
        </View>
      ) : (
        <Text style={[styles.placementRowNote, { paddingVertical: 10 }]}>No match saved for this case yet.</Text>
      )}
      {request ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`Program answers: ${requestProgress(request, now).label}. Open the comparison.`}
          onPress={() => openCaseAnswers(record.id, request.request.id)}
          style={styles.caseLinkedRow}
        >
          <View style={styles.touchLogIcon}><AppIcon name="chatbubbles-outline" size={14} color={COLORS.forest} /></View>
          <View style={{ flex: 1 }}>
            <Text style={styles.placementRowTitle}>Programs asked · {answersLine(request, now)}</Text>
            <Text style={styles.placementRowNote}>{requestStatusLine(request, now)}</Text>
          </View>
          <AppIcon name="chevron-forward" size={15} color={COLORS.gray} />
        </TouchableOpacity>
      ) : null}
      {linkedReferrals.map((referral, index) => {
        const partner = partnerById.get(referral.partnerId);
        return (
          <View key={referral.id} style={[styles.caseLinkedRow, index === linkedReferrals.length - 1 && styles.placementRowLast]}>
            <View style={styles.touchLogIcon}><AppIcon name="paper-plane" size={14} color={COLORS.blue} /></View>
            <View style={{ flex: 1 }}>
              <Text style={styles.placementRowTitle}>{referral.direction} referral · {referral.clientLabel}</Text>
              <SampleBadge sample={referralIsSample(referral, sampleIdx)} style={styles.sampleBadgeBelow} />
              <Text style={styles.placementRowNote}>{partner ? `${partner.organization} · ` : ''}{referral.outcome} · {shortDate(referral.date)}</Text>
              <Text style={styles.placementRowNote}>{referralStateLine(referral, (iso) => shortDate(localDayOf(iso)))}</Text>
            </View>
          </View>
        );
      })}
      {placement && !linkedReferrals.length ? <Text style={[styles.placementRowNote, { paddingVertical: 10 }]}>No referral or packet yet.</Text> : null}
    </View>
  );
}
