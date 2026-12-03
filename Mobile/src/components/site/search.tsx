import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { create } from 'zustand';
import { useCatalog } from '@/api/guest-queries';
import { todayInCairo } from '@/booking/stay';
import { Chip, DateRangeCalendar, Stepper } from '@/components/guest';
import { AppText, Icon, Modal } from '@/components/ui';
import { useFormat } from '@/i18n';
import { useSiteT } from '@/i18n/site';
import { colors, fonts, radii, shadows, spacing } from '@/theme';
import { GButton } from './editorial';

/**
 * What the guest is looking for (destination, project, dates, guests), shared by the Home search panel, the
 * properties list and the booking steps, like the website's search query string. Only filters: the server still
 * answers availability and prices.
 */
export interface StaySearch {
  destination?: string;
  project?: string;
  checkin?: string;
  checkout?: string;
  guests: number;
}
interface SearchStore extends StaySearch {
  set: (next: Partial<StaySearch>) => void;
  clear: () => void;
}
export const useStaySearch = create<SearchStore>()((set) => ({
  guests: 1,
  set: (next) => set(next),
  clear: () => set({ destination: undefined, project: undefined, checkin: undefined, checkout: undefined, guests: 1 }),
}));

/** The website's hero search capsule (HeroSearch.jsx), as a glass panel; every field opens the search sheet. */
export function HeroSearchPanel({ onSearch }: { onSearch: () => void }) {
  const st = useSiteT();
  const f = useFormat();
  const s = useStaySearch();
  const [open, setOpen] = useState(false);
  const where = s.project || s.destination;
  const field = (label: string, value: string, placeholder: boolean) => (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label}: ${value}`} onPress={() => setOpen(true)} style={styles.field}>
      <AppText variant="index" style={styles.fieldLabel}>
        {label}
      </AppText>
      <AppText variant="body" numberOfLines={1} style={[styles.fieldValue, placeholder && { color: 'rgba(255,255,255,0.75)' }]}>
        {value}
      </AppText>
    </Pressable>
  );
  return (
    <View style={styles.panel}>
      {field(st('home.project'), where || st('home.whichProject'), !where)}
      <View style={styles.dates}>
        <View style={styles.flex}>{field(st('home.arrive'), s.checkin ? f.date(s.checkin) : st('common.selectDate'), !s.checkin)}</View>
        <View style={styles.flex}>{field(st('home.depart'), s.checkout ? f.date(s.checkout) : st('common.selectDate'), !s.checkout)}</View>
      </View>
      {field(st('home.searchGuests'), `${s.guests} ${st('home.searchGuests')}`, false)}
      <Pressable accessibilityRole="button" accessibilityLabel={st('home.searchStays')} onPress={onSearch} style={({ pressed }) => [styles.searchBtn, pressed && { opacity: 0.9 }]}>
        <View style={styles.searchDot}>
          <Icon name="search" size={15} color={colors.onPrimary} />
        </View>
        <AppText variant="label" style={styles.searchText}>
          {st('home.searchStays')}
        </AppText>
      </Pressable>
      <SearchSheet visible={open} onClose={() => setOpen(false)} onSearch={() => (setOpen(false), onSearch())} />
    </View>
  );
}

/** The properties page's search pill (MobileSearchPill): "Anywhere · 1 guests" over "Any dates". */
export function SearchPill({ onPress }: { onPress: () => void }) {
  const st = useSiteT();
  const f = useFormat();
  const s = useStaySearch();
  const where = s.project || s.destination || st('search.anywhere');
  const dates = s.checkin && s.checkout ? `${f.date(s.checkin)} – ${f.date(s.checkout)}` : st('search.anyDates');
  return (
    <Pressable accessibilityRole="search" accessibilityLabel={`${where} · ${st('home.guestsLower', { count: s.guests })}, ${dates}`} onPress={onPress} style={({ pressed }) => [styles.pill, pressed && { opacity: 0.92 }]}>
      <View style={styles.pillDot}>
        <Icon name="search" size={16} color={colors.onPrimary} />
      </View>
      <View style={styles.flex}>
        <AppText numberOfLines={1} style={styles.pillTitle}>{`${where} · ${st('home.guestsLower', { count: s.guests })}`}</AppText>
        <AppText variant="caption" numberOfLines={1} style={styles.pillSub}>
          {dates}
        </AppText>
      </View>
    </Pressable>
  );
}

/** Destination, dates and guests in one sheet; "Search Properties" applies them. */
export function SearchSheet({ visible, onClose, onSearch }: { visible: boolean; onClose: () => void; onSearch: () => void }) {
  const st = useSiteT();
  const s = useStaySearch();
  const catalog = useCatalog();
  const today = todayInCairo();
  const [month, setMonth] = useState(() => (s.checkin ?? today).slice(0, 7));
  const moveMonth = (delta: number) => {
    const [y, m] = month.split('-').map(Number) as [number, number];
    const d = new Date(Date.UTC(y, m - 1 + delta, 1));
    setMonth(`${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`);
  };
  const destinations = catalog.data?.destinations ?? [];
  const projects = s.destination ? (catalog.data?.projectsByDestination[s.destination] ?? []) : [];
  return (
    <Modal visible={visible} title={st('search.findStay')} onClose={onClose}>
      <ScrollView style={styles.sheet} contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
        <AppText variant="index">{st('search.destination')}</AppText>
        <View style={styles.chips}>
          <Chip label={st('home.anyProject')} selected={!s.destination} onPress={() => s.set({ destination: undefined, project: undefined })} />
          {destinations.map((d) => (
            <Chip key={d} label={d} selected={s.destination === d} onPress={() => s.set({ destination: d, project: undefined })} />
          ))}
        </View>
        {projects.length > 1 ? (
          <View style={styles.chips}>
            {projects.map((p) => (
              <Chip key={p} label={p} selected={s.project === p} onPress={() => s.set({ project: s.project === p ? undefined : p })} />
            ))}
          </View>
        ) : null}
        <AppText variant="index">{`${st('home.arrive')} · ${st('home.depart')}`}</AppText>
        <DateRangeCalendar
          month={month}
          today={today}
          blocked={EMPTY}
          checkin={s.checkin ?? null}
          checkout={s.checkout ?? null}
          onChange={({ checkin, checkout }) => s.set({ checkin: checkin ?? undefined, checkout: checkout ?? undefined })}
          onMonthChange={moveMonth}
        />
        <Stepper label={st('home.searchGuests')} value={s.guests} min={1} max={16} onChange={(n) => s.set({ guests: n })} />
        <View style={styles.sheetActions}>
          <Pressable accessibilityRole="button" onPress={s.clear} style={styles.clear}>
            <AppText variant="label" style={{ color: colors.primary }}>
              {st('search.clearFilters')}
            </AppText>
          </Pressable>
          <GButton title={st('home.searchStays')} onPress={onSearch} icon="search" />
        </View>
      </ScrollView>
    </Modal>
  );
}

const EMPTY = new Set<string>();

const styles = StyleSheet.create({
  flex: { flex: 1 },
  panel: { borderRadius: 26, borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)', backgroundColor: 'rgba(12,36,64,0.28)', padding: spacing.xs, gap: 2 },
  dates: { flexDirection: 'row' },
  field: { paddingHorizontal: spacing.lg - 4, paddingVertical: spacing.sm, gap: 4 },
  fieldLabel: { color: 'rgba(255,255,255,0.85)' },
  fieldValue: { color: colors.onBand, fontSize: 15 },
  searchBtn: { marginTop: spacing.xs, minHeight: 56, borderRadius: 18, backgroundColor: colors.surface, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
  searchDot: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  searchText: { color: colors.primary, fontFamily: fonts.semibold, letterSpacing: 0.3 },
  pill: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 62, borderRadius: radii.full, backgroundColor: colors.surface, paddingLeft: 12, paddingRight: spacing.lg, boxShadow: shadows.raised },
  pillDot: { width: 40, height: 40, borderRadius: 20, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  pillTitle: { fontFamily: fonts.semibold, fontSize: 14, color: colors.primary },
  pillSub: { color: colors.textSecondary, fontFamily: fonts.regular },
  sheet: { maxHeight: 620 },
  sheetBody: { gap: spacing.md, paddingBottom: spacing.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  sheetActions: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: spacing.md, marginTop: spacing.xs },
  clear: { minHeight: 44, justifyContent: 'center' },
});
