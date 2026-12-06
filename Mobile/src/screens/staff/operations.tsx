import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, Linking, RefreshControl, ScrollView, StyleSheet, TextInput as RNTextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { CheckinComment, CleanTask, CollectMethod, OpsCheckin, OpsCheckout, OpsRange } from '@/api/endpoints/pms-week4';
import { toApiError } from '@/api/errors';
import { useCheckinComments, useCleans, useOpsAction, useOpsAgents, useOpsCheckins, useOpsCheckouts, type OpsAction } from '@/api/week4-queries';
import { useSession } from '@/auth/session-store';
import { Section } from '@/components/guest';
import { IconTabs, PmsButton, PmsChip, PmsStatus } from '@/components/pms/kit';
import { type IconName, AppText, Card, ConfirmationDialog, EmptyState, Icon, LoadingIndicator, type Tone } from '@/components/ui';
import { canOpenPage, canOps } from '@/pms/access';
import { colors, radii, screenPadding, spacing, type } from '@/theme';
import { day, Field, fullDay, label, ListRow, LoadError, money, NoAccess, PageGate, SkeletonRows, StackScreen, RowGap, StaffHeader, MoneyStrip, StayHero } from './shared';
import { SectionLinks } from './records';

type OpsSection = 'checkins' | 'checkouts' | 'cleans' | 'comments' | 'more';
const OPS_PAGES = ['ops_checkins', 'hk_today', 'ops_comments', 'unit_inspections', 'ops_team'];
const SECTIONS: { key: OpsSection; text: string; page: string; icon: IconName }[] = [
  { key: 'checkins', text: 'Arrivals', page: 'ops_checkins', icon: 'log-in-outline' },
  { key: 'checkouts', text: 'Departures', page: 'ops_checkins', icon: 'log-out-outline' },
  { key: 'cleans', text: 'Cleaning', page: 'hk_today', icon: 'sparkles-outline' },
  { key: 'comments', text: 'Comments', page: 'ops_comments', icon: 'chatbubble-ellipses-outline' },
];
const RANGES: { key: OpsRange; text: string }[] = [
  { key: 'today', text: 'Today' },
  { key: 'tomorrow', text: 'Tomorrow' },
  { key: 'week', text: 'This week' },
  { key: 'month', text: 'This month' },
];

const unitOf = (r: { unit_number?: string | null; unit_title?: string | null; project?: string | null }) =>
  [r.unit_number || r.unit_title, r.project].filter(Boolean).join(' · ') || 'Unit';

/** Where a check-in stands, in the order the server requires: money, cleaning, handover. */
export function checkinStage(c: OpsCheckin): { tone: Tone; label: string } {
  if (c.status === 'cancelled') return { tone: 'danger', label: 'Cancelled' };
  if (c.ops_handed_over) return { tone: 'success', label: 'Handed over' };
  if (!c.ops_money_collected) return { tone: 'warning', label: `To collect ${money(c.remaining_amount)}` };
  if (!c.hk_cleaned) return { tone: 'warning', label: 'Waiting for cleaning' };
  return { tone: 'info', label: 'Ready to hand over' };
}

export function cleanStage(t: CleanTask): { tone: Tone; label: string } {
  if (t.cleaned) return { tone: 'success', label: 'Cleaned' };
  if (t.in_progress) return { tone: 'info', label: 'In progress' };
  return { tone: 'warning', label: 'To clean' };
}

// ---------------- Hub (the Operations tab) ----------------

export function StaffOperations() {
  return (
    <SafeAreaView edges={['left', 'right']} style={styles.root}>
      <PageGate pages={OPS_PAGES} what="Operations">
        <OperationsHub />
      </PageGate>
    </SafeAreaView>
  );
}

function OperationsHub() {
  const user = useSession((s) => s.staffUser);
  const sections = [...SECTIONS.filter((s) => canOpenPage(user, s.page)), { key: 'more' as const, text: 'More', page: '', icon: 'grid-outline' as IconName }];
  const [section, setSection] = useState<OpsSection>(sections[0]!.key);
  const [range, setRange] = useState<OpsRange>('today');
  return (
    <View style={styles.flex}>
      <View style={styles.header}>
        <StaffHeader title="Operations" subtitle={new Intl.DateTimeFormat('en-GB', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Cairo' }).format(new Date())} />
        <IconTabs items={sections.map((s) => ({ key: s.key, label: s.text, icon: s.icon }))} value={section} onChange={setSection} />
        {section !== 'comments' && section !== 'more' ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {RANGES.map((r) => (
              <PmsChip key={r.key} label={r.text} selected={range === r.key} onPress={() => setRange(r.key)} />
            ))}
          </ScrollView>
        ) : null}
      </View>
      {section === 'checkins' ? <CheckinList range={range} /> : null}
      {section === 'checkouts' ? <CheckoutList range={range} /> : null}
      {section === 'cleans' ? <CleanList range={range} /> : null}
      {section === 'comments' ? <CommentList /> : null}
      {section === 'more' ? (
        <ScrollView contentContainerStyle={styles.list}>
          <SectionLinks module="operations" exclude="/staff/operations" embedded />
        </ScrollView>
      ) : null}
    </View>
  );
}

function OpsList<T>({
  query,
  what,
  empty,
  keyOf,
  render,
}: {
  query: { data?: T[]; isLoading: boolean; isRefetching: boolean; error: unknown; refetch: () => unknown };
  what: string;
  empty: string;
  keyOf: (t: T) => string;
  render: (t: T) => React.ReactElement;
}) {
  return (
    <FlatList
      data={query.data ?? []}
      keyExtractor={keyOf}
      contentContainerStyle={styles.list}
      ItemSeparatorComponent={RowGap}
      refreshControl={<RefreshControl refreshing={query.isRefetching} onRefresh={() => void query.refetch()} tintColor={colors.primary} />}
      ListEmptyComponent={
        query.isLoading ? (
          <SkeletonRows />
        ) : query.error ? (
          <LoadError error={query.error} what={what} onRetry={() => void query.refetch()} />
        ) : (
          <EmptyState icon="checkmark-done-outline" title={empty} />
        )
      }
      renderItem={({ item }) => render(item)}
    />
  );
}

function CheckinList({ range }: { range: OpsRange }) {
  const router = useRouter();
  const q = useOpsCheckins(range);
  return (
    <OpsList
      query={q}
      what="check-ins"
      empty="No check-ins"
      keyOf={(c) => String(c.id)}
      render={(c) => (
        <ListRow
          avatar={c.guest_name || 'Guest'}
          title={c.guest_name || `Booking #${c.id}`}
          subtitle={`${unitOf(c)}\n${day(c.check_in)} · ${c.ops_assignee_name ? `Agent: ${c.ops_assignee_name}` : 'No agent yet'}`}
          pmsBadge
          badge={checkinStage(c)}
          onPress={() => router.push(`/staff/ops/checkin/${c.id}`)}
        />
      )}
    />
  );
}

function CheckoutList({ range }: { range: OpsRange }) {
  const router = useRouter();
  const q = useOpsCheckouts(range);
  return (
    <OpsList
      query={q}
      what="check-outs"
      empty="No check-outs"
      keyOf={(c) => String(c.id)}
      render={(c) => (
        <ListRow
          avatar={c.guest_name || 'Guest'}
          title={c.guest_name || `Booking #${c.id}`}
          subtitle={`${unitOf(c)}\n${day(c.check_out)} · ${c.ops_checkout_assignee_name ? `Agent: ${c.ops_checkout_assignee_name}` : 'No agent yet'}`}
          pmsBadge
          badge={c.status === 'checked_out' ? { tone: 'success', label: 'Checked out' } : { tone: 'warning', label: label(c.status) }}
          onPress={() => router.push(`/staff/ops/checkout/${c.id}`)}
        />
      )}
    />
  );
}

function CleanList({ range }: { range: OpsRange }) {
  const router = useRouter();
  const q = useCleans(range);
  return (
    <OpsList
      query={q}
      what="cleaning"
      empty="Nothing to clean"
      keyOf={(t) => String(t.task_id)}
      render={(t) => (
        <ListRow
          icon="sparkles-outline"
          title={unitOf(t)}
          subtitle={[t.clean_date ? day(t.clean_date) : null, t.guest_name ? `Next guest: ${t.guest_name}` : null, t.assignee_name ? `Agent: ${t.assignee_name}` : 'No agent yet']
            .filter(Boolean)
            .join(' · ')}
          pmsBadge
          badge={cleanStage(t)}
          onPress={() => router.push(`/staff/ops/clean/${t.task_id}`)}
        />
      )}
    />
  );
}

function CommentList() {
  const router = useRouter();
  const [status, setStatus] = useState<'pending' | 'all'>('pending');
  const q = useCheckinComments(status);
  return (
    <View style={styles.flex}>
      <View style={[styles.chips, styles.pad]}>
        <PmsChip label="To review" selected={status === 'pending'} onPress={() => setStatus('pending')} />
        <PmsChip label="All" selected={status === 'all'} onPress={() => setStatus('all')} />
      </View>
      <OpsList
        query={q}
        what="comments"
        empty="No comments to review"
        keyOf={(c) => String(c.id)}
        render={(c) => (
          <ListRow
            avatar={c.guest_name || 'Guest'}
          title={c.guest_name || `Booking #${c.id}`}
            subtitle={`${unitOf(c)} · ${c.comment_by_name ?? ''}\n${c.comment ?? ''}`}
            pmsBadge
            badge={c.reviewed ? { tone: 'success', label: 'Reviewed' } : { tone: 'warning', label: 'To review' }}
            onPress={() => router.push(`/staff/ops/comment/${c.id}`)}
          />
        )}
      />
    </View>
  );
}

// ---------------- Details ----------------

/** An item from any loaded operations list (any range), else from today's list. */
function useOpsItem<T>(prefix: string, match: (t: T) => boolean, todayQuery: { data?: T[] }) {
  const qc = useQueryClient();
  const cached = qc
    .getQueriesData<T[]>({ queryKey: ['pms', 'ops', prefix] })
    .flatMap(([, d]) => (Array.isArray(d) ? d : []))
    .find(match);
  // Prefer the freshest list after a refresh.
  return todayQuery.data?.find(match) ?? cached;
}

export function StaffOpsItem() {
  const { kind, id } = useLocalSearchParams<{ kind: string; id: string }>();
  const n = Number(id);
  const page = kind === 'clean' ? 'hk_today' : kind === 'comment' ? 'ops_comments' : 'ops_checkins';
  const title = { checkin: 'Check-in', checkout: 'Check-out', clean: 'Cleaning', comment: 'Check-in comment' }[kind as string] ?? 'Operations';
  return (
    <StackScreen title={title}>
      <PageGate pages={[page]} what="Operations">
        {kind === 'checkin' ? <CheckinDetail id={n} /> : kind === 'checkout' ? <CheckoutDetail id={n} /> : kind === 'clean' ? <CleanDetail id={n} /> : kind === 'comment' ? <CommentDetail id={n} /> : <NoAccess what="this page" />}
      </PageGate>
    </StackScreen>
  );
}

function useConfirmedAction() {
  const action = useOpsAction();
  const [pending, setPending] = useState<null | { title: string; message?: string; confirm: string; run: OpsAction; destructive?: boolean }>(null);
  const dialog = (
    <ConfirmationDialog
      visible={!!pending}
      title={pending?.title ?? ''}
      message={pending?.message}
      confirmLabel={pending?.confirm ?? 'OK'}
      destructive={pending?.destructive}
      busy={action.isPending}
      onConfirm={() => {
        if (!pending || action.isPending) return;
        action.mutate(pending.run, { onSettled: () => setPending(null) });
      }}
      onCancel={() => setPending(null)}
    />
  );
  const error = action.error ? (
    <AppText variant="secondary" style={styles.error} accessibilityRole="alert">
      {toApiError(action.error).message}
    </AppText>
  ) : null;
  return { action, ask: setPending, dialog, error };
}

function AssignBox({ current, onAssign, busy }: { current: number | null; onAssign: (staffId: number | null, reason: string) => void; busy: boolean }) {
  const agents = useOpsAgents(true);
  const [pick, setPick] = useState<number | null>(null);
  const [reason, setReason] = useState('');
  const changing = !!current && pick !== null && pick !== current;
  return (
    <Section title="Assign an agent">
      {agents.isLoading ? (
        <LoadingIndicator label="Loading agents" />
      ) : agents.error ? (
        <AppText variant="secondary">{toApiError(agents.error).message}</AppText>
      ) : (
        <View style={styles.wrap}>
          {(agents.data ?? []).map((a) => (
            <PmsChip key={a.id} label={`${a.full_name || a.username}${a.id === current ? ' (now)' : ''}`} selected={pick === a.id} onPress={() => setPick(a.id)} />
          ))}
        </View>
      )}
      {changing ? <NoteInput value={reason} onChange={setReason} placeholder="Reason for changing the agent (required)" /> : null}
      <PmsButton variant="secondary"
        title="Assign"
        icon="person-add-outline"
        disabled={pick === null || pick === current || (changing && !reason.trim())}
        loading={busy}
        onPress={() => pick !== null && onAssign(pick, reason)}
      />
    </Section>
  );
}

function NoteInput({ value, onChange, placeholder }: { value: string; onChange: (s: string) => void; placeholder: string }) {
  return (
    <RNTextInput
      accessibilityLabel={placeholder}
      value={value}
      onChangeText={onChange}
      placeholder={placeholder}
      placeholderTextColor={colors.placeholder}
      multiline
      maxLength={4000}
      style={[type.body, styles.note]}
    />
  );
}

/** Where a check-in stands, left to right in the order the server requires. */
function Steps({ steps }: { steps: { done: boolean; text: string; icon: IconName }[] }) {
  return (
    <View style={styles.steps}>
      {steps.map((st, i) => (
        <View key={st.text} style={styles.stepCol} accessible accessibilityLabel={`${st.text}: ${st.done ? 'done' : 'not yet'}`}>
          <View style={styles.stepTrack}>
            <View style={[styles.stepLine, i === 0 && styles.hidden, steps[i - 1]?.done && st.done && styles.stepLineOn]} />
            <View style={[styles.stepDot, st.done && styles.stepDotOn]}>
              <Icon name={st.done ? 'checkmark' : st.icon} size={16} color={st.done ? colors.onPrimary : colors.textSecondary} />
            </View>
            <View style={[styles.stepLine, i === steps.length - 1 && styles.hidden, st.done && steps[i + 1]?.done && styles.stepLineOn]} />
          </View>
          <AppText variant="caption" style={[styles.stepText, st.done && { color: colors.success }]}>
            {st.text}
          </AppText>
        </View>
      ))}
    </View>
  );
}

function ContactButtons({ phone }: { phone: string | null }) {
  if (!phone) return null;
  return (
    <View style={styles.contact}>
      <PmsButton variant="secondary" title="Call" icon="call-outline" onPress={() => Linking.openURL(`tel:${phone}`)} style={styles.flex} />
      <PmsButton variant="secondary" title="WhatsApp" icon="logo-whatsapp" onPress={() => Linking.openURL(`https://wa.me/${phone.replace(/\D/g, '')}`)} style={styles.flex} />
    </View>
  );
}

function CheckinDetail({ id }: { id: number }) {
  const user = useSession((s) => s.staffUser);
  const today = useOpsCheckins('today');
  const c = useOpsItem<OpsCheckin>('checkins', (x) => x.id === id, today);
  const { action, ask, dialog, error } = useConfirmedAction();
  const [method, setMethod] = useState<CollectMethod | null>(null);
  const [account, setAccount] = useState<'adib' | 'cib' | null>(null);
  const [collectNote, setCollectNote] = useState('');
  const [comment, setComment] = useState('');

  if (!c) return today.isLoading ? <LoadingIndicator label="Loading" /> : today.error ? <LoadError error={today.error} what="this check-in" onRetry={() => void today.refetch()} /> : <EmptyState icon="help-circle-outline" title="Not in today's check-ins" message="Open it from the Operations list." />;

  const write = canOps(user, 'ops_checkins:write');
  const assign = canOps(user, 'ops_checkins:assign');
  const isAgent = user?.role === 'operations';
  const live = c.status !== 'cancelled' && !c.ops_handed_over;
  const needsCollect = live && !c.ops_money_collected && c.remaining_amount > 0;
  const collectReady = !!method && (method !== 'instapay' || !!account);

  return (
    <ScrollView contentContainerStyle={styles.detail} keyboardShouldPersistTaps="handled">
      <StayHero name={c.guest_name || 'Guest'} place={unitOf(c)} checkIn={c.check_in} checkOut={c.check_out} nights={c.nights} badges={[checkinStage(c)]} />
      <MoneyStrip
        items={[
          { label: 'Total', value: money(c.total_amount) },
          { label: 'Paid', value: money(c.amount_paid), tone: 'success' },
          { label: 'To collect', value: money(c.remaining_amount), tone: c.remaining_amount > 0 ? 'warning' : undefined },
        ]}
      />
      <Card>
        <Steps
          steps={[
            { done: c.ops_money_collected, text: 'Money collected', icon: 'cash-outline' },
            { done: c.hk_cleaned, text: 'Unit cleaned', icon: 'sparkles-outline' },
            { done: c.ops_handed_over, text: 'Keys handed over', icon: 'key-outline' },
          ]}
        />
      </Card>
      <Card>
        <Field name="Agent" value={c.ops_assignee_name ?? 'Not assigned'} />
        <Field name="Notes" value={c.notes} />
        <ContactButtons phone={c.guest_phone} />
      </Card>
      {error}

      {assign && live ? (
        <AssignBox
          current={c.ops_assigned_to}
          busy={action.isPending}
          onAssign={(staffId, reason) => ask({ title: 'Assign this check-in?', message: 'The agent also gets the pre-arrival clean.', confirm: 'Assign', run: { kind: 'assign-checkin', id, staffId, reason } })}
        />
      ) : null}

      {write && needsCollect ? (
        <Section title="Collect the balance">
          <AppText variant="secondary">The full remaining balance, {money(c.remaining_amount)}, is recorded. Split or custom bills are done on the website.</AppText>
          <View style={styles.wrap}>
            {(['cash', 'instapay', 'bank_transfer'] as const).map((m) => (
              <PmsChip key={m} label={label(m)} selected={method === m} onPress={() => setMethod(m)} />
            ))}
          </View>
          {method === 'instapay' ? (
            <View style={styles.wrap}>
              <PmsChip label="ADIB account" selected={account === 'adib'} onPress={() => setAccount('adib')} />
              <PmsChip label="CIB account" selected={account === 'cib'} onPress={() => setAccount('cib')} />
            </View>
          ) : null}
          <NoteInput value={collectNote} onChange={setCollectNote} placeholder="Note (optional)" />
          <PmsButton
            title="Record payment"
            disabled={!collectReady}
            loading={action.isPending}
            onPress={() =>
              method &&
              ask({
                title: `Record ${money(c.remaining_amount)}?`,
                message: `Paid by ${label(method)}${method === 'instapay' && account ? ` to ${account.toUpperCase()}` : ''}. This adds the payment to the booking.`,
                confirm: 'Record payment',
                run: { kind: 'collect', id, method, bankAccount: account ?? undefined, comment: collectNote },
              })
            }
          />
        </Section>
      ) : null}

      {write && live ? (
        <Section title="Hand over">
          <NoteInput value={comment} onChange={setComment} placeholder={isAgent ? 'Check-in comment (required)' : 'Check-in comment'} />
          {isAgent ? (
            <PmsButton variant="secondary"
              title="Save comment"
              disabled={!comment.trim()}
              loading={action.isPending}
              onPress={() => !action.isPending && action.mutate({ kind: 'comment', id, comment })}
            />
          ) : null}
          <PmsButton
            title="Hand over the keys"
            disabled={!c.can_handover || (isAgent && !comment.trim() && !c.ops_handover_comment)}
            loading={action.isPending}
            onPress={() => ask({ title: 'Hand over the keys?', message: `${c.guest_name ?? 'The guest'} is checked in and the unit is marked occupied.`, confirm: 'Check in', run: { kind: 'handover', id, comment } })}
          />
          {!c.can_handover ? <AppText variant="caption">Hand over opens once the money is collected and the unit is cleaned.</AppText> : null}
        </Section>
      ) : null}
      {dialog}
    </ScrollView>
  );
}

function CheckoutDetail({ id }: { id: number }) {
  const user = useSession((s) => s.staffUser);
  const today = useOpsCheckouts('today');
  const c = useOpsItem<OpsCheckout>('checkouts', (x) => x.id === id, today);
  const { action, ask, dialog, error } = useConfirmedAction();
  if (!c) return today.isLoading ? <LoadingIndicator label="Loading" /> : today.error ? <LoadError error={today.error} what="this check-out" onRetry={() => void today.refetch()} /> : <EmptyState icon="help-circle-outline" title="Not in today's check-outs" message="Open it from the Operations list." />;
  const write = canOps(user, 'ops_checkins:write');
  const assign = canOps(user, 'ops_checkins:assign');
  const open = c.status !== 'checked_out' && c.status !== 'cancelled';
  return (
    <ScrollView contentContainerStyle={styles.detail} keyboardShouldPersistTaps="handled">
      <StayHero
        name={c.guest_name || 'Guest'}
        place={unitOf(c)}
        checkIn={c.check_in}
        checkOut={c.check_out}
        badges={[{ tone: c.status === 'checked_out' ? 'success' : 'warning', label: label(c.status) }]}
      />
      <Card>
        <Field name="Agent" value={c.ops_checkout_assignee_name ?? c.checkout_handler_name ?? 'Not assigned'} />
        <Field name="Deposit" value={c.insurance_refund_status ? label(c.insurance_refund_status) : 'Not settled'} />
        <ContactButtons phone={c.guest_phone} />
      </Card>
      {error}
      {assign && open ? (
        <AssignBox current={c.ops_checkout_assigned_to} busy={action.isPending} onAssign={(staffId, reason) => ask({ title: 'Assign this check-out?', confirm: 'Assign', run: { kind: 'assign-checkout', id, staffId, reason } })} />
      ) : null}
      {write && open ? (
        <>
          <PmsButton title="Complete check-out" loading={action.isPending} onPress={() => ask({ title: 'Complete the check-out?', message: 'The stay is closed and the unit goes to cleaning.', confirm: 'Check out', run: { kind: 'checkout', id } })} />
          <AppText variant="caption">A held deposit must be refunded or settled first; that is done on the website.</AppText>
        </>
      ) : null}
      {dialog}
    </ScrollView>
  );
}

function CleanDetail({ id }: { id: number }) {
  const user = useSession((s) => s.staffUser);
  const today = useCleans('today');
  const t = useOpsItem<CleanTask>('cleans', (x) => x.task_id === id, today);
  const { action, ask, dialog, error } = useConfirmedAction();
  if (!t) return today.isLoading ? <LoadingIndicator label="Loading" /> : today.error ? <LoadError error={today.error} what="this clean" onRetry={() => void today.refetch()} /> : <EmptyState icon="help-circle-outline" title="Not in today's cleaning" message="Open it from the Operations list." />;
  const write = canOps(user, 'hk_today:write');
  const assign = canOps(user, 'hk_today:assign');
  return (
    <ScrollView contentContainerStyle={styles.detail} keyboardShouldPersistTaps="handled">
      <AppText variant="title">{unitOf(t)}</AppText>
      <PmsStatus {...cleanStage(t)} />
      <Card>
        <Field name="Clean date" value={t.clean_date ? fullDay(t.clean_date) : null} />
        <Field name="Next guest" value={t.guest_name} />
        <Field name="Arrives" value={t.check_in ? fullDay(t.check_in) : null} />
        <Field name="Agent" value={t.assignee_name ?? 'Not assigned'} />
      </Card>
      {error}
      {assign && !t.cleaned ? (
        <AssignBox current={t.assigned_to} busy={action.isPending} onAssign={(staffId, reason) => ask({ title: 'Assign this clean?', confirm: 'Assign', run: { kind: 'assign-clean', id, staffId, reason } })} />
      ) : null}
      {write && !t.cleaned && !t.in_progress ? (
        <PmsButton title="Start cleaning" loading={action.isPending} onPress={() => !action.isPending && action.mutate({ kind: 'start-clean', id })} />
      ) : null}
      {write && t.in_progress ? (
        <PmsButton title="Mark as cleaned" loading={action.isPending} onPress={() => ask({ title: 'Mark the unit as cleaned?', message: 'The unit becomes ready for the next guest.', confirm: 'Mark cleaned', run: { kind: 'finish-clean', id } })} />
      ) : null}
      {dialog}
    </ScrollView>
  );
}

function CommentDetail({ id }: { id: number }) {
  const user = useSession((s) => s.staffUser);
  const all = useCheckinComments('all');
  const c = useOpsItem<CheckinComment>('comments', (x) => x.id === id, all);
  const { action, error } = useConfirmedAction();
  if (!c) return all.isLoading ? <LoadingIndicator label="Loading" /> : <EmptyState icon="help-circle-outline" title="Comment not found" />;
  const write = canOps(user, 'ops_comments:write');
  return (
    <ScrollView contentContainerStyle={styles.detail}>
      <AppText variant="title">{c.guest_name || 'Guest'}</AppText>
      <PmsStatus tone={c.reviewed ? 'success' : 'warning'} label={c.reviewed ? 'Reviewed' : 'To review'} />
      <Card>
        <Field name="Unit" value={unitOf(c)} />
        <Field name="Check-in" value={fullDay(c.check_in)} />
        <Field name="By" value={c.comment_by_name} />
      </Card>
      <Card>
        <AppText variant="body" selectable>
          {c.comment || 'No comment.'}
        </AppText>
      </Card>
      {error}
      {write ? (
        <PmsButton variant="secondary"
          title={c.reviewed ? 'Mark as not reviewed' : 'Mark as reviewed'}
          icon={c.reviewed ? 'arrow-undo-outline' : 'checkmark-done-outline'}
          loading={action.isPending}
          onPress={() => !action.isPending && action.mutate({ kind: 'review-comment', id, reviewed: !c.reviewed })}
        />
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  flex: { flex: 1 },
  header: { gap: spacing.sm, paddingHorizontal: screenPadding, paddingTop: spacing.md, paddingBottom: spacing.sm },
  chips: { flexDirection: 'row', gap: spacing.xs, paddingRight: spacing.lg },
  pad: { paddingHorizontal: screenPadding, paddingBottom: spacing.xs },
  list: { paddingHorizontal: screenPadding, paddingBottom: spacing.xxxl },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  detail: { padding: screenPadding, gap: spacing.md, paddingBottom: spacing.xxxl },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  note: { minHeight: 72, padding: spacing.sm, backgroundColor: colors.surface, borderRadius: radii.md, textAlignVertical: 'top' },
  steps: { flexDirection: 'row' },
  stepCol: { flex: 1, alignItems: 'center', gap: spacing.xs },
  stepTrack: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  stepLine: { flex: 1, height: 2, backgroundColor: colors.border },
  stepLineOn: { backgroundColor: colors.success },
  hidden: { opacity: 0 },
  stepDot: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.surfaceMuted, borderWidth: 1, borderColor: colors.border },
  stepDotOn: { backgroundColor: colors.success, borderColor: colors.success },
  stepText: { textAlign: 'center' },
  contact: { flexDirection: 'row', gap: spacing.xs, marginTop: spacing.xs },
  error: { color: colors.danger },
});
