import type { ReactNode } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { PressScale } from '@/components/motion';
import { AppText, Icon, type IconName } from '@/components/ui';
import { pmsColors, pmsFonts, usePmsTheme, type PmsTone } from '@/theme/pms';

/**
 * The website PMS building blocks (Client/src/index.css: .page-title, .card, .stat-card, .btn-primary, .badge,
 * the pill tabs), sized for phones like the website's own phone layout.
 */

/** Page heading: small accent label, title, subtitle, then the page's main actions. */
export function PageHead({ eyebrow, title, subtitle, children }: { eyebrow?: string; title: string; subtitle?: string; children?: ReactNode }) {
  const theme = usePmsTheme();
  return (
    <View style={styles.head}>
      {eyebrow ? <AppText style={[styles.eyebrow, { color: theme.accentText }]}>{eyebrow}</AppText> : null}
      <AppText accessibilityRole="header" style={styles.title}>
        {title}
      </AppText>
      {subtitle ? <AppText style={styles.subtitle}>{subtitle}</AppText> : null}
      {children ? <View style={styles.actions}>{children}</View> : null}
    </View>
  );
}

/** .card */
export function PmsCard({ children, style, onPress }: { children: ReactNode; style?: StyleProp<ViewStyle>; onPress?: () => void }) {
  if (onPress) {
    return (
      <PressScale accessibilityRole="button" onPress={onPress} scaleTo={0.985} style={[styles.card, style]}>
        {children}
      </PressScale>
    );
  }
  return <View style={[styles.card, style]}>{children}</View>;
}

/** .stat-card: uppercase label, big number, a hint; optional icon tile, tinted variants (pending, confirmed…). */
export function StatCard({
  label,
  value,
  hint,
  icon,
  tone,
  onPress,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: IconName;
  tone?: PmsTone;
  onPress?: () => void;
}) {
  const t = tone ? pmsColors[tone] : null;
  const body = (
    <>
      {icon ? (
        <View style={[styles.statIcon, { backgroundColor: t ? t.bg : 'rgba(22,61,104,0.06)' }]}>
          <Icon name={icon} size={22} color={t ? t.fg : pmsColors.ink} />
        </View>
      ) : null}
      <View style={styles.flex}>
        <AppText style={[styles.statLabel, t && !icon ? { color: t.fg } : null]}>{label}</AppText>
        <AppText style={[styles.statValue, t && !icon ? { color: t.fg } : null]}>{String(value)}</AppText>
        {hint ? <AppText style={styles.statHint}>{hint}</AppText> : null}
      </View>
    </>
  );
  const style = [styles.stat, t && !icon ? { backgroundColor: t.soft, borderColor: t.border } : null];
  if (onPress) {
    return (
      <PressScale accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} onPress={onPress} scaleTo={0.985} style={style}>
        {body}
      </PressScale>
    );
  }
  return (
    <View style={style} accessible accessibilityLabel={`${label}: ${value}`}>
      {body}
    </View>
  );
}

/** .btn-primary (role accent, glow) and .btn-secondary (white, hairline). */
export function PmsButton({
  title,
  onPress,
  icon,
  variant = 'primary',
  loading,
  disabled,
  style,
}: {
  title: string;
  onPress: () => void;
  icon?: IconName;
  variant?: 'primary' | 'secondary';
  loading?: boolean;
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const theme = usePmsTheme();
  const primary = variant === 'primary';
  const fg = primary ? pmsColors.white : pmsColors.ink;
  return (
    <PressScale
      accessibilityRole="button"
      accessibilityLabel={title}
      accessibilityState={{ disabled: !!(disabled || loading), busy: !!loading }}
      disabled={disabled || loading}
      onPress={onPress}
      style={[
        styles.btn,
        primary ? { backgroundColor: theme.accent, boxShadow: `0 6px 18px ${theme.navGlow}` } : styles.btnSecondary,
        (disabled || loading) && styles.disabled,
        style,
      ]}
    >
      {loading ? <ActivityIndicator color={fg} /> : icon ? <Icon name={icon} size={17} color={fg} /> : null}
      <AppText style={[styles.btnText, { color: fg }]}>{title}</AppText>
    </PressScale>
  );
}

/** Pill tabs (Operations: Overview · Guests · Cleaning): the active one navy. */
export function PillTabs<K extends string>({ items, value, onChange }: { items: { key: K; label: string; icon?: IconName; count?: number }[]; value: K; onChange: (k: K) => void }) {
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.pills} accessibilityRole="tablist">
      {items.map((it) => {
        const on = it.key === value;
        return (
          <Pressable
            key={it.key}
            accessibilityRole="tab"
            accessibilityLabel={it.count != null ? `${it.label}, ${it.count}` : it.label}
            accessibilityState={{ selected: on }}
            onPress={() => onChange(it.key)}
            style={[styles.pill, on && styles.pillOn]}
          >
            {it.icon ? <Icon name={it.icon} size={16} color={on ? pmsColors.white : pmsColors.ink} /> : null}
            <AppText style={[styles.pillText, on && { color: pmsColors.white }]}>{it.label}</AppText>
            {it.count != null ? <AppText style={[styles.pillCount, on && { color: 'rgba(255,255,255,0.75)' }]}>{String(it.count)}</AppText> : null}
          </Pressable>
        );
      })}
    </ScrollView>
  );
}

/** .badge-* */
export function PmsBadge({ label, tone = 'slate' }: { label: string; tone?: PmsTone }) {
  const t = pmsColors[tone];
  return (
    <View style={[styles.badge, { backgroundColor: t.bg }]}>
      <AppText style={[styles.badgeText, { color: t.fg }]}>{label}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  head: { gap: 4, marginBottom: 4 },
  eyebrow: { fontFamily: pmsFonts.semibold, fontSize: 11, letterSpacing: 1.6, textTransform: 'uppercase' },
  title: { fontFamily: pmsFonts.semibold, fontSize: 23, lineHeight: 27, letterSpacing: -0.35, color: pmsColors.ink },
  subtitle: { fontFamily: pmsFonts.regular, fontSize: 14, lineHeight: 20, color: pmsColors.muted },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 12 },
  card: { backgroundColor: pmsColors.card, borderWidth: 1, borderColor: pmsColors.line, borderRadius: 16, padding: 16, boxShadow: '0 12px 40px rgba(40,63,94,0.05)' },
  stat: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    backgroundColor: pmsColors.card,
    borderWidth: 1,
    borderColor: pmsColors.line,
    borderRadius: 16,
    padding: 16,
    boxShadow: '0 10px 32px rgba(40,63,94,0.04)',
  },
  statIcon: { width: 48, height: 48, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  statLabel: { fontFamily: pmsFonts.semibold, fontSize: 11, letterSpacing: 1.6, textTransform: 'uppercase', color: pmsColors.muted },
  statValue: { fontFamily: pmsFonts.semibold, fontSize: 26, lineHeight: 32, color: pmsColors.ink, marginTop: 4 },
  statHint: { fontFamily: pmsFonts.regular, fontSize: 12, color: pmsColors.muted, marginTop: 2 },
  btn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 44, paddingHorizontal: 16, borderRadius: 12 },
  btnSecondary: { backgroundColor: pmsColors.white, borderWidth: 1, borderColor: pmsColors.line },
  btnText: { fontFamily: pmsFonts.medium, fontSize: 14 },
  disabled: { opacity: 0.5 },
  pills: { gap: 8, paddingVertical: 2 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40, paddingHorizontal: 16, borderRadius: 999, backgroundColor: pmsColors.white, borderWidth: 1, borderColor: pmsColors.line },
  pillOn: { backgroundColor: pmsColors.ink, borderColor: pmsColors.ink },
  pillText: { fontFamily: pmsFonts.medium, fontSize: 14, color: pmsColors.ink },
  pillCount: { fontFamily: pmsFonts.semibold, fontSize: 12, color: pmsColors.muted },
  badge: { alignSelf: 'flex-start', borderRadius: 999, paddingHorizontal: 10, paddingVertical: 3 },
  badgeText: { fontFamily: pmsFonts.medium, fontSize: 12 },
});
