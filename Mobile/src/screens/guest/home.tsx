import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { setStatusBarStyle } from 'expo-status-bar';
import * as WebBrowser from 'expo-web-browser';
import { useCallback, useMemo, useRef, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';
import Animated from 'react-native-reanimated';
import { appSlides, listUnits, sectionOn, type AppSection, type UnitSummary } from '@/api/endpoints/guest';
import { useCatalog, useFeatured, useSiteContent } from '@/api/guest-queries';
import { HeroSlideshow, toHeroSlides, type HeroSlide } from '@/components/guest';
import { gradient } from '@/components/gradient';
import { CSS_EASE_OUT } from '@/components/motion';
import { Display, Eyebrow, GButton, RailProgress, RoundButton, SectionHead, WhatsAppFab } from '@/components/site/editorial';
import { ListingCard, ListingCardSkeleton } from '@/components/site/listing-card';
import { HeroSearchPanel, useStaySearch } from '@/components/site/search';
import { SiteHeader } from '@/components/site/site-header';
import { AppText, Icon, type IconName } from '@/components/ui';
import { SITE_ORIGIN } from '@/config/contact';
import { env } from '@/config/env';
import { useI18n } from '@/i18n';
import { useSiteT, type SiteT } from '@/i18n/site';
import { colors, fonts, radii, screenPadding, sizes, spacing } from '@/theme';
import { photo } from '@/lib/photo';

/** Website pictures used by the Home sections, served by the same server as the website. */
const asset = (path: string) => `${env.apiUrl}${path}`;
const BRAND_SLIDE: HeroSlide = { source: require('../../../assets/images/brand/coast-1.jpg'), seconds: 8 };

/** Same phrase per destination as the website (CompoundGrid phraseKeyForName). */
function phraseKeyForName(name = ''): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) hash = (hash + name.charCodeAt(i) * (i + 1)) % 6;
  return `home.projectPhrase${hash}`;
}

/**
 * Guest Home, the website's homepage in the app (Client/src/pages/HomePage.jsx), section by section and in the same
 * order: hero slideshow with the search panel, (01) destinations, the project names strip, (02) the homes collection,
 * (03) the Soul standard, the interlude, (04) for owners, (05) our approach, partners. Copy comes from the website's
 * own text; sections follow the PMS "Website & app" switches.
 */
export function GuestHome() {
  const router = useRouter();
  const st = useSiteT();
  const { language } = useI18n();
  const { height: screenH } = useWindowDimensions();
  const content = useSiteContent();
  const catalog = useCatalog();
  const featured = useFeatured();
  const [solid, setSolid] = useState(false);
  const heroHeight = Math.max(700, screenH - sizes.tabBarHeight);

  const slides = useMemo(() => {
    const own = toHeroSlides(appSlides(content.data), language);
    return own.length ? own : [BRAND_SLIDE];
  }, [content.data, language]);
  const on = (k: AppSection) => sectionOn(content.data, k);

  useFocusEffect(
    useCallback(() => {
      setStatusBarStyle(solid ? 'dark' : 'light');
    }, [solid])
  );

  const onScroll = (e: NativeSyntheticEvent<NativeScrollEvent>) => setSolid(e.nativeEvent.contentOffset.y > heroHeight - 120);
  const refreshing = content.isRefetching || catalog.isRefetching || featured.isRefetching;
  const refresh = () => {
    void content.refetch();
    void catalog.refetch();
    void featured.refetch();
  };

  return (
    <View style={styles.root}>
      <ScrollView
        onScroll={onScroll}
        scrollEventThrottle={32}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.onPrimary} />}
        contentContainerStyle={styles.content}
      >
        <HeroSlideshow
          slides={slides}
          height={heroHeight}
          fallbackLead={st('home.heroTitleLight')}
          fallbackEm={st('home.heroTitleEm')}
          footer={
            <>
              <GButton title={st('home.heroExplore')} variant="glass" arrow onPress={() => router.navigate('/guest/explore')} style={styles.center} />
              <HeroSearchPanel onSearch={() => router.navigate('/guest/explore')} />
            </>
          }
        />
        {on('compounds') ? <Destinations st={st} /> : null}
        {on('marquee') ? <ProjectMarquee /> : null}
        {on('featured') ? <FeaturedRail st={st} items={featured.data?.items} loading={featured.isLoading} /> : null}
        {on('trust') ? <TrustSection st={st} /> : null}
        {on('interlude') ? <Interlude st={st} height={Math.round(screenH * 0.8)} /> : null}
        {on('host') ? <HostCta st={st} /> : null}
        {on('manifesto') ? <Manifesto st={st} /> : null}
        {on('partners') ? <Partners st={st} /> : null}
      </ScrollView>
      <SiteHeader overHero={!solid} />
      <WhatsAppFab />
    </View>
  );
}

function Destinations({ st }: { st: SiteT }) {
  const router = useRouter();
  const catalog = useCatalog();
  const search = useStaySearch();
  const { width } = useWindowDimensions();
  const cards = (catalog.data?.items ?? []).map((p) => ({ ...p, image: p.image_url || asset('/soul-brand/coast-2.jpg') }));
  const visible = cards.slice(0, 8);
  const cardW = Math.round(width * 0.78);
  const open = (c: { destination: string; name: string }) => {
    search.set({ destination: c.destination, project: c.name });
    router.navigate('/guest/explore');
  };
  return (
    <View style={styles.section}>
      <View style={styles.pad}>
        <SectionHead index="01" eyebrow={st('home.destEyebrow')} lead={st('home.destTitleLead')} em={st('home.destTitleEm')} body={st('home.destBody')} />
      </View>
      {catalog.isLoading ? (
        <View style={[styles.railPad, styles.rail]}>
          <View style={[styles.destCard, { width: cardW }]} />
        </View>
      ) : (
        <FlatList
          horizontal
          data={visible}
          keyExtractor={(c) => c.id}
          showsHorizontalScrollIndicator={false}
          snapToInterval={cardW + 16}
          decelerationRate="fast"
          contentContainerStyle={[styles.railPad, { gap: 16 }]}
          style={styles.rail}
          renderItem={({ item, index }) => (
            <Pressable accessibilityRole="link" accessibilityLabel={`${item.name}, ${item.destination}`} onPress={() => open(item)} style={[styles.destCard, { width: cardW }]}>
              <Image source={{ uri: photo(item.image, 900) }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} />
              <View style={[StyleSheet.absoluteFill, styles.destShade]} />
              <View style={styles.destTop}>
                <AppText variant="index" style={styles.onPhotoSoft}>
                  {String(index + 1).padStart(2, '0')}
                </AppText>
                <AppText variant="index" style={styles.onPhotoSoft}>
                  {item.destination}
                </AppText>
              </View>
              <View style={styles.destBottom}>
                <Display lead={item.name} size={36} color={colors.onBand} />
                <AppText variant="secondary" style={styles.onPhotoSoft}>
                  {st(phraseKeyForName(item.name))}
                </AppText>
              </View>
            </Pressable>
          )}
        />
      )}
      {cards.length > visible.length ? (
        <View style={styles.divider}>
          <View style={styles.dividerLine} />
          <GButton title={st('home.viewAllDestinations')} count={cards.length} variant="ghost" onPress={() => router.navigate('/guest/explore')} />
          <View style={styles.dividerLine} />
        </View>
      ) : null}
    </View>
  );
}

/** The scrolling strip of project names, bold and light in turn (ProjectMarquee). */
function ProjectMarquee() {
  const catalog = useCatalog();
  const [half, setHalf] = useState(0);
  const names = [...new Set((catalog.data?.items ?? []).map((p) => p.name).filter(Boolean))];
  if (!names.length) return null;
  const list = names.length < 6 ? [...names, ...names] : names;
  const row = [...list, ...list];
  return (
    <View style={styles.marquee} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View
        key={half}
        onLayout={(e) => setHalf(Math.round(e.nativeEvent.layout.width / 2))}
        style={[
          styles.marqueeRow,
          half
            ? {
                animationName: { from: { transform: [{ translateX: 0 }] }, to: { transform: [{ translateX: -half }] } },
                animationDuration: Math.max(28, list.length * 6) * 1000,
                animationIterationCount: 'infinite',
                animationTimingFunction: 'linear',
              }
            : null,
        ]}
      >
        {row.map((name, i) => (
          <View key={`${name}-${i}`} style={styles.marqueeItem}>
            <AppText style={[styles.marqueeText, i % 2 ? styles.marqueeLight : null]}>{name}</AppText>
            <AppText style={styles.marqueeStar}>✦</AppText>
          </View>
        ))}
      </Animated.View>
    </View>
  );
}

function FeaturedRail({ st, items, loading }: { st: SiteT; items?: UnitSummary[]; loading: boolean }) {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const ref = useRef<FlatList<UnitSummary>>(null);
  const [progress, setProgress] = useState(0);
  const [offset, setOffset] = useState(0);
  const cardW = Math.round(width * 0.82);
  const step = cardW + 20;
  const scrollBy = (dir: 1 | -1) => ref.current?.scrollToOffset({ offset: Math.max(0, offset + dir * step), animated: true });
  return (
    <View style={styles.section}>
      <View style={styles.pad}>
        <SectionHead
          index="02"
          eyebrow={st('home.collection')}
          lead={st('home.featuredLead')}
          em={st('home.featuredEm')}
          action={
            <View style={styles.row}>
              <GButton title={st('home.viewAll')} variant="ghost" onPress={() => router.navigate('/guest/explore')} />
              <RoundButton icon="arrow-back" label={st('home.prevProjects')} onPress={() => scrollBy(-1)} />
              <RoundButton icon="arrow-forward" label={st('home.nextProjects')} onPress={() => scrollBy(1)} />
            </View>
          }
        />
      </View>
      {loading ? (
        <View style={[styles.railPad, styles.rail]}>
          <View style={{ width: cardW }}>
            <ListingCardSkeleton />
          </View>
        </View>
      ) : (
        <FlatList
          ref={ref}
          horizontal
          data={items ?? []}
          keyExtractor={(u) => u.id}
          showsHorizontalScrollIndicator={false}
          snapToInterval={step}
          decelerationRate="fast"
          style={styles.rail}
          contentContainerStyle={[styles.railPad, { gap: 20 }]}
          scrollEventThrottle={32}
          onScroll={(e) => {
            const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
            const max = contentSize.width - layoutMeasurement.width;
            setOffset(contentOffset.x);
            setProgress(max > 0 ? contentOffset.x / max : 0);
          }}
          renderItem={({ item }) => (
            <View style={{ width: cardW }}>
              <ListingCard unit={item} onPress={() => router.push(`/guest/unit/${item.slug}`)} />
            </View>
          )}
          ListEmptyComponent={<AppText variant="secondary">{st('home.featuredEmpty')}</AppText>}
        />
      )}
      {!loading && (items?.length ?? 0) > 1 ? (
        <View style={[styles.pad, { marginTop: spacing.xl }]}>
          <RailProgress value={progress} />
        </View>
      ) : null}
    </View>
  );
}

function TrustSection({ st }: { st: SiteT }) {
  const pillars: { icon: IconName; title: string; body: string }[] = [
    { icon: 'checkmark-done-circle-outline', title: st('home.verifiedTitle'), body: st('home.verifiedBody') },
    { icon: 'chatbubble-outline', title: st('home.seamlessTitle'), body: st('home.seamlessBody') },
    { icon: 'heart-outline', title: st('home.dedicatedTitle'), body: st('home.dedicatedBody') },
  ];
  return (
    <View style={styles.trust}>
      <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.trustGlow]} />
      <View style={styles.pad}>
        <SectionHead dark index="03" eyebrow={st('home.trustEyebrow')} lead={st('home.trustLead')} em={st('home.trustEm')} />
        <View style={styles.trustGrid}>
          <View style={styles.trustPhoto}>
            <Image source={{ uri: asset('/soul-brand/coast-3.jpg') }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} />
            <View style={[StyleSheet.absoluteFill, styles.destShade]} />
            <View style={styles.trustPhotoText}>
              <AppText variant="index" style={styles.onPhotoSoft}>
                {st('home.regions')}
              </AppText>
              <Display lead={st('home.heroPhrase1')} size={34} color={colors.onBand} style={{ fontFamily: fonts.light }} />
            </View>
          </View>
          {pillars.map((p, i) => (
            <View key={p.title} style={styles.pillar}>
              <View style={styles.pillarTop}>
                <View style={styles.pillarIcon}>
                  <Icon name={p.icon} size={20} color={colors.onBand} />
                </View>
                <AppText variant="index" style={styles.faint}>
                  {String(i + 1).padStart(2, '0')}
                </AppText>
              </View>
              <View style={styles.pillarText}>
                <Display lead={p.title} size={28} color={colors.onBand} />
                <AppText variant="body" style={styles.pillarBody}>
                  {p.body}
                </AppText>
              </View>
            </View>
          ))}
        </View>
      </View>
    </View>
  );
}

function Interlude({ st, height }: { st: SiteT; height: number }) {
  const content = useSiteContent();
  const { language } = useI18n();
  const i = content.data?.interlude;
  const pick = (en?: string, ar?: string) => (language === 'ar' ? ar || en : en || ar) || '';
  return (
    <View style={[styles.interlude, { height }]}>
      <Animated.View
        style={[
          StyleSheet.absoluteFill,
          { animationName: { from: { transform: [{ scale: 1.25 }] }, to: { transform: [{ scale: 1.1 }] } }, animationDuration: 14000, animationFillMode: 'forwards', animationTimingFunction: CSS_EASE_OUT },
        ]}
      >
        <Image source={{ uri: photo(i?.image, 1440) || asset('/soul-v2/interlude.jpg') }} style={StyleSheet.absoluteFill} contentFit="cover" transition={300} />
      </Animated.View>
      <View style={[StyleSheet.absoluteFill, styles.interludeShade]} />
      <View style={styles.pad}>
        <View style={[styles.row, styles.interludeLabel]}>
          <View style={styles.whiteRule} />
          <AppText variant="index" style={styles.onPhotoSoft}>
            {st('home.regions')}
          </AppText>
          <View style={styles.whiteRule} />
        </View>
        <Display lead={pick(i?.lead_en, i?.lead_ar) || st('home.interludeLead')} em={pick(i?.em_en, i?.em_ar) || st('home.interludeEm')} size={56} color={colors.onBand} align="center" />
      </View>
    </View>
  );
}

function HostCta({ st }: { st: SiteT }) {
  const content = useSiteContent();
  const { language } = useI18n();
  const host = content.data?.host;
  const custom = (language === 'ar' ? host?.title_ar || host?.title_en : host?.title_en || host?.title_ar) || '';
  const points = [st('owners.bullet0'), st('owners.bullet1'), st('owners.bullet2')];
  return (
    <View style={[styles.section, styles.pad]}>
      <View style={styles.hostPhoto}>
        <Image source={{ uri: photo(host?.image, 1080) || asset('/soul-v2/interlude.jpg') }} style={StyleSheet.absoluteFill} contentFit="cover" transition={250} accessibilityLabel={st('home.hostImageAlt')} />
        <View style={[StyleSheet.absoluteFill, styles.hostShade]} />
        <View style={styles.hostChip}>
          <AppText variant="index" style={{ color: colors.onBand }}>
            {st('home.hostEyebrow')}
          </AppText>
        </View>
      </View>
      <View style={styles.hostText}>
        <Eyebrow index="04" label={st('home.hostEyebrow')} />
        {custom ? <Display lead={custom} size={44} /> : <Display lead={st('home.hostTitleLead')} em={st('home.hostTitleEm')} size={44} />}
        <AppText variant="body" style={styles.muted}>
          {st('home.hostBody')}
        </AppText>
        <View style={styles.hairTop}>
          {points.map((p, i) => (
            <View key={p} style={styles.point}>
              <AppText variant="index">{String(i + 1).padStart(2, '0')}</AppText>
              <AppText variant="body" style={styles.pointText}>
                {p}
              </AppText>
            </View>
          ))}
        </View>
        <GButton title={st('home.hostCta')} arrow onPress={() => WebBrowser.openBrowserAsync(`${SITE_ORIGIN}/owners`).catch(() => {})} />
      </View>
    </View>
  );
}

function Manifesto({ st }: { st: SiteT }) {
  const catalog = useCatalog();
  const homes = useQuery({ queryKey: ['units-total'], queryFn: () => listUnits({ limit: 1 }), staleTime: 10 * 60_000 });
  const projectCount = new Set((catalog.data?.items ?? []).map((p) => p.name.toLowerCase())).size;
  const destinations = catalog.data?.destinations.length ?? 0;
  const stats = [
    homes.data?.total ? { value: homes.data.total, label: st('home.statHomes') } : null,
    projectCount ? { value: projectCount, label: st('home.statProjects') } : null,
    destinations ? { value: destinations, label: st('home.statDestinations') } : null,
  ].filter((x) => x !== null);
  return (
    <View style={[styles.section, styles.pad, styles.manifesto]}>
      <Eyebrow index="05" label={st('home.manifestoIndex')} />
      <AppText variant="secondary" style={styles.note}>
        {st('home.manifestoNote')}
      </AppText>
      <Pressable accessibilityRole="link" onPress={() => WebBrowser.openBrowserAsync(`${SITE_ORIGIN}/about`).catch(() => {})}>
        <AppText variant="label" style={styles.link}>{`${st('home.manifestoLink')} →`}</AppText>
      </Pressable>
      <AppText style={styles.statement}>{st('home.manifesto')}</AppText>
      {stats.length ? (
        <View style={styles.stats}>
          {stats.map((s, i) => (
            <View key={s.label} style={[styles.stat, i > 0 && styles.statRule]}>
              <AppText variant="index">{String(i + 1).padStart(2, '0')}</AppText>
              <Display lead={String(s.value)} size={40} />
              <AppText variant="caption" style={styles.statLabel}>
                {s.label}
              </AppText>
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

const DEFAULT_PARTNERS = [
  { label: 'Tatweer Misr', src: 'https://res.cloudinary.com/zqhyzmvl/image/upload/v1784205791/Tatweer-Misr-removebg-preview_xjltqj.png' },
  { label: 'Sabbour Consulting', src: 'https://res.cloudinary.com/zqhyzmvl/image/upload/v1784205791/Sabbour-removebg-preview_dwdeem.png' },
  { label: 'Palm Hills', src: 'https://res.cloudinary.com/zqhyzmvl/image/upload/v1784205791/Palm-Hills-removebg-preview_xnnjvq.png' },
  { label: 'Mountain View', src: 'https://res.cloudinary.com/zqhyzmvl/image/upload/v1784205735/images__2_-removebg-preview_w5bwps.png' },
  { label: 'Emaar', src: 'https://res.cloudinary.com/zqhyzmvl/image/upload/v1783598502/Emaar-Properties_rbhrww.png' },
];

/** Partner logos strip (PartnersSection variant "strip"); the website's default logos unless the PMS set others. */
function Partners({ st }: { st: SiteT }) {
  const content = useSiteContent();
  const partners = content.data?.partners.length ? content.data.partners : DEFAULT_PARTNERS;
  return (
    <View style={styles.partners}>
      <View style={[styles.pad, styles.row]}>
        <View style={styles.dot} />
        <AppText variant="index">{st('home.partnersStrip')}</AppText>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={[styles.railPad, styles.logos]}>
        {partners.map((p) => (
          <Image key={p.src} source={{ uri: p.src }} style={styles.partnerLogo} contentFit="contain" accessibilityLabel={p.label} />
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  content: { paddingBottom: spacing.xxxl },
  center: { alignSelf: 'center' },
  pad: { paddingHorizontal: screenPadding },
  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  section: { paddingTop: 96, paddingBottom: spacing.xl },
  rail: { marginTop: spacing.xxl },
  railPad: { paddingHorizontal: screenPadding },
  onPhotoSoft: { color: 'rgba(255,255,255,0.8)' },
  faint: { color: 'rgba(255,255,255,0.4)' },
  destCard: { aspectRatio: 4 / 5, borderRadius: 26, borderCurve: 'continuous', overflow: 'hidden', backgroundColor: colors.sand },
  destShade: gradient('linear-gradient(0deg, rgba(12,36,64,0.8) 0%, rgba(12,36,64,0.1) 55%, rgba(12,36,64,0) 100%)'),
  destTop: { position: 'absolute', left: 20, right: 20, top: 20, flexDirection: 'row', justifyContent: 'space-between' },
  destBottom: { position: 'absolute', left: 20, right: 20, bottom: 20, gap: spacing.xs },
  divider: { flexDirection: 'row', alignItems: 'center', gap: spacing.md, paddingHorizontal: screenPadding, marginTop: spacing.xxl },
  dividerLine: { flex: 1, height: StyleSheet.hairlineWidth, backgroundColor: colors.borderStrong },
  marquee: { marginTop: spacing.xxl, paddingVertical: spacing.xl, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong, overflow: 'hidden' },
  marqueeRow: { flexDirection: 'row', alignSelf: 'flex-start' },
  marqueeItem: { flexDirection: 'row', alignItems: 'center', gap: 40, paddingRight: 40 },
  marqueeText: { fontFamily: fonts.bold, fontSize: 44, lineHeight: 48, letterSpacing: -1.5, textTransform: 'uppercase', color: colors.primary },
  marqueeLight: { fontFamily: fonts.light, color: 'rgba(22,61,104,0.45)' },
  marqueeStar: { fontSize: 22, color: 'rgba(22,61,104,0.3)' },
  trust: { marginTop: 72, paddingVertical: 96, backgroundColor: colors.band, overflow: 'hidden' },
  trustGlow: gradient('radial-gradient(circle at 100% 100%, rgba(131,160,225,0.45) 0%, rgba(131,160,225,0) 60%)'),
  trustGrid: { marginTop: spacing.xxl, gap: spacing.md },
  trustPhoto: { minHeight: 340, borderRadius: 28, overflow: 'hidden', justifyContent: 'flex-end' },
  trustPhotoText: { padding: 28, gap: spacing.sm },
  pillar: { borderRadius: 28, borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)', backgroundColor: 'rgba(255,255,255,0.035)', padding: 28, gap: 40 },
  pillarTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'flex-start' },
  pillarText: { gap: spacing.sm },
  pillarIcon: { width: 48, height: 48, borderRadius: 24, borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
  pillarBody: { color: 'rgba(255,255,255,0.6)', fontSize: 15, lineHeight: 24 },
  interlude: { overflow: 'hidden', backgroundColor: colors.text, justifyContent: 'center' },
  interludeShade: { backgroundColor: 'rgba(12,36,64,0.45)' },
  interludeLabel: { justifyContent: 'center', marginBottom: spacing.xl },
  whiteRule: { width: 40, height: StyleSheet.hairlineWidth * 2, backgroundColor: 'rgba(255,255,255,0.3)' },
  hostPhoto: { aspectRatio: 5 / 6, borderRadius: 32, overflow: 'hidden', backgroundColor: colors.sand },
  hostShade: gradient('linear-gradient(0deg, rgba(12,36,64,0.5) 0%, rgba(12,36,64,0) 50%)'),
  hostChip: { position: 'absolute', left: 24, bottom: 24, borderRadius: radii.full, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)', backgroundColor: 'rgba(255,255,255,0.15)', paddingHorizontal: 16, paddingVertical: 8 },
  hostText: { gap: spacing.lg, marginTop: spacing.xxl },
  muted: { color: colors.textSecondary, fontSize: 15, lineHeight: 24 },
  hairTop: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.borderStrong },
  point: { flexDirection: 'row', alignItems: 'baseline', gap: 20, paddingVertical: 16, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: colors.borderStrong },
  pointText: { flex: 1, color: colors.primary, fontSize: 15 },
  manifesto: { gap: spacing.lg },
  note: { maxWidth: 280 },
  link: { color: colors.primary, textDecorationLine: 'underline' },
  statement: { fontFamily: fonts.regular, fontSize: 30, lineHeight: 34, letterSpacing: -0.75, color: colors.primary, marginTop: spacing.lg },
  stats: { flexDirection: 'row', marginTop: spacing.xxl, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong },
  stat: { flex: 1, gap: spacing.xs, paddingVertical: 28, paddingHorizontal: spacing.sm },
  statRule: { borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: colors.borderStrong },
  statLabel: { fontFamily: fonts.regular },
  partners: { marginTop: spacing.xxl, paddingVertical: spacing.xl, gap: spacing.lg, borderTopWidth: StyleSheet.hairlineWidth, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: colors.borderStrong },
  logos: { gap: spacing.xl, alignItems: 'center' },
  dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.primary },
  partnerLogo: { width: 130, height: 48, opacity: 0.55 },
});
