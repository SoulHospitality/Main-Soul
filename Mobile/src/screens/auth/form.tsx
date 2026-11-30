import { StyleSheet, View } from 'react-native';
import { toApiError } from '@/api/errors';
import { AppText, Icon } from '@/components/ui';
import { colors, radii, spacing } from '@/theme';

export const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.trim());

/** Turns any failure into the sentence to show: the server's own message when it sent one. */
export function messageOf(e: unknown): string {
  return e instanceof Error && !('kind' in e) ? e.message : toApiError(e).message;
}

/** A notice above a form: problems in danger red, information in brand blue. Always words, not colour alone. */
export function FormNotice({ tone, text }: { tone: 'danger' | 'info'; text: string }) {
  const danger = tone === 'danger';
  return (
    <View accessibilityRole="alert" style={[styles.notice, { backgroundColor: danger ? colors.dangerTint : colors.infoTint }]}>
      <Icon name={danger ? 'alert-circle-outline' : 'information-circle-outline'} color={danger ? colors.danger : colors.info} />
      <AppText variant="secondary" style={[styles.noticeText, { color: danger ? colors.danger : colors.info }]} selectable>
        {text}
      </AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  notice: { flexDirection: 'row', gap: spacing.xs, padding: spacing.sm, borderRadius: radii.sm, borderCurve: 'continuous', alignItems: 'flex-start' },
  noticeText: { flex: 1 },
});
