import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { chooseMode } from '@/auth/session-service';
import { AppText, PrimaryButton, SecondaryButton } from '@/components/ui';
import { colors, radii, screenPadding, spacing } from '@/theme';

export function Welcome() {
  const router = useRouter();
  return (
    <View style={styles.root}>
      <Image
        source={require('../../assets/images/brand/coast-1.jpg')}
        style={styles.photo}
        contentFit="cover"
        accessibilityLabel="A bedroom in one of our holiday homes"
      />
      <SafeAreaView edges={['bottom', 'left', 'right']} style={styles.panel}>
        <Image source={require('../../assets/images/brand/soul-logo.png')} style={styles.logo} contentFit="contain" accessibilityLabel="Soul Hospitality" />
        <View style={styles.copy}>
          <AppText variant="display">Stay by the sea, looked after</AppText>
          <AppText variant="secondary">Holiday homes managed by Soul Hospitality. Browse stays, book, and manage your trip in one place.</AppText>
        </View>
        <View style={styles.actions}>
          <PrimaryButton
            title="Explore stays"
            icon="compass-outline"
            onPress={async () => {
              await chooseMode('guest');
              router.replace('/guest');
            }}
          />
          <SecondaryButton title="Staff sign-in" icon="briefcase-outline" onPress={() => router.push('/staff-sign-in')} />
        </View>
      </SafeAreaView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  photo: { flex: 1 },
  panel: {
    marginTop: -radii.lg * 2,
    backgroundColor: colors.page,
    borderTopLeftRadius: radii.lg * 2,
    borderTopRightRadius: radii.lg * 2,
    borderCurve: 'continuous',
    paddingHorizontal: screenPadding,
    paddingTop: spacing.xl,
    gap: spacing.xl,
  },
  logo: { width: 56, height: 56 },
  copy: { gap: spacing.xs },
  actions: { gap: spacing.sm, paddingBottom: spacing.md },
});
