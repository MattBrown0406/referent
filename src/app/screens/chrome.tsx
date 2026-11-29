import { ActivityIndicator, Alert, Image, Linking, RefreshControl, Text, TouchableOpacity, View } from 'react-native';
import { describeError } from '../../lib/errors';
import { IS_WEB } from '../../lib/web-layout';
import { MAX_CACHED_EVENTS_PER_FILE } from '../../lib/case-cache';
import type { CachedCopyState } from '../types';
import { LIST_ROWS_SHOWN } from '../constants';
import { relativeActivity } from '../helpers/dates';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import type { AppModel } from '../useAppModel';

// `back` (the Match screen, which is not a tab): a Back button takes the
// place of the brand and title, on the phone and with the sidebar alike.
export function renderHeader(app: AppModel, title?: string, back?: { text: string; label: string; onPress: () => void }) {
  const { wideWeb, offline, queuedWrites, pullRefreshing, notificationPermissionState, setShowWorkspace, pullToRefresh, confirmSignOut } = app;
  return (
    <View style={styles.header}>
      <View style={styles.brandRow}>
        {back ? (
          <TouchableOpacity accessibilityRole="button" accessibilityLabel={back.label} onPress={back.onPress} style={styles.headerBackButton}>
            <AppIcon name="chevron-back" size={20} color={COLORS.forest} />
            <Text numberOfLines={1} style={styles.headerBackText}>{back.text}</Text>
          </TouchableOpacity>
        ) : null}
        {/* With the sidebar, the brand is in the sidebar; a title stays. */}
        {wideWeb || back ? null : <Image accessibilityLabel="ReferralFit partner network logo" source={require('../../../assets/icon-referent-symbiosis.png')} style={styles.brandMark} />}
        {back || (wideWeb && !title) ? null : (
          <TouchableOpacity accessibilityLabel={title || 'ReferralFit'} activeOpacity={0.7} onLongPress={confirmSignOut} delayLongPress={1200}>
            <Text style={styles.brandName}>{title || 'ReferralFit'}</Text>
          </TouchableOpacity>
        )}
      </View>
      <View style={styles.headerActions}>
        {/* A browser has no pull to refresh. */}
        {IS_WEB ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Refresh"
            style={styles.headerIconButton}
            disabled={pullRefreshing}
            onPress={() => { void pullToRefresh(); }}
          >
            {pullRefreshing ? <ActivityIndicator size="small" color={COLORS.gray} /> : <AppIcon name="refresh-outline" size={20} color={COLORS.gray} />}
          </TouchableOpacity>
        ) : null}
        {/* Workspace: team, notifications, privacy, sign out, Delete account.
            Its own icon, so it never reads as the Directory tab (people).
            With the sidebar it is the sidebar's Settings. */}
        {wideWeb ? null : (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Workspace and settings"
            style={styles.headerIconButton}
            onPress={() => setShowWorkspace(true)}
          >
            <AppIcon name="settings-outline" size={20} color={COLORS.gray} />
          </TouchableOpacity>
        )}
        {notificationPermissionState === 'blocked' ? (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Notifications are off. Open device settings"
            style={styles.headerIconButton}
            onPress={() => Linking.openSettings().catch((error) => Alert.alert('Settings unavailable', describeError(error)))}
          >
            <AppIcon name="notifications-off-outline" size={20} color={COLORS.coral} />
          </TouchableOpacity>
        ) : null}
        {offline ? (
          <View style={styles.offlineBadge}>
            <AppIcon name="cloud-offline-outline" size={13} color={COLORS.gray} />
            <Text numberOfLines={2} style={styles.offlineBadgeText}>Offline — showing cached data{queuedWrites > 0 ? ` · ${queuedWrites} to sync` : ''}</Text>
          </View>
        ) : null}
      </View>
    </View>
  );
}

// Pull-to-refresh control shared by the four list screens, plus the inline
// notice a failed pull leaves behind (cleared by the next refresh that
// reaches the server).
export function renderRefreshControl({ app }: { app: AppModel }) {
  const { pullRefreshing, pullToRefresh } = app;
  return <RefreshControl refreshing={pullRefreshing} onRefresh={() => { void pullToRefresh(); }} tintColor={COLORS.forest} colors={[COLORS.forest]} />;
}

export function renderRefreshNotice({ app }: { app: AppModel }) {
  const { refreshNotice, rejectedWrites, openRejectedWrites } = app;
  return (
    <>
      {rejectedWrites > 0 ? (
        <TouchableOpacity
          accessibilityRole="button"
          accessibilityLabel={`${rejectedWrites} ${rejectedWrites === 1 ? 'change' : 'changes'} not saved. Review.`}
          onPress={() => { void openRejectedWrites(); }}
          style={[styles.refreshNotice, styles.rejectedNotice]}
        >
          <AppIcon name="alert-circle-outline" size={15} color={COLORS.coral} />
          <Text style={styles.refreshNoticeText}>{rejectedWrites} {rejectedWrites === 1 ? 'change' : 'changes'} made offline could not be saved. Tap to review.</Text>
        </TouchableOpacity>
      ) : null}
      {refreshNotice ? (
        <View style={styles.refreshNotice}>
          <AppIcon name="cloud-offline-outline" size={14} color={COLORS.gray} />
          <Text style={styles.refreshNoticeText}>{refreshNotice}</Text>
        </View>
      ) : null}
    </>
  );
}

// "Showing saved copy" line for a case list or case file that came from
// the offline cache (or could not be loaded at all).
export function renderSavedCopyNotice(copy: CachedCopyState | null, what: 'case list' | 'case file') {
  if (!copy || copy.source === 'remote') return null;
  const body = copy.source === 'unavailable'
    ? `No connection and no saved copy of this ${what} yet. Reconnect and pull down to refresh.`
    : `Showing saved copy from ${relativeActivity(copy.savedAt) || 'earlier'}.${copy.truncated ? ` Latest ${MAX_CACHED_EVENTS_PER_FILE} timeline entries only.` : ''}${what === 'case file' ? ' Opening a document needs a connection.' : ''}`;
  return (
    <View style={styles.refreshNotice}>
      <AppIcon name="cloud-offline-outline" size={14} color={COLORS.gray} />
      <Text style={styles.refreshNoticeText}>{body}</Text>
    </View>
  );
}

export function ShowMoreButton(remaining: number, what: string, onPress: () => void, step = LIST_ROWS_SHOWN) {
  const next = Math.min(remaining, step);
  return (
    <TouchableOpacity accessibilityRole="button" accessibilityLabel={`Show ${next} more ${what}, ${remaining} not shown`} style={styles.showMoreButton} onPress={onPress}>
      <Text style={styles.showMoreText}>Show {next} more · {remaining} not shown</Text>
    </TouchableOpacity>
  );
}
