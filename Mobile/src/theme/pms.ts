import { getRoleTheme } from '@pms/roleTheme';
import { useSession } from '@/auth/session-store';

/**
 * The website PMS look (Client/src/index.css .pms-shell, Client/src/admin/utils/roleTheme.js), for the staff side
 * of the app. Each role has its own accent and sidebar colours, read from the website's own role theme file.
 */
export const pmsFonts = {
  regular: 'Outfit-Regular',
  medium: 'Outfit-Medium',
  semibold: 'Outfit-SemiBold',
  bold: 'Outfit-Bold',
} as const;

/** Fixed PMS colours (tailwind soul.* and the PMS badge palette). */
export const pmsColors = {
  ink: '#163d68', // soul blue: titles and values
  muted: '#52677e', // soul muted: labels, subtitles
  line: 'rgba(22, 61, 104, 0.12)', // soul line: card borders, dividers
  card: 'rgba(255, 255, 255, 0.92)',
  white: '#ffffff',
  danger: '#fca5a5', // logout on the navy menu
  green: { bg: '#d1fae5', fg: '#065f46', soft: '#ecfdf5', border: '#a7f3d0' },
  amber: { bg: '#fef3c7', fg: '#92400e', soft: '#fffbeb', border: '#fde68a' },
  red: { bg: '#ffe4e6', fg: '#9f1239', soft: '#fff1f2', border: '#fecdd3' },
  sky: { bg: '#e0f2fe', fg: '#075985', soft: '#f0f9ff', border: '#bae6fd' },
  indigo: { bg: '#e0e7ff', fg: '#3730a3', soft: '#eef2ff', border: '#c7d2fe' },
  slate: { bg: '#f1f5f9', fg: '#475569', soft: '#f8fafc', border: '#e2e8f0' },
  violet: { bg: '#ede9fe', fg: '#5b21b6', soft: '#f5f3ff', border: '#ddd6fe' },
} as const;

export type PmsTone = 'green' | 'amber' | 'red' | 'sky' | 'indigo' | 'slate' | 'violet';

export interface PmsTheme {
  id: string;
  eyebrow: string;
  sidebarFrom: string;
  sidebarVia: string;
  sidebarTo: string;
  accent: string;
  accentHover: string;
  accentSoft: string;
  accentText: string;
  surface: string;
  surfaceDeep: string;
  avatarBg: string;
  navGlow: string;
}

/** The signed-in person's PMS theme (CEO orange, reservations desk, operations…), as on the website. */
export function usePmsTheme(): PmsTheme {
  const role = useSession((s) => s.staffUser?.role);
  return getRoleTheme(role) as PmsTheme;
}
