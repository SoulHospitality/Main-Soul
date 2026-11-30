import { Tabs } from 'expo-router';
import { TabBar } from '@/screens/tab-bar';

const ITEMS = [
  { key: 'home', route: 'index', label: 'Home', icon: 'home-outline' as const },
  { key: 'explore', route: 'explore', label: 'Explore', icon: 'compass-outline' as const },
  { key: 'bookings', route: 'bookings', label: 'Bookings', icon: 'calendar-outline' as const },
  { key: 'support', route: 'support', label: 'Support', icon: 'chatbubble-ellipses-outline' as const },
  { key: 'profile', route: 'profile', label: 'Profile', icon: 'person-circle-outline' as const },
];

/** Guest tabs. Browsing needs no account; Bookings and Profile ask the guest to sign in. */
export default function GuestLayout() {
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <TabBar state={props.state} navigateToTab={props.navigateToTab} items={ITEMS} />}>
      {ITEMS.map((i) => (
        <Tabs.Screen key={i.route} name={i.route} options={{ title: i.label }} />
      ))}
    </Tabs>
  );
}
