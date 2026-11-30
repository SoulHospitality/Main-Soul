import { StyleSheet, View } from 'react-native';
import type { Quote } from '@/api/endpoints/guest';
import { AppText } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { colors, spacing } from '@/theme';

/** The server's quote exactly as returned: nights, its fee lines and its total. Nothing is recalculated here. */
export function PriceBreakdown({ quote, discountedTotal, promoLine }: { quote: Quote; discountedTotal?: number | null; promoLine?: string }) {
  const t = useT();
  const f = useFormat();
  const nights = quote.nights === 1 ? t('common.night') : t('common.nights', { count: quote.nights });
  return (
    <View style={styles.wrap}>
      <Row label={nights} value={f.money(quote.subtotal, quote.currency)} />
      {quote.offer?.discount_egp ? <Row label={quote.offer.title || 'Offer'} value={`−${f.money(quote.offer.discount_egp, quote.currency)}`} /> : null}
      {quote.lines.map((line) => (
        <Row key={line.key} label={line.label} value={f.money(line.amount, quote.currency)} />
      ))}
      <View style={styles.rule} />
      <Row label={t('common.total')} value={f.money(quote.total_egp, quote.currency)} strong={!discountedTotal} struck={!!discountedTotal} />
      {discountedTotal ? (
        <>
          {promoLine ? <AppText variant="secondary" style={{ color: colors.success }}>{promoLine}</AppText> : null}
          <Row label={t('book.totalAfterPromo')} value={f.money(discountedTotal, quote.currency)} strong />
        </>
      ) : null}
    </View>
  );
}

function Row({ label, value, strong, struck }: { label: string; value: string; strong?: boolean; struck?: boolean }) {
  return (
    <View style={styles.row}>
      <AppText variant={strong ? 'bodyStrong' : 'body'} style={styles.label}>
        {label}
      </AppText>
      <AppText variant={strong ? 'heading' : 'body'} style={[styles.value, struck && styles.struck]} selectable>
        {value}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { gap: spacing.xs },
  row: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm },
  label: { flex: 1 },
  value: { fontVariant: ['tabular-nums'] },
  struck: { textDecorationLine: 'line-through', color: colors.textSecondary },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border, marginVertical: spacing.xxs },
});
