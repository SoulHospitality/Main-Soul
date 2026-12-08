import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as Device from 'expo-device';
import * as Location from 'expo-location';
import { requireOptionalNativeModule } from 'expo-modules-core';
import { useState } from 'react';
import { Platform, ScrollView, StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { toApiError } from '@/api/errors';
import { useSession } from '@/auth/session-store';
import { haptic } from '@/components/motion';
import { AppText, Card, Icon, PrimaryButton, SecondaryButton } from '@/components/ui';
import { canOpenPage } from '@/pms/access';
import { colors, fonts, radii, screenPadding, spacing } from '@/theme';
import { FormNotice } from '../auth/form';
import { Field, NoAccess, SkeletonRows, StackScreen } from './shared';

interface ClockStatus {
  today: string;
  now: string;
  site: { name: string; radius_m: number };
  shift: { start: string; end: string };
  pay_basis: 'weekly_hours' | 'shift';
  week: { worked_hours: number; required_hours: number; short_hours: number } | null;
  day_off: boolean;
  office_attendance: boolean;
  is_phone: boolean;
  clocked_in: boolean;
  events: { kind: 'in' | 'out'; source: string; at: string }[];
  device: { label: string | null; since: string } | null;
  attendance: { check_in: string | null; check_out: string | null } | null;
}

/** The passkey module ships in app builds only; Expo Go doesn't have it. */
const passkeysAvailable = Platform.OS !== 'web' && !!requireOptionalNativeModule('ReactNativePasskeys');
async function passkeys() {
  return (await import('react-native-passkeys')) as typeof import('react-native-passkeys');
}

/** The phone's position, precise, while the app is open (the server checks the distance to the office). */
async function hereNow() {
  const perm = await Location.requestForegroundPermissionsAsync();
  if (perm.status !== 'granted') throw new Error('Allow location for Soul to clock in. The office check needs it.');
  const pos = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Highest });
  return { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy ?? undefined };
}

const timeOf = (iso: string) => new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Cairo' }).format(new Date(iso));

export function StaffClock() {
  const user = useSession((s) => s.staffUser);
  return <StackScreen title="Clock in / out">{canOpenPage(user, 'clock_in') ? <ClockPanel /> : <NoAccess what="clock-in" />}</StackScreen>;
}

/**
 * Clock in and out in the app, as on the website's clock page: fingerprint / Face ID passkey (the same one the
 * server already checks) plus the phone's location at the office. Every rule (shift times, office radius, one phone
 * per person, lateness) stays on the server; this screen only collects the proof and shows the answer.
 */
function ClockPanel() {
  const qc = useQueryClient();
  const user = useSession((s) => s.staffUser);
  const [error, setError] = useState<string | null>(null);
  const status = useQuery({ queryKey: ['pms', 'clock', 'status'], queryFn: async () => (await api.get<ClockStatus>('/pms/clock/status')).data });
  const setStatus = (s: ClockStatus) => qc.setQueryData(['pms', 'clock', 'status'], s);

  const register = useMutation({
    mutationFn: async () => {
      const P = await passkeys();
      const { data } = await api.post<{ options: Record<string, unknown>; token: string }>('/pms/clock/passkey/options');
      const { extensions: _ignored, ...options } = data.options as { extensions?: unknown } & Record<string, unknown>;
      const response = await P.create(options as Parameters<typeof P.create>[0]);
      if (!response) throw new Error('Fingerprint / Face ID setup was cancelled.');
      const label = [Device.manufacturer, Device.modelName].filter(Boolean).join(' ') || Platform.OS;
      return (await api.post<ClockStatus>('/pms/clock/passkey/register', { response, token: data.token, label })).data;
    },
    onSuccess: (s) => {
      setError(null);
      setStatus(s);
      haptic.success();
    },
    onError: (e) => setError(e instanceof Error && !('kind' in e) ? e.message : toApiError(e).message),
  });

  const punch = useMutation({
    mutationFn: async (action: 'in' | 'out') => {
      const P = await passkeys();
      const location = await hereNow();
      const { data } = await api.post<{ options: Record<string, unknown>; token: string }>('/pms/clock/options');
      const { extensions: _ignored, ...options } = data.options as { extensions?: unknown } & Record<string, unknown>;
      const response = await P.get(options as Parameters<typeof P.get>[0]);
      if (!response) throw new Error('Fingerprint / Face ID was cancelled.');
      return (await api.post<ClockStatus>('/pms/clock/punch', { action, token: data.token, response, location })).data;
    },
    onSuccess: (s) => {
      setError(null);
      setStatus(s);
      haptic.success();
    },
    onError: (e) => setError(e instanceof Error && !('kind' in e) ? e.message : toApiError(e).message),
  });

  if (user?.role === 'admin') {
    return (
      <View style={styles.pad}>
        <FormNotice tone="info" text="CEOs don't clock in. Team clock-ins are on the website PMS." />
      </View>
    );
  }
  if (status.isLoading) return <SkeletonRows />;
  const s = status.data;
  const busy = register.isPending || punch.isPending;
  const loadErr = status.error ? toApiError(status.error).message : null;

  return (
    <ScrollView contentContainerStyle={styles.content}>
      {s ? (
        <View style={[styles.hero, s.clocked_in ? styles.heroIn : null]}>
          <View style={styles.heroIcon}>
            <Icon name={s.clocked_in ? 'checkmark-circle' : 'time-outline'} size={30} color={colors.onBand} />
          </View>
          <AppText style={styles.heroTitle}>{s.clocked_in ? 'You’re clocked in' : 'You’re not clocked in'}</AppText>
          <AppText variant="secondary" style={styles.heroSub}>
            {`${s.site.name} · Shift ${s.shift.start}–${s.shift.end}${s.day_off ? ' · Day off today' : ''}`}
          </AppText>
        </View>
      ) : null}

      {!passkeysAvailable ? (
        <FormNotice
          tone="info"
          text="Clock-in uses your fingerprint / Face ID, which works in the installed Soul app. It can't run inside Expo Go or the web preview."
        />
      ) : null}
      {loadErr ? <FormNotice tone="danger" text={loadErr} /> : null}
      {error ? <FormNotice tone="danger" text={error} /> : null}

      {s && passkeysAvailable ? (
        !s.device ? (
          <Card>
            <AppText variant="bodyStrong">Set up this phone</AppText>
            <AppText variant="secondary">One phone per person. You’ll confirm with your fingerprint or Face ID each time you clock in or out.</AppText>
            <PrimaryButton title="Set up fingerprint / Face ID" icon="finger-print-outline" loading={register.isPending} disabled={busy} onPress={() => register.mutate()} />
          </Card>
        ) : s.clocked_in ? (
          <PrimaryButton title="Clock out" icon="log-out-outline" loading={punch.isPending} disabled={busy} onPress={() => punch.mutate('out')} />
        ) : (
          <PrimaryButton title="Clock in" icon="finger-print-outline" loading={punch.isPending} disabled={busy} onPress={() => punch.mutate('in')} />
        )
      ) : null}

      {s ? (
        <Card>
          <AppText variant="bodyStrong">Today</AppText>
          <Field name="In" value={s.attendance?.check_in ?? '—'} />
          <Field name="Out" value={s.attendance?.check_out ?? '—'} />
          {s.week ? <Field name="This week" value={`${s.week.worked_hours} of ${s.week.required_hours} h`} /> : null}
          {s.events.length ? (
            <View style={styles.events}>
              {s.events.map((e, i) => (
                <View key={`${e.at}-${i}`} style={styles.event}>
                  <View style={[styles.dot, { backgroundColor: e.kind === 'in' ? colors.success : colors.neutral }]} />
                  <AppText variant="secondary" style={styles.flex}>
                    {`${e.kind === 'in' ? 'In' : 'Out'}${e.source === 'shift_end' ? ' (shift end)' : e.source === 'left_area' ? ' (left the office)' : ''}`}
                  </AppText>
                  <AppText variant="label">{timeOf(e.at)}</AppText>
                </View>
              ))}
            </View>
          ) : null}
          {s.device ? <AppText variant="caption">{`Phone: ${s.device.label ?? 'set up'}`}</AppText> : null}
        </Card>
      ) : null}
      <SecondaryButton title="Refresh" icon="refresh" onPress={() => void status.refetch()} />
      <AppText variant="caption" style={styles.note}>
        {s?.pay_basis === 'weekly_hours'
          ? 'You’re paid by hours per week: only the time between clock-in and clock-out counts. Remember to clock out yourself when you finish.'
          : 'You can clock in before your shift starts. Remember to clock out yourself: it doesn’t happen automatically at the end of your shift.'}
      </AppText>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  pad: { padding: screenPadding },
  content: { padding: screenPadding, gap: spacing.md, paddingBottom: spacing.xxxl },
  hero: { alignItems: 'center', gap: spacing.xs, padding: spacing.xl, borderRadius: radii.lg, backgroundColor: colors.band },
  heroIn: { backgroundColor: colors.success },
  heroIcon: { width: 56, height: 56, borderRadius: 28, backgroundColor: 'rgba(255,255,255,0.16)', alignItems: 'center', justifyContent: 'center', marginBottom: spacing.xs },
  heroTitle: { fontFamily: fonts.bold, fontSize: 26, lineHeight: 30, textTransform: 'uppercase', letterSpacing: -0.8, color: colors.onBand, textAlign: 'center' },
  heroSub: { color: colors.onBandSoft, textAlign: 'center' },
  events: { gap: spacing.xs, marginTop: spacing.xs },
  event: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  dot: { width: 8, height: 8, borderRadius: 4 },
  note: { textAlign: 'center' },
});
