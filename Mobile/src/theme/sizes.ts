export const sizes = {
  touchTarget: 44, // minimum pressable area (Apple HIG 44 pt, Material 48 dp is met with hitSlop)
  controlHeight: 52, // buttons and text inputs
  controlHeightCompact: 44, // dense staff rows and secondary controls
  iconSm: 18,
  icon: 22,
  iconLg: 28,
  avatarSm: 32,
  avatar: 44,
  avatarLg: 64,
  tabBarHeight: 60,
  headerHeight: 52,
} as const;

export const motion = {
  fast: 150, // press feedback
  base: 250, // enter/exit
  slow: 400, // sheets, screens
} as const;
