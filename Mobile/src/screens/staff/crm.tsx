import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { FlatList, Linking, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { listLeads, type Lead } from '@/api/endpoints/pms';
import { toApiError } from '@/api/errors';
import { pmsKeys, useConversationGuest, useInboxMe, useLeads, useLeadStage } from '@/api/pms-queries';
import { useSession } from '@/auth/session-store';
import { Chip, Section } from '@/components/guest';
import { AppText, Card, ConfirmationDialog, EmptyState, LoadingIndicator, SearchInput, SecondaryButton, StatusBadge, type Tone } from '@/components/ui';
import { canOpenPage, canWritePage } from '@/pms/access';
import { colors, screenPadding, spacing } from '@/theme';
import { day, Field, label, ListRow, LoadError, PageGate, SkeletonRows, StackScreen, timeAgo, RowGap } from './shared';

const STAGE_TONE: Record<Lead['stage_kind'], Tone> = { open: 'info', won: 'success', lost: 'neutral' };

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** CRM = the inbox's leads pipeline (Server/src/routes/pms/inbox/leads.js); the server limits it to the person's own leads unless they see every chat. */
export function StaffCrm() {
  return (
    <StackScreen title="CRM">
      <PageGate pages={['leads']} what="CRM">
        <LeadList />
      </PageGate>
    </StackScreen>
  );
}

function LeadList() {
  const router = useRouter();
  const me = useInboxMe();
  const [stage, setStage] = useState<string | undefined>('open');
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim(), 400);
  const leads = useLeads({ ...(stage ? { stage } : {}), ...(term ? { search: term } : {}) });
  const stages = me.data?.stages ?? [];
  const items = leads.data?.items ?? [];
  return (
    <FlatList
      data={items}
      keyExtractor={(l) => String(l.id)}
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      ItemSeparatorComponent={RowGap}
      refreshControl={<RefreshControl refreshing={leads.isRefetching} onRefresh={() => void leads.refetch()} tintColor={colors.primary} />}
      ListHeaderComponent={
        <View style={styles.header}>
          <SearchInput value={search} onChangeText={setSearch} placeholder="Search name, phone or booking ref" />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            <Chip label="Open" selected={stage === 'open'} onPress={() => setStage('open')} />
            <Chip label="All" selected={!stage} onPress={() => setStage(undefined)} />
            {stages.map((s) => (
              <Chip key={s.key} label={s.name_en} selected={stage === s.key} onPress={() => setStage(s.key)} />
            ))}
          </ScrollView>
          {leads.data ? (
            <AppText variant="secondary">
              {items.length === 1 ? '1 lead' : `${items.length} leads`}
              {leads.data.canSeeAll ? '' : ' · yours only'}
            </AppText>
          ) : null}
        </View>
      }
      ListEmptyComponent={
        leads.isLoading ? (
          <SkeletonRows />
        ) : leads.error ? (
          <LoadError error={leads.error} what="leads" onRetry={() => void leads.refetch()} />
        ) : (
          <EmptyState icon="people-outline" title="No leads" message={term ? 'Try another name or number.' : 'Leads you work on appear here.'} />
        )
      }
      renderItem={({ item }) => (
        <ListRow
          avatar={item.customer_name || item.phone || 'Lead'}
          title={item.customer_name || item.phone || `Lead #${item.id}`}
          subtitle={[item.project, item.check_in ? `${day(item.check_in)} → ${day(item.check_out)}` : null, item.owner_name].filter(Boolean).join(' · ')}
          meta={timeAgo(item.updated_at)}
          badge={{ tone: STAGE_TONE[item.stage_kind] ?? 'neutral', label: item.stage_name || label(item.stage_key) }}
          onPress={() => router.push(`/staff/crm/${item.id}`)}
        />
      )}
    />
  );
}

/** A lead from any loaded list, else from the person's full lead list (there is no single-lead endpoint). */
function useLead(id: number) {
  const qc = useQueryClient();
  const cached = qc
    .getQueriesData<{ items: Lead[] }>({ queryKey: ['pms', 'leads'] })
    .flatMap(([, d]) => d?.items ?? [])
    .find((l) => l.id === id);
  const enabled = useSession((s) => canOpenPage(s.staffUser, 'leads'));
  const all = useQuery({ queryKey: pmsKeys.leads({}), queryFn: () => listLeads({}), enabled: enabled && !cached });
  return { lead: cached ?? all.data?.items.find((l) => l.id === id), query: all };
}

export function StaffLead() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <StackScreen title="Lead">
      <PageGate pages={['leads']} what="CRM">
        <LeadDetail id={Number(id)} />
      </PageGate>
    </StackScreen>
  );
}

const FOLLOW_UPS = [
  { text: 'Tomorrow', days: 1 },
  { text: 'In 3 days', days: 3 },
  { text: 'Next week', days: 7 },
];

function LeadDetail({ id }: { id: number }) {
  const router = useRouter();
  const user = useSession((s) => s.staffUser);
  const { lead, query } = useLead(id);
  const me = useInboxMe();
  const move = useLeadStage();
  const seesStays = !!lead?.conversation_id && canOpenPage(user, 'inbox');
  const stays = useConversationGuest(lead?.conversation_id ?? 0, seesStays);
  const [target, setTarget] = useState<string | null>(null);
  const [followUpDays, setFollowUpDays] = useState<number | null>(null);

  if (!lead) {
    if (query.error) return <LoadError error={query.error} what="this lead" onRetry={() => void query.refetch()} />;
    if (query.isLoading || query.isFetching) return <LoadingIndicator label="Loading lead" />;
    return <EmptyState icon="help-circle-outline" title="Lead not found" message="It may belong to someone else, or it was removed." />;
  }

  const canEdit = canWritePage(user, 'leads');
  const stages = me.data?.stages ?? [];
  const targetStage = stages.find((s) => s.key === target);
  const needsFollowUp = !!targetStage && !!Number(targetStage.requires_follow_up);
  const confirm = () => {
    if (!targetStage || move.isPending) return;
    const followUpAt = needsFollowUp && followUpDays ? Date.now() + followUpDays * 86_400_000 : undefined;
    move.mutate(
      { id: lead.id, stage: targetStage.key, followUpAt },
      {
        onSuccess: () => {
          setTarget(null);
          setFollowUpDays(null);
        },
      },
    );
  };

  return (
    <ScrollView contentContainerStyle={styles.detail}>
      <View style={styles.titleRow}>
        <AppText variant="title" selectable style={styles.flex}>
          {lead.customer_name || lead.phone || `Lead #${lead.id}`}
        </AppText>
        <StatusBadge tone={STAGE_TONE[lead.stage_kind] ?? 'neutral'} label={lead.stage_name || label(lead.stage_key)} />
      </View>
      <Card>
        <Field name="Phone" value={lead.phone} selectable />
        <Field name="Email" value={lead.email} selectable />
        <Field name="Owner" value={lead.owner_name} />
        <Field name="Project" value={lead.project} />
        <Field name="Dates" value={lead.check_in ? `${day(lead.check_in)} → ${day(lead.check_out)}` : null} />
        <Field name="Guests" value={lead.guests} />
        <Field name="Budget" value={lead.budget} />
        <Field name="Source" value={label(lead.source)} />
        <Field name="Temperature" value={label(lead.temperature)} />
        <Field name="Next follow-up" value={lead.next_follow_up ? new Date(Number(lead.next_follow_up)).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : null} />
        <Field name="Booking ref" value={lead.booking_ref} selectable />
        <Field name="Lost reason" value={lead.lost_reason} />
      </Card>
      <View style={styles.actions}>
        {lead.phone ? <SecondaryButton title="Call" icon="call-outline" onPress={() => Linking.openURL(`tel:${lead.phone}`)} /> : null}
        {lead.conversation_id && canOpenPage(user, 'inbox') ? (
          <SecondaryButton title="Open chat" icon="chatbubbles-outline" onPress={() => router.push(`/staff/inbox/${lead.conversation_id}`)} />
        ) : null}
        {lead.reservation_id && canOpenPage(user, 'reservations') ? (
          <SecondaryButton title="Open booking" icon="calendar-outline" onPress={() => router.push(`/staff/bookings/${lead.reservation_id}`)} />
        ) : null}
      </View>

      {canEdit && stages.length ? (
        <Section title="Move to">
          <View style={styles.wrap}>
            {stages
              .filter((s) => s.key !== lead.stage_key)
              .map((s) => (
                <Chip key={s.key} label={s.name_en} selected={target === s.key} onPress={() => setTarget(s.key)} />
              ))}
          </View>
          {needsFollowUp ? (
            <>
              <AppText variant="secondary">This stage needs a follow-up date.</AppText>
              <View style={styles.wrap}>
                {FOLLOW_UPS.map((f) => (
                  <Chip key={f.days} label={f.text} selected={followUpDays === f.days} onPress={() => setFollowUpDays(f.days)} />
                ))}
              </View>
            </>
          ) : null}
          {move.error ? (
            <AppText variant="secondary" style={styles.error} accessibilityRole="alert">
              {toApiError(move.error).message}
            </AppText>
          ) : null}
        </Section>
      ) : null}

      {seesStays ? (
        <Section title="Stays">
          {stays.isLoading ? (
            <LoadingIndicator label="Loading stays" />
          ) : stays.data?.reservations.length ? (
            stays.data.reservations.map((r) => (
              <ListRow
                key={r.id}
                title={[r.unit_number || r.unit_title, r.compound].filter(Boolean).join(' · ') || `Reservation #${r.id}`}
                subtitle={`${day(r.check_in)} → ${day(r.check_out)}`}
                badge={{ tone: 'neutral', label: label(r.status) }}
                onPress={canOpenPage(user, 'reservations') ? () => router.push(`/staff/bookings/${r.id}`) : undefined}
              />
            ))
          ) : (
            <AppText variant="secondary">No stays found for this phone number.</AppText>
          )}
        </Section>
      ) : null}

      <ConfirmationDialog
        visible={!!targetStage && (!needsFollowUp || !!followUpDays)}
        title={`Move to ${targetStage?.name_en ?? ''}?`}
        message={targetStage?.kind === 'won' ? 'This marks the lead as won.' : targetStage?.kind === 'lost' ? 'This marks the lead as lost.' : undefined}
        confirmLabel="Move lead"
        busy={move.isPending}
        onConfirm={confirm}
        onCancel={() => {
          setTarget(null);
          setFollowUpDays(null);
        }}
      />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  list: { paddingHorizontal: screenPadding, paddingBottom: spacing.xxxl },
  header: { gap: spacing.sm, paddingTop: spacing.sm, paddingBottom: spacing.md },
  chips: { gap: spacing.xs, paddingRight: spacing.lg },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  detail: { padding: screenPadding, gap: spacing.md, paddingBottom: spacing.xxxl },
  titleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: spacing.sm },
  actions: { gap: spacing.xs },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  error: { color: colors.danger },
});
