import { Pressable, StyleSheet, View } from 'react-native';
import { colors, radii, shadows } from '@/theme';
import { AppText } from './app-text';

/** One compact control for a list's main filter (Mine / Unassigned / All, Any / 2+ / 4+). */
export function Segmented<K extends string>({
  items,
  value,
  onChange,
}: {
  items: { key: K; label: string; count?: number }[];
  value: K;
  onChange: (key: K) => void;
}) {
  return (
    <View style={styles.segment} accessibilityRole="tablist">
      {items.map((it) => {
        const on = it.key === value;
        return (
          <Pressable
            key={it.key}
            accessibilityRole="tab"
            accessibilityLabel={it.count != null ? `${it.label}, ${it.count}` : it.label}
            accessibilityState={{ selected: on }}
            onPress={() => onChange(it.key)}
            hitSlop={{ top: 6, bottom: 6 }}
            style={[styles.item, on && styles.on]}
          >
            <AppText variant="caption" numberOfLines={1} style={[styles.text, on && styles.textOn]}>
              {it.label}
            </AppText>
            {it.count != null ? (
              <View style={[styles.count, on && styles.countOn]}>
                <AppText variant="caption" style={[styles.countText, on && styles.countTextOn]}>
                  {it.count}
                </AppText>
              </View>
            ) : null}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  segment: { flexDirection: 'row', padding: 3, borderRadius: radii.md + 2, backgroundColor: colors.surfaceMuted, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  item: { flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 5, minHeight: 34, paddingHorizontal: 4, borderRadius: radii.md },
  on: { backgroundColor: colors.surface, boxShadow: shadows.card },
  text: { fontSize: 13, color: colors.textSecondary },
  textOn: { color: colors.text, fontFamily: 'GeneralSans-Semibold' },
  count: { minWidth: 18, paddingHorizontal: 5, borderRadius: radii.full, backgroundColor: colors.border, alignItems: 'center' },
  countOn: { backgroundColor: colors.primary },
  countText: { fontSize: 11, lineHeight: 16, color: colors.textSecondary },
  countTextOn: { color: colors.onPrimary },
});
