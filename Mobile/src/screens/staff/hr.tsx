import * as WebBrowser from 'expo-web-browser';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import { useMemo, useState } from 'react';
import { FlatList, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { LEAVE_TYPES, type LeaveType, type NewRequest, type RequestKind, type StaffRequest } from '@/api/endpoints/pms-week4';
import { toApiError } from '@/api/errors';
import { useAttendance, useCreateRequest, useEmployees, useMyLeave, usePayslip, useRequests, useReviewRequest } from '@/api/week4-queries';
import { useSession } from '@/auth/session-store';
import { addDays, todayInCairo } from '@/booking/stay';
import { Chip, Section } from '@/components/guest';
import { AppText, Card, ConfirmationDialog, EmptyState, Icon, LoadingIndicator, Modal, PrimaryButton, SearchInput, SecondaryButton, StatusBadge, TextInput, type IconName, type Tone } from '@/components/ui';
import { env } from '@/config/env';
import { canOpenPage, canRequestLeave, canRequestLoan, canRequestWfh, canWritePage } from '@/pms/access';
import { colors, radii, screenPadding, sizes, spacing } from '@/theme';
import { day, Field, fullDay, label, ListRow, LoadError, money, NoAccess, PageGate, SkeletonRows, StackScreen } from './shared';

const HR_PAGES = ['clock_in', 'requests', 'payslip', 'users', 'attendance', 'holiday_access', 'deductions', 'payroll'];
const STATUS_TONE: Record<string, Tone> = { approved: 'success', rejected: 'danger', pending: 'warning', cancelled: 'neutral' };
const YMD = /^\d{4}-\d{2}-\d{2}$/;
const HM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Pages that stay on the website PMS (desktop tables and payroll tools), opened in the browser. */
const ON_WEBSITE: { page: string; text: string; path: string; icon: IconName }[] = [
  { page: 'clock_in', text: 'Clock in / out', path: 'clock', icon: 'finger-print-outline' },
  { page: 'holiday_access', text: 'Holiday access', path: 'holiday-access', icon: 'airplane-outline' },
  { page: 'deductions', text: 'Deductions & bonuses', path: 'deductions', icon: 'remove-circle-outline' },
  { page: 'payroll', text: 'Payroll', path: 'payroll', icon: 'cash-outline' },
];

const openWebsite = (path: string) => WebBrowser.openBrowserAsync(`${env.apiUrl}/admin/${path}`).catch(() => {});

export function requestSummary(r: StaffRequest): string {
  if (r.request_kind === 'loan') return `Loan ${money(r.amount)}`;
  if (r.request_kind === 'wfh') return `Work from home · ${day(r.work_date)}`;
  const dates = r.start_date && r.end_date && r.start_date.slice(0, 10) !== r.end_date.slice(0, 10) ? `${day(r.start_date)} → ${day(r.end_date)}` : day(r.start_date);
  const time = r.start_time && r.end_time ? ` ${r.start_time.slice(0, 5)}–${r.end_time.slice(0, 5)}` : '';
  return `${label(r.leave_type)} · ${dates}${time}`;
}

// ---------------- Hub ----------------

export function StaffHr() {
  return (
    <StackScreen title="HR">
      <PageGate pages={HR_PAGES} what="HR">
        <HrHub />
      </PageGate>
    </StackScreen>
  );
}

function HrHub() {
  const router = useRouter();
  const user = useSession((s) => s.staffUser);
  const can = (p: string) => canOpenPage(user, p);
  const rows: { text: string; icon: IconName; href: Href; page: string }[] = [
    { text: 'My requests', icon: 'document-text-outline', href: '/staff/hr/requests', page: 'requests' },
    { text: 'Requests to review', icon: 'checkmark-done-outline', href: '/staff/hr/review', page: 'requests' },
    { text: 'My payslip', icon: 'receipt-outline', href: '/staff/hr/payslip', page: 'payslip' },
    { text: 'Staff directory', icon: 'people-outline', href: '/staff/hr/directory', page: 'users' },
    { text: 'Attendance', icon: 'calendar-number-outline', href: '/staff/hr/attendance', page: 'attendance' },
  ];
  return (
    <ScrollView contentContainerStyle={styles.detail}>
      <View style={styles.group}>
        {rows
          .filter((r) => can(r.page))
          .map((r, i) => (
            <HubRow key={r.text} first={i === 0} icon={r.icon} text={r.text} onPress={() => router.push(r.href)} />
          ))}
      </View>
      {ON_WEBSITE.some((w) => can(w.page)) ? (
        <Section title="On the website">
          <View style={styles.group}>
            {ON_WEBSITE.filter((w) => can(w.page)).map((w, i) => (
              <HubRow key={w.page} first={i === 0} icon={w.icon} text={w.text} external onPress={() => void openWebsite(w.path)} />
            ))}
          </View>
          <AppText variant="caption">Clock-in uses your passkey and location in the browser; payroll tools stay on the website.</AppText>
        </Section>
      ) : null}
    </ScrollView>
  );
}

function HubRow({ icon, text, onPress, first, external }: { icon: IconName; text: string; onPress: () => void; first: boolean; external?: boolean }) {
  return (
    <Pressable accessibilityRole={external ? 'link' : 'button'} accessibilityLabel={text} onPress={onPress} style={({ pressed }) => [styles.item, !first && styles.divider, pressed && styles.pressed]}>
      <Icon name={icon} color={colors.primary} />
      <AppText variant="bodyStrong" style={styles.flex}>
        {text}
      </AppText>
      <Icon name={external ? 'open-outline' : 'chevron-forward'} size={sizes.iconSm} color={colors.textSecondary} />
    </Pressable>
  );
}

export function StaffHrSection() {
  const { section } = useLocalSearchParams<{ section: string }>();
  const map: Record<string, { title: string; page: string; body: React.ReactElement }> = {
    requests: { title: 'My requests', page: 'requests', body: <MyRequests /> },
    review: { title: 'Requests to review', page: 'requests', body: <ReviewQueue /> },
    new: { title: 'New request', page: 'requests', body: <NewRequestForm /> },
    payslip: { title: 'My payslip', page: 'payslip', body: <PayslipView /> },
    directory: { title: 'Staff directory', page: 'users', body: <Directory /> },
    attendance: { title: 'Attendance', page: 'attendance', body: <AttendanceView /> },
  };
  const s = map[section as string];
  if (!s) {
    return (
      <StackScreen title="HR">
        <NoAccess what="this page" />
      </StackScreen>
    );
  }
  return (
    <StackScreen title={s.title}>
      <PageGate pages={[s.page]} what={s.title}>
        {s.body}
      </PageGate>
    </StackScreen>
  );
}

// ---------------- Requests ----------------

function useAllRequests(mine: boolean) {
  const leave = useRequests('leave', mine);
  const loan = useRequests('loan', mine);
  const wfh = useRequests('wfh', mine);
  const items = useMemo(
    () => [...(leave.data ?? []), ...(loan.data ?? []), ...(wfh.data ?? [])].sort((a, b) => String(b.created_at ?? '').localeCompare(String(a.created_at ?? ''))),
    [leave.data, loan.data, wfh.data],
  );
  const qs = [leave, loan, wfh];
  return {
    items,
    isLoading: qs.some((q) => q.isLoading),
    error: qs.find((q) => q.error)?.error,
    refreshing: qs.some((q) => q.isRefetching),
    refetch: () => qs.forEach((q) => void q.refetch()),
  };
}

function MyRequests() {
  const router = useRouter();
  const user = useSession((s) => s.staffUser);
  const all = useAllRequests(true);
  const leave = useMyLeave(canRequestLeave(user));
  const canCreate = canRequestLeave(user) || canRequestLoan(user) || canRequestWfh(user);
  return (
    <FlatList
      data={all.items}
      keyExtractor={(r) => `${r.request_kind}-${r.id}`}
      contentContainerStyle={styles.list}
      ItemSeparatorComponent={() => <View style={styles.sep} />}
      refreshControl={<RefreshControl refreshing={all.refreshing} onRefresh={all.refetch} tintColor={colors.primary} />}
      ListHeaderComponent={
        <View style={styles.headerBlock}>
          {leave.data ? (
            <Card>
              <AppText variant="bodyStrong">Leave available</AppText>
              <Field name="Casual" value={`${leave.data.casual_available} days`} />
              <Field name="Annual" value={`${leave.data.annual_available} days`} />
              <Field name="Excuses this month" value={`${leave.data.paid_excuse_remaining} of ${leave.data.paid_excuse_max}`} />
            </Card>
          ) : null}
          {canCreate ? <PrimaryButton title="New request" onPress={() => router.push('/staff/hr/new')} /> : null}
        </View>
      }
      ListEmptyComponent={
        all.isLoading ? <SkeletonRows /> : all.error ? <LoadError error={all.error} what="your requests" onRetry={all.refetch} /> : <EmptyState icon="document-text-outline" title="No requests yet" />
      }
      renderItem={({ item }) => (
        <ListRow
          title={requestSummary(item)}
          subtitle={[item.reason, item.approval_label, item.review_note ? `Note: ${item.review_note}` : null].filter(Boolean).join('\n')}
          badge={{ tone: STATUS_TONE[item.status] ?? 'neutral', label: label(item.status) }}
        />
      )}
    />
  );
}

function ReviewQueue() {
  const user = useSession((s) => s.staffUser);
  const all = useAllRequests(false);
  const review = useReviewRequest();
  const [open, setOpen] = useState<StaffRequest | null>(null);
  const [decision, setDecision] = useState<'approved' | 'rejected' | null>(null);
  const [note, setNote] = useState('');
  const canReview = canWritePage(user, 'requests');
  // Others' requests the server lets this person see; "to review" = pending with a review slot for them.
  const items = all.items.filter((r) => r.staff_user_id !== user?.id);
  const pendingMine = (r: StaffRequest) => r.status === 'pending' && (r.can_review_slots?.length ?? 0) > 0;
  const sorted = [...items.filter(pendingMine), ...items.filter((r) => !pendingMine(r))];
  const close = () => {
    setOpen(null);
    setDecision(null);
    setNote('');
  };
  return (
    <>
      <FlatList
        data={sorted}
        keyExtractor={(r) => `${r.request_kind}-${r.id}`}
        contentContainerStyle={styles.list}
        ItemSeparatorComponent={() => <View style={styles.sep} />}
        refreshControl={<RefreshControl refreshing={all.refreshing} onRefresh={all.refetch} tintColor={colors.primary} />}
        ListEmptyComponent={
          all.isLoading ? <SkeletonRows /> : all.error ? <LoadError error={all.error} what="requests" onRetry={all.refetch} /> : <EmptyState icon="checkmark-done-outline" title="Nothing to review" />
        }
        renderItem={({ item }) => (
          <ListRow
            title={item.full_name || item.staff_name || `Staff #${item.staff_user_id}`}
            subtitle={[requestSummary(item), item.reason].filter(Boolean).join('\n')}
            badge={pendingMine(item) ? { tone: 'warning', label: 'Your review' } : { tone: STATUS_TONE[item.status] ?? 'neutral', label: label(item.status) }}
            onPress={pendingMine(item) && canReview ? () => setOpen(item) : undefined}
          />
        )}
      />
      <Modal visible={!!open && !decision} title={open ? open.full_name || 'Request' : ''} onClose={close}>
        {open ? (
          <ScrollView contentContainerStyle={styles.sheet} keyboardShouldPersistTaps="handled">
            <AppText variant="bodyStrong">{requestSummary(open)}</AppText>
            {open.reason ? <AppText variant="secondary">{open.reason}</AppText> : null}
            {open.approval_label ? <AppText variant="caption">{open.approval_label}</AppText> : null}
            <TextInput label="Note (optional)" value={note} onChangeText={setNote} maxLength={500} />
            {review.error ? <AppText variant="secondary" style={styles.error}>{toApiError(review.error).message}</AppText> : null}
            <PrimaryButton title="Approve" onPress={() => setDecision('approved')} />
            <SecondaryButton title="Reject" onPress={() => setDecision('rejected')} />
          </ScrollView>
        ) : null}
      </Modal>
      <ConfirmationDialog
        visible={!!open && !!decision}
        title={decision === 'approved' ? 'Approve this request?' : 'Reject this request?'}
        message={open ? `${open.full_name ?? 'Staff'}: ${requestSummary(open)}` : undefined}
        confirmLabel={decision === 'approved' ? 'Approve' : 'Reject'}
        destructive={decision === 'rejected'}
        busy={review.isPending}
        onConfirm={() => {
          if (!open || !decision || review.isPending) return;
          review.mutate({ kind: open.request_kind, id: open.id, status: decision, note }, { onSuccess: close, onError: () => setDecision(null) });
        }}
        onCancel={() => setDecision(null)}
      />
    </>
  );
}

/** Client checks are only for quick feedback; the server applies every leave rule and answers in words. */
export function validateRequest(r: NewRequest): string | null {
  if (r.kind === 'loan') return r.amount > 0 ? null : 'Enter the loan amount.';
  if (r.kind === 'wfh') return YMD.test(r.work_date) ? null : 'Choose the work-from-home date.';
  if (!YMD.test(r.start_date) || !YMD.test(r.end_date)) return 'Enter dates as YYYY-MM-DD.';
  if (r.end_date < r.start_date) return 'The last day is before the first day.';
  const timed = r.leave_type === 'paid_excuse' || r.leave_type === 'mission';
  if (timed) {
    if (r.start_date !== r.end_date) return 'Excuses and missions are for a single day.';
    if (!HM.test(r.start_time ?? '') || !HM.test(r.end_time ?? '')) return 'Enter the times as HH:MM.';
  }
  if (r.leave_type === 'mission' && !r.reason?.trim()) return 'A note is required for missions.';
  return null;
}

function NewRequestForm() {
  const router = useRouter();
  const user = useSession((s) => s.staffUser);
  const create = useCreateRequest();
  const kinds = ([['leave', 'Leave'], ['wfh', 'Work from home'], ['loan', 'Loan']] as const).filter(([k]) =>
    k === 'leave' ? canRequestLeave(user) : k === 'wfh' ? canRequestWfh(user) : canRequestLoan(user),
  );
  const today = todayInCairo();
  const [kind, setKind] = useState<RequestKind>(kinds[0]?.[0] ?? 'leave');
  const [leaveType, setLeaveType] = useState<LeaveType>('casual');
  const [start, setStart] = useState(addDays(today, 1));
  const [end, setEnd] = useState(addDays(today, 1));
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  if (!kinds.length) return <NoAccess what="new requests" />;
  const timed = kind === 'leave' && (leaveType === 'paid_excuse' || leaveType === 'mission');
  const build = (): NewRequest =>
    kind === 'loan'
      ? { kind, amount: Number(amount), reason }
      : kind === 'wfh'
        ? { kind, work_date: start, reason }
        : { kind, leave_type: leaveType, start_date: start, end_date: timed ? start : end, ...(timed ? { start_time: from, end_time: to } : {}), reason };
  const submit = () => {
    if (create.isPending) return;
    const r = build();
    const p = validateRequest(r);
    setProblem(p);
    if (p) return;
    create.mutate(r, { onSuccess: () => router.back() });
  };
  return (
    <ScrollView contentContainerStyle={styles.detail} keyboardShouldPersistTaps="handled">
      <View style={styles.wrap}>
        {kinds.map(([k, t]) => (
          <Chip key={k} label={t} selected={kind === k} onPress={() => setKind(k)} />
        ))}
      </View>
      {kind === 'leave' ? (
        <View style={styles.wrap}>
          {LEAVE_TYPES.map((t) => (
            <Chip key={t} label={t === 'paid_excuse' ? 'Excuse (hours)' : label(t)} selected={leaveType === t} onPress={() => setLeaveType(t)} />
          ))}
        </View>
      ) : null}
      {kind === 'loan' ? (
        <TextInput label="Amount (EGP)" value={amount} onChangeText={(v) => setAmount(v.replace(/[^\d.]/g, ''))} keyboardType="decimal-pad" />
      ) : (
        <>
          <View style={styles.wrap}>
            <Chip label="Today" selected={start === today} onPress={() => (setStart(today), setEnd(today))} />
            <Chip label="Tomorrow" selected={start === addDays(today, 1)} onPress={() => (setStart(addDays(today, 1)), setEnd(addDays(today, 1)))} />
          </View>
          <TextInput label={kind === 'wfh' ? 'Date (YYYY-MM-DD)' : timed ? 'Day (YYYY-MM-DD)' : 'First day (YYYY-MM-DD)'} value={start} onChangeText={setStart} autoCapitalize="none" />
          {kind === 'leave' && !timed ? <TextInput label="Last day (YYYY-MM-DD)" value={end} onChangeText={setEnd} autoCapitalize="none" /> : null}
          {timed ? (
            <View style={styles.row}>
              <View style={styles.flex}>
                <TextInput label="From (HH:MM)" value={from} onChangeText={setFrom} keyboardType="numbers-and-punctuation" />
              </View>
              <View style={styles.flex}>
                <TextInput label="To (HH:MM)" value={to} onChangeText={setTo} keyboardType="numbers-and-punctuation" />
              </View>
            </View>
          ) : null}
        </>
      )}
      <TextInput label={leaveType === 'mission' && kind === 'leave' ? 'Note (required)' : 'Reason (optional)'} value={reason} onChangeText={setReason} multiline maxLength={1000} />
      {problem || create.error ? (
        <AppText variant="secondary" style={styles.error} accessibilityRole="alert">
          {problem ?? toApiError(create.error).message}
        </AppText>
      ) : null}
      <PrimaryButton title="Send request" loading={create.isPending} onPress={submit} />
      <AppText variant="caption">Your manager and HR approve it; balances and limits are checked when you send it.</AppText>
    </ScrollView>
  );
}

// ---------------- Payslip ----------------

function PayslipView() {
  const now = todayInCairo();
  const [ym, setYm] = useState({ y: Number(now.slice(0, 4)), m: Number(now.slice(5, 7)) });
  const slip = usePayslip(ym.y, ym.m);
  const shift = (d: number) => setYm(({ y, m }) => ({ y: m + d === 0 ? y - 1 : m + d === 13 ? y + 1 : y, m: ((m + d + 11) % 12) + 1 }));
  const monthName = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(Date.UTC(ym.y, ym.m - 1, 1)));
  const p = slip.data;
  return (
    <ScrollView contentContainerStyle={styles.detail} refreshControl={<RefreshControl refreshing={slip.isRefetching} onRefresh={() => void slip.refetch()} tintColor={colors.primary} />}>
      <MonthSwitch label={monthName} onShift={shift} />
      {slip.isLoading ? (
        <LoadingIndicator label="Loading payslip" />
      ) : slip.error ? (
        <LoadError error={slip.error} what="the payslip" onRetry={() => void slip.refetch()} />
      ) : p ? (
        <>
          <StatusBadge tone={p.status === 'paid' ? 'success' : 'warning'} label={p.status === 'paid' ? `Paid ${p.paid_at ? fullDay(p.paid_at) : ''}` : 'Not paid yet'} />
          <Card>
            <Field name="Base salary" value={money(p.base_salary)} />
            {p.bonuses ? <Field name="Bonuses" value={money(p.bonuses)} /> : null}
            <Field name="Penalties" value={money(-Math.abs(p.penalties || 0))} />
            <Field name="Deductions" value={money(-Math.abs(p.deductions || 0))} />
            <View style={styles.total}>
              <AppText variant="bodyStrong">Net pay</AppText>
              <AppText variant="heading">{money(p.net_pay)}</AppText>
            </View>
          </Card>
          {[...(p.penalty_items ?? []), ...(p.deduction_items ?? [])].length ? (
            <Section title="Details">
              <Card>
                {[...(p.penalty_items ?? []), ...(p.deduction_items ?? [])].map((d, i) => (
                  <Field key={i} name={[d.date ? day(d.date) : null, d.label || d.reason].filter(Boolean).join(' · ') || 'Item'} value={money(-Math.abs(d.amount))} />
                ))}
              </Card>
            </Section>
          ) : null}
        </>
      ) : null}
    </ScrollView>
  );
}

function MonthSwitch({ label: text, onShift }: { label: string; onShift: (d: number) => void }) {
  return (
    <View style={styles.month}>
      <Pressable accessibilityRole="button" accessibilityLabel="Previous" onPress={() => onShift(-1)} hitSlop={spacing.xs} style={styles.monthBtn}>
        <Icon name="chevron-back" color={colors.primary} />
      </Pressable>
      <AppText variant="heading" style={styles.monthLabel}>
        {text}
      </AppText>
      <Pressable accessibilityRole="button" accessibilityLabel="Next" onPress={() => onShift(1)} hitSlop={spacing.xs} style={styles.monthBtn}>
        <Icon name="chevron-forward" color={colors.primary} />
      </Pressable>
    </View>
  );
}

// ---------------- Directory ----------------

function Directory() {
  const router = useRouter();
  const list = useEmployees();
  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const term = search.trim().toLowerCase();
  const items = (list.data ?? []).filter(
    (e) => (showInactive || Number(e.is_active) === 1 || e.is_active === true) && (!term || [e.full_name, e.username, e.email, e.staff_code, e.role].join(' ').toLowerCase().includes(term)),
  );
  return (
    <FlatList
      data={items}
      keyExtractor={(e) => String(e.id)}
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      ItemSeparatorComponent={() => <View style={styles.sep} />}
      refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={colors.primary} />}
      ListHeaderComponent={
        <View style={styles.headerBlock}>
          <SearchInput value={search} onChangeText={setSearch} placeholder="Name, email, code or role" />
          <View style={styles.wrap}>
            <Chip label="Active" selected={!showInactive} onPress={() => setShowInactive(false)} />
            <Chip label="Include inactive" selected={showInactive} onPress={() => setShowInactive(true)} />
          </View>
        </View>
      }
      ListEmptyComponent={list.isLoading ? <SkeletonRows /> : list.error ? <LoadError error={list.error} what="the directory" onRetry={() => void list.refetch()} /> : <EmptyState icon="people-outline" title="No one found" />}
      renderItem={({ item }) => (
        <ListRow
          title={item.full_name || item.username || `Staff #${item.id}`}
          subtitle={[label(item.role), item.staff_code].filter(Boolean).join(' · ')}
          badge={Number(item.is_active) === 1 || item.is_active === true ? null : { tone: 'neutral', label: 'Inactive' }}
          onPress={() => router.push(`/staff/hr/employee/${item.id}`)}
        />
      )}
    />
  );
}

export function StaffEmployee() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <StackScreen title="Staff member">
      <PageGate pages={['users']} what="the staff directory">
        <EmployeeDetail id={Number(id)} />
      </PageGate>
    </StackScreen>
  );
}

function EmployeeDetail({ id }: { id: number }) {
  const list = useEmployees();
  const e = list.data?.find((x) => x.id === id);
  if (!e) return list.isLoading ? <LoadingIndicator label="Loading" /> : list.error ? <LoadError error={list.error} what="this person" onRetry={() => void list.refetch()} /> : <EmptyState icon="help-circle-outline" title="Not found" />;
  const manager = e.manager_ids?.length ? list.data?.filter((m) => e.manager_ids!.includes(m.id)).map((m) => m.full_name).join(', ') : null;
  return (
    <ScrollView contentContainerStyle={styles.detail}>
      <AppText variant="title" selectable>
        {e.full_name || e.username}
      </AppText>
      <Card>
        <Field name="Role" value={label(e.role)} />
        <Field name="Staff code" value={e.staff_code} selectable />
        <Field name="Email" value={e.email} selectable />
        <Field name="Username" value={e.username} selectable />
        <Field name="Manager" value={manager} />
        <Field name="Casual leave" value={e.leave_casual_days != null ? `${e.leave_casual_days} days` : null} />
        <Field name="Annual leave" value={e.leave_annual_days != null ? `${e.leave_annual_days} days` : null} />
        <Field name="Status" value={Number(e.is_active) === 1 || e.is_active === true ? 'Active' : 'Inactive'} />
      </Card>
      <AppText variant="caption">Pay and account changes are made on the website.</AppText>
    </ScrollView>
  );
}

// ---------------- Attendance ----------------

const ATT_TONE: Record<string, Tone> = { present: 'success', late: 'warning', absent: 'danger', holiday: 'info', wfh: 'info', day_off: 'neutral' };

function AttendanceView() {
  const today = todayInCairo();
  const [date, setDate] = useState(today);
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const att = useAttendance(y, m);
  const rows = (att.data?.staff ?? []).map((s) => ({ s, cell: att.data?.cells[`${s.id}|${date}`] }));
  return (
    <FlatList
      data={rows}
      keyExtractor={(r) => String(r.s.id)}
      contentContainerStyle={styles.list}
      ItemSeparatorComponent={() => <View style={styles.sep} />}
      refreshControl={<RefreshControl refreshing={att.isRefetching} onRefresh={() => void att.refetch()} tintColor={colors.primary} />}
      ListHeaderComponent={<MonthSwitch label={fullDay(date)} onShift={(d) => setDate(addDays(date, d))} />}
      ListEmptyComponent={att.isLoading ? <SkeletonRows /> : att.error ? <LoadError error={att.error} what="attendance" onRetry={() => void att.refetch()} /> : <EmptyState icon="calendar-outline" title="No staff" />}
      renderItem={({ item }) => (
        <ListRow
          title={item.s.full_name || `Staff #${item.s.id}`}
          subtitle={[label(item.s.role), item.cell?.check_in ? `In ${String(item.cell.check_in).slice(11, 16) || item.cell.check_in}` : null, item.cell?.check_out ? `Out ${String(item.cell.check_out).slice(11, 16) || item.cell.check_out}` : null]
            .filter(Boolean)
            .join(' · ')}
          badge={item.cell ? { tone: ATT_TONE[item.cell.status] ?? 'neutral', label: label(item.cell.status) } : { tone: 'neutral', label: 'No record' }}
        />
      )}
    />
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  row: { flexDirection: 'row', gap: spacing.sm },
  detail: { padding: screenPadding, gap: spacing.md, paddingBottom: spacing.xxxl },
  list: { paddingHorizontal: screenPadding, paddingBottom: spacing.xxxl },
  headerBlock: { gap: spacing.sm, paddingVertical: spacing.sm },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  group: { backgroundColor: colors.surface, borderRadius: radii.lg, borderCurve: 'continuous', overflow: 'hidden' },
  item: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: sizes.controlHeight, paddingHorizontal: spacing.md },
  divider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: colors.border },
  pressed: { backgroundColor: colors.surfaceSelected },
  sheet: { gap: spacing.sm, paddingBottom: spacing.md },
  error: { color: colors.danger },
  total: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: spacing.xs },
  month: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: spacing.xs },
  monthBtn: { minWidth: sizes.touchTarget, minHeight: sizes.touchTarget, alignItems: 'center', justifyContent: 'center' },
  monthLabel: { flex: 1, textAlign: 'center' },
});
