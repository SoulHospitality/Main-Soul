import { housekeepingFeeForUnit } from '@site/utils/housekeeping';
import { Image } from 'expo-image';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, Linking, Modal as RNModal, Pressable, ScrollView, Share, StyleSheet, useWindowDimensions, View } from 'react-native';
import Animated, { SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { toApiError } from '@/api/errors';
import { useSimilarUnits, useUnit, useUnitReviews } from '@/api/guest-queries';
import { useSession } from '@/auth/session-store';
import { useBookingDraft } from '@/booking/draft';
import { EASE_OUT, nativeOnly } from '@/components/motion';
import { CheckRow, DetailRow, Display, Eyebrow, GButton, RoundButton, SectionHead } from '@/components/site/editorial';
import { cardPhotos, ListingCard } from '@/components/site/listing-card';
import { useStaySearch } from '@/components/site/search';
import { SiteHeader } from '@/components/site/site-header';
import { AppText, EmptyState, ErrorState, Icon, LoadingIndicator } from '@/components/ui';
import { listingWhatsAppMessage, SITE_ORIGIN, whatsappHref } from '@/config/contact';
import { useFormat, useI18n, useT } from '@/i18n';
import { useSiteT, type SiteT } from '@/i18n/site';
import { colors, fonts, radii, screenPadding, spacing } from '@/theme';
import { SaveButton } from './shared';
import { photo } from '@/lib/photo';

const REGULATION_KEYS = ['listing.reg0', 'listing.reg1', 'listing.reg2', 'listing.reg3', 'listing.reg4'];

/** "01  DESCRIPTION": the website's numbered section title (ListingDetailPage SectionTitle). */
function SectionTitle({ n, children }: { n: string; children: string }) {
  return (
    <View style={styles.sectionTitle}>
      <AppText variant="index">{n}</AppText>
      <Display lead={children} size={32} style={styles.flexShrink} />
    </View>
  );
}

function ExpandableText({ text, limit = 320 }: { text: string; limit?: number }) {
  const st = useSiteT();
  const [open, setOpen] = useState(false);
  const long = text.length > limit;
  return (
    <View style={styles.gapSm}>
      <AppText variant="body" style={styles.description} selectable>
        {open || !long ? text : `${text.slice(0, limit).trimEnd()}…`}
      </AppText>
      {long ? (
        <Pressable accessibilityRole="button" onPress={() => setOpen((v) => !v)} hitSlop={8}>
          <AppText variant="label" style={styles.readMore}>
            {open ? st('listing.showLess') : st('listing.readMore')}
          </AppText>
        </Pressable>
      ) : null}
    </View>
  );
}

function Stars({ value }: { value: number }) {
  return (
    <View style={styles.stars}>
      {[1, 2, 3, 4, 5].map((i) => (
        <Icon key={i} name={value >= i - 0.25 ? 'star' : 'star-outline'} size={16} color={colors.star} />
      ))}
    </View>
  );
}

/**
 * A home's page, as on the website (Client/src/pages/ListingDetailPage.jsx): breadcrumb, big title, photo strip with
 * "Show all photos", Guests · Bedrooms · Baths, then 01 Description, 02 Details, 03 Features, 04 Reviews,
 * 05 House rules, 06 Guest regulations and similar homes; the bottom bar has the price, housekeeping, Reserve and
 * WhatsApp Inquiry. Prices and availability still come from the server in the booking steps.
 */
export function UnitDetails() {
  const { slug } = useLocalSearchParams<{ slug: string }>();
  const router = useRouter();
  const st = useSiteT();
  const t = useT();
  const f = useFormat();
  const { language } = useI18n();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const unit = useUnit(String(slug));
  const reviews = useUnitReviews(String(slug));
  const similar = useSimilarUnits(String(slug), unit.data?.compound);
  const signedIn = useSession((s) => s.status === 'guest');
  const start = useBookingDraft((s) => s.start);
  const setDates = useBookingDraft((s) => s.setDates);
  const search = useStaySearch();
  const [gallery, setGallery] = useState(false);

  if (!unit.data) {
    const err = unit.error ? toApiError(unit.error) : null;
    return (
      <View style={[styles.root, styles.state, { paddingTop: insets.top + 88 }]}>
        {err?.kind === 'notFound' ? (
          <EmptyState icon="home-outline" title={st('listing.notFound')} actionLabel={st('listing.browseStays')} onAction={() => router.navigate('/guest/explore')} />
        ) : err ? (
          <ErrorState title={st('listing.notFound')} message={err.message} onRetry={() => unit.refetch()} />
        ) : (
          <LoadingIndicator label={st('listing.loading')} />
        )}
        <SiteHeader />
      </View>
    );
  }

  const u = unit.data;
  const photos = [...new Set([...cardPhotos(u), ...(u.photo_urls ?? [])])];
  const description = u.the_property || u.short_description || '';
  const locationParts = [...new Set([u.compound || u.project, u.area].filter(Boolean) as string[])];
  const mapUrl = u.location_link || u.project_info?.location_url || (u.lat && u.lng ? `https://maps.google.com/?q=${u.lat},${u.lng}` : null);
  const rulesText = (language === 'ar' && u.project_info?.rules_ar) || u.project_info?.rules || '';
  const projectRules = rulesText
    .split(/\n+/)
    .map((r) => r.replace(/^[-•*\s]+/, '').trim())
    .filter(Boolean);
  const amenities = u.amenities ?? [];
  const facilities = u.facilities ?? [];
  const bookable = !u.disable_automatic_reservations;
  const reviewCount = Number(u.review_count || 0);
  const cleaning = housekeepingFeeForUnit(u);
  const photoW = Math.round(width * 0.86);

  const detailRows = [
    { label: st('listing.specGuests'), value: String(u.guests || '—') },
    { label: st('listing.specBedrooms'), value: String(u.beds ?? '—') },
    { label: st('listing.specBaths'), value: String(u.baths ?? '—') },
    { label: st('listing.specCheckIn'), value: st('listing.specCheckInValue') },
    { label: st('listing.specCheckOut'), value: st('listing.specCheckOutValue') },
    ...(u.property_type ? [{ label: st('listing.specPropertyType'), value: u.property_type }] : []),
  ];

  const reserve = () => {
    start(u.slug, u.title);
    // Dates already chosen in the search carry over, as on the website.
    if (search.checkin && search.checkout) setDates(search.checkin, search.checkout);
    router.push(`/guest/book/${u.slug}`);
  };

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={{ paddingTop: insets.top + 84, paddingBottom: 190 + insets.bottom }}>
        <View style={styles.pad}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.crumbs}>
            <AppText variant="index">{st('listing.egypt')}</AppText>
            {locationParts.map((p) => (
              <View key={p} style={styles.crumbs}>
                <AppText variant="index" style={styles.faint}>
                  /
                </AppText>
                <AppText variant="index">{p}</AppText>
              </View>
            ))}
            <AppText variant="index" style={styles.faint}>
              /
            </AppText>
            <AppText variant="index" numberOfLines={1} style={styles.crumbCurrent}>
              {u.title}
            </AppText>
          </ScrollView>

          <View style={styles.titleBlock}>
            {locationParts[0] ? <Eyebrow dot label={locationParts[0]} /> : null}
            <Display lead={u.title} size={34} />
            <View style={styles.metaRow}>
              <AppText variant="secondary" style={styles.flexShrink}>
                <AppText variant="secondary" style={styles.strong}>
                  {locationParts[0] || st('listing.egypt')}
                </AppText>
                {locationParts.length > 1 ? `, ${locationParts.slice(1).join(', ')}` : ''}
              </AppText>
              {reviewCount > 0 ? (
                <View style={styles.ratingPill}>
                  <AppText variant="caption" style={styles.strong}>{`★ ${Number(u.average_rating || 0).toFixed(1)}`}</AppText>
                  <AppText variant="caption">{`· ${st('listing.reviewCount', { count: reviewCount })}`}</AppText>
                </View>
              ) : null}
            </View>
            <View style={styles.actions}>
              <RoundButton
                icon="share-outline"
                label="Share"
                onPress={() => Share.share({ message: `${u.title}\n${SITE_ORIGIN}/listings/${u.slug}` }).catch(() => {})}
              />
              <View style={styles.saveRound}>
                <SaveButton unit={u} floating={false} />
              </View>
            </View>
          </View>
        </View>

        {photos.length ? (
          <View>
            <FlatList
              horizontal
              data={photos.slice(0, 8)}
              keyExtractor={(p) => p}
              showsHorizontalScrollIndicator={false}
              snapToInterval={photoW + 10}
              decelerationRate="fast"
              contentContainerStyle={styles.photoRail}
              renderItem={({ item, index }) => (
                <Pressable accessibilityRole="imagebutton" accessibilityLabel={st('listing.photoAlt', { title: u.title, n: index + 1 })} onPress={() => setGallery(true)} style={[styles.photo, { width: photoW }]}>
                  <Image source={{ uri: photo(item, 1080) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={200} />
                </Pressable>
              )}
            />
            <Pressable accessibilityRole="button" onPress={() => setGallery(true)} style={styles.allPhotos}>
              <Icon name="grid-outline" size={15} color={colors.primary} />
              <AppText variant="caption" style={styles.allPhotosText}>
                {st('listing.showAllPhotos', { count: photos.length })}
              </AppText>
            </Pressable>
          </View>
        ) : (
          <View style={[styles.pad, styles.noPhotos]}>
            <AppText variant="secondary">{st('listing.noPhotos')}</AppText>
          </View>
        )}

        <View style={styles.pad}>
          <View style={styles.specs}>
            {[
              [st('listing.specGuests'), String(u.guests || '—')],
              [st('listing.specBedrooms'), String(u.beds ?? '—')],
              [st('listing.specBaths'), String(u.baths ?? '—')],
            ].map(([label, num], i) => (
              <View key={label} style={[styles.spec, i > 0 && styles.specRule]}>
                <AppText variant="index">{label}</AppText>
                <Display lead={num ?? '—'} size={44} />
              </View>
            ))}
          </View>

          {description ? (
            <View style={styles.block}>
              <SectionTitle n="01">{st('listing.description')}</SectionTitle>
              <ExpandableText text={description} />
            </View>
          ) : null}

          <View style={styles.block}>
            <SectionTitle n="02">{st('listing.details')}</SectionTitle>
            <View>
              {detailRows.map((r, i) => (
                <DetailRow key={r.label} label={r.label} value={r.value} top={i === 0} />
              ))}
            </View>
          </View>

          <View style={styles.block}>
            <SectionTitle n="03">{st('listing.features')}</SectionTitle>
            {amenities.length ? (
              <View style={styles.gapSm}>
                <AppText variant="index">{st('listing.amenitiesHeading')}</AppText>
                <View>
                  {amenities.map((a, i) => (
                    <CheckRow key={a} text={a} top={i === 0} />
                  ))}
                </View>
              </View>
            ) : null}
            {facilities.length ? (
              <View style={[styles.gapSm, styles.subBlock]}>
                <AppText variant="index">{st('listing.facilities')}</AppText>
                <View>
                  {facilities.map((x, i) => (
                    <CheckRow key={x} text={x} top={i === 0} />
                  ))}
                </View>
              </View>
            ) : null}
            {!amenities.length && !facilities.length ? <AppText variant="secondary">{st('listing.amenitiesEmpty')}</AppText> : null}
            {projectRules.length ? (
              <View style={[styles.gapSm, styles.subBlock]}>
                <AppText variant="index">{language === 'ar' ? 'قواعد المشروع' : 'House rules'}</AppText>
                <View style={styles.hairTop}>
                  {projectRules.map((r) => (
                    <AppText key={r} variant="body" style={styles.ruleRow}>
                      {r}
                    </AppText>
                  ))}
                </View>
              </View>
            ) : null}
            {mapUrl || u.project_info?.address ? (
              <View style={[styles.gapSm, styles.subBlock]}>
                <AppText variant="index">{language === 'ar' ? 'الموقع' : 'Location'}</AppText>
                {u.project_info?.address ? (
                  <AppText variant="body" style={styles.blue}>
                    {u.project_info.address}
                  </AppText>
                ) : null}
                {mapUrl ? (
                  <Pressable accessibilityRole="link" onPress={() => Linking.openURL(mapUrl)} style={styles.mapBtn}>
                    <AppText variant="label" style={styles.strong}>
                      {language === 'ar' ? 'افتح الخريطة' : 'Open in Maps'}
                    </AppText>
                  </Pressable>
                ) : null}
              </View>
            ) : null}
            {u.beach_policy?.enabled ? <AppText variant="secondary">{t('unit.beachAccess')}</AppText> : null}
          </View>

          <View style={styles.block}>
            <SectionTitle n="04">{st('listing.reviews')}</SectionTitle>
            <Reviews st={st} signedIn={signedIn} data={reviews.data} loading={reviews.isLoading} failed={!!reviews.error} onSignIn={() => router.push('/sign-in')} />
          </View>

          <View style={styles.block}>
            <SectionTitle n="05">{st('listing.houseRules')}</SectionTitle>
            <View>
              {[st('listing.checkInAfter'), st('listing.checkOutBefore'), st('listing.noSmoking'), st('listing.noParties'), st('listing.guestsMax', { count: u.guests || 8 })].map((r, i) => (
                <CheckRow key={r} text={r} top={i === 0} />
              ))}
            </View>
          </View>

          <View style={styles.block}>
            <SectionTitle n="06">{st('listing.guestRegulations')}</SectionTitle>
            <View>
              {REGULATION_KEYS.map((k, i) => (
                <CheckRow key={k} text={st(k)} top={i === 0} />
              ))}
            </View>
          </View>
        </View>

        {similar.data?.length ? (
          <View style={styles.similar}>
            <SectionHead
              eyebrow={u.compound || locationParts[0]}
              lead={st('listing.similarRent')}
              size={34}
              action={<GButton title={st('listing.viewAll')} variant="ghost" onPress={() => router.navigate('/guest/explore')} />}
            />
            <View style={styles.similarList}>
              {similar.data.map((s) => (
                <ListingCard key={s.id} unit={s} onPress={() => router.push(`/guest/unit/${s.slug}`)} />
              ))}
            </View>
          </View>
        ) : null}
      </ScrollView>

      <SiteHeader />

      {/* The website's mobile booking bar: price and housekeeping, Reserve, and WhatsApp Inquiry. */}
      <Animated.View entering={nativeOnly(SlideInDown.duration(320).easing(EASE_OUT))} style={[styles.bar, { paddingBottom: insets.bottom + spacing.sm }]}>
        <View style={styles.barRow}>
          <View style={styles.flexShrink}>
            {u.from_price ? (
              <AppText style={styles.price}>
                {f.money(u.from_price, u.price_currency)}
                <AppText variant="caption" style={styles.perNight}>{` ${st('listing.perNightShort')}`}</AppText>
              </AppText>
            ) : (
              <AppText variant="label">{st('listing.ratesOnRequest')}</AppText>
            )}
            <AppText variant="caption" style={styles.perNight} numberOfLines={1}>
              {st('listing.housekeepingShort', { amount: f.money(cleaning, 'EGP') })}
            </AppText>
          </View>
          {bookable ? (
            <Pressable accessibilityRole="button" accessibilityLabel={st('listing.reserve')} onPress={reserve} style={({ pressed }) => [styles.reserve, pressed && { opacity: 0.9 }]}>
              <AppText variant="label" style={styles.reserveText}>
                {st('listing.reserve')}
              </AppText>
            </Pressable>
          ) : null}
        </View>
        <Pressable
          accessibilityRole="link"
          accessibilityLabel={st('listing.whatsappInquiry')}
          onPress={() => Linking.openURL(whatsappHref(listingWhatsAppMessage(u.slug))).catch(() => {})}
          style={({ pressed }) => [styles.whatsapp, pressed && { backgroundColor: colors.surfaceMuted }]}
        >
          <Icon name="logo-whatsapp" size={18} color={colors.whatsapp} />
          <AppText variant="label" style={styles.strong}>
            {st('listing.whatsappInquiry')}
          </AppText>
        </Pressable>
      </Animated.View>

      <RNModal visible={gallery} animationType="slide" onRequestClose={() => setGallery(false)} statusBarTranslucent>
        <View style={[styles.gallery, { paddingTop: insets.top + spacing.sm }]}>
          <View style={styles.galleryHead}>
            <View style={styles.flexShrink}>
              <AppText variant="index" style={styles.onDarkSoft}>{`${st('listing.allPhotos')} · ${photos.length}`}</AppText>
              <AppText numberOfLines={1} style={styles.galleryTitle}>
                {u.title}
              </AppText>
            </View>
            <RoundButton icon="close" label="Close" dark onPress={() => setGallery(false)} />
          </View>
          <FlatList
            data={photos}
            keyExtractor={(p) => p}
            contentContainerStyle={[styles.galleryList, { paddingBottom: insets.bottom + spacing.xl }]}
            renderItem={({ item, index }) => (
              <Image source={{ uri: photo(item, 1440) }} style={styles.galleryPhoto} contentFit="cover" transition={200} accessibilityLabel={st('listing.photoAlt', { title: u.title, n: index + 1 })} />
            )}
          />
        </View>
      </RNModal>
    </View>
  );
}

function Reviews({
  st,
  signedIn,
  data,
  loading,
  failed,
  onSignIn,
}: {
  st: SiteT;
  signedIn: boolean;
  data?: { items: { id: number | string; guestName: string | null; rating: number; comment: string | null; createdAt: string | null }[]; average_rating: number; review_count: number };
  loading: boolean;
  failed: boolean;
  onSignIn: () => void;
}) {
  const f = useFormat();
  const items = data?.items ?? [];
  const avg = items.length ? items.reduce((s, r) => s + Number(r.rating || 0), 0) / items.length : Number(data?.average_rating || 0);
  const count = items.length || Number(data?.review_count || 0);
  return (
    <View style={styles.gapMd}>
      {!signedIn ? (
        <View style={styles.reviewCard}>
          <AppText variant="body" style={styles.blue}>
            {`${st('listing.signInReviewPrefix')} `}
            <AppText variant="body" style={[styles.strong, styles.underline]} onPress={onSignIn}>
              {st('listing.signIn')}
            </AppText>
            {` ${st('listing.signInReviewSuffix')}`}
          </AppText>
        </View>
      ) : null}
      <View style={[styles.reviewCard, styles.gapSm]}>
        <AppText variant="index">{st('listing.guestFeedback')}</AppText>
        <View style={styles.feedbackRow}>
          <AppText style={styles.avg}>{avg.toFixed(1)}</AppText>
          <Stars value={avg} />
          <AppText variant="caption">{st('listing.reviewCount', { count })}</AppText>
        </View>
      </View>
      {loading ? <AppText variant="secondary">{st('listing.loadingReviews')}</AppText> : null}
      {failed ? <AppText variant="secondary">{st('listing.loadReviewsFailed')}</AppText> : null}
      {!loading && !failed && !items.length ? <AppText variant="secondary">{st('listing.reviewsEmpty')}</AppText> : null}
      {items.map((r) => (
        <View key={String(r.id)} style={[styles.reviewCard, styles.gapSm]}>
          <View style={styles.reviewHead}>
            <View style={styles.flexShrink}>
              <AppText variant="label" style={styles.strong}>
                {r.guestName || st('common.guest')}
              </AppText>
              <AppText variant="caption">{r.createdAt ? f.date(r.createdAt) : st('listing.recently')}</AppText>
            </View>
            <Stars value={Number(r.rating || 0)} />
          </View>
          {r.comment ? (
            <AppText variant="body" style={styles.comment}>
              {r.comment}
            </AppText>
          ) : null}
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  state: { justifyContent: 'center', paddingHorizontal: screenPadding },
  pad: { paddingHorizontal: screenPadding },
  flexShrink: { flexShrink: 1 },
  faint: { opacity: 0.5 },
  strong: { color: colors.primary, fontFamily: fonts.semibold },
  blue: { color: colors.primary },
  underline: { textDecorationLine: 'underline' },
  gapSm: { gap: spacing.sm },
  gapMd: { gap: spacing.md },
  crumbs: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingVertical: spacing.sm },
  crumbCurrent: { color: colors.primary, maxWidth: 200 },
  titleBlock: { gap: spacing.md, marginTop: spacing.sm, marginBottom: spacing.xl },
  metaRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: spacing.sm },
  ratingPill: { flexDirection: 'row', alignItems: 'center', gap: 6, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, borderRadius: radii.full, paddingHorizontal: 12, paddingVertical: 6 },
  actions: { flexDirection: 'row', gap: spacing.sm },
  saveRound: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(22,61,104,0.2)', alignItems: 'center', justifyContent: 'center' },
  photoRail: { paddingHorizontal: screenPadding, gap: 10 },
  photo: { aspectRatio: 4 / 3.4, borderRadius: 24, overflow: 'hidden', backgroundColor: colors.sand },
  allPhotos: {
    position: 'absolute',
    right: screenPadding + 12,
    bottom: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderRadius: radii.full,
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.4)',
    backgroundColor: 'rgba(255,255,255,0.88)',
    paddingHorizontal: 16,
    paddingVertical: 10,
    boxShadow: '0 12px 30px -12px rgba(12,36,64,0.45)',
  },
  allPhotosText: { color: colors.primary, fontFamily: fonts.semibold, fontSize: 13 },
  noPhotos: { aspectRatio: 16 / 9, borderRadius: 32, backgroundColor: colors.sand, alignItems: 'center', justifyContent: 'center' },
  specs: { flexDirection: 'row', marginTop: spacing.xxl, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong },
  spec: { flex: 1, gap: spacing.sm, paddingVertical: spacing.lg, paddingHorizontal: spacing.sm },
  specRule: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.borderStrong },
  block: { marginTop: 56, gap: spacing.lg },
  subBlock: { marginTop: spacing.xl },
  sectionTitle: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.md },
  description: { color: colors.textSecondary, fontSize: 16, lineHeight: 28 },
  readMore: { color: colors.primary, fontFamily: fonts.semibold },
  hairTop: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderStrong },
  ruleRow: { color: colors.primary, fontSize: 15, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderStrong },
  mapBtn: { alignSelf: 'flex-start', borderRadius: radii.full, borderWidth: 1, borderColor: colors.primary, paddingHorizontal: 16, paddingVertical: 8 },
  reviewCard: { borderRadius: 24, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.surface, padding: 20 },
  feedbackRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  avg: { fontFamily: fonts.semibold, fontSize: 30, lineHeight: 34, color: colors.primary },
  stars: { flexDirection: 'row', gap: 2 },
  reviewHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start', gap: spacing.sm },
  comment: { color: 'rgba(22,61,104,0.8)', fontSize: 14, lineHeight: 22 },
  similar: { marginTop: 72, paddingTop: 64, paddingHorizontal: screenPadding, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderStrong },
  similarList: { gap: 48, marginTop: spacing.xxl },
  bar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    gap: spacing.sm,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.line,
    boxShadow: '0 -12px 30px -18px rgba(15,44,77,0.35)',
  },
  barRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md },
  price: { fontFamily: fonts.semibold, fontSize: 17, lineHeight: 22, color: colors.primary },
  perNight: { color: colors.textSecondary, fontFamily: fonts.regular },
  reserve: { backgroundColor: colors.primary, borderRadius: radii.full, paddingHorizontal: 22, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  reserveText: { color: colors.onPrimary, fontFamily: fonts.semibold },
  whatsapp: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.xs, minHeight: 46, borderRadius: radii.full, borderWidth: 1, borderColor: colors.line },
  gallery: { flex: 1, backgroundColor: colors.text },
  galleryHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, paddingHorizontal: screenPadding, paddingBottom: spacing.md },
  onDarkSoft: { color: 'rgba(255,255,255,0.5)' },
  galleryTitle: { fontFamily: fonts.bold, fontSize: 22, lineHeight: 26, letterSpacing: -0.6, textTransform: 'uppercase', color: colors.onBand },
  galleryList: { gap: spacing.sm, paddingHorizontal: spacing.sm },
  galleryPhoto: { width: '100%', aspectRatio: 4 / 3, borderRadius: 16 },
});
