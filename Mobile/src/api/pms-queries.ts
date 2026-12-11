import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/auth/session-store';
import { canOpenPage, canSeeDashboardStats } from '@/pms/access';
import { useSocketEvent, useSocketStatus } from '@/realtime/socket';
import {
  addChatNote,
  changeLeadStage,
  closeChat,
  completeCheckout,
  conversationGuest,
  dashboardStats,
  getConversation,
  getReservation,
  handOverStay,
  inboxBadge,
  inboxMe,
  listConversations,
  listLeads,
  listPmsUnits,
  listReservations,
  markChatRead,
  sendChatReply,
  setChatStatus,
  setChatType,
  createChatLead,
  setOnChat,
  setUnitPublished,
  unitStatusCounts,
  type ChatType,
  type LeadOutcome,
  type ConversationQuery,
} from './endpoints/pms';

export const pmsKeys = {
  dashboard: ['pms', 'dashboard'] as const,
  inboxBadge: ['pms', 'inbox', 'badge'] as const,
  inboxMe: ['pms', 'inbox', 'me'] as const,
  conversations: (q: ConversationQuery) => ['pms', 'inbox', 'conversations', q] as const,
  conversation: (id: number) => ['pms', 'inbox', 'conversation', id] as const,
  conversationGuest: (id: number) => ['pms', 'inbox', 'conversation', id, 'guest'] as const,
  leads: (f: object) => ['pms', 'leads', f] as const,
  units: (f: object) => ['pms', 'units', f] as const,
  unitCounts: ['pms', 'units', 'counts'] as const,
  reservations: ['pms', 'reservations'] as const,
  reservation: (id: number) => ['pms', 'reservation', id] as const,
};

/** Each query runs only when the page is open to this person, so a closed page never even asks the server. */
function useCan(page: string) {
  return useSession((s) => canOpenPage(s.staffUser, page));
}

/** While the live connection is down, lists poll instead (the safe fallback). */
function usePollWhenOffline(ms = 30_000): number | false {
  return useSocketStatus() === 'live' ? false : ms;
}

// ---------- Dashboard ----------

export function useDashboardStats(range?: { from: string; to: string } | null) {
  const enabled = useSession((s) => canSeeDashboardStats(s.staffUser));
  return useQuery({
    queryKey: [...pmsKeys.dashboard, range?.from ?? '', range?.to ?? ''],
    queryFn: () => dashboardStats(range),
    enabled,
    placeholderData: keepPreviousData,
  });
}

export function useInboxBadge() {
  const enabled = useCan('inbox');
  const refetchInterval = usePollWhenOffline(60_000);
  const qc = useQueryClient();
  useSocketEvent('inbox:event', () => void qc.invalidateQueries({ queryKey: pmsKeys.inboxBadge }));
  return useQuery({ queryKey: pmsKeys.inboxBadge, queryFn: inboxBadge, enabled, refetchInterval });
}

// ---------- Inbox ----------

export function useInboxMe() {
  const enabled = useCan('inbox');
  return useQuery({ queryKey: pmsKeys.inboxMe, queryFn: inboxMe, enabled, staleTime: 5 * 60_000 });
}

export function useConversations(q: ConversationQuery) {
  const enabled = useCan('inbox');
  const refetchInterval = usePollWhenOffline();
  return useQuery({ queryKey: pmsKeys.conversations(q), queryFn: () => listConversations(q), enabled, refetchInterval });
}

export function useConversation(id: number) {
  const enabled = useCan('inbox') && Number.isFinite(id);
  const refetchInterval = usePollWhenOffline(15_000);
  return useQuery({ queryKey: pmsKeys.conversation(id), queryFn: () => getConversation(id), enabled, refetchInterval });
}

export function useConversationGuest(id: number, enabled: boolean) {
  return useQuery({ queryKey: pmsKeys.conversationGuest(id), queryFn: () => conversationGuest(id), enabled });
}

/** After any change to a chat: that chat, the lists and the badge. */
function useInboxRefresh() {
  const qc = useQueryClient();
  return (id: number) =>
    Promise.all([
      qc.invalidateQueries({ queryKey: pmsKeys.conversation(id) }),
      qc.invalidateQueries({ queryKey: ['pms', 'inbox', 'conversations'] }),
      qc.invalidateQueries({ queryKey: pmsKeys.inboxBadge }),
    ]);
}

export function useSendReply(id: number) {
  const refresh = useInboxRefresh();
  return useMutation({ mutationFn: (text: string) => sendChatReply(id, text), onSettled: () => refresh(id) });
}

export function useChatNote(id: number) {
  const refresh = useInboxRefresh();
  return useMutation({ mutationFn: (body: string) => addChatNote(id, body), onSuccess: () => refresh(id) });
}

export type ChatAction =
  | { kind: 'take' | 'leave'; userId: number }
  | { kind: 'needs_reply' | 'waiting_customer' }
  | { kind: 'snooze'; until: number }
  | { kind: 'close'; type: ChatType; note?: string; outcome?: LeadOutcome }
  | { kind: 'type'; type: ChatType }
  /** Sets the lead status: moves the chat's lead, or starts one (and marks the chat a sales lead). */
  | { kind: 'lead_status'; stage: string; leadId: number | null; isSales: boolean };

export function useChatAction(id: number) {
  const refresh = useInboxRefresh();
  return useMutation({
    mutationFn: (a: ChatAction) => {
      switch (a.kind) {
        case 'take':
        case 'leave':
          return setOnChat(id, a.userId, a.kind === 'take');
        case 'snooze':
          return setChatStatus(id, { snoozeUntil: a.until });
        case 'close':
          return closeChat(id, a.type, a.note, a.outcome);
        case 'type':
          return setChatType(id, a.type);
        case 'lead_status':
          return (async () => {
            if (a.leadId) await changeLeadStage(a.leadId, a.stage);
            else await createChatLead(id, a.stage);
            if (!a.isSales) await setChatType(id, 'sales_lead');
          })();
        default:
          return setChatStatus(id, a.kind);
      }
    },
    onSettled: () => refresh(id),
  });
}

export function useMarkRead(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => markChatRead(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['pms', 'inbox', 'conversations'] });
      void qc.invalidateQueries({ queryKey: pmsKeys.inboxBadge });
    },
  });
}

/** Live inbox events (message / conversation changes) refresh what is on screen. */
export function useInboxLiveRefresh(openId?: number) {
  const qc = useQueryClient();
  useSocketEvent('inbox:event', (event) => {
    if (event.type !== 'message' && event.type !== 'conversation' && event.type !== 'lead') return;
    void qc.invalidateQueries({ queryKey: ['pms', 'inbox', 'conversations'] });
    void qc.invalidateQueries({ queryKey: pmsKeys.inboxBadge });
    const id = Number((event.data as { conversation_id?: number; id?: number } | null)?.conversation_id ?? (event.data as { id?: number } | null)?.id);
    if (openId && id === openId) void qc.invalidateQueries({ queryKey: pmsKeys.conversation(openId) });
  });
}

// ---------- CRM ----------

export function useLeads(f: { stage?: string; search?: string }) {
  const enabled = useCan('leads');
  return useQuery({ queryKey: pmsKeys.leads(f), queryFn: () => listLeads(f), enabled });
}

export function useLeadStage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; stage: string; followUpAt?: number }) => changeLeadStage(v.id, v.stage, v.followUpAt),
    onSettled: () => qc.invalidateQueries({ queryKey: ['pms', 'leads'] }),
  });
}

// ---------- Inventory ----------

export function usePmsUnits(f: { search?: string; status?: string }) {
  const enabled = useCan('units');
  return useQuery({ queryKey: pmsKeys.units(f), queryFn: () => listPmsUnits(f), enabled });
}

export function useUnitCounts() {
  const enabled = useCan('units');
  return useQuery({ queryKey: pmsKeys.unitCounts, queryFn: unitStatusCounts, enabled });
}

export function useUnitPublish() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: string; published: boolean }) => setUnitPublished(v.id, v.published),
    onSettled: () => qc.invalidateQueries({ queryKey: ['pms', 'units'] }),
  });
}

// ---------- Bookings ----------

/** The server sends the whole (scoped) list; screens search and filter it locally, like the website does. */
export function useReservations(active = true) {
  const enabled = useCan('reservations') && active;
  return useQuery({ queryKey: pmsKeys.reservations, queryFn: listReservations, enabled });
}

export function useReservation(id: number) {
  const enabled = useCan('reservations') && Number.isFinite(id);
  return useQuery({ queryKey: pmsKeys.reservation(id), queryFn: () => getReservation(id), enabled });
}

export function useStayAction(id: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (a: { kind: 'checkin'; comment: string } | { kind: 'checkout' }) =>
      a.kind === 'checkin' ? handOverStay(id, a.comment) : completeCheckout(id),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: pmsKeys.reservation(id) }),
        qc.invalidateQueries({ queryKey: pmsKeys.reservations }),
        qc.invalidateQueries({ queryKey: pmsKeys.dashboard }),
      ]),
  });
}
