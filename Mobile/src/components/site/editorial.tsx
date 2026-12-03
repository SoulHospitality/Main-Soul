import type { ReactNode } from 'react';
import { Linking, Pressable, StyleSheet, View, type StyleProp, type TextStyle, type ViewStyle } from 'react-native';
import Animated from 'react-native-reanimated';
import { CSS_EASE_OUT, PressScale } from '@/components/motion';
import { AppText, Icon, type IconName } from '@/components/ui';
import { whatsappHref } from '@/config/contact';
import { colors, fonts, radii, sizes, spacing } from '@/theme';

/**
 * The website's editorial pieces (Client/src/components/ui/Editorial.jsx, index.css .g-*), rebuilt for the app so
 * a guest moving between the website and the app sees the same type, labels, buttons and rows.
 */

/** .g-display: bold capitals, and an optional light second line (the website's <em>). */
export function Display({
  lead,
  em,
  size = 40,
  color = colors.primary,
  align = 'left',
  shadow = false,
  style,
}: {
  lead: string;
  em?: string | null;
  size?: number;
  color?: string;
  align?: 'left' | 'center';
  shadow?: boolean;
  style?: StyleProp<TextStyle>;
}) {
  const base: TextStyle = {
    fontSize: size,
    lineHeight: Math.round(size * 1.0),
    letterSpacing: -0.035 * size,
    textTransform: 'uppercase',
    color,
    textAlign: align,
    ...(shadow ? { textShadowColor: 'rgba(0,0,0,0.45)', textShadowOffset: { width: 0, height: 2 }, textShadowRadius: 18 } : null),
  };
  return (
    <AppText accessibilityRole="header" style={[base, { fontFamily: fonts.bold }, style]}>
      {lead}
      {em ? <AppText style={[base, { fontFamily: fonts.light }]}>{`\n${em}`}</AppText> : null}
    </AppText>
  );
}

/** "(01) —— DESTINATIONS": the website's numbered section label. */
export function Eyebrow({ index, label, dark, dot, style }: { index?: string; label?: string; dark?: boolean; dot?: boolean; style?: StyleProp<ViewStyle> }) {
  const tint = dark ? 'rgba(255,255,255,0.6)' : colors.textSecondary;
  return (
    <View style={[styles.eyebrow, style]}>
      {dot ? <View style={[styles.dot, dark && { backgroundColor: colors.onBand }]} /> : null}
      {index ? <AppText variant="index" style={{ color: tint }}>{`(${index})`}</AppText> : null}
      {index && label ? <View style={[styles.rule, { backgroundColor: dark ? 'rgba(255,255,255,0.25)' : 'rgba(22,61,104,0.25)' }]} /> : null}
      {label ? (
        <AppText variant="index" style={{ color: tint }}>
          {label}
        </AppText>
      ) : null}
    </View>
  );
}

/** SectionHead: eyebrow, display title, optional body and action (Editorial.jsx). */
export function SectionHead({
  index,
  eyebrow,
  lead,
  em,
  body,
  action,
  dark,
  size = 40,
}: {
  index?: string;
  eyebrow?: string;
  lead: string;
  em?: string;
  body?: string;
  action?: ReactNode;
  dark?: boolean;
  size?: number;
}) {
  return (
    <View style={styles.head}>
      <Eyebrow index={index} label={eyebrow} dark={dark} />
      <Display lead={lead} em={em} size={size} color={dark ? colors.onBand : colors.primary} />
      {body ? (
        <AppText variant="body" style={[styles.body, dark && { color: 'rgba(255,255,255,0.6)' }]}>
          {body}
        </AppText>
      ) : null}
      {action ? <View style={styles.action}>{action}</View> : null}
    </View>
  );
}

type GButtonVariant = 'primary' | 'ghost' | 'glass' | 'light';

/** .g-btn: a pill button, optionally with the round arrow dot (ArrowDot) at the end. */
export function GButton({
  title,
  onPress,
  variant = 'primary',
  arrow,
  icon,
  count,
  style,
  accessibilityLabel,
}: {
  title: string;
  onPress: () => void;
  variant?: GButtonVariant;
  arrow?: boolean;
  icon?: IconName;
  count?: number;
  style?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
}) {
  const v = VARIANTS[variant];
  return (
    <PressScale accessibilityRole="button" accessibilityLabel={accessibilityLabel ?? title} onPress={onPress} style={[styles.btn, v.box, style]}>
      {icon ? <Icon name={icon} size={sizes.iconSm} color={v.fg} /> : null}
      <AppText variant="label" style={[styles.btnText, { color: v.fg }]}>
        {title}
      </AppText>
      {count != null ? (
        <AppText variant="index" style={{ color: v.fg, opacity: 0.6 }}>
          {`(${count})`}
        </AppText>
      ) : null}
      {arrow ? (
        <View style={[styles.arrowDot, { backgroundColor: v.arrowBg }]}>
          <Icon name="arrow-forward" size={14} color={v.arrowInk} />
        </View>
      ) : null}
    </PressScale>
  );
}

const VARIANTS: Record<GButtonVariant, { box: ViewStyle; fg: string; arrowBg: string; arrowInk: string }> = {
  primary: { box: { backgroundColor: colors.primary }, fg: colors.onPrimary, arrowBg: colors.onPrimary, arrowInk: colors.primary },
  light: { box: { backgroundColor: colors.surface }, fg: colors.primary, arrowBg: colors.primary, arrowInk: colors.onPrimary },
  ghost: { box: { borderWidth: 1, borderColor: 'rgba(22,61,104,0.22)' }, fg: colors.primary, arrowBg: colors.primary, arrowInk: colors.onPrimary },
  glass: { box: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.35)', backgroundColor: 'rgba(255,255,255,0.15)' }, fg: colors.onBand, arrowBg: colors.onBand, arrowInk: colors.primary },
};

/** Round icon button with a hairline border (rail arrows, header). */
export function RoundButton({ icon, label, onPress, dark, filled }: { icon: IconName; label: string; onPress: () => void; dark?: boolean; filled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      hitSlop={4}
      style={({ pressed }) => [
        styles.round,
        { borderColor: dark ? 'rgba(255,255,255,0.3)' : 'rgba(22,61,104,0.2)' },
        filled && { backgroundColor: colors.primary, borderColor: colors.primary },
        pressed && { opacity: 0.7 },
      ]}
    >
      <Icon name={icon} size={sizes.iconSm} color={filled ? colors.onPrimary : dark ? colors.onBand : colors.primary} />
    </Pressable>
  );
}

/** The website's check-circle list row (amenities, rules, regulations), split by hairlines. */
export function CheckRow({ text, top }: { text: string; top?: boolean }) {
  return (
    <View style={[styles.row, top && styles.rowTop]}>
      <View style={styles.check}>
        <Icon name="checkmark" size={12} color={colors.primary} />
      </View>
      <AppText variant="body" style={styles.rowText}>
        {text}
      </AppText>
    </View>
  );
}

/** Label / value row with a hairline under it (Details). */
export function DetailRow({ label, value, top }: { label: string; value: string; top?: boolean }) {
  return (
    <View style={[styles.row, styles.detail, top && styles.rowTop]}>
      <AppText variant="body" style={{ color: colors.textSecondary }}>
        {label}
      </AppText>
      <AppText variant="bodyStrong" style={{ color: colors.primary }} selectable>
        {value}
      </AppText>
    </View>
  );
}

/** The website's floating WhatsApp button (bottom corner on every guest page). */
export function WhatsAppFab({ bottom = spacing.lg }: { bottom?: number }) {
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel="WhatsApp"
      onPress={() => Linking.openURL(whatsappHref()).catch(() => {})}
      style={({ pressed }) => [styles.fab, { bottom }, pressed && { transform: [{ scale: 0.95 }] }]}
    >
      <Icon name="logo-whatsapp" size={26} color={colors.whatsapp} />
    </Pressable>
  );
}

/** A thin progress line under a rail (FeaturedRail). */
export function RailProgress({ value }: { value: number }) {
  return (
    <View style={styles.track}>
      <Animated.View
        style={[styles.fill, { width: `${Math.max(12, Math.min(100, value * 100))}%`, transitionProperty: 'width', transitionDuration: 300, transitionTimingFunction: CSS_EASE_OUT }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  eyebrow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.primary, opacity: 0.8 },
  rule: { width: 32, height: StyleSheet.hairlineWidth * 2 },
  head: { gap: spacing.md },
  body: { color: colors.textSecondary, fontSize: 15, lineHeight: 24 },
  action: { marginTop: spacing.xs },
  btn: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 11, borderRadius: radii.full, paddingVertical: 13, paddingHorizontal: 22, minHeight: 48 },
  btnText: { fontFamily: fonts.semibold, fontSize: 14 },
  arrowDot: { width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginRight: -8 },
  round: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, alignItems: 'center', justifyContent: 'center' },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingVertical: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderStrong },
  rowTop: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderStrong },
  rowText: { flex: 1, color: colors.primary, fontSize: 15 },
  detail: { justifyContent: 'space-between' },
  check: { width: 22, height: 22, borderRadius: 11, borderWidth: 1, borderColor: 'rgba(22,61,104,0.25)', alignItems: 'center', justifyContent: 'center' },
  fab: {
    position: 'absolute',
    right: spacing.lg,
    width: 56,
    height: 56,
    borderRadius: 28,
    backgroundColor: 'rgba(255,255,255,0.9)',
    borderWidth: 1,
    borderColor: 'rgba(18,140,75,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 10px 30px -10px rgba(12,36,64,0.45)',
  },
  track: { height: StyleSheet.hairlineWidth * 2, backgroundColor: colors.line, overflow: 'hidden' },
  fill: { height: '100%', backgroundColor: colors.primary },
});
