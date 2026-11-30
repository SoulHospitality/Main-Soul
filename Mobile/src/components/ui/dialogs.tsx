import type { ReactNode } from 'react';
import { Pressable, Modal as RNModal, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors, radii, shadows, sizes, spacing } from '@/theme';
import { AppText } from './app-text';
import { PrimaryButton, SecondaryButton } from './buttons';
import { Icon } from './icon';

/** For consequential actions only (cancel a booking, sign out). The action names itself on the button. */
export function ConfirmationDialog({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel = 'Cancel',
  destructive,
  busy,
  onConfirm,
  onCancel,
}: {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}) {
  if (!visible) return null;
  return (
    <RNModal visible transparent animationType="fade" onRequestClose={onCancel} statusBarTranslucent>
      <View style={styles.scrim}>
        <View style={styles.dialog} accessibilityViewIsModal accessibilityRole="alert">
          <AppText variant="heading">{title}</AppText>
          {message ? <AppText variant="secondary">{message}</AppText> : null}
          <View style={styles.actions}>
            <PrimaryButton title={confirmLabel} onPress={onConfirm} destructive={destructive} loading={busy} />
            <SecondaryButton title={cancelLabel} onPress={onCancel} disabled={busy} />
          </View>
        </View>
      </View>
    </RNModal>
  );
}

/** A bottom sheet for secondary tasks (filters, details) that keep the screen behind in context. */
export function Modal({
  visible,
  title,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const insets = useSafeAreaInsets();
  return (
    <RNModal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.sheetScrim}>
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityElementsHidden importantForAccessibility="no-hide-descendants" />
        <View style={[styles.sheet, { paddingBottom: insets.bottom + spacing.md }]} accessibilityViewIsModal>
          <View style={styles.sheetHeader}>
            <AppText variant="heading" accessibilityRole="header" style={styles.sheetTitle}>
              {title}
            </AppText>
            <Pressable accessibilityRole="button" accessibilityLabel="Close" onPress={onClose} hitSlop={spacing.xs} style={styles.close}>
              <Icon name="close" />
            </Pressable>
          </View>
          {children}
        </View>
      </View>
    </RNModal>
  );
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'center', padding: spacing.xl },
  dialog: {
    backgroundColor: colors.surface,
    borderRadius: radii.lg,
    borderCurve: 'continuous',
    padding: spacing.xl,
    gap: spacing.sm,
    boxShadow: shadows.overlay,
  },
  actions: { gap: spacing.xs, marginTop: spacing.xs },
  sheetScrim: { flex: 1, backgroundColor: colors.scrim, justifyContent: 'flex-end' },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    borderCurve: 'continuous',
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.xs,
    gap: spacing.md,
    maxHeight: '90%',
  },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', minHeight: sizes.headerHeight },
  sheetTitle: { flex: 1 },
  close: { minWidth: sizes.touchTarget, minHeight: sizes.touchTarget, alignItems: 'center', justifyContent: 'center' },
});
