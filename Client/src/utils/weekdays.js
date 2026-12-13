/**
 * Weekday column labels in the page's language, starting on `firstDay` (0 = Sunday, 1 = Monday).
 * `style` is 'narrow' (M, T…) or 'short' (Mon, Tue…). Arabic gets its own letters (ن، ث…), not English ones.
 */
export function weekdayLabels(localeTag = 'en-US', firstDay = 0, style = 'narrow') {
  const sunday = new Date(2024, 0, 7); // a known Sunday
  return Array.from({ length: 7 }, (_, i) => {
    const d = new Date(sunday);
    d.setDate(sunday.getDate() + ((firstDay + i) % 7));
    return d.toLocaleDateString(localeTag, { weekday: style });
  });
}
