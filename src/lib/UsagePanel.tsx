import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';

import { describeError, isServerUnreachable } from './errors';
import { supabase } from './supabase';
import {
  fetchUsageByPractice,
  fetchUsageTotals,
  lastActiveLabel,
  usageDayLabel,
  usesLabel,
  type PracticeUsage,
  type UsageRangeDays,
  type UsageRpc,
  type UsageTotals,
} from './usage-report';

// ReferralFit's own view of how the app is used (docs/USAGE_COUNTS.md):
// which practices are active, what they use most, and the totals. Read-only.
// Rendered inside the Workspace sheet like the other staff queues: no
// second modal. Showing it is only a convenience: usage_by_practice and
// usage_totals re-check platform-admin status on the server.
//
// Everything here is a practice's name and numbers per feature. There are
// no names of people, cases, clients or programs to show: the server keeps
// none with the counts.

type Props = {
  onBack: () => void;
};

const COLORS = {
  ink: '#101828',
  gray: '#667085',
  line: '#EAECF0',
  bg: '#F8FAFC',
  card: '#FFFFFF',
  blue: '#175CD3',
  blueSoft: '#EFF4FF',
  coral: '#D92D20',
};

const RANGES: UsageRangeDays[] = [7, 30];
/** How many features a practice's card shows before "Show all". */
export const TOP_FEATURES = 5;

const rpc: UsageRpc = (name, args) => supabase.rpc(name, args);

/**
 * Whether to show the Usage card in Workspace: true for a platform admin on
 * a server that has the usage migration. Display-only (the server decides
 * who may read). Never throws.
 */
export async function usageAvailable(): Promise<boolean> {
  try {
    return (await fetchUsageTotals(rpc, 7)) !== null;
  } catch {
    return false;
  }
}

type Loaded = { totals: UsageTotals; practices: PracticeUsage[] };

export default function UsagePanel({ onBack }: Props) {
  const [days, setDays] = useState<UsageRangeDays>(7);
  // undefined: loading. null: the server has no usage counts yet.
  const [data, setData] = useState<Loaded | null | undefined>(undefined);
  const [loadError, setLoadError] = useState('');
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const requestRef = useRef(0);

  const load = useCallback(async (range: UsageRangeDays) => {
    const request = ++requestRef.current;
    setLoadError('');
    setData(undefined);
    try {
      const [totals, practices] = await Promise.all([fetchUsageTotals(rpc, range), fetchUsageByPractice(rpc, range)]);
      if (request !== requestRef.current) return;
      setData(totals && practices ? { totals, practices } : null);
    } catch (error) {
      if (request !== requestRef.current) return;
      setLoadError(isServerUnreachable(error) ? "Usage loads when you're online." : describeError(error, 'Usage could not be loaded.'));
    }
  }, []);

  useEffect(() => {
    void load(days);
    return () => { requestRef.current += 1; };
  }, [days, load]);

  const rangeWords = `the last ${days} days`;
  const activeInRange = data ? data.practices.filter((practice) => practice.totalUses > 0).length : 0;

  function renderRange() {
    return (
      <View accessibilityRole="radiogroup" accessibilityLabel="Days to show" style={styles.rangeRow}>
        {RANGES.map((range) => {
          const selected = range === days;
          return (
            <TouchableOpacity
              key={range}
              accessibilityRole="radio"
              accessibilityLabel={`Last ${range} days`}
              accessibilityState={{ selected, checked: selected }}
              onPress={() => { if (!selected) setDays(range); }}
              style={[styles.rangeButton, selected && styles.rangeButtonOn]}
            >
              <Text style={[styles.rangeText, selected && styles.rangeTextOn]}>Last {range} days</Text>
            </TouchableOpacity>
          );
        })}
      </View>
    );
  }

  function renderTotals(totals: UsageTotals) {
    return (
      <View style={styles.card}>
        <Text accessibilityRole="header" style={styles.cardLabel}>All practices</Text>
        <Text style={styles.big} accessibilityLabel={`${totals.activePractices} ${totals.activePractices === 1 ? 'practice' : 'practices'} active in ${rangeWords}`}>
          {totals.activePractices} {totals.activePractices === 1 ? 'practice' : 'practices'} active
        </Text>
        <Text style={styles.subtle}>In {rangeWords}. A practice is active on a day when anyone in it opens the app or uses a feature.</Text>

        {totals.byWeek.length ? (
          <View style={styles.block}>
            <Text style={styles.blockLabel}>Active practices by week</Text>
            {totals.byWeek.map((item) => (
              <View key={item.week} style={styles.row} accessible accessibilityLabel={`Week of ${usageDayLabel(item.week)}: ${item.practices} active`}>
                <Text style={styles.rowName}>Week of {usageDayLabel(item.week)}</Text>
                <Text style={styles.rowValue}>{item.practices}</Text>
              </View>
            ))}
          </View>
        ) : null}

        {days === 7 && totals.byDay.length ? (
          <View style={styles.block}>
            <Text style={styles.blockLabel}>Active practices by day</Text>
            {totals.byDay.map((item) => (
              <View key={item.day} style={styles.row} accessible accessibilityLabel={`${usageDayLabel(item.day)}: ${item.practices} active`}>
                <Text style={styles.rowName}>{usageDayLabel(item.day)}</Text>
                <Text style={styles.rowValue}>{item.practices}</Text>
              </View>
            ))}
          </View>
        ) : null}

        <View style={styles.block}>
          <Text style={styles.blockLabel}>What is used</Text>
          {totals.byFeature.length ? totals.byFeature.map((item) => (
            <View
              key={item.feature}
              style={styles.row}
              accessible
              accessibilityLabel={`${item.label}: ${usesLabel(item.uses)} by ${item.practices} ${item.practices === 1 ? 'practice' : 'practices'}`}
            >
              <Text style={styles.rowName}>{item.label}</Text>
              <Text style={styles.rowValue}>{item.uses.toLocaleString('en-US')}</Text>
              <Text style={styles.rowNote}>{item.practices} {item.practices === 1 ? 'practice' : 'practices'}</Text>
            </View>
          )) : <Text style={styles.subtle}>Nothing was used in {rangeWords}.</Text>}
        </View>
      </View>
    );
  }

  function renderPractice(practice: PracticeUsage) {
    const open = Boolean(expanded[practice.practiceId]);
    const shown = open ? practice.features : practice.features.slice(0, TOP_FEATURES);
    const more = practice.features.length - TOP_FEATURES;
    return (
      <View key={practice.practiceId} style={styles.card}>
        <Text accessibilityRole="header" style={styles.title}>{practice.practiceName}</Text>
        <Text style={styles.subtle}>
          Last active: {lastActiveLabel(practice.lastActiveDay)}
          {practice.totalUses > 0 ? ` · Active ${practice.activeDays} of ${rangeWords}` : ''}
        </Text>
        {shown.length ? shown.map((item) => (
          <View key={item.feature} style={styles.row} accessible accessibilityLabel={`${item.label}: ${usesLabel(item.uses)}`}>
            <Text style={styles.rowName}>{item.label}</Text>
            <Text style={styles.rowValue}>{item.uses.toLocaleString('en-US')}</Text>
          </View>
        )) : <Text style={styles.subtle}>Nothing in {rangeWords}.</Text>}
        {more > 0 ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel={open ? `Show less for ${practice.practiceName}` : `Show all ${practice.features.length} features for ${practice.practiceName}`}
            accessibilityState={{ expanded: open }}
            onPress={() => setExpanded((current) => ({ ...current, [practice.practiceId]: !open }))}
            style={styles.linkButton}
          >
            <Text style={styles.linkText}>{open ? 'Show less' : `Show all (${more} more)`}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    );
  }

  return (
    <>
      <View style={styles.header}>
        <TouchableOpacity accessibilityRole="button" accessibilityLabel="Back to workspace" onPress={onBack} style={styles.closeButton}>
          <Text style={styles.closeText}>Back</Text>
        </TouchableOpacity>
        <Text accessibilityRole="header" style={styles.headerTitle}>Usage</Text>
        <View style={styles.headerSpacer} />
      </View>

      {loadError ? (
        <View style={styles.centered}>
          <Text accessibilityRole="alert" style={styles.errorText}>{loadError}</Text>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Try loading usage again" style={styles.retryButton} onPress={() => void load(days)}>
            <Text style={styles.retryText}>Try again</Text>
          </TouchableOpacity>
        </View>
      ) : data === undefined ? (
        <View style={styles.centered} accessible accessibilityLabel="Loading usage">
          <ActivityIndicator color={COLORS.blue} />
        </View>
      ) : data === null ? (
        <View style={styles.centered}>
          <Text style={styles.emptyTitle}>Not set up yet</Text>
          <Text style={styles.helpText}>Usage counts start once the server is updated. Nothing is being counted yet.</Text>
        </View>
      ) : (
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.helpText}>
            How often each feature is used, by practice and by day. Counts only: no names, no case or client details, nothing anyone typed. Days are in UTC. Only ReferralFit staff see this.
          </Text>
          {renderRange()}
          {data.practices.length === 0 ? (
            <View style={styles.card}>
              <Text style={styles.emptyTitle}>No usage yet</Text>
              <Text style={styles.helpText}>Practices show up here the first day they open an app version that counts usage.</Text>
            </View>
          ) : (
            <>
              {renderTotals(data.totals)}
              <Text accessibilityRole="header" style={styles.sectionTitle}>
                Practices ({activeInRange} active in {rangeWords}, {data.practices.length} in all)
              </Text>
              <Text style={styles.helpText}>Most recently active first. Each shows what it used most in {rangeWords}.</Text>
              {data.practices.map(renderPractice)}
            </>
          )}
        </ScrollView>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    borderBottomWidth: 1,
    borderBottomColor: COLORS.line,
    backgroundColor: COLORS.card,
  },
  headerTitle: { fontSize: 18, fontWeight: '700', color: COLORS.ink },
  headerSpacer: { width: 52 },
  closeButton: { paddingVertical: 4, paddingHorizontal: 8, minWidth: 52 },
  closeText: { fontSize: 16, fontWeight: '600', color: COLORS.blue },
  centered: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32, gap: 12 },
  errorText: { fontSize: 15, color: COLORS.coral, textAlign: 'center' },
  retryButton: { minHeight: 44, justifyContent: 'center', paddingVertical: 8, paddingHorizontal: 16, backgroundColor: COLORS.blueSoft, borderRadius: 8 },
  retryText: { color: COLORS.blue, fontWeight: '600' },
  emptyTitle: { fontSize: 17, fontWeight: '700', color: COLORS.ink },
  content: { padding: 16, gap: 16 },
  helpText: { fontSize: 14, color: COLORS.gray, lineHeight: 20, textAlign: 'left' },
  rangeRow: { flexDirection: 'row', gap: 8 },
  rangeButton: { flex: 1, minHeight: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 10, borderWidth: 1, borderColor: COLORS.line, backgroundColor: COLORS.card },
  rangeButtonOn: { backgroundColor: COLORS.blue, borderColor: COLORS.blue },
  rangeText: { fontSize: 15, fontWeight: '700', color: COLORS.blue },
  rangeTextOn: { color: '#fff' },
  card: { backgroundColor: COLORS.card, borderRadius: 12, borderWidth: 1, borderColor: COLORS.line, padding: 16, gap: 8 },
  cardLabel: { fontSize: 12, fontWeight: '700', color: COLORS.gray, textTransform: 'uppercase', letterSpacing: 0.5 },
  big: { fontSize: 22, fontWeight: '700', color: COLORS.ink },
  title: { fontSize: 18, fontWeight: '700', color: COLORS.ink },
  sectionTitle: { fontSize: 16, fontWeight: '700', color: COLORS.ink },
  subtle: { fontSize: 13, color: COLORS.gray, lineHeight: 18 },
  block: { gap: 6, marginTop: 6, paddingTop: 10, borderTopWidth: 1, borderTopColor: COLORS.line },
  blockLabel: { fontSize: 13, fontWeight: '700', color: COLORS.gray },
  row: { flexDirection: 'row', alignItems: 'baseline', gap: 10 },
  rowName: { flex: 1, fontSize: 14, color: COLORS.ink, lineHeight: 19 },
  rowValue: { fontSize: 14, fontWeight: '700', color: COLORS.ink, fontVariant: ['tabular-nums'] },
  rowNote: { width: 84, fontSize: 12, color: COLORS.gray, textAlign: 'right' },
  linkButton: { alignSelf: 'flex-start', minHeight: 36, justifyContent: 'center', backgroundColor: COLORS.blueSoft, borderRadius: 8, paddingHorizontal: 10, paddingVertical: 7 },
  linkText: { color: COLORS.blue, fontSize: 13, fontWeight: '700' },
});
