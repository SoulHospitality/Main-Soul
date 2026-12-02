import { ActivityIndicator, StyleSheet, View } from 'react-native';
import { colors, spacing } from '@/theme';
import { AppText } from './app-text';
import { PrimaryButton, SecondaryButton } from './buttons';
import { Icon, type IconName } from './icon';

export function LoadingIndicator({ label = 'Loading' }: { label?: string }) {
  return (
    <View style={styles.center} accessible accessibilityRole="progressbar" accessibilityLabel={label} accessibilityState={{ busy: true }}>
      <ActivityIndicator color={colors.primary} />
    </View>
  );
}

/** Says what went wrong and how to recover; never apologises, never vague. */
export function ErrorState({
  title,
  message,
  onRetry,
  retryLabel = 'Try again',
}: {
  title: string;
  message?: string;
  onRetry?: () => void;
  retryLabel?: string;
}) {
  return (
    <View style={styles.block} accessibilityRole="alert">
      <View style={styles.badge}>
        <Icon name="cloud-offline-outline" size={30} color={colors.textSecondary} />
      </View>
      <AppText variant="heading" style={styles.text}>
        {title}
      </AppText>
      {message ? (
        <AppText variant="secondary" style={styles.text}>
          {message}
        </AppText>
      ) : null}
      {onRetry ? <SecondaryButton title={retryLabel} onPress={onRetry} icon="refresh" /> : null}
    </View>
  );
}

/** An empty screen is an invitation to act. */
export function EmptyState({
  title,
  message,
  icon = 'leaf-outline',
  actionLabel,
  onAction,
}: {
  title: string;
  message?: string;
  icon?: IconName;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.block}>
      <View style={[styles.badge, styles.badgeBrand]}>
        <Icon name={icon} size={30} color={colors.primary} />
      </View>
      <AppText variant="heading" style={styles.text}>
        {title}
      </AppText>
      {message ? (
        <AppText variant="secondary" style={styles.text}>
          {message}
        </AppText>
      ) : null}
      {actionLabel && onAction ? <PrimaryButton title={actionLabel} onPress={onAction} /> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: spacing.xl },
  block: { alignItems: 'center', justifyContent: 'center', gap: spacing.sm, paddingVertical: spacing.xxl, paddingHorizontal: spacing.xl },
  text: { textAlign: 'center', maxWidth: 320 },
  badge: { width: 72, height: 72, borderRadius: 36, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceMuted, marginBottom: spacing.xs },
  badgeBrand: { backgroundColor: colors.surfaceSelected },
});
