import { useMutation } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { type ComponentRef, useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { validatePromo } from '@/api/endpoints/guest';
import { toApiError } from '@/api/errors';
import { useAvailability, useDailyPrices, useQuote, useUnit } from '@/api/guest-queries';
import { useSession } from '@/auth/session-store';
import { useBookingDraft } from '@/booking/draft';
import { addDays, nightsBetween, stayProblem, todayInCairo } from '@/booking/stay';
import Animated, { FadeIn } from 'react-native-reanimated';
import { nativeOnly } from '@/components/motion';
import { BookingSteps, DateRangeCalendar, PriceBreakdown, Section, Stepper, TripSummary } from '@/components/guest';
import { AppHeader, AppText, Card, ErrorState, LoadingIndicator, PrimaryButton, SecondaryButton, TextInput } from '@/components/ui';
import { useFormat, useT } from '@/i18n';
import { colors, screenPadding, shadows, spacing } from '@/theme';

const WINDOW_DAYS = 240;

export function BookStay() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const t = useT();
  const f = useFormat();
  const insets = useSafeAreaInsets();
  const guestEmail = useSession((s) => s.guestUser?.email);
  const draft = useBookingDraft();
  const unit = useUnit(String(slug));
  const today = todayInCairo();
  const [month, setMonth] = useState(() => (draft.checkin ?? today).slice(0, 7));
  const availability = useAvailability(String(slug), today, addDays(today, WINDOW_DAYS));
  const dailyPrices = useDailyPrices(String(slug), today, addDays(today, WINDOW_DAYS));
  const blocked = useMemo(() => new Set((availability.data?.blocked ?? []).map((b) => b.date.slice(0, 10))), [availability.data]);
  const [code, setCode] = useState('');
  // Guide the guest down the page: dates -> guests -> price and total.
  const scrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const guestsY = useRef(0);
  const priceY = useRef(0);
  const guestTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollTo = (y: number) => scrollRef.current?.scrollTo({ y: Math.max(0, y - spacing.sm), animated: true });
  useEffect(() => () => { if (guestTimer.current) clearTimeout(guestTimer.current); }, []);

  const minNights = unit.data?.min_nights ?? 1;
  const maxGuests = unit.data?.guests ?? 12;
  const problem = stayProblem({ checkin: draft.checkin, checkout: draft.checkout, minNights, blocked, today });
  const quoteParams = problem ? null : { checkin: draft.checkin!, checkout: draft.checkout!, adults: draft.adults, teens: draft.teens };
  const quote = useQuote(String(slug), quoteParams);

  const promo = useMutation({
    mutationFn: () => validatePromo({ code: code.trim(), amount: quote.data!.total_egp, unit_slug: String(slug), email: guestEmail }),
    onSuccess: (result) => draft.setPromo(result),
  });

  const moveMonth = (delta: number) => {
    const [y, m] = month.split('-').map(Number) as [number, number];
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  };

  const problemText =
    problem === 'minNights' ? t('book.minNights', { count: minNights }) : problem === 'blocked' ? t('book.blockedInRange') : draft.checkin && !draft.checkout ? t('book.checkOut') : t('book.pickDates');
  const isWarning = problem === 'minNights' || problem === 'blocked';
  const onDates = (checkin: string | null, checkout: string | null) => {
    draft.setDates(checkin, checkout);
    const ok = !stayProblem({ checkin, checkout, minNights, blocked, today });
    if (ok) setTimeout(() => scrollTo(guestsY.current), 150);
  };
  const onGuests = (adults: number, teens: number) => {
    draft.setGuests(adults, teens);
    if (guestTimer.current) clearTimeout(guestTimer.current);
    // Wait until the guest stops tapping, then show the price and total.
    guestTimer.current = setTimeout(() => { if (priceY.current) scrollTo(priceY.current); }, 1200);
  };
  const canContinue = !!quote.data?.available && !quote.isFetching;

  return (
    <View style={styles.root}>
      <AppHeader title={draft.title || t('book.title')} onBack={() => (router.canGoBack() ? router.back() : router.replace(`/guest/unit/${slug}`))} />
      <ScrollView ref={scrollRef} contentContainerStyle={[styles.content, { paddingBottom: 120 + insets.bottom }]} keyboardShouldPersistTaps="handled">
        <BookingSteps step={0} />
        <TripSummary
          photo={unit.data?.cover_url ?? unit.data?.photo_urls?.[0]}
          title={unit.data?.title || draft.title || t('book.title')}
          place={unit.data ? unit.data.project || unit.data.compound || unit.data.area : null}
          dates={draft.checkin && draft.checkout ? `${f.date(draft.checkin)} → ${f.date(draft.checkout)}` : null}
        />
        <Section title={t('book.dates')}>
          <View style={styles.datesRow}>
            <DateChip label={t('book.checkIn')} value={draft.checkin ? f.date(draft.checkin) : '—'} />
            <DateChip label={t('book.checkOut')} value={draft.checkout ? f.date(draft.checkout) : '—'} />
          </View>
          {availability.error ? (
            <ErrorState title={t('common.offlineError')} message={toApiError(availability.error).message} onRetry={() => availability.refetch()} />
          ) : (
            <Card>
              <DateRangeCalendar
                month={month}
                today={today}
                blocked={blocked}
                checkin={draft.checkin}
                checkout={draft.checkout}
                onChange={({ checkin, checkout }) => onDates(checkin, checkout)}
                onMonthChange={moveMonth}
                prices={dailyPrices.data}
              />
            </Card>
          )}
          {problem ? (
            <AppText variant={isWarning ? 'bodyStrong' : 'secondary'} style={isWarning ? styles.warning : undefined} accessibilityRole={isWarning ? 'alert' : undefined}>
              {problemText}
            </AppText>
          ) : <AppText variant="secondary">{t('common.nights', { count: nightsBetween(draft.checkin!, draft.checkout!) })}</AppText>}
        </Section>

        <View onLayout={(e) => { guestsY.current = e.nativeEvent.layout.y; }}>
        <Section title={t('book.guests')}>
          <Card>
            <Stepper label={t('book.adults')} value={draft.adults} min={1} max={Math.max(1, maxGuests - draft.teens)} onChange={(n) => onGuests(n, draft.teens)} hint={t('book.maxGuests', { count: maxGuests })} />
            <Stepper label={t('book.teens')} value={draft.teens} min={0} max={Math.max(0, maxGuests - draft.adults)} onChange={(n) => onGuests(draft.adults, n)} />
          </Card>
        </Section>
        </View>

        {quoteParams ? (
          <View onLayout={(e) => { priceY.current = e.nativeEvent.layout.y; }}>
          <Section title={t('book.price')}>
            <Card>
              {quote.isLoading ? (
                <LoadingIndicator label={t('book.quoteLoading')} />
              ) : quote.error ? (
                <ErrorState title={t('common.offlineError')} message={toApiError(quote.error).message} onRetry={() => quote.refetch()} />
              ) : quote.data && !quote.data.available ? (
                <AppText variant="bodyStrong" style={{ color: colors.danger }} accessibilityRole="alert">
                  {quote.data.reason || t('book.unavailable')}
                </AppText>
              ) : quote.data ? (
                <Animated.View key={String(draft.promo?.discounted_total ?? quote.data.total_egp)} entering={nativeOnly(FadeIn.duration(220))}>
                <PriceBreakdown
                  quote={quote.data}
                  discountedTotal={draft.promo?.discounted_total}
                  promoLine={draft.promo ? t('book.promoApplied', { code: draft.promo.code, amount: f.money(draft.promo.discount_amount_applied ?? quote.data.total_egp - draft.promo.discounted_total, quote.data.currency) }) : undefined}
                />
                </Animated.View>
              ) : null}
            </Card>
            {quote.data?.available ? (
              draft.promo ? (
                <SecondaryButton title={`${t('book.remove')}: ${draft.promo.code}`} onPress={() => draft.setPromo(null)} />
              ) : (
                <View style={styles.promoRow}>
                  <View style={styles.flex}>
                    <TextInput
                      label={t('book.promo')}
                      value={code}
                      onChangeText={(v) => {
                        setCode(v);
                        promo.reset();
                      }}
                      placeholder={t('book.promoPlaceholder')}
                      autoCapitalize="characters"
                      autoCorrect={false}
                      error={promo.error ? toApiError(promo.error).message : undefined}
                    />
                  </View>
                  <SecondaryButton title={t('book.apply')} onPress={() => code.trim() && !promo.isPending && promo.mutate()} loading={promo.isPending} disabled={!code.trim()} style={styles.apply} />
                </View>
              )
            ) : null}
            <AppText variant="caption">{t('book.priceNote')}</AppText>
          </Section>
          </View>
        ) : null}
      </ScrollView>
      <View style={[styles.bar, { paddingBottom: insets.bottom + spacing.sm }]}>
        <PrimaryButton title={t('book.continueToBook')} disabled={!canContinue} onPress={() => router.push('/guest/checkout')} />
      </View>
    </View>
  );
}

function DateChip({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.dateChip}>
      <AppText variant="caption">{label}</AppText>
      <AppText variant="bodyStrong">{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  content: { paddingHorizontal: screenPadding, paddingTop: spacing.sm, gap: spacing.xl },
  datesRow: { flexDirection: 'row', gap: spacing.sm },
  dateChip: { flex: 1, backgroundColor: colors.surface, borderRadius: 12, padding: spacing.sm, gap: 2, borderWidth: 1, borderColor: colors.border },
  promoRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.xs },
  flex: { flex: 1 },
  warning: { color: colors.danger },
  apply: { paddingHorizontal: spacing.md },
  bar: { position: 'absolute', left: 0, right: 0, bottom: 0, paddingHorizontal: screenPadding, paddingTop: spacing.sm, backgroundColor: colors.surface, boxShadow: shadows.raised },
});
