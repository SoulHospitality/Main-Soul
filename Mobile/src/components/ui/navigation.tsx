import type { ReactNode } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radii, screenPadding, sizes, spacing } from '@/theme';
import { AppText } from './app-text';
import { Icon, type IconName } from './icon';

/** Screen header: title with an optional back action and one trailing action. */
export function AppHeader({
  title,
  onBack,
  trailing,
  safeTop = true,
}: {
  title: string;
  onBack?: () => void;
  trailing?: ReactNode;
  safeTop?: boolean;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.header, safeTop && { paddingTop: insets.top }]}>
      <View style={styles.headerRow}>
        {onBack ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={onBack} hitSlop={spacing.xs} style={styles.headerAction}>
            <Icon name="chevron-back" color={colors.primary} />
          </Pressable>
        ) : null}
        <AppText variant="heading" accessibilityRole="header" numberOfLines={1} style={styles.headerTitle}>
          {title}
        </AppText>
        {trailing ? <View style={styles.headerTrailing}>{trailing}</View> : null}
      </View>
    </View>
  );
}

export interface NavItem {
  key: string;
  label: string;
  icon: IconName;
  /** Unread or pending count; shown as a dot with the number and read out with the label. */
  badge?: number;
}

/** The bottom tab bar used by both the guest and staff tab layouts. */
export function BottomNavigation({
  items,
  activeKey,
  onSelect,
}: {
  items: NavItem[];
  activeKey: string;
  onSelect: (key: string) => void;
}) {
  const insets = useSafeAreaInsets();
  return (
    <View accessibilityRole="tablist" style={[styles.bar, { paddingBottom: Math.max(insets.bottom, spacing.xs) }]}>
      {items.map((item) => {
        const active = item.key === activeKey;
        const count = item.badge && item.badge > 0 ? item.badge : 0;
        const tint = active ? colors.primary : colors.textSecondary;
        return (
          <Pressable
            key={item.key}
            accessibilityRole="tab"
            accessibilityLabel={count ? `${item.label}, ${count} new` : item.label}
            accessibilityState={{ selected: active }}
            onPress={() => onSelect(item.key)}
            style={({ pressed }) => [styles.tab, pressed && styles.tabPressed]}
          >
            <View style={[styles.pill, active && styles.pillOn]}>
              <Icon name={active ? (item.icon.replace(/-outline$/, '') as IconName) : item.icon} color={tint} size={sizes.iconSm + 2} />
              {count ? (
                <View style={styles.badge}>
                  <AppText variant="caption" style={styles.badgeText}>
                    {count > 99 ? '99+' : String(count)}
                  </AppText>
                </View>
              ) : null}
            </View>
            <AppText variant="caption" numberOfLines={1} style={[styles.tabLabel, { color: tint }, active && styles.tabLabelOn]}>
              {item.label}
            </AppText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { backgroundColor: colors.page },
  headerRow: { flexDirection: 'row', alignItems: 'center', minHeight: sizes.headerHeight, paddingHorizontal: screenPadding - spacing.xs, gap: spacing.xxs },
  headerAction: { minWidth: sizes.touchTarget, minHeight: sizes.touchTarget, alignItems: 'center', justifyContent: 'center' },
  headerTitle: { flex: 1, paddingHorizontal: spacing.xs },
  headerTrailing: { flexDirection: 'row', alignItems: 'center' },
  bar: {
    flexDirection: 'row',
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: spacing.xxs,
  },
  tab: { flex: 1, minHeight: sizes.tabBarHeight - spacing.xs, alignItems: 'center', justifyContent: 'center', gap: 2, borderRadius: radii.sm },
  tabPressed: { opacity: 0.7 },
  pill: { width: 56, height: 30, borderRadius: radii.full, alignItems: 'center', justifyContent: 'center' },
  pillOn: { backgroundColor: colors.surfaceSelected },
  tabLabel: { fontSize: 11, lineHeight: 14 },
  tabLabelOn: { fontFamily: 'GeneralSans-Semibold' },
  badge: {
    position: 'absolute',
    top: -2,
    right: 6,
    minWidth: 18,
    height: 18,
    paddingHorizontal: 4,
    borderRadius: radii.full,
    backgroundColor: colors.danger,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { color: colors.textInverse, fontSize: 11, lineHeight: 14 },
});
