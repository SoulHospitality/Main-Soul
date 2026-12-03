import { useRef } from 'react';
import { Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from 'react-native';
import { AppText } from '@/components/ui';
import { colors, fonts, radii, spacing } from '@/theme';

export interface GridCell {
  bg: string;
  fg: string;
  /** One or two letters shown in the cell. */
  text?: string;
  /** Read out by screen readers. */
  label: string;
}

const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const dow = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();

/**
 * People down the side, the month's days across (the website PMS attendance board): the name column stays put while
 * the days scroll sideways; in landscape the cells widen. Used for attendance and for leave / holiday requests.
 */
export function MonthGrid({
  rows,
  days,
  today,
  cell,
  onCellPress,
  legend,
}: {
  rows: { id: string | number; name: string; sub?: string }[];
  days: string[];
  today: string;
  cell: (rowId: string | number, day: string) => GridCell | null;
  onCellPress?: (rowId: string | number, day: string) => void;
  legend: { label: string; bg: string; fg: string; text?: string }[];
}) {
  const { width, height } = useWindowDimensions();
  const landscape = width > height;
  const cellW = landscape ? 44 : 36;
  const sideW = landscape ? 180 : 118;
  const headRef = useRef<ScrollViewInstance>(null);
  const gridW = days.length * cellW;
  const sync = (e: NativeSyntheticEvent<NativeScrollEvent>) => headRef.current?.scrollTo({ x: e.nativeEvent.contentOffset.x, animated: false });

  return (
    <View>
      <View style={styles.headRow}>
        <View style={[styles.corner, { width: sideW }]}>
          <AppText variant="index">{`${rows.length} people`}</AppText>
        </View>
        <ScrollView ref={headRef} horizontal scrollEnabled={false} showsHorizontalScrollIndicator={false}>
          <View style={[styles.row, { width: gridW }]}>
            {days.map((d) => {
              const isToday = d === today;
              const weekend = dow(d) === 5 || dow(d) === 6;
              return (
                <View key={d} style={[styles.headCell, { width: cellW }, weekend && styles.weekend]}>
                  <AppText variant="caption" style={styles.dow}>
                    {DOW[dow(d)]}
                  </AppText>
                  <View style={[styles.num, isToday && styles.numToday]}>
                    <AppText variant="caption" style={[styles.numText, isToday && { color: colors.onPrimary }]}>
                      {String(Number(d.slice(8, 10)))}
                    </AppText>
                  </View>
                </View>
              );
            })}
          </View>
        </ScrollView>
      </View>

      <View style={styles.row}>
        <View style={{ width: sideW }}>
          {rows.map((r) => (
            <View key={r.id} style={styles.side}>
              <AppText variant="label" numberOfLines={1} style={styles.name}>
                {r.name}
              </AppText>
              {r.sub ? (
                <AppText variant="caption" numberOfLines={1}>
                  {r.sub}
                </AppText>
              ) : null}
            </View>
          ))}
        </View>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} onScroll={sync} scrollEventThrottle={16} style={styles.flex}>
          <View style={{ width: gridW }}>
            {rows.map((r) => (
              <View key={r.id} style={[styles.row, styles.gridRow]}>
                {days.map((d) => {
                  const c = cell(r.id, d);
                  const weekend = dow(d) === 5 || dow(d) === 6;
                  return (
                    <Pressable
                      key={d}
                      disabled={!onCellPress}
                      accessibilityLabel={`${r.name}, ${d}: ${c?.label ?? 'nothing'}`}
                      onPress={() => onCellPress?.(r.id, d)}
                      style={[styles.cellBox, { width: cellW }, weekend && styles.weekend, d === today && styles.todayCol]}
                    >
                      {c ? (
                        <View style={[styles.chip, { backgroundColor: c.bg }]}>
                          {c.text ? (
                            <AppText variant="caption" style={[styles.chipText, { color: c.fg }]}>
                              {c.text}
                            </AppText>
                          ) : null}
                        </View>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>
        </ScrollView>
      </View>

      <View style={styles.legend}>
        {legend.map((l) => (
          <View key={l.label} style={styles.legendItem}>
            <View style={[styles.chip, styles.legendChip, { backgroundColor: l.bg }]}>
              {l.text ? <AppText variant="caption" style={[styles.chipText, { color: l.fg }]}>{l.text}</AppText> : null}
            </View>
            <AppText variant="caption">{l.label}</AppText>
          </View>
        ))}
      </View>
    </View>
  );
}

const ROW_H = 48;

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row' },
  headRow: { flexDirection: 'row', height: 50, backgroundColor: colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderStrong },
  corner: { justifyContent: 'center', paddingHorizontal: spacing.sm, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.borderStrong },
  headCell: { alignItems: 'center', justifyContent: 'center', gap: 1 },
  dow: { fontSize: 10, lineHeight: 12 },
  num: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  numToday: { backgroundColor: colors.primary },
  numText: { color: colors.text, fontFamily: fonts.medium, fontSize: 12 },
  weekend: { backgroundColor: colors.page },
  side: { height: ROW_H, justifyContent: 'center', paddingHorizontal: spacing.sm, backgroundColor: colors.surface, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line, borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.borderStrong },
  name: { color: colors.primary, fontFamily: fonts.semibold, fontSize: 13 },
  gridRow: { height: ROW_H, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.line },
  cellBox: { height: ROW_H, alignItems: 'center', justifyContent: 'center', borderRightWidth: StyleSheet.hairlineWidth, borderRightColor: colors.line },
  todayCol: { borderLeftWidth: 2, borderLeftColor: colors.primary },
  chip: { width: 26, height: 26, borderRadius: radii.sm, alignItems: 'center', justifyContent: 'center' },
  chipText: { fontFamily: fonts.semibold, fontSize: 11 },
  legend: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.md, padding: spacing.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  legendChip: { width: 20, height: 20 },
});
