import React from 'react';
import { Alert, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { formatMoney } from '../../data';
import { CaseRecord, isOpenCase } from '../../lib/cases';
import SampleBadge from '../../lib/SampleBadge';
import { caseIsSample } from '../../lib/sample-data';
import { LIST_ROWS_SHOWN, CASE_STATUS_COLORS } from '../constants';
import { relativeActivity } from '../helpers/dates';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import { EmptyState } from '../components/EmptyState';
import type { AppModel } from '../useAppModel';
import { renderRefreshControl, renderHeader, renderRefreshNotice, renderSavedCopyNotice, ShowMoreButton } from './chrome';

// Case list row shared by the main list and search results. The primary
// contact shown on the card comes from the workspace-wide contact list
// loaded with the cases, so it shows without opening the file. A case with
// placement work shows it on one line: "Matching" or "Referred to <program>"
// (src/lib/case-hub.ts).
export function CaseRow(app: AppModel, { record, lastInGroup }: { record: CaseRecord; lastInGroup?: boolean }) {
  const { primaryContactByCase, casePlacements, openCase, sampleIdx } = app;
  const placement = casePlacements.get(record.id);
  const colors = CASE_STATUS_COLORS[record.status];
  const primary = primaryContactByCase.get(record.id);
  return (
    <TouchableOpacity onPress={() => openCase(record.id)} style={[styles.caseRow, lastInGroup && { borderBottomWidth: 0 }]}>
      <View style={[styles.caseRowIcon, { backgroundColor: colors.bg }]}><AppIcon name="folder" size={17} color={colors.fg} /></View>
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={styles.caseRowTitle}>{record.title}</Text>
        <SampleBadge sample={caseIsSample(record, sampleIdx)} style={styles.sampleBadgeBelow} />
        <View style={styles.caseRowMetaLine}>
          <View style={[styles.caseChip, { backgroundColor: colors.bg }]}><Text style={[styles.caseChipText, { color: colors.fg }]}>{record.status}</Text></View>
          <View style={[styles.caseChip, { backgroundColor: COLORS.mintPale }]}><Text style={[styles.caseChipText, { color: COLORS.forest }]}>{record.paidAmount > 0 ? `${formatMoney(record.paidAmount)} paid` : record.paymentStatus === 'none' ? 'no payment' : record.paymentStatus}</Text></View>
        </View>
        <Text numberOfLines={1} style={styles.caseRowMeta}>
          {primary ? `${primary.name}${primary.phone ? ` · ${primary.phone}` : ''} · ` : ''}active {relativeActivity(record.updatedAt)}
        </Text>
        {placement ? <Text numberOfLines={1} style={styles.caseRowPlacement} accessibilityLabel={`Placement: ${placement.status}`}>{placement.status}</Text> : null}
      </View>
      <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
    </TouchableOpacity>
  );
}

export function CasesScreen({ app }: { app: AppModel }) {
  const {
    cases, caseListSource, showClosedCases, setShowClosedCases, closedCaseLimit, setClosedCaseLimit, caseSearch, setCaseSearch, caseSearchResults,
    caseSearching, setShowBusinessDashboard, entitlements, refreshBusiness, openCase, openNewCaseForm, sampleIdx, realCases,
  } = app;
  const openCases = cases.filter(isOpenCase).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const closedCases = cases.filter((item) => !isOpenCase(item)).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  // Money totals are the practice's own cases only: a sample case is listed
  // below with its badge, and its made-up payments are never added in.
  const totalRevenue = realCases.reduce((sum, record) => sum + record.paidAmount, 0);
  const openBalance = realCases.filter(isOpenCase).reduce((sum, record) => sum + Math.max((record.quotedAmount ?? record.paidAmount) - record.paidAmount, 0), 0);
  const searching = caseSearch.trim().length > 0;
  const resultCases = searching && caseSearchResults
    ? caseSearchResults.map((result) => cases.find((item) => item.id === result.caseId)).filter((item): item is CaseRecord => Boolean(item))
    : [];
  return (
    <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled" refreshControl={renderRefreshControl({ app })}>
      {renderHeader(app, 'Cases')}
      {renderRefreshNotice({ app })}
      {renderSavedCopyNotice(caseListSource, 'case list')}
      <View style={styles.directoryTitleRow}>
        <View style={styles.directoryTitleCopy}><Text style={styles.screenTitle}>Case files</Text><Text style={styles.screenSubtitle}>One family, one place — contacts, notes, documents, and the timeline.</Text></View>
        <View style={styles.caseHeaderActions}>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Open business dashboard"
            style={styles.businessButton}
            onPress={() => {
              // Nothing is sold in the app: no plan names or upgrade language here.
              if (!entitlements.loadedAt) {
                Alert.alert('Business dashboard unavailable', 'Reconnect and try again to open the business dashboard.');
                return;
              }
              if (!entitlements.entitlements.pro) {
                Alert.alert('Business dashboard not enabled', 'The business dashboard is not turned on for this workspace. Contact ReferralFit if you expected to see it.');
                return;
              }
              setShowBusinessDashboard(true);
              void refreshBusiness();
            }}
          >
            <AppIcon name="bar-chart-outline" size={18} color={COLORS.forest} />
            <Text style={styles.businessButtonText}>Business</Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="New case" style={styles.addButton} onPress={openNewCaseForm}><AppIcon name="add" size={22} color={COLORS.white} /><Text style={styles.addButtonText}>New case</Text></TouchableOpacity>
        </View>
      </View>
      <View style={styles.caseRevenueCard}>
        <View style={styles.caseRevenueMetric}>
          <Text style={styles.caseRevenueLabel}>TOTAL PAID REVENUE</Text>
          <Text style={styles.caseRevenueValue}>{formatMoney(totalRevenue)}</Text>
        </View>
        <View style={styles.caseRevenueDivider} />
        <View style={styles.caseRevenueMetric}>
          <Text style={styles.caseRevenueLabel}>OPEN QUOTED BALANCE</Text>
          <Text style={styles.caseRevenueValue}>{formatMoney(openBalance)}</Text>
        </View>
      </View>
      <View style={styles.searchBox}>
        <AppIcon name="search" size={19} color={COLORS.gray} />
        <TextInput
          value={caseSearch}
          onChangeText={setCaseSearch}
          placeholder="Case title, contact name, or phone number"
          placeholderTextColor="#91A09B"
          style={styles.searchInput}
        />
        {caseSearch ? <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear case search" style={styles.searchClearButton} onPress={() => setCaseSearch('')}><AppIcon name="close-circle" size={18} color={COLORS.gray} /></TouchableOpacity> : null}
      </View>

      {searching ? (
        <View style={[styles.followUpCard, { marginTop: 14 }]}>
          {caseSearching ? <Text style={styles.caseSearchHint}>Searching…</Text> : null}
          {!caseSearching && resultCases.length === 0 ? (
            <Text style={styles.caseSearchHint}>No cases match "{caseSearch.trim()}". Phone search matches on the last digits, so a local number still finds a +1 contact.</Text>
          ) : null}
          {resultCases.map((record, index) => (
            <TouchableOpacity key={record.id} onPress={() => openCase(record.id)} style={[styles.caseRow, index === resultCases.length - 1 && { borderBottomWidth: 0 }]}>
              <View style={[styles.caseRowIcon, { backgroundColor: CASE_STATUS_COLORS[record.status].bg }]}><AppIcon name="folder" size={17} color={CASE_STATUS_COLORS[record.status].fg} /></View>
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={styles.caseRowTitle}>{record.title}</Text>
                <SampleBadge sample={caseIsSample(record, sampleIdx)} style={styles.sampleBadgeBelow} />
                <Text numberOfLines={1} style={styles.caseRowMeta}>{record.status} · last activity {relativeActivity(record.updatedAt)}</Text>
              </View>
              <AppIcon name="chevron-forward" size={16} color={COLORS.gray} />
            </TouchableOpacity>
          ))}
        </View>
      ) : (
        <>
          <Text style={styles.directoryCount}>{openCases.length} OPEN {openCases.length === 1 ? 'CASE' : 'CASES'}</Text>
          {openCases.length ? (
            <View style={styles.followUpCard}>
              {openCases.map((record, index) => <React.Fragment key={record.id}>{CaseRow(app, { record, lastInGroup: index === openCases.length - 1 })}</React.Fragment>)}
            </View>
          ) : (
            <EmptyState icon="folder-open-outline" title="No cases yet" body="A case file keeps one family's contacts, notes, documents, and timeline in a single place. Start one from the first call." />
          )}
          {closedCases.length ? (
            <View style={{ marginTop: 18 }}>
              <TouchableOpacity accessibilityRole="button" accessibilityLabel={`${showClosedCases ? 'Collapse' : 'Expand'} closed cases`} accessibilityState={{ expanded: showClosedCases }} style={styles.closedToggle} onPress={() => setShowClosedCases((current) => !current)}>
                <AppIcon name={showClosedCases ? 'chevron-down' : 'chevron-forward'} size={16} color={COLORS.gray} />
                <Text style={styles.closedToggleText}>Closed ({closedCases.length})</Text>
              </TouchableOpacity>
              {showClosedCases ? (
                <>
                  <View style={styles.followUpCard}>
                    {closedCases.slice(0, closedCaseLimit).map((record, index, shown) => <React.Fragment key={record.id}>{CaseRow(app, { record, lastInGroup: index === shown.length - 1 })}</React.Fragment>)}
                  </View>
                  {closedCases.length > closedCaseLimit ? ShowMoreButton(closedCases.length - closedCaseLimit, 'closed cases', () => setClosedCaseLimit((limit) => limit + LIST_ROWS_SHOWN)) : null}
                </>
              ) : null}
            </View>
          ) : null}
        </>
      )}
    </ScrollView>
  );
}
