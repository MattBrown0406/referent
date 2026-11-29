import { Image, Pressable, Text, TouchableOpacity, View } from 'react-native';
import { styles } from '../styles';
import { COLORS } from '../theme';
import { AppIcon } from '../components/AppIcon';
import type { AppModel } from '../useAppModel';

// Home, Cases, Directory, Referrals. While the Match screen is up (it is not
// a tab), the tab it was opened over stays lit.
export function BottomNav({ app }: { app: AppModel }) {
  const { navTab, setTab, NAV_ITEMS } = app;
  const items = NAV_ITEMS;
  return (
    <View style={styles.bottomNav}>
      {items.map((item) => {
        const active = navTab === item.key;
        return (
          <TouchableOpacity key={item.key} accessibilityRole="tab" accessibilityState={{ selected: active }} accessibilityLabel={`${item.label} tab`} onPress={() => setTab(item.key)} style={styles.navItem}>
            <View style={[styles.navIconWrap, active && styles.navIconActive]}><AppIcon name={active ? item.activeIcon : item.icon} size={21} color={active ? COLORS.white : COLORS.gray} /></View>
            <Text style={[styles.navLabel, active && styles.navLabelActive]}>{item.label}</Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

// A wide browser window: the same four tabs down the left, with Settings.
export function SideNav({ app }: { app: AppModel }) {
  const { navTab, setTab, setShowWorkspace, NAV_ITEMS } = app;
  return (
    <View style={styles.sideNav} accessibilityRole="tablist">
      <View style={styles.sideBrand}>
        <Image accessibilityLabel="ReferralFit partner network logo" source={require('../../../assets/icon-referent-symbiosis.png')} style={styles.brandMark} />
        <Text style={styles.brandName}>ReferralFit</Text>
      </View>
      {NAV_ITEMS.map((item) => {
        const active = navTab === item.key;
        return (
          <Pressable
            key={item.key}
            accessibilityRole="tab"
            accessibilityState={{ selected: active }}
            accessibilityLabel={item.label}
            onPress={() => setTab(item.key)}
            style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.sideItem, active ? styles.sideItemActive : hovered ? styles.sideItemHover : null]}
          >
            <AppIcon name={active ? item.activeIcon : item.icon} size={19} color={active ? COLORS.forest : COLORS.gray} />
            <Text style={[styles.sideLabel, active && styles.sideLabelActive]}>{item.label}</Text>
          </Pressable>
        );
      })}
      <View style={{ flex: 1 }} />
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Workspace and settings"
        onPress={() => setShowWorkspace(true)}
        style={({ hovered }: { pressed: boolean; hovered?: boolean }) => [styles.sideItem, hovered && styles.sideItemHover]}
      >
        <AppIcon name="settings-outline" size={19} color={COLORS.gray} />
        <Text style={styles.sideLabel}>Settings</Text>
      </Pressable>
    </View>
  );
}
