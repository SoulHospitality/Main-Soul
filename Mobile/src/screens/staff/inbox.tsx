import { useQueryClient } from '@tanstack/react-query';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  TextInput as RNTextInput,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { CHAT_TYPES, getOlderMessages, type ChatMessage, type ChatStatus, type ChatType, type ConversationQuery, type ConversationRow, type InboxMe, type InboxState, type LeadOutcome } from '@/api/endpoints/pms';
import { toApiError } from '@/api/errors';
import {
  useChatAction,
  useChatNote,
  useConversation,
  useConversationGuest,
  useConversations,
  useInboxLiveRefresh,
  useInboxMe,
  useMarkRead,
  useSendReply,
  type ChatAction,
} from '@/api/pms-queries';
import { useSession } from '@/auth/session-store';
import { Chip } from '@/components/guest';
import { type IconName, AppText, ConfirmationDialog, EmptyState, Icon, LoadingIndicator, Modal, PrimaryButton, SearchInput, SecondaryButton, StatusBadge, type Tone } from '@/components/ui';
import { canOpenPage, canWritePage } from '@/pms/access';
import { useInboxChannel } from '@/realtime/socket';
import { colors, radii, screenPadding, shadows, sizes, spacing, type } from '@/theme';
import { day, label, ListRow, LiveStatus, LoadError, PageGate, SkeletonRows, StackScreen, timeAgo, RowGap, StaffHeader, Segmented } from './shared';

export const CHAT_STATUS: Record<ChatStatus, { tone: Tone; text: string }> = {
  needs_reply: { tone: 'warning', text: 'Needs reply' },
  waiting_customer: { tone: 'neutral', text: 'Waiting for guest' },
  snoozed: { tone: 'info', text: 'Snoozed' },
  closed: { tone: 'neutral', text: 'Closed' },
};

const CHANNEL_ICON: Record<string, IconName> = { whatsapp: 'logo-whatsapp', instagram: 'logo-instagram', messenger: 'logo-facebook', website: 'globe-outline', email: 'mail' };

/** "All" is every chat the person can see: open, waiting, snoozed and closed. */
type Queue = 'mine' | 'unassigned' | 'all';
const QUEUES: { key: Queue; text: string }[] = [
  { key: 'mine', text: 'Mine' },
  { key: 'unassigned', text: 'Unassigned' },
  { key: 'all', text: 'All' },
];
/** The first chip is "no state filter": open chats in Mine/Unassigned, everything in All. */
const STATES: { key: InboxState | undefined; text: string }[] = [
  { key: undefined, text: 'Active' },
  { key: 'unread', text: 'Unread' },
  { key: 'needs_reply', text: 'Needs reply' },
  { key: 'overdue', text: 'Overdue' },
  { key: 'snoozed', text: 'Snoozed' },
];

type Stage = NonNullable<InboxMe['stages']>[number];

const CHANNEL_NAME: Record<string, string> = { whatsapp: 'WhatsApp', instagram: 'Instagram', messenger: 'Messenger', website: 'Website chat', email: 'Email' };

/** What a chat is at a glance: the channel, who the person is, and their lead status. */
function chatTags(c: ConversationRow, stages: Stage[]): { tone: Tone; label: string }[] {
  const tags: { tone: Tone; label: string }[] = [{ tone: 'neutral', label: CHANNEL_NAME[c.channel_kind] ?? label(c.channel_kind) }];
  tags.push(c.type === 'unknown' ? { tone: 'warning', label: 'Unclassified' } : { tone: 'neutral', label: label(c.type) });
  if (c.stage_key) {
    const st = stages.find((x) => x.key === c.stage_key);
    tags.push({ tone: st?.kind === 'won' ? 'success' : st?.kind === 'lost' ? 'danger' : 'warning', label: st?.name_en ?? label(c.stage_key) });
  }
  return tags;
}

/** A classification's name (HR stays in capitals). */
const typeLabel = (t: ChatType) => (t === 'unknown' ? 'Unclassified' : t === 'hr' ? 'HR' : label(t));

/** What a chat is, in one word: its lead status for sales chats, otherwise who the person is. */
function chatStatusLabel(type: ChatType, stageKey: string | null | undefined, stages: Stage[]): string {
  if (type === 'sales_lead' && stageKey) return stages.find((s) => s.key === stageKey)?.name_en ?? label(stageKey);
  return typeLabel(type);
}

const stageText = (s: Stage) => (s.kind === 'won' ? `${s.name_en} (booked)` : s.name_en);

function useDebounced<T>(value: T, ms: number): T {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

/** After a reconnection, reload everything inbox-related (events sent while offline were missed). */
function useInboxLive(openId?: number) {
  const qc = useQueryClient();
  useInboxChannel(() => void qc.invalidateQueries({ queryKey: ['pms', 'inbox'] }));
  useInboxLiveRefresh(openId);
}

export function StaffInbox() {
  return (
    <SafeAreaView edges={['left', 'right']} style={styles.root}>
      <PageGate pages={['inbox']} what="the inbox">
        <InboxList />
      </PageGate>
    </SafeAreaView>
  );
}

function InboxList() {
  const router = useRouter();
  const me = useInboxMe();
  const [queue, setQueue] = useState<Queue>('mine');
  const [state, setState] = useState<InboxState | undefined>();
  // Classification filter: a chat type ('unknown' = not classified yet).
  const [kind, setKind] = useState<ChatType | undefined>();
  const [search, setSearch] = useState('');
  const term = useDebounced(search.trim(), 400);
  const q: ConversationQuery = {
    view: queue === 'mine' ? 'mine' : queue === 'all' ? 'all' : 'open',
    ...(queue === 'unassigned' ? { assigned: 'none' as const } : {}),
    ...(state ? { state } : {}),
    ...(kind ? { type: kind } : {}),
    ...(term ? { search: term } : {}),
  };
  const list = useConversations(q);
  useInboxLive();

  if (me.data && !me.data.access) {
    return <EmptyState icon="chatbubbles-outline" title="Inbox not set up for you" message="Your account isn't on the inbox team yet. Ask your manager to add you." />;
  }
  const counts = list.data?.counts;
  const queueCount: Record<Queue, number | undefined> = { mine: counts?.mine, unassigned: counts?.unassigned, all: undefined };
  const items = list.data?.items ?? [];

  return (
    <FlatList
      data={items}
      keyExtractor={(c) => String(c.id)}
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      ItemSeparatorComponent={RowGap}
      refreshControl={<RefreshControl refreshing={list.isRefetching} onRefresh={() => void list.refetch()} tintColor={colors.primary} />}
      ListHeaderComponent={
        <View style={styles.header}>
          <StaffHeader
            title="Inbox"
            subtitle={counts ? `${counts.states.needs_reply} need a reply · ${counts.states.unread} unread` : undefined}
            right={
              <Pressable accessibilityRole="button" accessibilityLabel="Urgent calls" onPress={() => router.push('/staff/records/urgent-calls')} hitSlop={spacing.xs} style={styles.roundAction}>
                <Icon name="call-outline" size={sizes.iconSm} color={colors.primary} />
              </Pressable>
            }
          />
          <LiveStatus />
          <SearchInput value={search} onChangeText={setSearch} placeholder="Search name or phone" />
          <Segmented items={QUEUES.map((x) => ({ key: x.key, label: x.text, count: queueCount[x.key] }))} value={queue} onChange={setQueue} />
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips}>
            {STATES.map((x) => {
              const n = x.key ? counts?.states?.[x.key] : undefined;
              const text = !x.key && queue === 'all' ? 'Everything' : x.text;
              return <Chip key={x.key ?? 'any'} label={n ? `${text} ${n}` : text} selected={state === x.key} onPress={() => setState(x.key)} />;
            })}
          </ScrollView>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.chips} accessibilityLabel="Classification filter">
            <Chip label="Anyone" selected={!kind} onPress={() => setKind(undefined)} />
            {(['unknown', ...CHAT_TYPES] as ChatType[]).map((t) => (
              <Chip key={t} label={typeLabel(t)} selected={kind === t} onPress={() => setKind(kind === t ? undefined : t)} />
            ))}
          </ScrollView>
        </View>
      }
      ListEmptyComponent={
        list.isLoading ? (
          <SkeletonRows />
        ) : list.error ? (
          <LoadError error={list.error} what="conversations" onRetry={() => void list.refetch()} />
        ) : (
          <EmptyState icon="checkmark-done-outline" title={term ? 'No chats match' : 'Nothing here'} message={term ? 'Try another name or number.' : 'New chats appear here as they arrive.'} />
        )
      }
      renderItem={({ item }) => <ConversationListRow c={item} stages={me.data?.stages ?? []} onPress={() => router.push(`/staff/inbox/${item.id}`)} />}
    />
  );
}

function ConversationListRow({ c, stages, onPress }: { c: ConversationRow; stages: Stage[]; onPress: () => void }) {
  const who = c.assignees?.length ? c.assignees.map((a) => a.name).join(', ') : c.status === 'closed' ? '' : 'Unassigned';
  return (
    <ListRow
      avatar={c.customer_name || c.phone || 'Guest'}
      avatarBadge={CHANNEL_ICON[c.channel_kind] ?? 'chatbubble'}
      title={c.customer_name || c.phone || `Chat #${c.id}`}
      tags={chatTags(c, stages)}
      subtitle={[c.last_message_preview, who].filter(Boolean).join('\n')}
      meta={timeAgo(c.last_message_at)}
      badge={toBadge(c.status)}
      unread={Number(c.unread_count) || 0}
      onPress={onPress}
    />
  );
}

// ---------------- Conversation ----------------

export function StaffConversation() {
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <PageGate pages={['inbox']} what="the inbox">
      <Conversation id={Number(id)} />
    </PageGate>
  );
}

function Conversation({ id }: { id: number }) {
  const insets = useSafeAreaInsets();
  const user = useSession((s) => s.staffUser);
  const canWrite = canWritePage(user, 'inbox');
  const chat = useConversation(id);
  const me = useInboxMe();
  const send = useSendReply(id);
  const markRead = useMarkRead(id);
  const [text, setText] = useState('');
  const [sheet, setSheet] = useState<null | 'actions' | 'close' | 'info' | 'status' | 'classify'>(null);
  const take = useChatAction(id);
  const sending = useRef(false);
  // Older messages, loaded when the guest scrolls to the top of the chat.
  const [older, setOlder] = useState<{ messages: ChatMessage[]; hasOlder: boolean | null }>({ messages: [], hasOlder: null });
  const [olderState, setOlderState] = useState<'idle' | 'loading' | 'error'>('idle');
  const loadingOlder = useRef(false);
  useInboxLive(id);

  const unread = Number(chat.data?.conversation.unread_count) || 0;
  const { mutate: read } = markRead;
  useEffect(() => {
    if (unread > 0) read();
  }, [unread, read]);

  const c = chat.data?.conversation;
  const stages = me.data?.stages ?? [];
  const lead = c?.current_lead_id ? (chat.data?.leads ?? []).find((l) => l.id === c.current_lead_id) ?? null : null;
  const leadOpen = !lead || stages.find((s) => s.key === lead.stage_key)?.kind === 'open';
  const statusText = c ? chatStatusLabel(c.type, lead?.stage_key, stages) : '';
  const title = c ? c.customer_name || c.phone || `Chat #${c.id}` : 'Chat';
  // Newest at the bottom: the list is inverted, so newest first in the data.
  const recent = chat.data?.messages ?? [];
  const recentIds = new Set(recent.map((m) => m.id));
  const messages = [...older.messages.filter((m) => !recentIds.has(m.id)), ...recent].reverse();
  const hasOlder = older.hasOlder ?? Boolean(chat.data?.has_older_messages);
  const loadOlder = async () => {
    const first = older.messages[0] ?? recent[0];
    if (!first || !hasOlder || loadingOlder.current) return;
    loadingOlder.current = true;
    setOlderState('loading');
    try {
      const res = await getOlderMessages(id, first);
      setOlder((prev) => ({ messages: [...res.messages, ...prev.messages], hasOlder: res.has_older }));
      setOlderState('idle');
    } catch {
      setOlderState('error');
    } finally {
      loadingOlder.current = false;
    }
  };
  const canSend = canWrite && !!text.trim() && !send.isPending;
  const myId = me.data?.user?.id;
  const onIt = !!myId && !!c?.assignees?.some((a) => a.id === myId);

  const submit = () => {
    const body = text.trim();
    if (!body || sending.current || send.isPending) return;
    sending.current = true;
    send.mutate(body, {
      onSuccess: () => setText(''), // the draft stays if sending fails
      onSettled: () => {
        sending.current = false;
      },
    });
  };

  return (
    <StackScreen
      title={title}
      trailing={
        c ? (
          <View style={styles.headerActions}>
            <Pressable accessibilityRole="button" accessibilityLabel="Guest details" onPress={() => setSheet('info')} hitSlop={spacing.xs} style={styles.headerBtn}>
              <Icon name="person-circle-outline" color={colors.primary} />
            </Pressable>
            {canWrite ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={c.type === 'unknown' ? 'Classify this chat' : `Classification: ${label(c.type)}`}
                accessibilityHint="Who is this: sales lead, broker, spam…"
                onPress={() => setSheet('classify')}
                hitSlop={spacing.xs}
                style={styles.headerBtn}
              >
                <Icon name="pricetags-outline" color={c.type === 'unknown' ? colors.warning : colors.primary} />
              </Pressable>
            ) : null}
            {canWrite ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Chat actions"
                accessibilityHint="Snooze, leave, status and notes"
                onPress={() => setSheet('actions')}
                hitSlop={spacing.xs}
                style={styles.headerBtn}
              >
                <Icon name="ellipsis-horizontal-circle-outline" color={colors.primary} />
              </Pressable>
            ) : null}
          </View>
        ) : undefined
      }
    >
      {!chat.data ? (
        chat.error ? (
          <LoadError error={chat.error} what="this chat" onRetry={() => void chat.refetch()} />
        ) : (
          <LoadingIndicator label="Loading chat" />
        )
      ) : (
        <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={insets.top + sizes.headerHeight}>
          <View style={styles.statusBar}>
            <StatusBadge {...toBadge(c!.status)} />
            <View style={styles.whoRow}>
              <AppText variant="caption" numberOfLines={1} style={[styles.flexShrink, !c!.assignees?.length && styles.unassigned]}>
                {c!.assignees?.length ? `On it: ${c!.assignees.map((a) => (a.id === myId ? 'You' : a.name)).join(', ')}` : 'Unassigned'}
              </AppText>
              {canWrite && myId && !onIt ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Take this chat"
                  accessibilityState={{ busy: take.isPending }}
                  disabled={take.isPending}
                  onPress={() => take.mutate({ kind: 'take', userId: myId })}
                  hitSlop={spacing.xs}
                  style={styles.takeBtn}
                >
                  <AppText variant="caption" style={styles.takeText}>
                    Take
                  </AppText>
                </Pressable>
              ) : null}
            </View>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={`Status: ${statusText}`}
              accessibilityHint={canWrite ? 'Set the lead status or who this is' : undefined}
              disabled={!canWrite}
              onPress={() => setSheet(c!.type === 'sales_lead' || c!.type === 'unknown' ? 'status' : 'classify')}
              hitSlop={spacing.xs}
              style={[styles.statusPill, c!.type === 'unknown' && styles.statusPillWarn]}
            >
              <Icon name="pricetag-outline" size={sizes.iconSm} color={c!.type === 'unknown' ? colors.warning : colors.primary} />
              <AppText variant="caption" numberOfLines={1} style={styles.statusPillText}>
                {statusText}
              </AppText>
              {canWrite ? <Icon name="chevron-down" size={sizes.iconSm} color={colors.textSecondary} /> : null}
            </Pressable>
          </View>
          <FlatList
            inverted
            data={messages}
            keyExtractor={(m) => String(m.id)}
            contentContainerStyle={styles.messages}
            renderItem={({ item }) => {
              const out = item.direction === 'out';
              const failed = item.delivery_status === 'failed' || !!item.error;
              return (
                <View style={[styles.bubble, out ? styles.out : styles.in]}>
                  {item.body ? (
                    <AppText variant="body" selectable style={out ? { color: colors.onPrimary } : undefined}>
                      {item.body}
                    </AppText>
                  ) : null}
                  {item.attachments?.length ? (
                    <AppText variant="caption" style={out ? { color: colors.onPrimary } : undefined}>
                      {item.attachments.length === 1 ? '1 attachment (open on the website)' : `${item.attachments.length} attachments (open on the website)`}
                    </AppText>
                  ) : null}
                  <AppText variant="caption" style={out ? styles.outMeta : undefined}>
                    {[out ? item.user_name || label(item.sender_type) : null, timeAgo(item.created_at), failed ? 'Not delivered' : null].filter(Boolean).join(' · ')}
                  </AppText>
                </View>
              );
            }}
            ListEmptyComponent={<AppText variant="secondary" style={styles.center}>No messages yet.</AppText>}
            onEndReached={() => {
              if (olderState === 'idle') void loadOlder();
            }}
            onEndReachedThreshold={0.3}
            ListFooterComponent={
              hasOlder ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => void loadOlder()}
                  disabled={olderState === 'loading'}
                  style={styles.olderButton}
                >
                  <AppText variant="caption" style={styles.center}>
                    {olderState === 'loading' ? 'Loading earlier messages…' : olderState === 'error' ? 'Could not load earlier messages. Tap to try again' : 'Load earlier messages'}
                  </AppText>
                </Pressable>
              ) : undefined
            }
          />
          {send.error ? (
            <AppText variant="secondary" style={styles.error} accessibilityRole="alert">
              {toApiError(send.error).message}
            </AppText>
          ) : null}
          {canWrite ? (
            <View style={[styles.composer, { paddingBottom: insets.bottom + spacing.xs }]}>
              <RNTextInput
                accessibilityLabel="Reply"
                value={text}
                onChangeText={setText}
                placeholder="Write a reply"
                placeholderTextColor={colors.placeholder}
                multiline
                maxLength={4000}
                style={[type.body, styles.input]}
              />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Send"
                accessibilityState={{ disabled: !canSend, busy: send.isPending }}
                disabled={!canSend}
                onPress={submit}
                style={[styles.sendBtn, !canSend && styles.sendOff]}
              >
                <Icon name="send" size={sizes.iconSm} color={colors.onPrimary} />
              </Pressable>
            </View>
          ) : (
            <AppText variant="secondary" style={[styles.readOnly, { paddingBottom: insets.bottom + spacing.sm }]}>
              You have read-only access to the inbox.
            </AppText>
          )}
        </KeyboardAvoidingView>
      )}
      {c ? (
        <>
          <ChatActions
            id={id}
            visible={sheet === 'actions'}
            closing={sheet === 'close'}
            onStartClose={() => setSheet('close')}
            onClose={() => setSheet(null)}
            status={c.status}
            chatType={c.type}
            onIt={onIt}
            myId={myId}
            stages={stages}
            leadOpen={leadOpen}
          />
          <StatusSheet
            id={id}
            visible={sheet === 'status'}
            onClose={() => setSheet(null)}
            chatType={c.type}
            leadId={lead?.id ?? null}
            leadStage={lead?.stage_key ?? null}
            stages={stages}
          />
          <ClassifySheet id={id} visible={sheet === 'classify'} onClose={() => setSheet(null)} chatType={c.type} />
          <GuestSheet id={id} visible={sheet === 'info'} onClose={() => setSheet(null)} detail={chat.data!} />
        </>
      ) : null}
    </StackScreen>
  );
}

function toBadge(s: ChatStatus) {
  const v = CHAT_STATUS[s] ?? { tone: 'neutral' as Tone, text: label(s) };
  return { tone: v.tone, label: v.text };
}

const SNOOZES = [
  { text: '1 hour', ms: 3600_000 },
  { text: '3 hours', ms: 3 * 3600_000 },
  { text: '1 day', ms: 24 * 3600_000 },
];

function ChatActions({
  id,
  visible,
  closing,
  onStartClose,
  onClose,
  status,
  chatType,
  onIt,
  myId,
  stages,
  leadOpen,
}: {
  id: number;
  visible: boolean;
  closing: boolean;
  onStartClose: () => void;
  onClose: () => void;
  status: ChatStatus;
  chatType: ChatType;
  onIt: boolean;
  myId?: number;
  stages: Stage[];
  leadOpen: boolean;
}) {
  const action = useChatAction(id);
  const note = useChatNote(id);
  const [confirming, setConfirming] = useState(false);
  const [closeType, setCloseType] = useState<ChatType>(chatType);
  const [noteText, setNoteText] = useState('');
  const [outcomeStage, setOutcomeStage] = useState<string | null>(null);
  const [followUpIn, setFollowUpIn] = useState<number | null>(null);
  // Each time the close step opens, start it fresh from the chat's current type.
  const [wasClosing, setWasClosing] = useState(closing);
  if (closing !== wasClosing) {
    setWasClosing(closing);
    if (closing) {
      setCloseType(chatType);
      setOutcomeStage(null);
      setFollowUpIn(null);
      setConfirming(false);
    }
  }
  const busy = action.isPending;
  const askOutcome = closeType === 'sales_lead' && leadOpen && stages.length > 0;
  const chosen = stages.find((s) => s.key === outcomeStage);
  // The follow-up time is worked out when the chat is closed, not while the sheet is open.
  const buildOutcome = (): LeadOutcome | undefined =>
    askOutcome && chosen ? { stage: chosen.key, ...(chosen.kind === 'open' && followUpIn ? { follow_up_at: Date.now() + followUpIn } : {}) } : undefined;
  const outcomeReady = !askOutcome || (!!chosen && (chosen.kind !== 'open' || !!followUpIn));
  const keepOpen = stages.find((s) => s.kind === 'open');
  const run = (a: ChatAction, after?: () => void) => {
    if (busy) return;
    action.mutate(a, { onSuccess: () => (after ?? onClose)() });
  };

  return (
    <>
      <Modal visible={visible} title="Chat actions" onClose={onClose}>
        <ScrollView contentContainerStyle={styles.sheetBody} keyboardShouldPersistTaps="handled">
          {action.error ? (
            <AppText variant="secondary" style={styles.errorText} accessibilityRole="alert">
              {toApiError(action.error).message}
            </AppText>
          ) : null}
          {myId && onIt ? <SecondaryButton title="Leave this chat" icon="exit-outline" loading={busy} onPress={() => run({ kind: 'leave', userId: myId })} /> : null}
          {status !== 'needs_reply' ? <SecondaryButton title="Mark as needs reply" disabled={busy} onPress={() => run({ kind: 'needs_reply' })} /> : null}
          {status !== 'waiting_customer' ? <SecondaryButton title="Mark as waiting for guest" disabled={busy} onPress={() => run({ kind: 'waiting_customer' })} /> : null}
          <AppText variant="label">Snooze</AppText>
          <View style={styles.chipsWrap}>
            {SNOOZES.map((s) => (
              <Chip key={s.text} label={s.text} selected={false} onPress={() => run({ kind: 'snooze', until: Date.now() + s.ms })} />
            ))}
          </View>
          {status !== 'closed' ? (
            <SecondaryButton
              title="Close chat…"
              icon="checkmark-done-outline"
              disabled={busy}
              onPress={onStartClose}
            />
          ) : null}
          <AppText variant="label">Internal note</AppText>
          <RNTextInput
            accessibilityLabel="Internal note"
            value={noteText}
            onChangeText={setNoteText}
            placeholder="Only the team sees this"
            placeholderTextColor={colors.placeholder}
            multiline
            maxLength={4000}
            style={[type.body, styles.noteInput]}
          />
          {note.error ? <AppText variant="secondary" style={styles.errorText}>{toApiError(note.error).message}</AppText> : null}
          <SecondaryButton
            title="Add note"
            disabled={!noteText.trim()}
            loading={note.isPending}
            onPress={() => !note.isPending && note.mutate(noteText.trim(), { onSuccess: () => setNoteText('') })}
          />
        </ScrollView>
      </Modal>
      <Modal visible={closing} title="Close chat" onClose={onClose}>
        <ScrollView contentContainerStyle={styles.sheetBody}>
          <AppText variant="secondary">Who is this? The type is required to close a chat.</AppText>
          <View style={styles.chipsWrap}>
            {CHAT_TYPES.map((t) => (
              <Chip key={t} label={typeLabel(t)} selected={closeType === t} onPress={() => setCloseType(t)} />
            ))}
          </View>
          {askOutcome ? (
            <>
              <AppText variant="label">What happened to this lead?</AppText>
              <View style={styles.chipsWrap}>
                {stages.filter((s) => s.kind === 'won').map((s) => (
                  <Chip key={s.key} label={stageText(s)} selected={outcomeStage === s.key} onPress={() => setOutcomeStage(s.key)} />
                ))}
                {keepOpen ? <Chip label="Still interested: follow up" selected={outcomeStage === keepOpen.key} onPress={() => setOutcomeStage(keepOpen.key)} /> : null}
              </View>
              {chosen?.kind === 'open' ? (
                <View style={styles.chipsWrap}>
                  {FOLLOW_UPS.map((x) => (
                    <Chip key={x.text} label={x.text} selected={followUpIn === x.ms} onPress={() => setFollowUpIn(x.ms)} />
                  ))}
                </View>
              ) : null}
              <AppText variant="caption">Lost: why?</AppText>
              <View style={styles.chipsWrap}>
                {stages.filter((s) => s.kind === 'lost').map((s) => (
                  <Chip key={s.key} label={s.name_en} selected={outcomeStage === s.key} onPress={() => setOutcomeStage(s.key)} />
                ))}
              </View>
            </>
          ) : null}
          {action.error ? <AppText variant="secondary" style={styles.errorText}>{toApiError(action.error).message}</AppText> : null}
          <PrimaryButton title="Close chat" disabled={closeType === 'unknown' || !outcomeReady} onPress={() => setConfirming(true)} />
        </ScrollView>
      </Modal>
      <ConfirmationDialog
        visible={closing && confirming}
        title="Close this chat?"
        message={`It will be closed as "${label(closeType)}"${chosen && askOutcome ? `, lead: ${chosen.kind === 'open' ? 'follow up later' : chosen.name_en}` : ''}. A new message from the guest reopens it.`}
        confirmLabel="Close chat"
        busy={busy}
        onConfirm={() => {
          const outcome = buildOutcome();
          run({ kind: 'close', type: closeType, ...(outcome ? { outcome } : {}) }, () => {
            setConfirming(false);
            onClose();
          });
        }}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}

const FOLLOW_UPS = [
  { text: 'Tomorrow', ms: 24 * 3600_000 },
  { text: 'In 3 days', ms: 3 * 24 * 3600_000 },
  { text: 'In a week', ms: 7 * 24 * 3600_000 },
];

/** One place to say what a chat is: a sales lead and its status, or another kind of chat. */
function StatusSheet({
  id,
  visible,
  onClose,
  chatType,
  leadId,
  leadStage,
  stages,
}: {
  id: number;
  visible: boolean;
  onClose: () => void;
  chatType: ChatType;
  leadId: number | null;
  leadStage: string | null;
  stages: Stage[];
}) {
  const action = useChatAction(id);
  const isSales = chatType === 'sales_lead';
  const pick = (a: ChatAction) => {
    if (action.isPending) return;
    action.mutate(a, { onSuccess: onClose });
  };
  const pickStage = (s: Stage) => (isSales && leadStage === s.key ? onClose() : pick({ kind: 'lead_status', stage: s.key, leadId, isSales }));
  return (
    <Modal visible={visible} title="Lead status" onClose={onClose}>
      <ScrollView contentContainerStyle={styles.sheetBody}>
        {action.error ? (
          <AppText variant="secondary" style={styles.errorText} accessibilityRole="alert">
            {toApiError(action.error).message}
          </AppText>
        ) : null}
        <AppText variant="label">Sales lead</AppText>
        <View style={styles.chipsWrap}>
          {stages.filter((s) => s.kind !== 'lost').map((s) => (
            <Chip key={s.key} label={stageText(s)} selected={isSales && leadStage === s.key} onPress={() => pickStage(s)} />
          ))}
        </View>
        <AppText variant="label">Lost: why?</AppText>
        <View style={styles.chipsWrap}>
          {stages.filter((s) => s.kind === 'lost').map((s) => (
            <Chip key={s.key} label={s.name_en} selected={isSales && leadStage === s.key} onPress={() => pickStage(s)} />
          ))}
        </View>
      </ScrollView>
    </Modal>
  );
}

/** Who this person is: the chat's classification. Lead status is its own sheet. */
function ClassifySheet({ id, visible, onClose, chatType }: { id: number; visible: boolean; onClose: () => void; chatType: ChatType }) {
  const action = useChatAction(id);
  const pick = (t: ChatType) => {
    if (action.isPending) return;
    if (t === chatType) return onClose();
    action.mutate({ kind: 'type', type: t }, { onSuccess: onClose });
  };
  return (
    <Modal visible={visible} title="Classify" onClose={onClose}>
      <ScrollView contentContainerStyle={styles.sheetBody}>
        {action.error ? (
          <AppText variant="secondary" style={styles.errorText} accessibilityRole="alert">
            {toApiError(action.error).message}
          </AppText>
        ) : null}
        <AppText variant="label">Who is this?</AppText>
        <View style={styles.chipsWrap}>
          {CHAT_TYPES.map((t) => (
            <Chip key={t} label={typeLabel(t)} selected={chatType === t} onPress={() => pick(t)} />
          ))}
        </View>
      </ScrollView>
    </Modal>
  );
}

function GuestSheet({ id, visible, onClose, detail }: { id: number; visible: boolean; onClose: () => void; detail: NonNullable<ReturnType<typeof useConversation>['data']> }) {
  const router = useRouter();
  const opensBookings = useSession((s) => canOpenPage(s.staffUser, 'reservations'));
  const guest = useConversationGuest(id, visible);
  const c = detail.conversation;
  const stays = guest.data?.reservations ?? [];
  return (
    <Modal visible={visible} title={c.customer_name || 'Guest'} onClose={onClose}>
      <ScrollView contentContainerStyle={styles.sheetBody}>
        {c.phone ? <AppText variant="body" selectable>{c.phone}</AppText> : null}
        {c.email ? <AppText variant="body" selectable>{c.email}</AppText> : null}
        <AppText variant="secondary">{label(c.channel_kind)} · {label(c.type)}</AppText>
        <AppText variant="label">Stays</AppText>
        {guest.isLoading ? (
          <LoadingIndicator label="Loading stays" />
        ) : guest.error ? (
          <AppText variant="secondary">{toApiError(guest.error).message}</AppText>
        ) : stays.length ? (
          stays.map((r) => (
            <ListRow
              key={r.id}
              title={[r.unit_number || r.unit_title, r.compound].filter(Boolean).join(' · ') || `Reservation #${r.id}`}
              subtitle={`${day(r.check_in)} → ${day(r.check_out)}`}
              badge={{ tone: 'neutral', label: label(r.status) }}
              onPress={
                opensBookings
                  ? () => {
                      onClose();
                      router.push(`/staff/bookings/${r.id}`);
                    }
                  : undefined
              }
            />
          ))
        ) : (
          <AppText variant="secondary">No stays found for this phone number.</AppText>
        )}
        {detail.notes.length ? (
          <>
            <AppText variant="label">Notes</AppText>
            {detail.notes.map((n) => (
              <AppText key={n.id} variant="secondary">
                {n.user_name ? `${n.user_name}: ` : ''}
                {n.body}
              </AppText>
            ))}
          </>
        ) : null}
      </ScrollView>
    </Modal>
  );
}


const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.page },
  flex: { flex: 1 },
  list: { paddingHorizontal: screenPadding, paddingBottom: spacing.xxxl },
  header: { gap: spacing.sm, paddingTop: spacing.md, paddingBottom: spacing.md },
  chips: { gap: spacing.xs, paddingRight: spacing.lg },
  chipsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: spacing.xs },
  sep: { height: StyleSheet.hairlineWidth, backgroundColor: colors.border },
  roundAction: { width: 40, height: 40, borderRadius: radii.full, backgroundColor: colors.surface, boxShadow: shadows.card, alignItems: 'center', justifyContent: 'center' },
  headerActions: { flexDirection: 'row', gap: spacing.xs },
  headerBtn: { minWidth: sizes.touchTarget, minHeight: sizes.touchTarget, alignItems: 'center', justifyContent: 'center' },
  whoRow: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: spacing.xs },
  flexShrink: { flexShrink: 1 },
  unassigned: { color: colors.warning },
  takeBtn: { minHeight: sizes.touchTarget - spacing.sm, justifyContent: 'center', paddingHorizontal: spacing.sm, borderRadius: radii.full, backgroundColor: colors.primary },
  takeText: { color: colors.onPrimary, fontWeight: '600' },
  statusBar: { flexDirection: 'row', alignItems: 'center', gap: spacing.xs, paddingHorizontal: screenPadding, paddingVertical: spacing.xs },
  statusPill: { flexDirection: 'row', alignItems: 'center', gap: spacing.xxs, maxWidth: '50%', minHeight: sizes.touchTarget - spacing.sm, paddingHorizontal: spacing.sm, borderRadius: radii.full, backgroundColor: colors.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  statusPillWarn: { backgroundColor: colors.warningTint, borderColor: colors.warning },
  statusPillText: { flexShrink: 1, color: colors.text, fontWeight: '600' },
  messages: { padding: screenPadding, gap: spacing.xs, flexGrow: 1 },
  olderButton: { alignSelf: 'center', paddingVertical: spacing.sm, paddingHorizontal: spacing.md, minHeight: sizes.touchTarget, justifyContent: 'center' },
  bubble: { maxWidth: '84%', gap: spacing.xxs, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, borderRadius: radii.lg, borderCurve: 'continuous' },
  out: { alignSelf: 'flex-end', backgroundColor: colors.primary },
  in: { alignSelf: 'flex-start', backgroundColor: colors.surface },
  outMeta: { color: colors.accent },
  center: { textAlign: 'center', marginVertical: spacing.lg, transform: [{ scaleY: -1 }] },
  error: { color: colors.danger, paddingHorizontal: screenPadding },
  errorText: { color: colors.danger },
  composer: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: spacing.xs,
    paddingHorizontal: screenPadding,
    paddingTop: spacing.xs,
    backgroundColor: colors.surface,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
  },
  input: { flex: 1, maxHeight: 140, minHeight: sizes.touchTarget, paddingHorizontal: spacing.sm, paddingVertical: spacing.xs, backgroundColor: colors.surfaceMuted, borderRadius: radii.lg },
  sendBtn: { width: sizes.touchTarget, height: sizes.touchTarget, borderRadius: radii.full, backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' },
  sendOff: { opacity: 0.4 },
  readOnly: { textAlign: 'center', paddingTop: spacing.sm, paddingHorizontal: screenPadding },
  sheetBody: { gap: spacing.sm, paddingBottom: spacing.md },
  noteInput: { minHeight: 80, padding: spacing.sm, backgroundColor: colors.surfaceMuted, borderRadius: radii.md, textAlignVertical: 'top' },
});
