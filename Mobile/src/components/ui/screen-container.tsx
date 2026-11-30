import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';
import { SafeAreaView, type Edge } from 'react-native-safe-area-context';
import { colors, screenPadding, spacing } from '@/theme';

/**
 * Every screen's outer frame: safe area, page background, standard edge padding, and (for forms) keyboard
 * avoidance with taps passing through to the inputs while the keyboard is open.
 */
export function ScreenContainer({
  children,
  scroll = false,
  keyboard = false,
  edges = ['top', 'left', 'right'],
  padded = true,
  contentStyle,
}: {
  children: ReactNode;
  scroll?: boolean;
  keyboard?: boolean;
  edges?: Edge[];
  padded?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
}) {
  const inner = [padded && styles.padded, contentStyle];
  const body = scroll ? (
    <ScrollView
      contentContainerStyle={[styles.scrollContent, ...inner]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="interactive"
      contentInsetAdjustmentBehavior="automatic"
    >
      {children}
    </ScrollView>
  ) : (
    <View style={[styles.fill, ...inner]}>{children}</View>
  );
  return (
    <SafeAreaView edges={edges} style={styles.root}>
      {keyboard ? (
        <KeyboardAvoidingView style={styles.fill} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
          {body}
        </KeyboardAvoidingView>
      ) : (
        body
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  fill: { flex: 1 },
  padded: { paddingHorizontal: screenPadding, paddingTop: spacing.md, gap: spacing.md },
  scrollContent: { flexGrow: 1, paddingBottom: spacing.xxl },
});
