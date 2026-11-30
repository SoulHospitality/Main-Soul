import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useSession } from '@/auth/session-store';
import { signOut } from '@/auth/session-service';
import { AppText, Avatar, Card, ConfirmationDialog, EmptyState, Icon, PrimaryButton, ScreenContainer, SearchInput, SecondaryButton } from '@/components/ui';
import { colors, radii, spacing } from '@/theme';

/** Shown where an account is needed; browsing never asks for one. */
function SignInPrompt({ title, message }: { title: string; message: string }) {
  const router = useRouter();
  return (
    <View style={styles.center}>
      <EmptyState icon="person-circle-outline" title={title} message={message} />
      <PrimaryButton title="Sign in" onPress={() => router.push('/sign-in')} />
      <SecondaryButton title="Create an account" onPress={() => router.push('/sign-up')} />
    </View>
  );
}

/** Week 1 skeleton: the brand, the way into search, and the account state. No listings yet (Week 2). */
export function GuestHome() {
  const router = useRouter();
  const guest = useSession((s) => s.guestUser);
  const firstName = guest?.user_metadata?.full_name?.split(' ')[0];
  return (
    <ScreenContainer scroll>
      <View style={styles.homeHeader}>
        <AppText variant="title">{firstName ? `Hello, ${firstName}` : 'Find your next stay'}</AppText>
        <AppText variant="secondary">Holiday homes in Ain Sokhna, the North Coast and El Gouna.</AppText>
      </View>
      <Card onPress={() => router.navigate('/guest/explore')} accessibilityLabel="Search stays" style={styles.searchCard}>
        <View style={styles.row}>
          <Icon name="search-outline" color={colors.textSecondary} />
          <AppText variant="body" style={{ color: colors.textSecondary }}>
            Where and when?
          </AppText>
        </View>
      </Card>
      <Image source={require('../../assets/images/brand/coast-1.jpg')} style={styles.hero} contentFit="cover" accessibilityLabel="A bedroom in one of our holiday homes" />
      <AppText variant="caption">Booking in the app opens in the next release (Week 2). Until then, book on soulhospitality.co.</AppText>
    </ScreenContainer>
  );
}

export function GuestExplore() {
  const [q, setQ] = useState('');
  return (
    <ScreenContainer scroll>
      <AppText variant="title" accessibilityRole="header">
        Explore
      </AppText>
      <SearchInput value={q} onChangeText={setQ} placeholder="Search destinations or units" />
      <EmptyState
        icon="compass-outline"
        title="Search arrives in Week 2"
        message="Availability, prices and booking will come from the same system as the website."
      />
    </ScreenContainer>
  );
}

export function GuestBookings() {
  const status = useSession((s) => s.status);
  if (status !== 'guest') {
    return (
      <ScreenContainer>
        <SignInPrompt title="Your bookings" message="Sign in to see your stays and their details." />
      </ScreenContainer>
    );
  }
  return (
    <ScreenContainer>
      <AppText variant="title" accessibilityRole="header">
        Bookings
      </AppText>
      <EmptyState icon="calendar-outline" title="Your stays appear here in Week 2" message="Upcoming and past bookings, with receipts." />
    </ScreenContainer>
  );
}

export function GuestSupport() {
  return (
    <ScreenContainer>
      <AppText variant="title" accessibilityRole="header">
        Support
      </AppText>
      <EmptyState icon="chatbubble-ellipses-outline" title="Chat arrives in Week 2" message="You'll message our team here, the same chat as on the website." />
    </ScreenContainer>
  );
}

export function GuestProfile() {
  const router = useRouter();
  const { status, guestUser } = useSession();
  const [confirming, setConfirming] = useState(false);
  if (status !== 'guest' || !guestUser) {
    return (
      <ScreenContainer>
        <SignInPrompt title="Your account" message="Sign in to manage your details and bookings." />
      </ScreenContainer>
    );
  }
  const name = guestUser.user_metadata?.full_name || guestUser.email;
  return (
    <ScreenContainer scroll>
      <AppText variant="title" accessibilityRole="header">
        Profile
      </AppText>
      <Card>
        <View style={styles.row}>
          <Avatar name={name} />
          <View style={styles.flex}>
            <AppText variant="bodyStrong">{name}</AppText>
            <AppText variant="secondary" selectable>
              {guestUser.email}
            </AppText>
          </View>
        </View>
      </Card>
      <SecondaryButton title="Sign out" icon="log-out-outline" onPress={() => setConfirming(true)} />
      <SecondaryButton title="Staff sign-in" icon="briefcase-outline" onPress={() => router.push('/staff-sign-in')} />
      <ConfirmationDialog
        visible={confirming}
        title="Sign out?"
        message="You can sign in again any time with your email."
        confirmLabel="Sign out"
        onConfirm={async () => {
          setConfirming(false);
          await signOut('manual');
        }}
        onCancel={() => setConfirming(false)}
      />
    </ScreenContainer>
  );
}

const styles = StyleSheet.create({
  center: { flex: 1, justifyContent: 'center', gap: spacing.sm },
  homeHeader: { gap: spacing.xxs },
  searchCard: { paddingVertical: spacing.sm },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  flex: { flex: 1, gap: 2 },
  hero: { height: 220, borderRadius: radii.lg, borderCurve: 'continuous' },
});
