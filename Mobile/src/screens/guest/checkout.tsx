import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as ImagePicker from 'expo-image-picker';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { guestMe } from '@/api/endpoints/auth';
import { checkIdPhoto, createBooking, type BookingResult, type PaymentMethod } from '@/api/endpoints/guest';
import { toApiError } from '@/api/errors';
import { guestKeys, useGuestPoints, useQuote, useUnit } from '@/api/guest-queries';
import { useSession } from '@/auth/session-store';
import { useBookingDraft } from '@/booking/draft';
import { BookingSteps, PriceBreakdown, Section, SuccessMark, TripSummary } from '@/components/guest';
import { AppHeader, AppText, Card, EmptyState, Icon, PrimaryButton, SecondaryButton, TextInput } from '@/components/ui';
import { env } from '@/config/env';
import { useFormat, useT } from '@/i18n';
import { colors, radii, screenPadding, shadows, sizes, spacing } from '@/theme';
import { FormNotice } from '../auth/form';
import { SignInPrompt } from './shared';

export const APP_PAYMENT_RETURN = 'soulhospitality://payment-result';
const MAX_ID_PHOTOS = 4;

type Photo = { uri: string; name: string; type: string };

export function Checkout() {
  const router = useRouter();
  const t = useT();
  const f = useFormat();
  const insets = useSafeAreaInsets();
  const qc = useQueryClient();
  const signedIn = useSession((s) => s.status === 'guest');
  const draft = useBookingDraft();
  const ready = !!(draft.slug && draft.checkin && draft.checkout);
  const unit = useUnit(draft.slug ?? '');
  const quote = useQuote(draft.slug ?? '', ready ? { checkin: draft.checkin!, checkout: draft.checkout!, adults: draft.adults, teens: draft.teens } : null);
  const me = useQuery({ queryKey: ['guest', 'me'], queryFn: guestMe, enabled: signedIn });

  const [form, setForm] = useState<{ name: string; phone: string; email: string; notes: string } | null>(null);
  const values = form ?? { name: me.data?.profile?.full_name ?? '', phone: me.data?.profile?.phone ?? '', email: me.data?.profile?.email ?? me.data?.user.email ?? '', notes: '' };
  const edit = (k: keyof typeof values) => (v: string) => setForm({ ...values, [k]: v });
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [method, setMethod] = useState<PaymentMethod | null>(null);
  const [tried, setTried] = useState(false);
  const [result, setResult] = useState<Extract<BookingResult, { mode: 'hold' }> | null>(null);
  const [usePoints, setUsePoints] = useState(false);
  const [checkingId, setCheckingId] = useState(false);
  const [idRejected, setIdRejected] = useState(false);
  const points = useGuestPoints();
  const sending = useRef(false);
  // Shown as an estimate; the server works out the real points discount when the booking is sent.
  const baseTotal = Number(draft.promo?.discounted_total ?? quote.data?.total_egp ?? 0) || 0;
  const pointsValue = points.data?.value_egp ?? 0;
  const pointsDiscount = usePoints ? Math.min(pointsValue, Math.floor(baseTotal)) : 0;
  const payable = Math.max(0, baseTotal - pointsDiscount);
  const coveredByPoints = usePoints && pointsDiscount > 0 && payable <= 0;

  const submit = useMutation({
    mutationFn: async () => {
      // Prices and availability may have changed since the quote was shown: ask the server again first.
      const fresh = await quote.refetch();
      if (!fresh.data?.available) throw new Error(fresh.data?.reason || t('book.unavailable'));
      return createBooking({
        slug: draft.slug!,
        checkin: draft.checkin!,
        checkout: draft.checkout!,
        adults: draft.adults,
        teens: draft.teens,
        guest_name: values.name.trim(),
        guest_email: values.email.trim(),
        guest_phone: values.phone.trim(),
        notes: values.notes.trim(),
        payment_method: coveredByPoints ? 'cash' : method!,
        promo_code: draft.promo?.code,
        use_points: usePoints,
        idPhotos: photos,
      });
    },
    onSuccess: async (res) => {
      qc.invalidateQueries({ queryKey: guestKeys.bookings });
      qc.invalidateQueries({ queryKey: ['guest-points'] });
      if (res.mode === 'paymob') {
        await WebBrowser.openAuthSessionAsync(res.checkoutUrl, APP_PAYMENT_RETURN);
        router.replace({ pathname: '/payment-result', params: { order: res.merchantOrderId } });
        return;
      }
      setResult(res);
      draft.reset();
    },
    onSettled: () => {
      sending.current = false;
    },
  });

  if (!signedIn) {
    return (
      <View style={styles.root}>
        <AppHeader title={t('checkout.title')} onBack={() => router.back()} />
        <View style={styles.pad}>
          <SignInPrompt title={t('checkout.title')} message={t('checkout.signInFirst')} />
        </View>
      </View>
    );
  }

  if (result) {
    return (
      <View style={styles.root}>
        <AppHeader title={t('checkout.requestSent')} />
        <View style={styles.pad}>
          <BookingSteps step={2} />
          <SuccessMark />
          <AppText variant="title" style={styles.center} accessibilityRole="header">
            {t('checkout.requestSent')}
          </AppText>
          <AppText variant="secondary" style={styles.center}>
            {t('checkout.requestBody')}
          </AppText>
          <AppText variant="bodyStrong" style={styles.center} selectable>
            {t('checkout.reference', { ref: `#${result.booking.id}` })}
          </AppText>
          <PrimaryButton title={t('checkout.viewBookings')} onPress={() => router.replace('/guest/bookings')} />
        </View>
      </View>
    );
  }

  if (!ready) {
    return (
      <View style={styles.root}>
        <AppHeader title={t('checkout.title')} onBack={() => router.back()} />
        <View style={styles.pad}>
          <EmptyState icon="calendar-outline" title={t('book.pickDates')} actionLabel={t('explore.title')} onAction={() => router.replace('/guest/explore')} />
        </View>
      </View>
    );
  }

  const errors = {
    name: !values.name.trim() ? t('checkout.needName') : undefined,
    phone: values.phone.trim().replace(/\D/g, '').length < 8 ? t('checkout.needPhone') : undefined,
    email: !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(values.email.trim()) ? t('checkout.needEmail') : undefined,
    photos: !photos.length ? t('checkout.needId') : undefined,
    method: !method && !coveredByPoints ? t('checkout.needMethod') : undefined,
  };
  const valid = !Object.values(errors).some(Boolean);

  const send = () => {
    setTried(true);
    if (!valid || sending.current || submit.isPending) return; // one request at a time
    sending.current = true;
    submit.mutate();
  };

  const pickPhotos = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'],
      allowsMultipleSelection: true,
      selectionLimit: MAX_ID_PHOTOS - photos.length,
      quality: 0.7,
    });
    if (res.canceled) return;
    const added = res.assets.map((a, i) => ({ uri: a.uri, name: a.fileName || `id-${Date.now()}-${i}.jpg`, type: a.mimeType || 'image/jpeg' }));
    // AI check on the server: keep only photos that look like an ID or passport (fail-open).
    setIdRejected(false);
    setCheckingId(true);
    let verdicts: boolean[];
    try {
      verdicts = await Promise.all(added.map((p) => checkIdPhoto(p)));
    } finally {
      setCheckingId(false);
    }
    const accepted = added.filter((_, i) => verdicts[i]);
    if (accepted.length < added.length) setIdRejected(true);
    setPhotos((p) => [...p, ...accepted].slice(0, MAX_ID_PHOTOS));
  };

  const methods: { key: PaymentMethod; title: string; hint: string; icon: React.ComponentProps<typeof Icon>['name'] }[] = [
    { key: 'instapay', title: t('checkout.instapay'), hint: t('checkout.instapayHint'), icon: 'phone-portrait-outline' },
    { key: 'cash', title: t('checkout.cash'), hint: t('checkout.cashHint'), icon: 'cash-outline' },
    ...(env.cardPayments ? [{ key: 'paymob_card' as const, title: t('checkout.card'), hint: t('checkout.cardHint'), icon: 'card-outline' as const }] : []),
  ];
  const total = baseTotal ? payable : undefined;
  const submitError = submit.error ? (submit.error instanceof Error && !('kind' in submit.error) ? submit.error.message : toApiError(submit.error).message) : null;

  return (
    <View style={styles.root}>
      <AppHeader title={t('checkout.title')} onBack={() => router.back()} />
      <ScrollView contentContainerStyle={[styles.content, { paddingBottom: 120 + insets.bottom }]} keyboardShouldPersistTaps="handled" keyboardDismissMode="interactive">
        <BookingSteps step={1} />
        <TripSummary
          photo={unit.data?.cover_url ?? unit.data?.photo_urls?.[0]}
          title={draft.title || unit.data?.title || ''}
          place={unit.data ? unit.data.project || unit.data.compound || unit.data.area : null}
          dates={`${f.date(draft.checkin)} → ${f.date(draft.checkout)} · ${t('common.guests', { count: draft.adults + draft.teens })}`}
        />
        {quote.data?.available ? (
          <Card>
            <PriceBreakdown quote={quote.data} discountedTotal={draft.promo?.discounted_total} promoLine={draft.promo ? draft.promo.code : undefined} />
            {pointsDiscount > 0 ? (
              <View style={styles.pointsLines}>
                <View style={styles.line}>
                  <AppText variant="body" style={{ color: colors.success }}>{t('checkout.pointsLine')}</AppText>
                  <AppText variant="bodyStrong" style={[styles.tabular, { color: colors.success }]}>− {f.money(pointsDiscount, quote.data.currency)}</AppText>
                </View>
                <View style={styles.line}>
                  <AppText variant="bodyStrong">{t('checkout.toPay')}</AppText>
                  <AppText variant="bodyStrong" style={styles.tabular}>{f.money(payable, quote.data.currency)}</AppText>
                </View>
              </View>
            ) : null}
          </Card>
        ) : null}

        <Section title={t('checkout.details')}>
          <TextInput label={t('checkout.fullName')} value={values.name} onChangeText={edit('name')} autoComplete="name" error={tried ? errors.name : undefined} />
          <TextInput label={t('checkout.phone')} value={values.phone} onChangeText={edit('phone')} keyboardType="phone-pad" autoComplete="tel" error={tried ? errors.phone : undefined} />
          <TextInput label={t('checkout.email')} value={values.email} onChangeText={edit('email')} keyboardType="email-address" autoCapitalize="none" autoComplete="email" error={tried ? errors.email : undefined} />
          <TextInput label={t('checkout.notes')} value={values.notes} onChangeText={edit('notes')} multiline />
        </Section>

        <Section title={t('checkout.idPhotos')}>
          <AppText variant="secondary">{t('checkout.idHint')}</AppText>
          <View style={styles.photos}>
            {photos.map((p) => (
              <View key={p.uri}>
                <Image source={{ uri: p.uri }} style={styles.photo} contentFit="cover" />
                <Pressable accessibilityRole="button" accessibilityLabel={t('checkout.removePhoto')} onPress={() => setPhotos((list) => list.filter((x) => x.uri !== p.uri))} style={styles.removePhoto}>
                  <Icon name="close" size={16} color={colors.textInverse} />
                </Pressable>
              </View>
            ))}
            {photos.length < MAX_ID_PHOTOS ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={checkingId ? t('checkout.idChecking') : t('checkout.addPhoto')}
                accessibilityState={{ busy: checkingId, disabled: checkingId }}
                disabled={checkingId}
                onPress={pickPhotos}
                style={[styles.photo, styles.addPhoto, checkingId && styles.dim]}
              >
                <Icon name={checkingId ? 'hourglass-outline' : 'camera-outline'} color={colors.primary} />
                <AppText variant="caption">{checkingId ? t('checkout.idChecking') : t('checkout.addPhoto')}</AppText>
              </Pressable>
            ) : null}
          </View>
          {idRejected ? <FormNotice tone="danger" text={t('checkout.idNotId')} /> : null}
          {tried && errors.photos ? <AppText variant="secondary" style={styles.error}>{errors.photos}</AppText> : null}
        </Section>

        <Section title={t('checkout.payment')}>
          {pointsValue > 0 ? (
            <Pressable
              accessibilityRole="checkbox"
              accessibilityLabel={t('checkout.usePoints')}
              accessibilityState={{ checked: usePoints }}
              onPress={() => setUsePoints((v) => !v)}
              style={[styles.method, usePoints && styles.pointsOn]}
            >
              <Icon name="sparkles-outline" color={colors.success} />
              <View style={styles.flex}>
                <AppText variant="bodyStrong">{t('checkout.usePoints')}</AppText>
                <AppText variant="secondary">
                  {t('checkout.usePointsSub', { points: Math.round(points.data?.balance ?? 0).toLocaleString('en-US'), amount: f.money(pointsValue) })}
                </AppText>
              </View>
              <Icon name={usePoints ? 'checkbox' : 'square-outline'} color={colors.success} />
            </Pressable>
          ) : null}
          {coveredByPoints ? <FormNotice tone="info" text={t('checkout.pointsCoverAll')} /> : null}
          {coveredByPoints ? null : methods.map((m) => (
            <Pressable
              key={m.key}
              accessibilityRole="radio"
              accessibilityLabel={m.title}
              accessibilityState={{ checked: method === m.key }}
              onPress={() => setMethod(m.key)}
              style={[styles.method, method === m.key && styles.methodOn]}
            >
              <Icon name={m.icon} color={colors.primary} />
              <View style={styles.flex}>
                <AppText variant="bodyStrong">{m.title}</AppText>
                <AppText variant="secondary">{m.hint}</AppText>
              </View>
              <Icon name={method === m.key ? 'radio-button-on' : 'radio-button-off'} color={colors.primary} />
            </Pressable>
          ))}
          {tried && errors.method ? <AppText variant="secondary" style={styles.error}>{errors.method}</AppText> : null}
        </Section>
        {submitError ? <FormNotice tone="danger" text={submitError} /> : null}
        {submitError && toApiError(submit.error).kind === 'conflict' ? <SecondaryButton title={t('book.dates')} onPress={() => router.back()} /> : null}
      </ScrollView>
      <View style={[styles.bar, { paddingBottom: insets.bottom + spacing.sm }]}>
        <PrimaryButton
          title={method === 'paymob_card' && total && !coveredByPoints ? t('checkout.pay', { amount: f.money(total, quote.data?.currency) }) : t('checkout.submit')}
          loading={submit.isPending}
          onPress={send}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  pad: { flex: 1, padding: screenPadding, justifyContent: 'center', gap: spacing.md },
  center: { textAlign: 'center' },
  content: { paddingHorizontal: screenPadding, paddingTop: spacing.sm, gap: spacing.xl },
  photos: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.sm },
  photo: { width: 88, height: 88, borderRadius: radii.md, borderCurve: 'continuous' },
  addPhoto: { borderWidth: 1, borderStyle: 'dashed', borderColor: colors.borderStrong, alignItems: 'center', justifyContent: 'center', gap: 2 },
  removePhoto: { position: 'absolute', top: -8, right: -8, width: 28, height: 28, borderRadius: 14, backgroundColor: colors.text, alignItems: 'center', justifyContent: 'center' },
  method: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    padding: spacing.md,
    minHeight: sizes.controlHeight,
    backgroundColor: colors.surface,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: colors.border,
  },
  methodOn: { borderColor: colors.primary, borderWidth: 2 },
  pointsOn: { borderColor: colors.success, borderWidth: 2, backgroundColor: colors.successTint },
  pointsLines: { gap: spacing.xs, marginTop: spacing.sm, paddingTop: spacing.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  line: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: spacing.sm },
  tabular: { fontVariant: ['tabular-nums'] },
  dim: { opacity: 0.6 },
  flex: { flex: 1 },
  error: { color: colors.danger },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: screenPadding, paddingTop: spacing.sm, backgroundColor: colors.surface, boxShadow: shadows.raised },
});
