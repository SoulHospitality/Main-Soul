import { ROLE_LABELS } from '@pms/permissions';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, RefreshControl, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { api } from '@/api/client';
import { toApiError } from '@/api/errors';
import { useSession } from '@/auth/session-store';
import { PageHead, PillTabs, PmsBadge, PmsButton, PmsCard } from '@/components/pms/kit';
import { AppText, ConfirmationDialog, SearchInput, TextInput } from '@/components/ui';
import { canWritePage } from '@/pms/access';
import { pmsColors, pmsFonts, usePmsTheme } from '@/theme/pms';
import { FormNotice } from '../auth/form';
import { Field, ListRow, LoadError, NoAccess, PageGate, SkeletonRows, StackScreen } from './shared';

/** The fields of a staff account the app shows (no salary: that stays with HR on the website's rules). */
interface StaffAccount {
  id: number;
  username: string | null;
  email: string | null;
  full_name: string | null;
  role: string;
  is_active: number | boolean;
  staff_code: string | null;
  shift_start?: string | null;
  shift_end?: string | null;
  days_off?: string[] | null;
  pay_basis?: string | null;
  weekly_hours?: number | string | null;
  leave_casual_days?: number | null;
  leave_annual_days?: number | null;
  hire_date?: string | null;
  last_login_at?: string | null;
  created_at?: string | null;
}

const roleLabel = (r: string) => (ROLE_LABELS as Record<string, string>)[r] ?? r;
const hm = (t?: string | null) => (t ? String(t).slice(0, 5) : '');
const active = (u: StaffAccount) => u.is_active === true || Number(u.is_active) === 1;

function useAccounts() {
  return useQuery({ queryKey: ['pms', 'users', 'accounts'], queryFn: async () => (await api.get<StaffAccount[]>('/pms/users')).data ?? [] });
}

/** User management (website /admin/users): everyone with a staff account, search and filters, open to edit. */
export function StaffUsers() {
  const router = useRouter();
  const theme = usePmsTheme();
  const q = useAccounts();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<'active' | 'inactive' | 'all'>('active');
  const term = search.trim().toLowerCase();
  const list = useMemo(
    () =>
      (q.data ?? [])
        .filter((u) => u.role !== 'owner')
        .filter((u) => (status === 'all' ? true : status === 'active' ? active(u) : !active(u)))
        .filter((u) => !term || [u.full_name, u.username, u.email, u.staff_code, roleLabel(u.role)].join(' ').toLowerCase().includes(term))
        .sort((a, b) => String(a.full_name ?? a.username).localeCompare(String(b.full_name ?? b.username))),
    [q.data, status, term]
  );
  const counts = { active: (q.data ?? []).filter((u) => u.role !== 'owner' && active(u)).length, inactive: (q.data ?? []).filter((u) => u.role !== 'owner' && !active(u)).length };
  return (
    <StackScreen title="User Management">
      <PageGate pages={['users']} what="User management">
        <FlatList
          data={list}
          keyExtractor={(u) => String(u.id)}
          contentContainerStyle={styles.list}
          ItemSeparatorComponent={() => <View style={styles.gap} />}
          refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} tintColor={theme.accent} />}
          ListHeaderComponent={
            <View style={styles.header}>
              <PageHead eyebrow="HR" title="User Management" subtitle={q.data ? `${counts.active} active · ${counts.inactive} inactive` : undefined} />
              <SearchInput value={search} onChangeText={setSearch} placeholder="Name, username, email or Staff ID" />
              <PillTabs
                items={[
                  { key: 'active', label: 'Active', count: counts.active },
                  { key: 'inactive', label: 'Inactive', count: counts.inactive },
                  { key: 'all', label: 'All' },
                ]}
                value={status}
                onChange={setStatus}
              />
            </View>
          }
          ListEmptyComponent={q.isLoading ? <SkeletonRows /> : q.error ? <LoadError error={q.error} what="users" onRetry={() => void q.refetch()} /> : <AppText variant="secondary">No users match.</AppText>}
          renderItem={({ item }) => (
            <ListRow
              avatar={item.full_name || item.username || 'Staff'}
              title={item.full_name || item.username || `User #${item.id}`}
              subtitle={[roleLabel(item.role), item.staff_code ? `ID ${item.staff_code}` : null, item.email].filter(Boolean).join(' · ')}
              badge={active(item) ? null : { tone: 'neutral', label: 'Inactive' }}
              onPress={() => router.push(`/staff/users/${item.id}`)}
            />
          )}
        />
      </PageGate>
    </StackScreen>
  );
}

/** One staff account: details, and (with write access) name, email, shift and active status, password reset. */
export function StaffUserDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const user = useSession((s) => s.staffUser);
  const q = useAccounts();
  const u = q.data?.find((x) => String(x.id) === String(id));
  return (
    <StackScreen title={u?.full_name || 'User'}>
      <PageGate pages={['users']} what="User management">
        {q.isLoading ? <SkeletonRows /> : q.error ? <LoadError error={q.error} what="this user" onRetry={() => void q.refetch()} /> : !u ? <NoAccess what="this user" /> : <AccountEditor key={u.id} u={u} canEdit={canWritePage(user, 'users') && u.id !== user?.id} />}
      </PageGate>
    </StackScreen>
  );
}

function AccountEditor({ u, canEdit }: { u: StaffAccount; canEdit: boolean }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ full_name: u.full_name ?? '', email: u.email ?? '', shift_start: hm(u.shift_start), shift_end: hm(u.shift_end), is_active: active(u) });
  const [problem, setProblem] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [tempPassword, setTempPassword] = useState<string | null>(null);
  const time = /^([01]\d|2[0-3]):[0-5]\d$/;

  const save = useMutation({
    mutationFn: async () => (await api.patch(`/pms/users/${u.id}`, { full_name: form.full_name.trim(), email: form.email.trim(), is_active: form.is_active ? 1 : 0, shift_start: form.shift_start, shift_end: form.shift_end })).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['pms', 'users'] }),
  });
  const reset = useMutation({
    mutationFn: async () => (await api.put<{ temporaryPassword?: string }>(`/pms/users/${u.id}/reset-password`, {})).data,
    onSuccess: (d) => setTempPassword(d?.temporaryPassword ?? ''),
  });

  const submit = () => {
    if (!form.full_name.trim()) return setProblem('Enter the full name');
    if (form.shift_start && !time.test(form.shift_start)) return setProblem('Shift start as HH:MM');
    if (form.shift_end && !time.test(form.shift_end)) return setProblem('Shift end as HH:MM');
    if (form.shift_start && form.shift_end && form.shift_end <= form.shift_start) return setProblem('The shift must end after it starts');
    setProblem(null);
    save.mutate();
  };

  return (
    <ScrollView contentContainerStyle={styles.detail} keyboardShouldPersistTaps="handled">
      <PmsCard>
        <View style={styles.badges}>
          <PmsBadge label={roleLabel(u.role)} tone="indigo" />
          <PmsBadge label={active(u) ? 'Active' : 'Inactive'} tone={active(u) ? 'green' : 'slate'} />
        </View>
        <Field name="Username" value={u.username} selectable />
        <Field name="Staff ID" value={u.staff_code} selectable />
        <Field name="Hiring date" value={hireDate(u.hire_date)} />
        <Field name="Shift" value={u.shift_start ? `${hm(u.shift_start)}–${hm(u.shift_end)}` : null} />
        <Field name="Paid by" value={u.pay_basis === 'weekly_hours' ? `Hours per week (${u.weekly_hours ?? '—'} h)` : 'Shift'} />
        <Field name="Days off" value={u.days_off?.length ? u.days_off.join(', ') : null} />
        <Field name="Casual leave" value={u.leave_casual_days != null ? `${u.leave_casual_days} days` : null} />
        <Field name="Annual leave" value={u.leave_annual_days != null ? `${u.leave_annual_days} days` : null} />
      </PmsCard>

      {canEdit ? (
        <PmsCard style={styles.form}>
          <AppText style={styles.cardTitle}>Edit</AppText>
          <TextInput label="Full name" value={form.full_name} onChangeText={(v) => setForm((f) => ({ ...f, full_name: v }))} />
          <TextInput label="Email" value={form.email} onChangeText={(v) => setForm((f) => ({ ...f, email: v }))} keyboardType="email-address" autoCapitalize="none" />
          <View style={styles.row}>
            <View style={styles.flex}>
              <TextInput label="Shift start (HH:MM)" value={form.shift_start} onChangeText={(v) => setForm((f) => ({ ...f, shift_start: v }))} keyboardType="numbers-and-punctuation" />
            </View>
            <View style={styles.flex}>
              <TextInput label="Shift end (HH:MM)" value={form.shift_end} onChangeText={(v) => setForm((f) => ({ ...f, shift_end: v }))} keyboardType="numbers-and-punctuation" />
            </View>
          </View>
          <View style={styles.switchRow}>
            <AppText variant="bodyStrong" style={styles.flex}>
              Active account
            </AppText>
            <Switch value={form.is_active} onValueChange={(v) => setForm((f) => ({ ...f, is_active: v }))} />
          </View>
          {problem ? <FormNotice tone="danger" text={problem} /> : null}
          {save.error ? <FormNotice tone="danger" text={toApiError(save.error).message} /> : null}
          {save.isSuccess ? <FormNotice tone="info" text="Saved." /> : null}
          <PmsButton title="Save changes" icon="checkmark" loading={save.isPending} onPress={submit} />
        </PmsCard>
      ) : null}

      {canEdit ? (
        <PmsCard style={styles.form}>
          <AppText style={styles.cardTitle}>Password</AppText>
          <AppText variant="secondary">Sets a temporary password; they choose a new one at their next sign-in.</AppText>
          {tempPassword ? <FormNotice tone="info" text={tempPassword ? `Temporary password: ${tempPassword} (shown once)` : 'Password reset.'} /> : null}
          {reset.error ? <FormNotice tone="danger" text={toApiError(reset.error).message} /> : null}
          <PmsButton title="Reset password" icon="key-outline" variant="secondary" loading={reset.isPending} onPress={() => setConfirmReset(true)} />
        </PmsCard>
      ) : null}

      <ConfirmationDialog
        visible={confirmReset}
        title="Reset password?"
        message={`${u.full_name || u.username} will need the temporary password to sign in.`}
        confirmLabel="Reset"
        cancelLabel="Cancel"
        onConfirm={() => {
          setConfirmReset(false);
          reset.mutate();
        }}
        onCancel={() => setConfirmReset(false)}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { padding: 16, paddingBottom: 48 },
  header: { gap: 12, paddingBottom: 12 },
  gap: { height: 8 },
  detail: { padding: 16, gap: 12, paddingBottom: 48 },
  badges: { flexDirection: 'row', gap: 8, marginBottom: 6 },
  form: { gap: 12 },
  cardTitle: { fontFamily: pmsFonts.semibold, fontSize: 17, color: pmsColors.ink },
  row: { flexDirection: 'row', gap: 10 },
  switchRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
});

/** A calendar date ('YYYY-MM-DD') shown as e.g. "1 Mar 2025", without a time-zone shift. */
function hireDate(d: string | null | undefined): string | null {
  const [y, m, day] = String(d ?? '').slice(0, 10).split('-').map(Number);
  if (!y || !m || !day) return null;
  return `${day} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][m - 1]} ${y}`;
}
