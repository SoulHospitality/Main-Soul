import { ROLE_LABELS, PMS_LABELS } from '@pms/permissions';
import { usePathname, useRouter } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { createContext, use, useState, type ReactNode } from 'react';
import { Modal as RNModal, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useSession } from '@/auth/session-store';
import { signOut } from '@/auth/session-service';
import { gradient } from '@/components/gradient';
import { CSS_EASE_OUT } from '@/components/motion';
import { AppText, ConfirmationDialog, Icon } from '@/components/ui';
import { env } from '@/config/env';
import { pmsDock, pmsMenu, type NavItem } from '@/pms/nav';
import { useStaffNotifications } from '@/pms/notifications';
import { pmsColors, pmsFonts, usePmsTheme } from '@/theme/pms';

const MenuContext = createContext<{ open: () => void }>({ open: () => {} });
/** Opens the side menu from anywhere in the staff app (the dock's Menu button, the top bar). */
export const usePmsMenu = () => use(MenuContext);

/** Opens a PMS page: its app screen, or the website for desktop tools. */
export function useOpenNav() {
  const router = useRouter();
  return (item: NavItem) => {
    if ('href' in item.target) router.navigate(item.target.href);
    else WebBrowser.openBrowserAsync(`${env.apiUrl}/admin/${item.target.web}`).catch(() => {});
  };
}

const initial = (name?: string | null) => (name || 'S').trim().charAt(0).toUpperCase();

/** The staff side's frame: provides the menu; the screens render the top bar, the dock sits in the tab layout. */
export function PmsFrame({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <MenuContext value={{ open: () => setOpen(true) }}>
      {children}
      <PmsDrawer visible={open} onClose={() => setOpen(false)} />
    </MenuContext>
  );
}

/** The website PMS header: menu, "Soul · <ROLE> PMS", notifications, avatar; an accent line on top. */
export function PmsTopBar() {
  const insets = useSafeAreaInsets();
  const theme = usePmsTheme();
  const user = useSession((s) => s.staffUser);
  const menu = usePmsMenu();
  const router = useRouter();
  const unread = useStaffNotifications().data?.unreadCount ?? 0;
  const pmsLabel = (PMS_LABELS as Record<string, string>)[user?.role ?? ''] ?? 'PMS';
  return (
    <View style={[styles.bar, { paddingTop: insets.top }]}>
      <View style={[styles.accentLine, { backgroundColor: theme.accent }]} />
      <View style={styles.barRow}>
        <Pressable accessibilityRole="button" accessibilityLabel="Open menu" onPress={menu.open} hitSlop={6} style={styles.iconBtn}>
          <Icon name="menu-outline" size={24} color={pmsColors.muted} />
        </Pressable>
        <View style={styles.brand}>
          <AppText style={styles.brandName}>Soul</AppText>
          <AppText style={styles.brandSub} numberOfLines={1}>
            {pmsLabel}
          </AppText>
        </View>
        <Pressable accessibilityRole="button" accessibilityLabel="Notifications" onPress={() => router.push('/staff/notifications')} hitSlop={6} style={styles.iconBtn}>
          <Icon name="notifications-outline" size={22} color={pmsColors.muted} />
          {unread > 0 ? (
            <View style={[styles.dot, { backgroundColor: theme.accent }]}>
              <AppText style={styles.dotText}>{unread > 99 ? '99+' : String(unread)}</AppText>
            </View>
          ) : null}
        </Pressable>
        <Pressable accessibilityRole="button" accessibilityLabel="Profile" onPress={menu.open} style={[styles.avatar, { backgroundColor: theme.avatarBg }]}>
          <AppText style={styles.avatarText}>{initial(user?.full_name || user?.username)}</AppText>
        </Pressable>
      </View>
    </View>
  );
}

/** The website PMS phone dock: four pages for this role, then Menu. */
export function PmsDock({ active, onSelect }: { active: string; onSelect: (item: NavItem) => void }) {
  const insets = useSafeAreaInsets();
  const theme = usePmsTheme();
  const user = useSession((s) => s.staffUser);
  const menu = usePmsMenu();
  const items = pmsDock(user);
  return (
    <View style={[styles.dock, { paddingBottom: insets.bottom + 5 }]} accessibilityRole="tablist">
      {items.map((item) => {
        const on = item.path === active;
        return (
          <Pressable
            key={item.path}
            accessibilityRole="tab"
            accessibilityLabel={item.short}
            accessibilityState={{ selected: on }}
            onPress={() => onSelect(item)}
            style={[styles.dockItem, on && { backgroundColor: theme.accentSoft }]}
          >
            <Icon name={item.icon} size={20} color={on ? theme.accentText : pmsColors.muted} />
            <AppText numberOfLines={1} style={[styles.dockText, { color: on ? theme.accentText : pmsColors.muted }]}>
              {item.short}
            </AppText>
          </Pressable>
        );
      })}
      <Pressable accessibilityRole="button" accessibilityLabel="Menu" onPress={menu.open} style={styles.dockItem}>
        <Icon name="menu-outline" size={20} color={pmsColors.muted} />
        <AppText style={[styles.dockText, { color: pmsColors.muted }]}>Menu</AppText>
      </Pressable>
    </View>
  );
}

/** The website PMS sidebar as a slide-in drawer: role eyebrow, sections, profile and logout. */
function PmsDrawer({ visible, onClose }: { visible: boolean; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const theme = usePmsTheme();
  const user = useSession((s) => s.staffUser);
  const pathname = usePathname();
  const openNav = useOpenNav();
  const router = useRouter();
  const [confirm, setConfirm] = useState(false);
  const sections = pmsMenu(user);
  const pmsLabel = (PMS_LABELS as Record<string, string>)[user?.role ?? ''] ?? 'PMS';
  const roleLabel = (ROLE_LABELS as Record<string, string>)[user?.role ?? ''] ?? user?.role ?? '';
  const isActive = (item: NavItem) => 'href' in item.target && (item.target.href === '/staff' ? pathname === '/staff' : pathname.startsWith(String(item.target.href)));
  const go = (item: NavItem) => {
    onClose();
    openNav(item);
  };
  return (
    <RNModal visible={visible} transparent animationType="none" onRequestClose={onClose} statusBarTranslucent>
      <View style={styles.scrimWrap}>
        <Pressable style={[StyleSheet.absoluteFill, styles.scrim]} onPress={onClose} accessibilityLabel="Close menu" />
        <Animated.View
          style={[
            styles.drawer,
            gradient(`linear-gradient(165deg, ${theme.sidebarFrom} 0%, ${theme.sidebarVia} 48%, ${theme.sidebarTo} 100%)`),
            { paddingTop: insets.top + 16, paddingBottom: insets.bottom + 12 },
            { animationName: { from: { transform: [{ translateX: -300 }] }, to: { transform: [{ translateX: 0 }] } }, animationDuration: 260, animationTimingFunction: CSS_EASE_OUT },
          ]}
        >
          <View style={[styles.rail, gradient(`linear-gradient(180deg, ${theme.accent} 0%, transparent 35%, transparent 65%, ${theme.accent} 100%)`)]} />
          <View style={styles.drawerHead}>
            <View style={[styles.logoTile, { backgroundColor: theme.accent }]}>
              <Icon name="business" size={20} color={pmsColors.white} />
            </View>
            <View>
              <AppText style={styles.drawerBrand}>Soul</AppText>
              <AppText style={styles.drawerSub}>{pmsLabel}</AppText>
            </View>
          </View>
          <ScrollView style={styles.flex} contentContainerStyle={styles.drawerBody}>
            <AppText style={styles.eyebrow}>{theme.eyebrow}</AppText>
            {sections.map((s) => (
              <View key={s.id} style={styles.sectionBlock}>
                <AppText style={styles.sectionLabel}>{s.label}</AppText>
                {s.items.map((item) => {
                  const on = isActive(item);
                  return (
                    <Pressable
                      key={item.path}
                      accessibilityRole="link"
                      accessibilityLabel={item.label}
                      onPress={() => go(item)}
                      style={({ pressed }) => [styles.link, on && [styles.linkOn, { backgroundColor: theme.accentSoft, borderLeftColor: theme.accent }], pressed && !on && styles.linkPressed]}
                    >
                      <Icon name={item.icon} size={19} color={on ? pmsColors.white : 'rgba(255,255,255,0.65)'} />
                      <AppText style={[styles.linkText, on && { color: pmsColors.white }]} numberOfLines={1}>
                        {item.label}
                      </AppText>
                      {'web' in item.target ? <Icon name="open-outline" size={14} color="rgba(255,255,255,0.4)" /> : null}
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </ScrollView>
          <View style={styles.drawerFoot}>
            <Pressable accessibilityRole="link" onPress={() => (onClose(), router.navigate('/staff/more'))} style={styles.link}>
              <Icon name="person-circle-outline" size={19} color="rgba(255,255,255,0.65)" />
              <AppText style={styles.linkText}>Profile</AppText>
            </Pressable>
            <View style={styles.userCard}>
              <View style={[styles.avatarSm, { backgroundColor: theme.avatarBg }]}>
                <AppText style={styles.avatarText}>{initial(user?.full_name || user?.username)}</AppText>
              </View>
              <View style={styles.flex}>
                <AppText style={styles.userName} numberOfLines={1}>
                  {user?.full_name || user?.username}
                </AppText>
                <AppText style={styles.userRole} numberOfLines={1}>
                  {roleLabel}
                </AppText>
              </View>
            </View>
            <Pressable accessibilityRole="button" onPress={() => setConfirm(true)} style={styles.link}>
              <Icon name="log-out-outline" size={19} color="#fca5a5" />
              <AppText style={[styles.linkText, { color: pmsColors.danger }]}>Logout</AppText>
            </Pressable>
          </View>
        </Animated.View>
      </View>
      <ConfirmationDialog
        visible={confirm}
        title="Sign out?"
        message="You'll need your password to sign in again."
        confirmLabel="Sign out"
        destructive
        onConfirm={async () => {
          setConfirm(false);
          onClose();
          await signOut('manual');
        }}
        onCancel={() => setConfirm(false)}
      />
    </RNModal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bar: { backgroundColor: 'rgba(255,255,255,0.96)', borderBottomWidth: 1, borderBottomColor: pmsColors.line, boxShadow: '0 8px 24px rgba(40,63,94,0.04)' },
  accentLine: { position: 'absolute', left: 0, right: 0, top: 0, height: 2 },
  barRow: { height: 60, flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10 },
  iconBtn: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  brand: { flex: 1, marginLeft: 2 },
  brandName: { fontFamily: pmsFonts.semibold, fontSize: 15, lineHeight: 18, color: pmsColors.ink },
  brandSub: { fontFamily: pmsFonts.medium, fontSize: 9.5, lineHeight: 12, letterSpacing: 1.6, textTransform: 'uppercase', color: pmsColors.muted },
  dot: { position: 'absolute', top: 4, right: 3, minWidth: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 3 },
  dotText: { fontFamily: pmsFonts.bold, fontSize: 9, lineHeight: 11, color: pmsColors.white },
  avatar: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', marginLeft: 4 },
  avatarText: { fontFamily: pmsFonts.bold, fontSize: 14, color: pmsColors.white },
  dock: { flexDirection: 'row', gap: 2, paddingTop: 5, paddingHorizontal: 6, backgroundColor: 'rgba(255,255,255,0.97)', borderTopWidth: 1, borderTopColor: pmsColors.line, boxShadow: '0 -8px 24px rgba(40,63,94,0.06)' },
  dockItem: { flex: 1, minHeight: 50, borderRadius: 14, alignItems: 'center', justifyContent: 'center', gap: 2, paddingHorizontal: 4 },
  dockText: { fontFamily: pmsFonts.semibold, fontSize: 10.5, lineHeight: 13 },
  scrimWrap: { flex: 1 },
  scrim: { backgroundColor: 'rgba(2,6,23,0.45)' },
  drawer: { position: 'absolute', left: 0, top: 0, bottom: 0, width: 288, boxShadow: '8px 0 40px rgba(2,6,23,0.28)' },
  rail: { position: 'absolute', right: 0, top: 0, bottom: 0, width: 3, opacity: 0.85 },
  drawerHead: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.08)' },
  logoTile: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  drawerBrand: { fontFamily: pmsFonts.semibold, fontSize: 17, color: pmsColors.white },
  drawerSub: { fontFamily: pmsFonts.medium, fontSize: 9.5, letterSpacing: 1.6, textTransform: 'uppercase', color: 'rgba(255,255,255,0.5)' },
  drawerBody: { paddingHorizontal: 8, paddingVertical: 14 },
  eyebrow: { fontFamily: pmsFonts.semibold, fontSize: 10, letterSpacing: 2.2, textTransform: 'uppercase', color: 'rgba(255,255,255,0.4)', paddingHorizontal: 8, marginBottom: 6 },
  sectionBlock: { marginBottom: 10 },
  sectionLabel: { fontFamily: pmsFonts.semibold, fontSize: 10, letterSpacing: 2, textTransform: 'uppercase', color: 'rgba(255,255,255,0.4)', paddingHorizontal: 8, paddingVertical: 6 },
  link: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, paddingHorizontal: 12, borderRadius: 12 },
  linkOn: { borderLeftWidth: 3 },
  linkPressed: { backgroundColor: 'rgba(255,255,255,0.08)' },
  linkText: { flex: 1, fontFamily: pmsFonts.medium, fontSize: 14, color: 'rgba(255,255,255,0.7)' },
  drawerFoot: { borderTopWidth: 1, borderTopColor: 'rgba(255,255,255,0.08)', paddingHorizontal: 8, paddingTop: 8, gap: 4 },
  userCard: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 10, borderRadius: 12, backgroundColor: 'rgba(255,255,255,0.05)' },
  avatarSm: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  userName: { fontFamily: pmsFonts.semibold, fontSize: 13, color: pmsColors.white },
  userRole: { fontFamily: pmsFonts.regular, fontSize: 11, color: 'rgba(255,255,255,0.5)' },
});
