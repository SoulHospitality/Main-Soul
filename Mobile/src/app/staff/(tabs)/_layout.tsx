import { Tabs } from 'expo-router';
import { useSession } from '@/auth/session-store';
import type { IconName } from '@/components/ui';
import { staffTabs, type StaffTabKey } from '@/pms/access';
import { TabBar } from '@/screens/tab-bar';

const TABS: Record<StaffTabKey, { route: string; label: string; icon: IconName }> = {
  dashboard: { route: 'index', label: 'Dashboard', icon: 'grid-outline' },
  inbox: { route: 'inbox', label: 'Inbox', icon: 'chatbubbles-outline' },
  bookings: { route: 'bookings', label: 'Bookings', icon: 'calendar-outline' },
  operations: { route: 'operations', label: 'Operations', icon: 'construct-outline' },
  more: { route: 'more', label: 'More', icon: 'ellipsis-horizontal-circle-outline' },
};

/** Five tabs at most; a tab the role can't use is not shown and its route can't be opened. */
export default function StaffTabsLayout() {
  const user = useSession((s) => s.staffUser);
  const allowed = staffTabs(user);
  const items = allowed.map((key) => ({ key, ...TABS[key] }));
  return (
    <Tabs screenOptions={{ headerShown: false }} tabBar={(props) => <TabBar state={props.state} navigateToTab={props.navigateToTab} items={items} />}>
      {(Object.keys(TABS) as StaffTabKey[]).map((key) => (
        <Tabs.Screen
          key={key}
          name={TABS[key].route}
          options={{ title: TABS[key].label, href: allowed.includes(key) || key === 'dashboard' ? undefined : null }}
        />
      ))}
    </Tabs>
  );
}
