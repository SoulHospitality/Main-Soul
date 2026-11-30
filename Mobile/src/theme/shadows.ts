/** Offset + soft blur, ink-tinted. Elevation is declared once: a surface uses a shadow or a border, never both. */
export const shadows = {
  card: '0 1px 2px rgba(12, 36, 64, 0.06), 0 2px 8px rgba(12, 36, 64, 0.04)',
  raised: '0 6px 16px rgba(12, 36, 64, 0.10)',
  overlay: '0 12px 32px rgba(12, 36, 64, 0.18)',
} as const;
