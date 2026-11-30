import { Tabs } from 'expo-router';
import { useT } from '@/i18n';
import { TabBar } from '@/screens/tab-bar';

/** Guest tabs. Browsing needs no account; Bookings and Profile ask the guest to sign in. */
export default function GuestTabsLayout() {
  const t = useT();
  const items = [
    { key: 'home', route: 'index', label: t('tabs.home'), icon: 'home-outline' as const },
    { key: 'explore', route: 'explore', label: t('tabs.explore'), icon: 'compass-outline' as const },
    { key: 'bookings', route: 'bookings', label: t('tabs.bookings'), icon: 'calendar-outline' as const },
    { key: 'support', route: 'support', label: t('tabs.support'), icon: 'chatbubble-ellipses-outline' as const },
    { key: 'profile', route: 'profile', label: t('tabs.profile'), icon: 'person-circle-outline' as const },
  ];
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <TabBar state={props.state} navigateToTab={props.navigateToTab} items={items} />}>
      {items.map((i) => (
        <Tabs.Screen key={i.route} name={i.route} options={{ title: i.label }} />
      ))}
    </Tabs>
  );
}
