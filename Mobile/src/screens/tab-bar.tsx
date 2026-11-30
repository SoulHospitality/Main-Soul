import { BottomNavigation, type NavItem } from '@/components/ui';

/** The parts of Expo Router's tab bar props (SDK 58 `BottomTabBarProps`) this bar uses. */
interface TabBarProps {
  state: { index: number; routes: { key: string; name: string }[] };
  navigateToTab: (routeKey: string) => void;
}

/** Renders the design-system BottomNavigation for an Expo Router <Tabs>, showing only `items` (in their order). */
export function TabBar({ state, navigateToTab, items }: TabBarProps & { items: (NavItem & { route: string })[] }) {
  const active = state.routes[state.index];
  return (
    <BottomNavigation
      items={items}
      activeKey={items.find((i) => i.route === active?.name)?.key ?? ''}
      onSelect={(key) => {
        const item = items.find((i) => i.key === key);
        const route = state.routes.find((r) => r.name === item?.route);
        if (route && route.name !== active?.name) navigateToTab(route.key);
      }}
    />
  );
}
