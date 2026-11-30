import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as WebBrowser from 'expo-web-browser';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { api } from '@/api/client';
import { toApiError } from '@/api/errors';
import { useSession } from '@/auth/session-store';
import { addDays, todayInCairo } from '@/booking/stay';
import { Section } from '@/components/guest';
import { AppText, Card, ConfirmationDialog, EmptyState, Icon, LoadingIndicator, PrimaryButton, SearchInput, SecondaryButton, StatusBadge, TextInput, type IconName, type Tone } from '@/components/ui';
import { env } from '@/config/env';
import { canOpenPage, MOBILE_MODULES, type ModuleKey } from '@/pms/access';
import { HIDDEN_FIELD, RECORD_PAGES, recordPagesFor, rowsOf, websiteOnlyFor, type RecordAction, type RecordPage, type Row } from '@/pms/records';
import { colors, radii, screenPadding, sizes, spacing } from '@/theme';
import { Field, fullDay, label, ListRow, LoadError, NoAccess, PageGate, SkeletonRows, StackScreen } from './shared';

const TONE: Record<string, Tone> = {
  open: 'warning', pending: 'warning', held: 'warning', called: 'info', done: 'success', resolved: 'success', signed: 'success', confirmed: 'success',
  approved: 'success', paid: 'success', granted: 'success', rejected: 'danger', denied: 'danger', cancelled: 'danger', unpaid: 'warning', auto: 'neutral',
};
const badgeOf = (st: string | null | undefined) => (st ? { tone: TONE[st] ?? 'neutral', label: label(st) } : null);
const openWebsite = (path: string) => WebBrowser.openBrowserAsync(`${env.apiUrl}/admin/${path}`).catch(() => {});
const idOf = (p: RecordPage, r: Row) => (p.idOf ? p.idOf(r) : String(r.id ?? ''));

/** Native screens that belong to a module hub, besides the record pages. */
const NATIVE: { module: ModuleKey; page: string; title: string; icon: IconName; href: Href }[] = [
  { module: 'crm', page: 'inbox', title: 'Live inbox', icon: 'chatbubbles-outline', href: '/staff/inbox' },
  { module: 'crm', page: 'leads', title: 'Leads & pipeline', icon: 'people-outline', href: '/staff/crm' },
  { module: 'inventory', page: 'units', title: 'Units', icon: 'business-outline', href: '/staff/inventory' },
  { module: 'bookings', page: 'reservations', title: 'Reservations', icon: 'calendar-outline', href: '/staff/bookings' },
  { module: 'bookings', page: 'schedule', title: 'Schedule', icon: 'grid-outline', href: '/staff/schedule' },
  { module: 'operations', page: 'ops_checkins', title: 'Today: check-ins, check-outs, cleaning', icon: 'construct-outline', href: '/staff/operations' },
  { module: 'operations', page: 'hk_today', title: 'Today: cleaning', icon: 'sparkles-outline', href: '/staff/operations' },
];

// ---------------- Module hub: every page of a website section ----------------

export function StaffSection() {
  const { module } = useLocalSearchParams<{ module: string }>();
  const mod = MOBILE_MODULES.find((m) => m.key === module);
  return (
    <StackScreen title={mod?.label ?? 'Not found'}>
      {mod ? (
        <PageGate pages={mod.pages} what={mod.label}>
          <SectionLinks module={mod.key} />
        </PageGate>
      ) : (
        <NoAccess what="this page" />
      )}
    </StackScreen>
  );
}

/** The list of pages in a section that this person may open (also embedded at the bottom of tab screens). */
export function SectionLinks({ module, exclude, embedded }: { module: ModuleKey; exclude?: string; embedded?: boolean }) {
  const router = useRouter();
  const user = useSession((s) => s.staffUser);
  const seen = new Set<string>();
  const native = NATIVE.filter((n) => n.module === module && canOpenPage(user, n.page) && String(n.href) !== exclude && !seen.has(String(n.href)) && seen.add(String(n.href)));
  const records = recordPagesFor(user, module);
  const web = websiteOnlyFor(user, module);
  const rows = [
    ...native.map((n) => ({ key: String(n.href), title: n.title, icon: n.icon, onPress: () => router.push(n.href) })),
    ...records.map((p) => ({ key: p.key, title: p.title, icon: p.icon, onPress: () => router.push(`/staff/records/${p.key}`) })),
  ];
  if (!rows.length && !web.length) return null;
  const body = (
    <>
      {rows.length ? (
        <View style={styles.group}>
          {rows.map((r, i) => (
            <Pressable key={r.key} accessibilityRole="button" accessibilityLabel={r.title} onPress={r.onPress} style={({ pressed }) => [styles.item, i > 0 && styles.divider, pressed && styles.pressed]}>
              <Icon name={r.icon} color={colors.primary} />
              <AppText variant="bodyStrong" style={styles.flex}>
                {r.title}
              </AppText>
              <Icon name="chevron-forward" size={sizes.iconSm} color={colors.textSecondary} />
            </Pressable>
          ))}
        </View>
      ) : null}
      {web.length ? (
        <Section title="On the website">
          <View style={styles.group}>
            {web.map((w, i) => (
              <Pressable key={w.path} accessibilityRole="link" accessibilityLabel={w.title} onPress={() => void openWebsite(w.path)} style={({ pressed }) => [styles.item, i > 0 && styles.divider, pressed && styles.pressed]}>
                <Icon name={w.icon} color={colors.primary} />
                <View style={styles.flex}>
                  <AppText variant="bodyStrong">{w.title}</AppText>
                  <AppText variant="caption">{w.why}</AppText>
                </View>
                <Icon name="open-outline" size={sizes.iconSm} color={colors.textSecondary} />
              </Pressable>
            ))}
          </View>
        </Section>
      ) : null}
    </>
  );
  if (embedded) return <View style={styles.embedded}>{body}</View>;
  return <ScrollView contentContainerStyle={styles.detail}>{body}</ScrollView>;
}

// ---------------- Record list / detail ----------------

function useRecordPage() {
  const { key } = useLocalSearchParams<{ key: string }>();
  return RECORD_PAGES.find((p) => p.key === key);
}

function useRecords(p: RecordPage | undefined) {
  const enabled = useSession((s) => !!p && canOpenPage(s.staffUser, p.page));
  return useQuery({
    queryKey: ['pms', 'records', p?.key],
    queryFn: async () => {
      const { data } = await api.get(p!.path, { params: p!.params });
      return p!.object ? data : rowsOf(data);
    },
    enabled,
  });
}

export function StaffRecords() {
  const p = useRecordPage();
  if (!p) {
    return (
      <StackScreen title="Not found">
        <NoAccess what="this page" />
      </StackScreen>
    );
  }
  return (
    <StackScreen title={p.title}>
      <PageGate pages={[p.page]} what={p.title}>
        {p.object ? <ObjectView p={p} /> : <RecordList p={p} />}
      </PageGate>
    </StackScreen>
  );
}

function RecordList({ p }: { p: RecordPage }) {
  const router = useRouter();
  const q = useRecords(p);
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const rows = useMemo(() => ((q.data as Row[] | undefined) ?? []).filter((r) => !term || JSON.stringify(r).toLowerCase().includes(term)), [q.data, term]);
  return (
    <FlatList
      data={rows}
      keyExtractor={(r, i) => idOf(p, r) || String(i)}
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      initialNumToRender={15}
      ItemSeparatorComponent={() => <View style={styles.sep} />}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.primary} />}
      ListHeaderComponent={
        <View style={styles.header}>
          <SearchInput value={search} onChangeText={setSearch} placeholder={`Search ${p.title.toLowerCase()}`} />
          {q.data ? <AppText variant="secondary">{rows.length === 1 ? '1 record' : `${rows.length} records`}</AppText> : null}
        </View>
      }
      ListEmptyComponent={q.isLoading ? <SkeletonRows /> : q.error ? <LoadError error={q.error} what={p.title.toLowerCase()} onRetry={() => void q.refetch()} /> : <EmptyState icon={p.icon} title="Nothing here" />}
      ListFooterComponent={<WebLink p={p} />}
      renderItem={({ item }) => (
        <ListRow title={p.title_(item) || '—'} subtitle={p.subtitle(item)} badge={badgeOf(p.status?.(item))} onPress={idOf(p, item) ? () => router.push(`/staff/records/${p.key}/${encodeURIComponent(idOf(p, item))}`) : undefined} />
      )}
    />
  );
}

function WebLink({ p }: { p: RecordPage }) {
  return (
    <View style={styles.webLink}>
      <SecondaryButton title="Open on the website" icon="open-outline" onPress={() => void openWebsite(p.web)} />
      <AppText variant="caption">For the full desktop tools of this page.</AppText>
    </View>
  );
}

/** Every plain field of a record, labelled; nested lists show as counts. Sensitive names are never shown. */
export function recordFields(r: Row): [string, string][] {
  const out: [string, string][] = [];
  for (const [k, v] of Object.entries(r)) {
    if (HIDDEN_FIELD.test(k) || v === null || v === undefined || v === '') continue;
    if (Array.isArray(v)) {
      if (v.length && v.every((x) => typeof x !== 'object')) out.push([label(k), v.join(', ')]);
      else if (v.length) out.push([label(k), `${v.length} item${v.length === 1 ? '' : 's'}`]);
      continue;
    }
    if (typeof v === 'object') continue;
    if (typeof v === 'boolean') {
      out.push([label(k), v ? 'Yes' : 'No']);
      continue;
    }
    const text = String(v);
    out.push([label(k), /^\d{4}-\d{2}-\d{2}(T|$)/.test(text) ? (text.length > 10 ? new Date(text).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : fullDay(text)) : text]);
  }
  return out;
}

function ObjectView({ p }: { p: RecordPage }) {
  const q = useRecords(p);
  const data = q.data as Row | undefined;
  const sections = useMemo(() => {
    if (!data || Array.isArray(data)) return [];
    const top = recordFields(data);
    const nested = Object.entries(data).filter(([k, v]) => v && typeof v === 'object' && !Array.isArray(v) && !HIDDEN_FIELD.test(k)) as [string, Row][];
    return [{ title: 'Summary', fields: top }, ...nested.map(([k, v]) => ({ title: label(k), fields: recordFields(v) }))].filter((s) => s.fields.length);
  }, [data]);
  return (
    <ScrollView contentContainerStyle={styles.detail} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.primary} />}>
      {q.isLoading ? <LoadingIndicator label="Loading" /> : q.error ? <LoadError error={q.error} what={p.title.toLowerCase()} onRetry={() => void q.refetch()} /> : null}
      {sections.map((s) => (
        <Section key={s.title} title={s.title}>
          <Card>
            {s.fields.map(([k, v]) => (
              <Field key={k} name={k} value={v} />
            ))}
          </Card>
        </Section>
      ))}
      <WebLink p={p} />
    </ScrollView>
  );
}

export function StaffRecord() {
  const p = useRecordPage();
  const { id } = useLocalSearchParams<{ id: string }>();
  if (!p) {
    return (
      <StackScreen title="Not found">
        <NoAccess what="this page" />
      </StackScreen>
    );
  }
  return (
    <StackScreen title={p.title}>
      <PageGate pages={[p.page]} what={p.title}>
        <RecordDetail p={p} id={decodeURIComponent(String(id))} />
      </PageGate>
    </StackScreen>
  );
}

function RecordDetail({ p, id }: { p: RecordPage; id: string }) {
  const user = useSession((s) => s.staffUser);
  const qc = useQueryClient();
  const q = useRecords(p);
  const r = ((q.data as Row[] | undefined) ?? []).find((x) => idOf(p, x) === id);
  const [pending, setPending] = useState<RecordAction | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [text, setText] = useState('');
  const run = useMutation({
    mutationFn: async (a: RecordAction) => {
      const req = a.request(r!, text.trim());
      await api[req.method](req.url, req.body);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: ['pms', 'records', p.key] }),
  });
  if (!r) return q.isLoading ? <LoadingIndicator label="Loading" /> : q.error ? <LoadError error={q.error} what={p.title.toLowerCase()} onRetry={() => void q.refetch()} /> : <EmptyState icon="help-circle-outline" title="Not found" message="It may have changed. Go back and refresh." />;
  const actions = (p.actions ?? []).filter((a) => a.when(r, user));
  const status = badgeOf(p.status?.(r));
  const close = () => {
    setPending(null);
    setConfirming(false);
    setText('');
  };
  return (
    <ScrollView contentContainerStyle={styles.detail} keyboardShouldPersistTaps="handled">
      <AppText variant="title" selectable>
        {p.title_(r) || '—'}
      </AppText>
      {status ? <StatusBadge tone={status.tone} label={status.label} /> : null}
      <Card>
        {recordFields(r).map(([k, v]) => (
          <Field key={k} name={k} value={v} selectable />
        ))}
      </Card>
      {run.error ? (
        <AppText variant="secondary" style={styles.error} accessibilityRole="alert">
          {toApiError(run.error).message}
        </AppText>
      ) : null}
      {pending?.input ? (
        <Card>
          <TextInput label={pending.input.label} value={text} onChangeText={setText} multiline maxLength={2000} />
          <PrimaryButton title={pending.label} disabled={!!pending.input.required && !text.trim()} onPress={() => setConfirming(true)} />
          <SecondaryButton title="Cancel" onPress={close} />
        </Card>
      ) : (
        actions.map((a) => <SecondaryButton key={a.key} title={a.label} loading={run.isPending && pending?.key === a.key} onPress={() => (setPending(a), setConfirming(!a.input))} />)
      )}
      <WebLink p={p} />
      <ConfirmationDialog
        visible={!!pending && confirming}
        title={pending?.confirm(r) ?? ''}
        confirmLabel={pending?.label ?? 'OK'}
        destructive={pending?.destructive}
        busy={run.isPending}
        onConfirm={() => {
          if (!pending || run.isPending) return;
          run.mutate(pending, { onSuccess: close, onError: () => setConfirming(false) });
        }}
        onCancel={() => (pending?.input ? setConfirming(false) : close())}
      />
    </ScrollView>
  );
}

// ---------------- Schedule: who is in each unit on a day ----------------

interface ScheduleData {
  units: { id: string; title?: string | null; unit_number?: string | null; project?: string | null; compound?: string | null }[];
  reservations: { id: number; unit_id: string; guest_name?: string | null; check_in: string; check_out: string; status?: string | null; source?: string; in_scope?: boolean }[];
}

export function StaffSchedule() {
  return (
    <StackScreen title="Schedule">
      <PageGate pages={['schedule']} what="the schedule">
        <ScheduleDay />
      </PageGate>
    </StackScreen>
  );
}

function ScheduleDay() {
  const router = useRouter();
  const user = useSession((s) => s.staffUser);
  const [date, setDate] = useState(todayInCairo());
  const [search, setSearch] = useState('');
  const q = useQuery({
    queryKey: ['pms', 'schedule', date],
    queryFn: async () => (await api.get<ScheduleData>('/pms/reservations/schedule', { params: { from: date, to: addDays(date, 1) } })).data,
    enabled: canOpenPage(user, 'schedule'),
  });
  const term = search.trim().toLowerCase();
  const rows = (q.data?.units ?? [])
    .map((u) => ({
      u,
      stay: (q.data?.reservations ?? []).find((r) => r.unit_id === u.id && r.status !== 'cancelled' && String(r.check_in).slice(0, 10) <= date && String(r.check_out).slice(0, 10) > date),
    }))
    .filter(({ u, stay }) => !term || [u.unit_number, u.title, u.project, u.compound, stay?.guest_name].join(' ').toLowerCase().includes(term));
  const booked = rows.filter((x) => x.stay).length;
  return (
    <FlatList
      data={rows}
      keyExtractor={(x) => x.u.id}
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      initialNumToRender={15}
      ItemSeparatorComponent={() => <View style={styles.sep} />}
      refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={colors.primary} />}
      ListHeaderComponent={
        <View style={styles.header}>
          <View style={styles.dayRow}>
            <Pressable accessibilityRole="button" accessibilityLabel="Previous day" onPress={() => setDate(addDays(date, -1))} style={styles.dayBtn}>
              <Icon name="chevron-back" color={colors.primary} />
            </Pressable>
            <AppText variant="heading" style={styles.dayLabel}>
              {fullDay(date)}
            </AppText>
            <Pressable accessibilityRole="button" accessibilityLabel="Next day" onPress={() => setDate(addDays(date, 1))} style={styles.dayBtn}>
              <Icon name="chevron-forward" color={colors.primary} />
            </Pressable>
          </View>
          <SearchInput value={search} onChangeText={setSearch} placeholder="Unit, project or guest" />
          {q.data ? <AppText variant="secondary">{`${booked} of ${rows.length} units booked this night`}</AppText> : null}
        </View>
      }
      ListEmptyComponent={q.isLoading ? <SkeletonRows /> : q.error ? <LoadError error={q.error} what="the schedule" onRetry={() => void q.refetch()} /> : <EmptyState icon="grid-outline" title="No units" />}
      renderItem={({ item: { u, stay } }) => (
        <ListRow
          title={[u.unit_number, u.title].filter(Boolean).join(' · ') || 'Unit'}
          subtitle={stay ? `${stay.guest_name ?? 'Booked'} · ${fullDay(stay.check_in)} → ${fullDay(stay.check_out)}` : u.project || u.compound || ''}
          badge={stay ? { tone: 'info', label: label(stay.status ?? 'booked') } : { tone: 'success', label: 'Free' }}
          onPress={stay && stay.source === 'pms' && stay.in_scope !== false && canOpenPage(user, 'reservations') ? () => router.push(`/staff/bookings/${stay.id}`) : undefined}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  detail: { padding: screenPadding, gap: spacing.md, paddingBottom: spacing.xxxl },
  list: { paddingHorizontal: screenPadding, paddingBottom: spacing.xxxl },
  header: { gap: spacing.sm, paddingVertical: spacing.sm },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  group: { backgroundColor: colors.surface, borderRadius: radii.lg, borderCurve: 'continuous', overflow: 'hidden' },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: sizes.controlHeight, paddingHorizontal: spacing.md, paddingVertical: spacing.xs },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.surfaceSelected },
  embedded: { gap: spacing.md, paddingVertical: spacing.lg },
  webLink: { gap: spacing.xxs, paddingVertical: spacing.lg },
  error: { color: colors.danger },
  dayRow: { flexDirection: 'row', alignItems: 'center' },
  dayBtn: { minWidth: sizes.touchTarget, minHeight: sizes.touchTarget, alignItems: 'center', justifyContent: 'center' },
  dayLabel: { flex: 1, textAlign: 'center' },
});
