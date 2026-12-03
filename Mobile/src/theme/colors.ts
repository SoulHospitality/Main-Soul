/**
 * The website's brand palette (Client/tailwind.config.js `soul.*`), fixed light theme. Text pairs are checked for
 * WCAG AA contrast in theme.test.ts. Nothing outside src/theme may use a hex value.
 */
export const colors = {
  // Brand
  primary: '#163d68', // soul blue: primary actions, active tab
  primaryPressed: '#0f2c4d', // soul blue-dark
  onPrimary: '#ffffff',
  accent: '#83a0e1', // soul vista: highlights on dark surfaces only (fails contrast as text on light)

  // Surfaces
  page: '#f8f8f7', // soul paper: screen background
  surface: '#ffffff', // cards, inputs, sheets
  surfaceMuted: '#f3f3f1', // soul ivory: grouped backgrounds, skeletons
  surfaceSelected: '#edf1f7', // soul blue-50: selected rows, staff chrome
  scrim: 'rgba(12, 36, 64, 0.48)', // ink at 48%: behind dialogs

  // Text
  text: '#0c2440', // soul ink
  textSecondary: '#52677e', // soul muted
  placeholder: '#5f7287', // muted, lifted to keep 4.5:1 on white
  textInverse: '#ffffff',

  // Lines
  border: 'rgba(22, 61, 104, 0.16)',
  line: 'rgba(22, 61, 104, 0.12)', // soul line: the website's hairlines between list rows
  sand: '#ecedee', // soul sand: photo placeholders
  whatsapp: '#128c4b', // WhatsApp green, only on the WhatsApp buttons
  star: '#d4a017', // review stars, as on the website
  borderStrong: 'rgba(22, 61, 104, 0.32)',
  focus: '#163d68',

  // Status: text colour + tint background, each pair ≥ 4.5:1
  success: '#17663f',
  successTint: '#e3f2ea',
  warning: '#8a4b00',
  warningTint: '#fbefdc',
  danger: '#a3241b',
  dangerTint: '#fbe6e4',
  info: '#163d68',
  infoTint: '#edf1f7',
  neutral: '#52677e',
  neutralTint: '#eef0f2',

  // Staff chrome: the deep-navy band behind dashboards and hero summaries.
  band: '#0f2c4d',
  onBand: '#ffffff',
  onBandSoft: 'rgba(255, 255, 255, 0.72)',
} as const;

export type ColorToken = keyof typeof colors;

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

function luminance(hex: string): number {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m?.[1]) throw new Error(`contrastRatio needs #rrggbb, got ${hex}`);
  const n = parseInt(m[1], 16);
  return 0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255);
}

/** WCAG contrast ratio between two opaque #rrggbb colours. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}
