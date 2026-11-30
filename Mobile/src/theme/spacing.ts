/** 4-point grid. 12 and 20 recur in dense staff lists, so they are named steps. */
export const spacing = {
  xxs: 4,
  xs: 8,
  sm: 12,
  md: 16,
  lg: 20,
  xl: 24,
  xxl: 32,
  xxxl: 48,
} as const;

/** Screen edge padding, the same on every screen. */
export const screenPadding = spacing.lg;
