import { Image } from 'expo-image';
import { useRouter, type Href } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useState } from 'react';
import { Modal as RNModal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { gradient } from '@/components/gradient';
import { CSS_EASE_OUT } from '@/components/motion';
import { AppText, Icon } from '@/components/ui';
import { SITE_ORIGIN } from '@/config/contact';
import { useI18n } from '@/i18n';
import { useSiteT } from '@/i18n/site';
import { colors, fonts, radii, sizes, spacing } from '@/theme';

/**
 * The website's floating header (Client/src/components/layout/Header.jsx): a rounded bar with the logo, the
 * account button and the menu. `overHero` is the glass version used on top of the Home slideshow.
 */
export function SiteHeader({ overHero = false }: { overHero?: boolean }) {
  const router = useRouter();
  const st = useSiteT();
  const insets = useSafeAreaInsets();
  const [menu, setMenu] = useState(false);
  return (
    <View style={[styles.wrap, { paddingTop: insets.top + spacing.xs }]} pointerEvents="box-none">
      <View style={[styles.bar, overHero ? styles.barGlass : styles.barSolid]}>
        <Pressable accessibilityRole="link" accessibilityLabel="Soul Hospitality" onPress={() => router.navigate('/guest')} hitSlop={8}>
          <Image
            source={require('../../../assets/images/brand/soul-logo.png')}
            style={[styles.logo, overHero && { tintColor: colors.onBand }]}
            contentFit="contain"
          />
        </Pressable>
        <View style={styles.actions}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={st('nav.account')}
            onPress={() => router.navigate('/guest/profile')}
            style={[styles.account, overHero && { backgroundColor: colors.surface }]}
          >
            <Icon name="person-outline" size={17} color={overHero ? colors.primary : colors.onPrimary} />
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={st('nav.openMenu')} onPress={() => setMenu(true)} hitSlop={8} style={styles.burger}>
            <View style={[styles.line, { width: 20, backgroundColor: overHero ? colors.onBand : colors.primary }]} />
            <View style={[styles.line, { width: 13, backgroundColor: overHero ? colors.onBand : colors.primary }]} />
          </Pressable>
        </View>
      </View>
      <SiteMenu visible={menu} onClose={() => setMenu(false)} />
    </View>
  );
}

type MenuItem = { key: string; href?: Href; web?: string };
const MENU_ITEMS: MenuItem[] = [
  { key: 'nav.stays', href: '/guest/explore' },
  { key: 'nav.destinations', href: '/guest/explore' },
  { key: 'nav.about', href: '/guest/about' },
  { key: 'nav.becomeAHost', href: '/guest/host' },
  { key: 'careers.eyebrow', href: '/guest/careers' },
  { key: 'nav.faq', href: '/guest/faq' },
  { key: 'nav.contact', href: '/guest/support' },
];

/** The website's full-screen navy menu: numbered display links, your stay and language. */
function SiteMenu({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const router = useRouter();
  const st = useSiteT();
  const insets = useSafeAreaInsets();
  const { language, setLanguage } = useI18n();
  const go = (item: MenuItem) => {
    onClose();
    if (item.href) router.navigate(item.href);
    else if (item.web) WebBrowser.openBrowserAsync(`${SITE_ORIGIN}${item.web}`).catch(() => {});
  };
  return (
    <RNModal visible={visible} animationType="fade" onRequestClose={onClose} statusBarTranslucent>
      <View style={[styles.menu, { paddingTop: insets.top + spacing.md, paddingBottom: insets.bottom + spacing.lg }]}>
        <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.menuGlow]} />
        <View style={styles.menuTop}>
          <Image source={require('../../../assets/images/brand/soul-logo.png')} style={[styles.logo, { tintColor: colors.onBand, width: 52, height: 40 }]} contentFit="contain" />
          <Pressable accessibilityRole="button" accessibilityLabel={st('nav.closeMenu')} onPress={onClose} style={styles.close}>
            <AppText variant="label" style={{ color: colors.onBand }}>
              {st('nav.close')}
            </AppText>
            <Icon name="close" size={16} color={colors.onBand} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.menuBody}>
          {MENU_ITEMS.map((item, i) => (
            <Animated.View
              key={item.key}
              style={{
                animationName: { from: { opacity: 0, transform: [{ translateY: 18 }] }, to: { opacity: 1, transform: [{ translateY: 0 }] } },
                animationDuration: 520,
                animationDelay: 80 + i * 60,
                animationFillMode: 'both',
                animationTimingFunction: CSS_EASE_OUT,
              }}
            >
              <Pressable accessibilityRole="link" onPress={() => go(item)} style={({ pressed }) => [styles.menuItem, i === 0 && styles.menuItemFirst, pressed && { opacity: 0.6 }]}>
                <AppText variant="index" style={styles.menuIndex}>
                  {String(i + 1).padStart(2, '0')}
                </AppText>
                <AppText style={styles.menuLabel}>{st(item.key)}</AppText>
              </Pressable>
            </Animated.View>
          ))}
          <View style={styles.menuFoot}>
            <View style={styles.footCol}>
              <AppText variant="index" style={styles.footLabel}>
                {st('nav.yourStay')}
              </AppText>
              <Pressable accessibilityRole="link" onPress={() => (onClose(), router.navigate('/guest/profile'))}>
                <AppText variant="body" style={styles.footLink}>
                  {st('nav.account')}
                </AppText>
              </Pressable>
              <Pressable accessibilityRole="link" onPress={() => (onClose(), router.push('/guest/wishlist'))}>
                <AppText variant="body" style={styles.footLink}>
                  {st('nav.wishlist')}
                </AppText>
              </Pressable>
            </View>
            <View style={styles.footCol}>
              <AppText variant="index" style={styles.footLabel}>
                {st('nav.preferences')}
              </AppText>
              <Pressable accessibilityRole="button" onPress={() => setLanguage(language === 'en' ? 'ar' : 'en')}>
                <AppText variant="body" style={styles.footLink}>
                  {language === 'en' ? 'العربية' : 'English'}
                </AppText>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </View>
    </RNModal>
  );
}

const styles = StyleSheet.create({
  wrap: { position: 'absolute', left: 0, right: 0, top: 0, paddingHorizontal: 12, zIndex: 10 },
  bar: { height: 64, borderRadius: radii.full, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 20, paddingRight: 10 },
  barGlass: { borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)', backgroundColor: 'rgba(255,255,255,0.12)' },
  barSolid: { backgroundColor: 'rgba(255,255,255,0.94)', borderWidth: 1, borderColor: colors.line, boxShadow: '0 12px 30px -18px rgba(15,44,77,0.35)' },
  logo: { width: 40, height: 30 },
  actions: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  account: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  burger: { width: sizes.touchTarget, height: sizes.touchTarget, alignItems: 'center', justifyContent: 'center', gap: 6 },
  line: { height: 1.5, borderRadius: 1, alignSelf: 'center' },
  menu: { flex: 1, backgroundColor: colors.primary, paddingHorizontal: 20 },
  menuGlow: gradient('radial-gradient(circle at 85% 110%, rgba(131,160,225,0.35) 0%, rgba(131,160,225,0) 60%)'),
  menuTop: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  close: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, borderRadius: radii.full, borderWidth: 1, borderColor: 'rgba(255,255,255,0.3)', backgroundColor: 'rgba(255,255,255,0.1)', paddingHorizontal: 16, minHeight: 44 },
  menuBody: { paddingTop: spacing.xxl, paddingBottom: spacing.xl },
  menuItem: { flexDirection: 'row', alignItems: 'baseline', gap: 20, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: 'rgba(255,255,255,0.15)' },
  menuItemFirst: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: 'rgba(255,255,255,0.15)' },
  menuIndex: { width: 28, color: 'rgba(255,255,255,0.45)' },
  menuLabel: { fontFamily: fonts.bold, fontSize: 40, lineHeight: 42, letterSpacing: -1.4, textTransform: 'uppercase', color: colors.onBand },
  menuFoot: { flexDirection: 'row', gap: spacing.xxl, marginTop: spacing.xxl },
  footCol: { gap: spacing.xs },
  footLabel: { color: 'rgba(255,255,255,0.45)' },
  footLink: { color: 'rgba(255,255,255,0.85)' },
});
