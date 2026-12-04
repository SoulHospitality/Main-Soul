import { Pressable, StyleSheet, View } from 'react-native';
import { compactPrice, monthGrid } from '@/booking/stay';
import { AppText, Icon } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { colors, radii, sizes, spacing } from '@/theme';

const WEEKDAYS = ['2027-01-02', '2027-01-03', '2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08']; // Sat … Fri

/**
 * One month of a check-in/check-out picker. Taken nights (from the server's availability) can't start a stay;
 * a taken day may still be chosen as the check-out morning. With `prices`, each bookable night shows its price
 * under the date, like the website calendar. The server quote has the final word.
 */
export function DateRangeCalendar({
  month,
  today,
  blocked,
  checkin,
  checkout,
  onChange,
  onMonthChange,
  prices,
}: {
  month: string; // YYYY-MM
  today: string;
  blocked: Set<string>;
  checkin: string | null;
  checkout: string | null;
  onChange: (range: { checkin: string | null; checkout: string | null }) => void;
  onMonthChange?: (delta: number) => void;
  /** Price per night by date (EGP), from the server. */
  prices?: Record<string, number>;
}) {
  const t = useT();
  const f = useFormat();
  const [y, m] = month.split('-').map(Number) as [number, number];
  const cells = monthGrid(y, m);
  const choosingCheckout = !!checkin && !checkout;
  const showPrices = !!prices && cells.some((d) => d && prices[d] !== undefined);

  const pick = (day: string) => {
    if (choosingCheckout && day > checkin!) onChange({ checkin, checkout: day });
    else onChange({ checkin: day, checkout: null });
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        {onMonthChange ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('book.previous')} onPress={() => onMonthChange(-1)} style={styles.nav} disabled={month <= today.slice(0, 7)}>
            <Icon name="chevron-back" color={month <= today.slice(0, 7) ? colors.border : colors.primary} />
          </Pressable>
        ) : null}
        <AppText variant="heading" style={styles.title} accessibilityRole="header">
          {f.date(`${month}-01`, { month: 'long', year: 'numeric' })}
        </AppText>
        {onMonthChange ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('book.next')} onPress={() => onMonthChange(1)} style={styles.nav}>
            <Icon name="chevron-forward" color={colors.primary} />
          </Pressable>
        ) : null}
      </View>
      <View style={styles.grid}>
        {WEEKDAYS.map((d) => (
          <AppText key={d} variant="caption" style={styles.weekday}>
            {f.date(d, { weekday: 'narrow' })}
          </AppText>
        ))}
        {cells.map((day, i) => {
          if (!day) return <View key={`b${i}`} style={[styles.cell, showPrices && styles.cellPriced]} />;
          const past = day < today;
          const taken = blocked.has(day);
          const disabled = past || (taken && !(choosingCheckout && day > checkin!));
          const isEdge = day === checkin || day === checkout;
          const inRange = !!checkin && !!checkout && day > checkin && day < checkout;
          const price = !past && !taken ? prices?.[day] : undefined;
          const label = `${Number(day.slice(8))} ${f.date(day, { month: 'long', year: 'numeric' })}${taken ? `, ${t('book.taken')}` : ''}${price !== undefined ? `, EGP ${Math.round(price).toLocaleString('en-US')}` : ''}${isEdge ? `, ${t('book.selected')}` : ''}`;
          return (
            <Pressable
              key={day}
              accessibilityRole="button"
              accessibilityLabel={label}
              accessibilityState={{ disabled, selected: isEdge }}
              disabled={disabled}
              onPress={() => pick(day)}
              style={[styles.cell, showPrices && styles.cellPriced, inRange && styles.inRange]}
            >
              <View style={[styles.dayInner, isEdge && styles.edge]}>
                <AppText
                  variant="label"
                  style={[
                    styles.dayText,
                    disabled && styles.dayDisabled,
                    taken && !past && styles.dayTaken,
                    isEdge && { color: colors.onPrimary },
                  ]}
                >
                  {Number(day.slice(8))}
                </AppText>
              </View>
              {showPrices ? (
                <AppText variant="caption" numberOfLines={1} style={[styles.price, isEdge && styles.priceEdge]}>
                  {price !== undefined ? compactPrice(price) : ' '}
                </AppText>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  head: { flexDirection: 'row', alignItems: 'center' },
  nav: { width: sizes.touchTarget, height: sizes.touchTarget, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, textAlign: 'center' },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  weekday: { width: `${100 / 7}%`, textAlign: 'center', paddingVertical: spacing.xxs },
  cell: { width: `${100 / 7}%`, height: sizes.touchTarget, alignItems: 'center', justifyContent: 'center' },
  cellPriced: { height: sizes.touchTarget + 14, justifyContent: 'flex-start', paddingTop: 2 },
  price: { fontSize: 10, lineHeight: 12, color: colors.textSecondary, fontVariant: ['tabular-nums'] },
  priceEdge: { color: colors.primary, fontWeight: '600' },
  inRange: { backgroundColor: colors.surfaceSelected },
  dayInner: { width: 40, height: 40, borderRadius: radii.full, alignItems: 'center', justifyContent: 'center' },
  edge: { backgroundColor: colors.primary },
  dayText: { fontVariant: ['tabular-nums'] },
  dayDisabled: { color: colors.border },
  dayTaken: { textDecorationLine: 'line-through' },
});
