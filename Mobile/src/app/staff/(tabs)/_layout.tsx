import { Tabs } from 'expo-router';
import { View } from 'react-native';
import { PmsDock, PmsFrame, PmsTopBar, useOpenNav } from '@/components/pms/frame';
import { useSession } from '@/auth/session-store';
import { pmsDock } from '@/pms/nav';
import { InTabContext } from '@/screens/staff/shared';
import { pmsColors } from '@/theme/pms';

/** Every page that can sit in someone's dock is a tab route; the dock shows that person's four (website rule). */
const ROUTES = ['index', 'clock', 'inbox', 'bookings', 'schedule', 'operations', 'attendance', 'requests', 'units', 'payslip', 'more'] as const;
const ROUTE_OF: Record<string, string> = {
  '/staff': 'index',
  '/staff/clock': 'clock',
  '/staff/inbox': 'inbox',
  '/staff/bookings': 'bookings',
  '/staff/schedule': 'schedule',
  '/staff/operations': 'operations',
  '/staff/attendance': 'attendance',
  '/staff/requests': 'requests',
  '/staff/units': 'units',
  '/staff/payslip': 'payslip',
};

/**
 * The staff side, framed like the website PMS on a phone: header (menu, Soul · <role> PMS, notifications, avatar)
 * on top, the role's dock at the bottom, the navy side menu with every section behind Menu.
 */
export default function StaffTabsLayout() {
  const user = useSession((s) => s.staffUser);
  const openNav = useOpenNav();
  const dock = pmsDock(user);
  return (
    <PmsFrame>
      <View style={{ flex: 1, backgroundColor: pmsColors.white }}>
        <PmsTopBar />
        <InTabContext value={true}>
          <Tabs
            screenOptions={{ headerShown: false, lazy: true }}
            tabBar={(props) => {
              const name = props.state.routes[props.state.index]?.name;
              const active = dock.find((d) => 'href' in d.target && ROUTE_OF[String(d.target.href)] === name)?.path ?? '';
              return <PmsDock active={active} onSelect={openNav} />;
            }}
          >
            {ROUTES.map((route) => (
              <Tabs.Screen key={route} name={route} />
            ))}
          </Tabs>
        </InTabContext>
      </View>
    </PmsFrame>
  );
}
