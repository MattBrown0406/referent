import PracticeHome from '../../lib/PracticeHome';
import React from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { partnerTypes, shortDate } from '../../data';
import { FIELDY, recorderOnWeb } from '../../lib/fieldy-api';
import { aiKeysSupported } from '../../lib/outreach-api';
import { credentialWatchSubtitle } from '../../lib/integrity';
import { IS_WEB } from '../../lib/web-layout';
import { placementTodayItems } from '../../lib/placement-requests';
import { matchCriteriaLine, matchStatusLine, placementsInProgress } from '../../lib/case-hub';
import { type TodayScope, formatWaiting, minutesWaiting, TodayCard } from '../../lib/today';
import { pendingLeadLabel } from '../../lib/pending-leads';
import { isOpenCase } from '../../lib/cases';
import SampleBadge from '../../lib/SampleBadge';
import SampleBanner from '../../lib/SampleBanner';
import { caseIsSample, matchIsSample, partnerIsSample, referralIsSample, todayCardIsSample } from '../../lib/sample-data';
import type { TodayListSection } from '../types';
import { TODAY_ROWS_SHOWN, CASE_STATUS_COLORS } from '../constants';
import { relativeActivity, currentDateLabel } from '../helpers/dates';
import { partnerActivityLine } from '../helpers/partners';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import { todayKindIcon } from '../helpers/icons';
import { EmptyState } from '../components/EmptyState';
import { SectionTitle } from '../components/SectionTitle';
import { Initials } from '../components/Initials';
import type { AppModel } from '../useAppModel';
import { renderRefreshControl, renderHeader, renderRefreshNotice, ShowMoreButton } from './chrome';

// The visible speed-to-lead clock on a NEW LEADS card: time since the lead
// arrived against the workspace target, plus the danger flag when the
// caller reported someone in danger right now.
export function renderLeadClock(app: AppModel, lead: NonNullable<TodayCard['lead']>) {
  const { nowTick } = app;
  const waited = minutesWaiting(lead.arrivedAt, nowTick);
  const late = waited > lead.targetMinutes;
  return (
    <View style={styles.todayLeadBadgeRow}>
      {lead.immediateDanger ? <Text style={styles.todayLeadDanger}>⚠️ Caller reported immediate danger</Text> : null}
      <Text style={[styles.todayLeadClock, late && styles.todayLeadClockLate]} accessibilityLabel={`Waiting ${formatWaiting(waited)}`}>
        ⏱ {formatWaiting(waited)} waiting{late ? ` · past the ${lead.targetMinutes} min target` : ` · target ${lead.targetMinutes} min`}
      </Text>
    </View>
  );
}

// Compact action row for the Today list. Primary row: Call / Text / Done;
// the ⋯ overflow opens one sheet with Snooze + Set Next Step — all five
// actions reachable in one tap + one sheet.
// A case with no open step: open it, call, or set the next step at once.
export function NoNextStepRow(app: AppModel, { card }: { card: TodayCard }) {
  const { caseById, teamWorkspace, cardAssigneeLabel, openCaseById, openNextStepForCase, cardContactAction, sampleIdx } = app;
  const record = card.caseId ? caseById.get(card.caseId) : undefined;
  return (
    <View style={[styles.todayRow, styles.todayRowOverdue]}>
      <View style={[styles.todayKindIcon, styles.todayKindIconOverdue]}>
        <AppIcon name={todayKindIcon(card)} size={16} color={COLORS.coral} />
      </View>
      <View style={styles.todayRowBody}>
        <TouchableOpacity activeOpacity={0.7} onPress={() => { if (card.caseId) openCaseById(card.caseId); }}>
          <Text numberOfLines={2} style={styles.todayRowTitle}>{card.title}</Text>
          <SampleBadge sample={todayCardIsSample(card, sampleIdx)} style={styles.sampleBadgeBelow} />
          {card.subtitle ? <Text numberOfLines={1} style={styles.todayRowMeta}>{card.subtitle}</Text> : null}
          {teamWorkspace && cardAssigneeLabel(card) ? <Text style={styles.todayRowMeta}>{cardAssigneeLabel(card)}</Text> : null}
        </TouchableOpacity>
        <View style={styles.todayActionRow}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Call — ${card.title}`} onPress={() => cardContactAction(card, 'call')} style={styles.todayIconButton}>
            <AppIcon name="call" size={15} color={COLORS.forest} />
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Set the next step — ${card.title}`} onPress={() => { if (record) openNextStepForCase(record); }} style={styles.todayDoneButton}>
            <Text style={styles.todayDoneButtonText}>Set next step</Text>
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

export function TodayCardRow(app: AppModel, { card, overdue }: { card: TodayCard; overdue?: boolean }) {
  const {
    partners, setSelectedPartner, setSnoozeCard, openOutreachForCard, teamWorkspace, caseAssignee, cardAssigneeLabel, takeLead, openCaseById,
    openDoneSheet, cardContactAction, sampleIdx,
  } = app;
  const doneLabel = card.kind === 'partner_promise' ? 'Mark promise kept' : card.kind === 'partner_topic' ? 'Mark discussed' : 'Done';
  const openLinked = () => {
    if (card.caseId) openCaseById(card.caseId);
    else if (card.partnerId) {
      const partner = partners.find((item) => item.id === card.partnerId);
      if (partner) setSelectedPartner(partner);
    }
  };
  return (
    <View style={[styles.todayRow, overdue && styles.todayRowOverdue]}>
      <View style={[styles.todayKindIcon, overdue && styles.todayKindIconOverdue]}>
        <AppIcon name={todayKindIcon(card)} size={16} color={overdue ? COLORS.coral : COLORS.forest} />
      </View>
      <View style={styles.todayRowBody}>
        <TouchableOpacity activeOpacity={card.caseId || card.partnerId ? 0.7 : 1} onPress={openLinked}>
          <Text numberOfLines={2} style={styles.todayRowTitle}>{card.title}</Text>
          <SampleBadge sample={todayCardIsSample(card, sampleIdx)} style={styles.sampleBadgeBelow} />
          {overdue ? <Text style={styles.todayOverdueBadge}>{card.daysOverdue} {card.daysOverdue === 1 ? 'day' : 'days'} overdue</Text> : null}
          {card.lead ? renderLeadClock(app, card.lead) : null}
          {card.caseId && app.caseById.get(card.caseId)?.callbackPreference ? <Text style={styles.todayRowMeta}>{app.caseById.get(card.caseId)?.callbackPreference}</Text> : null}
          {card.subtitle ? <Text numberOfLines={1} style={styles.todayRowMeta}>{card.subtitle}</Text> : null}
          {teamWorkspace && cardAssigneeLabel(card) ? <Text style={styles.todayRowMeta}>{cardAssigneeLabel(card)}</Text> : null}
        </TouchableOpacity>
        {teamWorkspace && card.lead && card.caseId && !caseAssignee(card.caseId) ? (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Take this lead — ${card.title}`} onPress={() => { void takeLead(card.caseId as string); }} style={[styles.todayDoneButton, styles.todayTakeButton]}>
            <Text style={styles.todayDoneButtonText}>Take this lead</Text>
          </TouchableOpacity>
        ) : null}
        <View style={styles.todayActionRow}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Call — ${card.title}`} onPress={() => !card.caseId && card.partnerId && !card.referralId ? openOutreachForCard(card, 'call') : card.followUp?.kind === 'promised_call' && (card.followUp.contactId || card.partnerId) ? openOutreachForCard(card) : cardContactAction(card, 'call')} style={card.lead ? styles.todayLeadCall : styles.todayIconButton}>
            <AppIcon name="call" size={15} color={COLORS.forest} />
            {card.lead ? <Text style={styles.todayLeadCallText}>Call</Text> : null}
          </TouchableOpacity>
          <TouchableOpacity accessibilityLabel={`Text — ${card.title}`} onPress={() => cardContactAction(card, 'text')} style={styles.todayIconButton}>
            <AppIcon name="chatbubble" size={14} color={COLORS.forest} />
          </TouchableOpacity>
          {card.caseId || card.partnerId ? (
            <TouchableOpacity accessibilityLabel={`Draft a follow-up — ${card.title}`} onPress={() => openOutreachForCard(card)} style={styles.todayIconButton}>
              <AppIcon name="sparkles" size={15} color={COLORS.forest} />
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity accessibilityLabel={`${doneLabel} — ${card.title}`} onPress={() => openDoneSheet(card)} style={styles.todayDoneButton}>
            <Text style={styles.todayDoneButtonText}>{card.kind === 'partner_promise' ? 'Kept' : card.kind === 'partner_topic' ? 'Discussed' : 'Done'}</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityLabel={`More actions — ${card.title}`} onPress={() => setSnoozeCard(card)} style={styles.todayIconButton}>
            <AppIcon name="ellipsis-horizontal" size={16} color={COLORS.inkSoft} />
          </TouchableOpacity>
        </View>
      </View>
    </View>
  );
}

// Placement Request on Today: one card while a request is open, and for
// answers that arrived since the practitioner last looked.
export function PlacementTodaySection({ app }: { app: AppModel }) {
  const { activeUserId, placement, placementAvailable, openPlacementCompare, placementLabelFor, todayScope } = app;
  const placementToday = placementAvailable
    ? placementTodayItems({ requests: placement.state.requests, seen: placement.seen, now: new Date(), userId: activeUserId, scope: todayScope, labelFor: placementLabelFor })
    : [];
  return placementToday.length ? (
    <View style={styles.todaySection}>
      <Text style={styles.todaySectionHeader}>🛏️ PLACEMENT REQUESTS</Text>
      <View style={styles.credentialWatchCard}>
        {placementToday.map((item, index) => (
          <TouchableOpacity
            key={item.requestId}
            accessibilityRole="button"
            accessibilityLabel={`${item.title}. ${item.detail}. Open the answers.`}
            onPress={() => openPlacementCompare(item.requestId)}
            style={[styles.credentialWatchRow, index === 0 && styles.placementTodayFirstRow]}
          >
            <View style={{ flex: 1 }}>
              <Text style={styles.credentialWatchName}>{item.title}</Text>
              <Text style={item.newAnswers ? styles.placementTodayNew : styles.credentialWatchLine}>{item.detail}</Text>
            </View>
            <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
          </TouchableOpacity>
        ))}
      </View>
    </View>
  ) : null;
}

// Rows of "Placements in progress" before the rest is left to the Cases tab.
const PLACEMENT_ROWS_SHOWN = 8;

// Case hub: placements at a glance. One row per open case with placement
// work under way (case title, Matching / Referred to a program, answers N of
// M); a row opens the case file, where Find programs is.
export function PlacementsInProgressSection({ app }: { app: AppModel }) {
  const { cases, casePlacements, activeUserId, teamWorkspace, todayScope, setTab, openCaseById, sampleIdx } = app;
  const rows = placementsInProgress({ cases, placements: casePlacements, now: new Date(), mine: teamWorkspace && todayScope === 'mine' ? activeUserId : null });
  if (!rows.length) return null;
  const more = rows.length - PLACEMENT_ROWS_SHOWN;
  return (
    <View style={styles.todaySection}>
      <Text style={styles.todaySectionHeader}>🏥 PLACEMENTS IN PROGRESS</Text>
      <View style={styles.credentialWatchCard}>
        {rows.slice(0, PLACEMENT_ROWS_SHOWN).map((row, index) => (
          <TouchableOpacity
            key={row.caseId}
            accessibilityRole="button"
            accessibilityLabel={`${row.title}. ${row.status}${row.answers ? `. ${row.answers}` : ''}. Open the case.`}
            onPress={() => openCaseById(row.caseId)}
            style={[styles.credentialWatchRow, index === 0 && styles.placementTodayFirstRow]}
          >
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={styles.credentialWatchName}>{row.title}</Text>
              <SampleBadge sample={caseIsSample({ id: row.caseId }, sampleIdx)} style={styles.sampleBadgeBelow} />
              <Text numberOfLines={1} style={styles.credentialWatchLine}>{row.status}{row.answers ? ` · ${row.answers}` : ''}</Text>
            </View>
            <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
          </TouchableOpacity>
        ))}
        {more > 0 ? (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${more} more in progress. Open Cases.`} onPress={() => setTab('cases')} style={styles.credentialWatchRow}>
            <Text style={[styles.credentialWatchLine, { flex: 1 }]}>{more} more. Each case shows its placement line in Cases.</Text>
            <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

// Case hub: saved matches with no case (made before a match had to belong
// to a case). Listed here once, each to attach to a case or remove. Nothing
// removes or changes them on its own.
export function MatchesWithoutCaseSection({ app }: { app: AppModel }) {
  const { orphanMatches, partnerById, openAttachCase, removeReferralMatch, sampleIdx } = app;
  if (!orphanMatches.length) return null;
  return (
    <View style={styles.todaySection}>
      <Text style={styles.todaySectionHeader}>🧩 MATCHES WITHOUT A CASE</Text>
      <View style={styles.credentialWatchCard}>
        <Text style={styles.credentialWatchIntro}>Saved before matches belonged to a case. Attach each one to its case, or remove it. Nothing is removed for you.</Text>
        {orphanMatches.map((item) => (
          <View key={item.id} style={styles.orphanMatchRow}>
            <Text numberOfLines={1} style={styles.credentialWatchName}>{item.clientLabel}</Text>
            <SampleBadge sample={matchIsSample(item, sampleIdx)} style={styles.sampleBadgeBelow} />
            <Text numberOfLines={1} style={styles.credentialWatchLine}>{matchStatusLine(item, item.assignedPartnerId ? partnerById.get(item.assignedPartnerId)?.organization : undefined)} · {matchCriteriaLine(item)}</Text>
            <View style={styles.orphanMatchActions}>
              <TouchableOpacity accessibilityLabel={`Attach ${item.clientLabel} to a case`} accessibilityRole="button" style={styles.savedMatchAnswersButton} onPress={() => openAttachCase({ kind: 'saved', matchId: item.id }, 'orphan')}>
                <AppIcon name="folder-open-outline" size={13} color={COLORS.forest} />
                <Text style={styles.savedMatchPacketButtonText}>Attach to a case</Text>
              </TouchableOpacity>
              <TouchableOpacity accessibilityLabel={`Remove ${item.clientLabel} from matches without a case`} accessibilityRole="button" style={styles.savedMatchRemoveButton} onPress={() => removeReferralMatch(item)}>
                <AppIcon name="close-circle-outline" size={14} color={COLORS.coral} />
                <Text style={styles.savedMatchRemoveButtonText}>Remove</Text>
              </TouchableOpacity>
            </View>
          </View>
        ))}
      </View>
    </View>
  );
}

// Today Command Center — the prioritized daily operating list. The old
// home told you what happened; this one tells you WHAT TO DO NEXT.
export function HomeScreen({ app }: { app: AppModel }) {
  const {
    setTab, partners, realPartners, setSelectedPartner, cases, todayRowLimits, showHomeMore, setShowHomeMore, setShowQuickAdd, setShowNewLead, leadRetries,
    setLeadSheetRetry, setTodayScopeChoice, setShowDayReview, setDayReviewRecorder, fieldyWaiting, waitingRecorder, waitingLine, totals,
    lastReferralByPartner, credentialWatch, partnerById, recentReferrals, openReferral, openCase, teamWorkspace, todayScope, todaySections,
    openNewLeadSheet, todayCounts, openQuickMatch, activeUserId, sampleIdx, showSampleBanner, afterSamplesRemoved,
  } = app;
  const duePromises = [...todaySections.overdue, ...todaySections.today].filter(card => card.kind === 'partner_promise');
  const otherOverdue = todaySections.overdue.filter(card => card.kind !== 'partner_promise');
  const otherToday = todaySections.today.filter(card => card.kind !== 'partner_promise');
  const loadLine = todayCounts.actions === 0
    ? 'Nothing on the list — enjoy the quiet, or add something below.'
    : `${todayCounts.actions} ${todayCounts.actions === 1 ? 'action' : 'actions'}${todayCounts.overdueCount > 0 ? ` · ${todayCounts.overdueCount} overdue` : ''}`;
  // Recent partner activity, newest referral first. No tallies of who owes
  // whom: placement follows fit, and relationships run on their cadence.
  const recentPartners = partners
    .filter((partner) => lastReferralByPartner[partner.id])
    .sort((a, b) => lastReferralByPartner[b.id].localeCompare(lastReferralByPartner[a.id]))
    .slice(0, 3);
  const openCases = cases.filter(isOpenCase).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return (
    <View style={{ flex: 1 }}>
      {/* Room under the last row for the "+" button, so it never sits over the end of a row's title. */}
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[styles.scrollContent, styles.scrollContentUnderFab]} refreshControl={renderRefreshControl({ app })}>
        {renderHeader(app)}
        {renderRefreshNotice({ app })}
        {/* Sample workspace: while any sample row is left, one line and "Remove sample data" (it asks first). */}
        <SampleBanner key={activeUserId} visible={showSampleBanner} userId={activeUserId} onRemoved={() => afterSamplesRemoved(activeUserId)} style={styles.sampleBanner} />
        <View style={styles.welcomeRow}>
          <Text style={styles.eyebrow}>{currentDateLabel()}</Text>
          <View style={styles.heroRow}>
            <Text style={[styles.heroTitle, styles.heroTitleGrow]}>Today</Text>
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="New lead" style={styles.addButton} onPress={openNewLeadSheet}>
              <AppIcon name="call" size={18} color={COLORS.white} />
              <Text style={styles.addButtonText}>New lead</Text>
            </TouchableOpacity>
          </View>
          <Text style={styles.heroSubtitle}>{loadLine}</Text>
        </View>
        {teamWorkspace ? (
          <View style={styles.todayScopeBlock}>
            <View style={styles.segmented}>
              {(['mine', 'everyone'] as TodayScope[]).map((scope) => (
                <TouchableOpacity key={scope} accessibilityRole="button" accessibilityState={{ selected: todayScope === scope }} onPress={() => setTodayScopeChoice(scope)} style={[styles.segment, todayScope === scope && styles.segmentActive]}>
                  <Text style={[styles.segmentText, todayScope === scope && styles.segmentTextActive]}>{scope === 'mine' ? 'Mine' : 'Everyone'}</Text>
                </TouchableOpacity>
              ))}
            </View>
            {todayScope === 'mine' ? <Text style={styles.todayRowMeta}>Mine shows what is assigned to you and anything nobody has taken yet.</Text> : null}
          </View>
        ) : null}

        {leadRetries.length ? (
          <View style={styles.todaySection}>
            <Text style={[styles.todaySectionHeader, styles.todaySectionHeaderOverdue]}>⏳ LEADS NOT SAVED YET</Text>
            {leadRetries.map((lead) => (
              <View key={lead.ids.caseId} style={[styles.todayRow, styles.todayRowOverdue]}>
                <View style={[styles.todayKindIcon, styles.todayKindIconOverdue]}>
                  <AppIcon name="cloud-offline-outline" size={16} color={COLORS.coral} />
                </View>
                <View style={styles.todayRowBody}>
                  <Text numberOfLines={2} style={styles.todayRowTitle}>{pendingLeadLabel(lead)}</Text>
                  <Text style={styles.todayRowMeta}>{lead.message}</Text>
                  <View style={styles.todayActionRow}>
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={`Open the unsaved lead — ${pendingLeadLabel(lead)}`}
                      onPress={() => { setLeadSheetRetry(lead); setShowNewLead(true); }}
                      style={styles.todayDoneButton}
                    >
                      <Text style={styles.todayDoneButtonText}>{lead.retryable ? 'Retry now' : 'Fix and save'}</Text>
                    </TouchableOpacity>
                  </View>
                </View>
              </View>
            ))}
          </View>
        ) : null}

        {todaySections.newLeads.length ? (
          <View style={styles.todaySection}>
            <Text style={[styles.todaySectionHeader, styles.todaySectionHeaderLead]}>⚡ NEW LEADS</Text>
            {todaySections.newLeads.map((card) => <React.Fragment key={card.id}>{TodayCardRow(app, { card })}</React.Fragment>)}
          </View>
        ) : null}

        {duePromises.length ? (
          <View style={styles.todaySection}>
            <Text style={styles.todaySectionHeader}>PROMISES TO PARTNERS</Text>
            {duePromises.slice(0, todayRowLimits.partnerPromises).map(card => <React.Fragment key={card.id}>{TodayCardRow(app, { card, overdue: card.daysOverdue > 0 })}</React.Fragment>)}
            {TodayShowMore(app, 'partnerPromises', duePromises.length)}
          </View>
        ) : null}

        {otherOverdue.length ? (
          <View style={styles.todaySection}>
            <Text style={[styles.todaySectionHeader, styles.todaySectionHeaderOverdue]}>🔴 OVERDUE</Text>
            {otherOverdue.slice(0, todayRowLimits.overdue).map((card) => <React.Fragment key={card.id}>{TodayCardRow(app, { card, overdue: true })}</React.Fragment>)}
            {TodayShowMore(app, 'overdue', otherOverdue.length)}
          </View>
        ) : null}

        {todaySections.needsNextStep.length ? (
          <View style={styles.todaySection}>
            <Text style={[styles.todaySectionHeader, styles.todaySectionHeaderOverdue]}>🧭 NEEDS A NEXT STEP</Text>
            <Text style={styles.todayRowMeta}>Open, with nothing scheduled. Set what comes next, or close the case.</Text>
            {todaySections.needsNextStep.slice(0, todayRowLimits.needsNextStep).map((card) => <React.Fragment key={card.id}>{NoNextStepRow(app, { card })}</React.Fragment>)}
            {TodayShowMore(app, 'needsNextStep', todaySections.needsNextStep.length)}
          </View>
        ) : null}

        {aiKeysSupported && fieldyWaiting > 0 ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={`From your day: ${waitingLine} to review`}
            style={[styles.globalDirectoryBanner, styles.fieldyBanner]}
            onPress={() => { setDayReviewRecorder(waitingRecorder); setShowDayReview(true); }}
          >
            <AppIcon name="mic-outline" size={20} color={COLORS.forest} />
            <View style={styles.globalDirectoryCopy}>
              <Text style={styles.globalDirectoryTitle}>From your day</Text>
              <Text style={styles.globalDirectorySubtitle}>
                {waitingLine} to review. Tap to read {fieldyWaiting === 1 ? 'it' : 'them'}; you approve what is saved.
              </Text>
            </View>
            <AppIcon name="chevron-forward" size={18} color={COLORS.gray} />
          </TouchableOpacity>
        ) : null}
        {aiKeysSupported ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Review notes from your day"
            style={styles.globalDirectoryBanner}
            onPress={() => { setDayReviewRecorder(null); setShowDayReview(true); }}
          >
            <AppIcon name="reader-outline" size={20} color={COLORS.forest} />
            <View style={styles.globalDirectoryCopy}>
              <Text style={styles.globalDirectoryTitle}>Review notes</Text>
              <Text style={styles.globalDirectorySubtitle}>{IS_WEB
                ? (recorderOnWeb(FIELDY) === 'ready'
                  ? 'Read your Fieldy conversations, or paste your call notes; approve the leads, notes and follow-ups it finds'
                  : 'Paste your call notes or a recorder’s summary; approve the leads, notes and follow-ups it finds')
                : 'Read your Fieldy or Plaud recordings, or paste your call notes; approve the leads, notes and follow-ups it finds'}</Text>
            </View>
            <AppIcon name="chevron-forward" size={18} color={COLORS.gray} />
          </TouchableOpacity>
        ) : null}

        {/* Quick match: look something up with no case. The Match screen itself opens from a case file. */}
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel="Quick match: look up programs with no case"
          style={[styles.globalDirectoryBanner, styles.quickMatchBanner]}
          onPress={openQuickMatch}
        >
          <AppIcon name="sparkles-outline" size={20} color={COLORS.forest} />
          <View style={styles.globalDirectoryCopy}>
            <Text style={[styles.globalDirectoryTitle, styles.quickMatchTitle]}>Quick match</Text>
            <Text style={styles.globalDirectorySubtitle}>Look up programs with no case. For a family you are working with, open their case and tap Find programs.</Text>
          </View>
          <AppIcon name="chevron-forward" size={18} color={COLORS.gray} />
        </TouchableOpacity>

        {otherToday.length ? (
          <View style={styles.todaySection}>
            <Text style={styles.todaySectionHeader}>📞 TODAY</Text>
            {otherToday.slice(0, todayRowLimits.today).map((card) => <React.Fragment key={card.id}>{TodayCardRow(app, { card })}</React.Fragment>)}
            {TodayShowMore(app, 'today', otherToday.length)}
          </View>
        ) : null}

        {todaySections.partnersDue.length ? (
          <View style={styles.todaySection}>
            <Text style={styles.todaySectionHeader}>🤝 PARTNERS DUE</Text>
            {todaySections.partnersDue.slice(0, todayRowLimits.partnersDue).map((card) => <React.Fragment key={card.id}>{TodayCardRow(app, { card })}</React.Fragment>)}
            {TodayShowMore(app, 'partnersDue', todaySections.partnersDue.length)}
          </View>
        ) : null}

        <PracticeHome key={'practice-home:' + app.activeUserId} app={app}/>
        {PlacementsInProgressSection({ app })}

        {PlacementTodaySection({ app })}

        {MatchesWithoutCaseSection({ app })}

        {credentialWatch.length ? (
          <View style={styles.todaySection}>
            <Text style={styles.todaySectionHeader}>🛡️ CREDENTIALS TO CHECK</Text>
            <View style={styles.credentialWatchCard}>
              <Text style={styles.credentialWatchIntro}>{credentialWatchSubtitle(credentialWatch)}</Text>
              {credentialWatch.map((item) => (
                <TouchableOpacity
                  key={item.partnerId}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.name}: ${item.lines.join(', ')}. Open the profile.`}
                  onPress={() => { const partner = partnerById.get(item.partnerId); if (partner) setSelectedPartner(partner); }}
                  style={styles.credentialWatchRow}
                >
                  <View style={{ flex: 1 }}>
                    <Text style={styles.credentialWatchName}>{item.name}</Text>
                    <SampleBadge sample={partnerIsSample({ id: item.partnerId }, sampleIdx)} style={styles.sampleBadgeBelow} />
                    <Text style={item.worst === 'expired' ? styles.credentialWatchLineExpired : styles.credentialWatchLine}>{item.lines.join(' · ')}</Text>
                  </View>
                  <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
                </TouchableOpacity>
              ))}
            </View>
          </View>
        ) : null}

        {todayCounts.actions === 0 && !todaySections.needsNextStep.length && !leadRetries.length ? (
          <EmptyState icon="checkmark-circle-outline" title="List is clear" body="No actions due and no partners past cadence. Log a touch, or capture the next thing with + below." />
        ) : teamWorkspace && todayScope === 'mine' && !todaySections.newLeads.length && !todaySections.overdue.length && !todaySections.needsNextStep.length && !todaySections.today.length && !todaySections.partnersDue.length ? (
          <EmptyState icon="checkmark-circle-outline" title="Nothing of yours is due" body="Everything due today belongs to a teammate. Switch to Everyone to see the whole practice." />
        ) : null}

        {/* The old home content lives down here, collapsed. */}
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="More network snapshot and recent activity" accessibilityState={{ expanded: showHomeMore }} style={styles.closedToggle} onPress={() => setShowHomeMore((current) => !current)}>
          <AppIcon name={showHomeMore ? 'chevron-down' : 'chevron-forward'} size={16} color={COLORS.gray} />
          <Text style={styles.closedToggleText}>More — network snapshot & recent activity</Text>
        </TouchableOpacity>
        {showHomeMore ? (
          <View>
            <View style={styles.statRow}>
              <View style={styles.statCard}>
                <Text style={styles.statNumber}>{realPartners.length}</Text>
                <Text style={styles.statLabel}>Network partners</Text>
                <View style={styles.statDetail}><AppIcon name="people" size={13} color={COLORS.forest} /><Text style={styles.statDetailText}>{partnerTypes.length} categories</Text></View>
              </View>
              <View style={styles.statCard}>
                <Text style={styles.statNumber}>{totals.inbound}</Text>
                <Text style={styles.statLabel}>Inbound referrals</Text>
                <View style={styles.statDetail}><AppIcon name="trending-up" size={13} color={COLORS.coral} /><Text style={styles.statDetailText}>Across your network</Text></View>
              </View>
            </View>

            {openCases.length ? (
              <>
                <SectionTitle title="Active cases" action="View all" onPress={() => setTab('cases')} />
                <View style={styles.followUpCard}>
                  {openCases.slice(0, 3).map((record, index) => {
                    const colors = CASE_STATUS_COLORS[record.status];
                    return (
                      <TouchableOpacity key={record.id} onPress={() => openCase(record.id)} style={[styles.followUpRow, index === Math.min(openCases.length, 3) - 1 && { borderBottomWidth: 0 }]}>
                        <View style={[styles.followUpIcon, { backgroundColor: colors.bg }]}><AppIcon name="folder" size={16} color={colors.fg} /></View>
                        <View style={{ flex: 1 }}>
                          <Text style={styles.followUpTitle} numberOfLines={1}>{record.title}</Text>
                          <SampleBadge sample={caseIsSample(record, sampleIdx)} style={styles.sampleBadgeBelow} />
                          <Text style={styles.followUpMeta}>{record.status} · active {relativeActivity(record.updatedAt)}</Text>
                        </View>
                        <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
                      </TouchableOpacity>
                    );
                  })}
                </View>
              </>
            ) : null}

            <SectionTitle title="Partner activity" action="View all" onPress={() => setTab('referrals')} />
            <View style={styles.returnCard}>
              <View style={styles.returnIntro}>
                <View style={styles.returnIcon}><AppIcon name="people" size={20} color={COLORS.forest} /></View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.returnTitle}>{totals.active} {totals.active === 1 ? 'partner has' : 'partners have'} referral activity</Text>
                  <Text style={styles.returnBody}>Stay in touch on the cadence you set. Every placement follows the client's fit.</Text>
                </View>
              </View>
              {recentPartners.map((partner, index) => (
                <TouchableOpacity key={partner.id} onPress={() => setSelectedPartner(partner)} style={[styles.returnPartner, index === recentPartners.length - 1 && { borderBottomWidth: 0 }]}>
                  <Initials name={partner.organization} size={36} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.returnPartnerName}>{partner.organization}</Text>
                    <SampleBadge sample={partnerIsSample(partner, sampleIdx)} style={styles.sampleBadgeBelow} />
                    <Text numberOfLines={1} style={styles.returnPartnerType}>{partnerActivityLine(partner, lastReferralByPartner[partner.id])}</Text>
                  </View>
                  <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
                </TouchableOpacity>
              ))}
            </View>

            <SectionTitle title="Recent activity" action="Log referral" onPress={() => openReferral('Inbound')} />
            <View style={styles.activityCard}>
              {recentReferrals.length ? recentReferrals.slice(0, 3).map((referral, index) => {
                const partner = partners.find((item) => item.id === referral.partnerId);
                if (!partner) return null;
                return (
                  <View key={referral.id} style={[styles.activityRow, index === 2 && { borderBottomWidth: 0 }]}>
                    <View style={[styles.directionIcon, referral.direction === 'Inbound' ? styles.inboundIcon : styles.outboundIcon]}>
                      <AppIcon name={referral.direction === 'Inbound' ? 'arrow-down' : 'arrow-up'} size={16} color={referral.direction === 'Inbound' ? COLORS.forest : COLORS.blue} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={styles.activityTitle}>{referral.direction} · {referral.clientLabel}</Text>
                      <SampleBadge sample={referralIsSample(referral, sampleIdx)} style={styles.sampleBadgeBelow} />
                      <Text style={styles.activityBody} numberOfLines={1}>{partner.organization}</Text>
                    </View>
                    <View style={{ alignItems: 'flex-end' }}>
                      <Text style={styles.activityDate}>{shortDate(referral.date)}</Text>
                      <Text style={styles.activityOutcome}>{referral.outcome}</Text>
                    </View>
                  </View>
                );
              }) : <EmptyState icon="swap-horizontal-outline" title="No referrals yet" body="Your inbound and outbound activity will appear here." />}
            </View>
          </View>
        ) : null}
      </ScrollView>
      <TouchableOpacity accessibilityRole="button" accessibilityLabel="Quick add — I need to" onPress={() => setShowQuickAdd(true)} style={styles.fab}>
        <AppIcon name="add" size={26} color={COLORS.white} />
      </TouchableOpacity>
    </View>
  );
}

export function TodayShowMore(app: AppModel, section: TodayListSection, total: number) {
  const { todayRowLimits, setTodayRowLimits } = app;
  const remaining = total - todayRowLimits[section];
  if (remaining <= 0) return null;
  return ShowMoreButton(remaining, 'cards', () => setTodayRowLimits((limits) => ({ ...limits, [section]: limits[section] + TODAY_ROWS_SHOWN })), TODAY_ROWS_SHOWN);
}
