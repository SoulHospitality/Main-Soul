import { useLocalSearchParams, useRouter } from 'expo-router';
import { useState } from 'react';
import { FlatList, RefreshControl, ScrollView, StyleSheet, Switch, View } from 'react-native';
import type { PromoCode, PromoInput } from '@/api/endpoints/pms-week4';
import { toApiError } from '@/api/errors';
import { usePointsRate, usePromoActive, usePromoCodes, useSavePointsRate, useSavePromo } from '@/api/week4-queries';
import { useSession } from '@/auth/session-store';
import { todayInCairo } from '@/booking/stay';
import { Chip } from '@/components/guest';
import { AppText, Card, ConfirmationDialog, EmptyState, LoadingIndicator, PrimaryButton, SearchInput, SecondaryButton, StatusBadge, TextInput, type Tone } from '@/components/ui';
import { canWritePage } from '@/pms/access';
import { colors, screenPadding, spacing } from '@/theme';
import { Field, fullDay, ListRow, LoadError, money, PageGate, SkeletonRows, StackScreen, RowGap } from './shared';

type Filter = 'active' | 'inactive' | 'expired' | 'all';

export function promoState(p: PromoCode, today = todayInCairo()): { tone: Tone; label: string; key: Exclude<Filter, 'all'> } {
  if (p.expires_at && String(p.expires_at).slice(0, 10) < today) return { tone: 'neutral', label: 'Expired', key: 'expired' };
  if (p.max_uses != null && p.used_count >= p.max_uses) return { tone: 'neutral', label: 'Used up', key: 'expired' };
  return p.active ? { tone: 'success', label: 'Active', key: 'active' } : { tone: 'warning', label: 'Off', key: 'inactive' };
}

/** The discount as the server stores it (percent or fixed amount); the server applies it to bookings. */
export const discountText = (p: Pick<PromoCode, 'discount_percent' | 'discount_amount'>) =>
  p.discount_percent != null ? `${p.discount_percent}% off` : p.discount_amount != null ? `${money(p.discount_amount)} off` : '';

export function StaffPromoCodes() {
  return (
    <StackScreen title="Promo codes">
      <PageGate pages={['promo_codes']} what="Promo codes">
        <PromoList />
      </PageGate>
    </StackScreen>
  );
}

function PromoList() {
  const router = useRouter();
  const canWrite = useSession((s) => canWritePage(s.staffUser, 'promo_codes'));
  const list = usePromoCodes();
  const [filter, setFilter] = useState<Filter>('active');
  const [search, setSearch] = useState('');
  const term = search.trim().toUpperCase();
  const items = (list.data ?? []).filter((p) => (filter === 'all' || promoState(p).key === filter) && (!term || `${p.code} ${p.description ?? ''}`.toUpperCase().includes(term)));
  return (
    <FlatList
      data={items}
      keyExtractor={(p) => String(p.id)}
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      ItemSeparatorComponent={RowGap}
      refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={colors.primary} />}
      ListHeaderComponent={
        <View style={styles.header}>
          <SearchInput value={search} onChangeText={setSearch} placeholder="Search codes" />
          <View style={styles.wrap}>
            {(['active', 'inactive', 'expired', 'all'] as const).map((f) => (
              <Chip key={f} label={{ active: 'Active', inactive: 'Off', expired: 'Expired', all: 'All' }[f]} selected={filter === f} onPress={() => setFilter(f)} />
            ))}
          </View>
          {canWrite ? <PrimaryButton title="New promo code" icon="add" onPress={() => router.push('/staff/promo/new')} /> : null}
          <PointsRateCard canWrite={canWrite} />
        </View>
      }
      ListEmptyComponent={list.isLoading ? <SkeletonRows /> : list.error ? <LoadError error={list.error} what="promo codes" onRetry={() => void list.refetch()} /> : <EmptyState icon="pricetag-outline" title="No promo codes" />}
      renderItem={({ item }) => {
        const st = promoState(item);
        return (
          <ListRow
            icon="pricetag-outline"
            title={item.code}
            subtitle={[discountText(item), `${item.used_count}${item.max_uses != null ? ` / ${item.max_uses}` : ''} used`, item.expires_at ? `until ${fullDay(item.expires_at)}` : null].filter(Boolean).join(' · ')}
            badge={{ tone: st.tone, label: st.label }}
            onPress={() => router.push(`/staff/promo/${item.id}`)}
          />
        );
      }}
    />
  );
}

/** Soul Points rate: how many points equal how many EGP when a guest spends points at booking. */
function PointsRateCard({ canWrite }: { canWrite: boolean }) {
  const rate = usePointsRate();
  const save = useSavePointsRate();
  const [draft, setDraft] = useState<{ points: string; egp: string } | null>(null);
  const current = rate.data ?? null;
  const values = draft ?? { points: current ? String(current.points) : '', egp: current ? String(current.egp) : '' };
  const p = Number(values.points);
  const e = Number(values.egp);
  const valid = p > 0 && e > 0;
  const error = save.error ? toApiError(save.error).message : null;
  return (
    <Card>
      <AppText variant="bodyStrong">Soul Points</AppText>
      <AppText variant="secondary">
        Guests earn 1 point per EGP when they check out. Set what points are worth when a guest uses them at booking.
      </AppText>
      {rate.isLoading ? (
        <LoadingIndicator />
      ) : (
        <>
          <View style={styles.rateRow}>
            <View style={styles.flex}>
              <TextInput label="Points" value={values.points} onChangeText={(v) => setDraft({ ...values, points: v })} keyboardType="number-pad" editable={canWrite} />
            </View>
            <AppText variant="bodyStrong" style={styles.equals}>=</AppText>
            <View style={styles.flex}>
              <TextInput label="EGP" value={values.egp} onChangeText={(v) => setDraft({ ...values, egp: v })} keyboardType="decimal-pad" editable={canWrite} />
            </View>
          </View>
          <AppText variant="caption">
            {current
              ? `Now: ${current.points.toLocaleString('en-US')} points = EGP ${current.egp.toLocaleString('en-US')}`
              : 'Spending points is off until a rate is saved. Guests still earn points.'}
          </AppText>
          {error ? <AppText variant="secondary" style={styles.error}>{error}</AppText> : null}
          {canWrite ? (
            <View style={styles.rateActions}>
              <PrimaryButton
                title="Save rate"
                loading={save.isPending}
                disabled={!valid}
                onPress={() => save.mutate({ points: p, egp: e }, { onSuccess: () => setDraft(null) })}
                style={styles.flex}
              />
              {current ? (
                <SecondaryButton title="Switch off" disabled={save.isPending} onPress={() => save.mutate(null, { onSuccess: () => setDraft(null) })} style={styles.flex} />
              ) : null}
            </View>
          ) : null}
        </>
      )}
    </Card>
  );
}

export function StaffPromoCode() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const isNew = id === 'new';
  return (
    <StackScreen title={isNew ? 'New promo code' : 'Promo code'}>
      <PageGate pages={['promo_codes']} what="Promo codes">
        <PromoDetail id={isNew ? null : Number(id)} />
      </PageGate>
    </StackScreen>
  );
}

const EMPTY: PromoInput = { code: '', description: '', discount_percent: '', discount_amount: '', max_uses: '', expires_at: '', once_per_guest: true, active: true };

function toInput(p: PromoCode): PromoInput {
  return {
    code: p.code,
    description: p.description ?? '',
    discount_percent: p.discount_percent ?? '',
    discount_amount: p.discount_amount ?? '',
    max_uses: p.max_uses ?? '',
    expires_at: p.expires_at ? String(p.expires_at).slice(0, 10) : '',
    once_per_guest: p.once_per_guest,
    active: p.active,
  };
}

/** Quick checks mirroring the server's messages (promoCodesAdmin.js); the server decides. */
export function validatePromo(v: PromoInput): string | null {
  if (!v.code.trim()) return 'Code is required';
  const hasPct = v.discount_percent !== '';
  const hasAmt = v.discount_amount !== '';
  if (!hasPct && !hasAmt) return 'Set a discount percent or fixed amount';
  if (hasPct && hasAmt) return 'Use either percent or fixed amount, not both';
  if (hasPct && (Number(v.discount_percent) < 1 || Number(v.discount_percent) > 100)) return 'Percent must be between 1 and 100';
  if (hasAmt && !(Number(v.discount_amount) > 0)) return 'The fixed amount must be more than 0';
  if (v.max_uses !== '' && !(Number(v.max_uses) >= 1)) return 'Maximum uses must be at least 1';
  if (v.expires_at && !/^\d{4}-\d{2}-\d{2}$/.test(v.expires_at)) return 'Enter the expiry as YYYY-MM-DD';
  return null;
}

const num = (s: string): number | '' => {
  const clean = s.replace(/[^\d]/g, '');
  return clean === '' ? '' : Number(clean);
};

function PromoDetail({ id }: { id: number | null }) {
  const router = useRouter();
  const canWrite = useSession((s) => canWritePage(s.staffUser, 'promo_codes'));
  const list = usePromoCodes();
  const save = useSavePromo();
  const toggle = usePromoActive();
  const existing = id != null ? list.data?.find((p) => p.id === id) : undefined;
  const [form, setForm] = useState<PromoInput | null>(id == null ? EMPTY : null);
  const [problem, setProblem] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<null | 'save' | 'toggle'>(null);
  const [kind, setKind] = useState<'percent' | 'amount'>('percent');

  if (id != null && !existing) {
    if (list.error) return <LoadError error={list.error} what="this promo code" onRetry={() => void list.refetch()} />;
    return list.isLoading ? <LoadingIndicator label="Loading" /> : <EmptyState icon="help-circle-outline" title="Promo code not found" />;
  }
  const editing = form !== null;
  const set = (patch: Partial<PromoInput>) => setForm((f) => ({ ...(f ?? EMPTY), ...patch }));
  const startEdit = () => {
    const f = toInput(existing!);
    setKind(f.discount_amount !== '' ? 'amount' : 'percent');
    setForm(f);
  };
  const submit = () => {
    if (!form) return;
    const p = validatePromo(form);
    setProblem(p);
    if (!p) setConfirm('save');
  };
  const run = () => {
    if (confirm === 'save' && form && !save.isPending) {
      save.mutate(
        { input: form, id: id ?? undefined },
        {
          onSuccess: (saved) => {
            setConfirm(null);
            if (id == null) router.replace(`/staff/promo/${saved.id}`);
            else setForm(null);
          },
          onError: () => setConfirm(null),
        },
      );
    }
    if (confirm === 'toggle' && existing && !toggle.isPending) {
      toggle.mutate({ id: existing.id, active: !existing.active }, { onSettled: () => setConfirm(null) });
    }
  };
  const err = save.error ?? toggle.error;

  return (
    <ScrollView contentContainerStyle={styles.detail} keyboardShouldPersistTaps="handled">
      {!editing && existing ? (
        <>
          <AppText variant="title" selectable>
            {existing.code}
          </AppText>
          <StatusBadge tone={promoState(existing).tone} label={promoState(existing).label} />
          <Card>
            <Field name="Discount" value={discountText(existing)} />
            <Field name="Used" value={`${existing.used_count}${existing.max_uses != null ? ` of ${existing.max_uses}` : ''}`} />
            <Field name="Expires" value={existing.expires_at ? fullDay(existing.expires_at) : 'Never'} />
            <Field name="Once per guest" value={existing.once_per_guest ? 'Yes' : 'No'} />
            <Field name="Applies to" value={existing.applies_to} />
            <Field name="Sales person" value={existing.sales_person_name} />
            <Field name="Description" value={existing.description} />
          </Card>
          {canWrite ? (
            <>
              <SecondaryButton title="Edit" icon="create-outline" onPress={startEdit} />
              <SecondaryButton title={existing.active ? 'Turn off' : 'Turn on'} icon={existing.active ? 'pause-circle-outline' : 'play-circle-outline'} loading={toggle.isPending} onPress={() => setConfirm('toggle')} />
            </>
          ) : null}
          <AppText variant="caption">Which units, projects or destinations a code applies to is set on the website.</AppText>
        </>
      ) : form ? (
        <>
          <TextInput label="Code" value={form.code} onChangeText={(v) => set({ code: v.toUpperCase().replace(/\s/g, '') })} autoCapitalize="characters" autoCorrect={false} />
          <View style={styles.wrap}>
            <Chip label="Percent" selected={kind === 'percent'} onPress={() => (setKind('percent'), set({ discount_amount: '' }))} />
            <Chip label="Fixed amount (EGP)" selected={kind === 'amount'} onPress={() => (setKind('amount'), set({ discount_percent: '' }))} />
          </View>
          {kind === 'percent' ? (
            <TextInput label="Percent off (1–100)" value={String(form.discount_percent)} onChangeText={(v) => set({ discount_percent: num(v) })} keyboardType="number-pad" />
          ) : (
            <TextInput label="Amount off (EGP)" value={String(form.discount_amount)} onChangeText={(v) => set({ discount_amount: num(v) })} keyboardType="number-pad" />
          )}
          <TextInput label="Maximum uses (empty = unlimited)" value={String(form.max_uses)} onChangeText={(v) => set({ max_uses: num(v) })} keyboardType="number-pad" />
          <TextInput label="Expires on (YYYY-MM-DD, empty = never)" value={form.expires_at} onChangeText={(v) => set({ expires_at: v.trim() })} autoCapitalize="none" />
          <TextInput label="Description (optional)" value={form.description} onChangeText={(v) => set({ description: v })} multiline maxLength={500} />
          <SwitchRow text="Once per guest" value={form.once_per_guest} onChange={(v) => set({ once_per_guest: v })} />
          <SwitchRow text="Active" value={form.active} onChange={(v) => set({ active: v })} />
          {problem || err ? (
            <AppText variant="secondary" style={styles.error} accessibilityRole="alert">
              {problem ?? toApiError(err).message}
            </AppText>
          ) : null}
          <PrimaryButton title={id == null ? 'Create promo code' : 'Save changes'} loading={save.isPending} onPress={submit} />
          {id != null ? <SecondaryButton title="Cancel" onPress={() => setForm(null)} disabled={save.isPending} /> : null}
        </>
      ) : null}
      {!editing && err ? <AppText variant="secondary" style={styles.error}>{toApiError(err).message}</AppText> : null}
      <ConfirmationDialog
        visible={confirm !== null}
        title={confirm === 'toggle' ? (existing?.active ? `Turn off ${existing.code}?` : `Turn on ${existing?.code}?`) : id == null ? `Create ${form?.code}?` : `Save ${form?.code}?`}
        message={
          confirm === 'toggle'
            ? existing?.active
              ? 'Guests can no longer use it. Bookings already made keep their discount.'
              : 'Guests can use it again on the website and in the app.'
            : form
              ? [discountText({ discount_percent: form.discount_percent === '' ? null : form.discount_percent, discount_amount: form.discount_amount === '' ? null : form.discount_amount }), form.active ? 'active' : 'off'].join(' · ')
              : undefined
        }
        confirmLabel={confirm === 'toggle' ? (existing?.active ? 'Turn off' : 'Turn on') : id == null ? 'Create' : 'Save'}
        busy={save.isPending || toggle.isPending}
        onConfirm={run}
        onCancel={() => setConfirm(null)}
      />
    </ScrollView>
  );
}

function SwitchRow({ text, value, onChange }: { text: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={styles.switchRow}>
      <AppText variant="body" style={styles.flex}>
        {text}
      </AppText>
      <Switch accessibilityLabel={text} value={value} onValueChange={onChange} trackColor={{ true: colors.primary, false: colors.borderStrong }} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingHorizontal: screenPadding, paddingBottom: spacing.xxxl },
  header: { gap: spacing.sm, paddingVertical: spacing.sm },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  rateRow: { flexDirection: 'row', alignItems: 'flex-end', gap: spacing.sm },
  equals: { paddingBottom: spacing.md },
  rateActions: { flexDirection: 'row', gap: spacing.sm },
  detail: { padding: screenPadding, gap: spacing.md, paddingBottom: spacing.xxxl },
  switchRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44 },
  error: { color: colors.danger },
});
