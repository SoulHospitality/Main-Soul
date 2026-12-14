import { api } from '../client';

/**
 * Staff PMS endpoints under /api/pms, verified in Server/src/routes/pms (index.js, inbox/*, opsCheckins.js).
 * Every call is authorised by the server (role + per-user page access in lib/pageAccess.js); the app only
 * decides what to show. Nothing here computes prices, totals or permissions.
 */

// ---------- Dashboard: GET /pms/dashboard/stats (finance fields only arrive for finance roles) ----------

export interface StayRow {
  id: number;
  guest_name: string | null;
  unit_name: string;
  unit_number?: string | null;
  project: string;
}

export interface DashboardStats {
  /** The period the figures cover; custom only when the CEO picked dates. */
  period?: { from: string; to: string; custom: boolean };
  units: { total: number };
  reservations: { total: number };
  finance: { monthRevenue: number; monthPaid: number; pendingPayments: number; payoutsDue: number } | null;
  kpis: {
    from: string;
    to: string;
    booked_nights: number;
    available_nights: number;
    occupancy_rate_pct: number;
    units_not_ready_today: number;
    adr?: number;
    revpar?: number;
  };
  unitsAtRisk: (StayRow & { reason?: string; ops_status?: string | null })[];
  calendar: {
    upcomingCheckins: number;
    checkinsToday: StayRow[];
    checkoutsToday: StayRow[];
    checkinsCount: number;
    checkoutsCount: number;
  };
  projectStats: { project: string; total_units: number; occupied_units: number; occupancy_pct: number }[];
  recentReservations: {
    id: number;
    guest_name: string | null;
    check_in: string;
    check_out: string;
    status: string;
    payment_status: string | null;
    unit_name: string;
    total_amount?: number | string;
  }[];
}

/** Dates are only honoured for the CEO; the server ignores them for anyone else. */
export async function dashboardStats(range?: { from: string; to: string } | null): Promise<DashboardStats> {
  const { data } = await api.get<DashboardStats>('/pms/dashboard/stats', { params: range ?? undefined });
  return data;
}

/** Sidebar badge: chats waiting for this person (0 when the inbox isn't theirs). */
export async function inboxBadge(): Promise<number> {
  const { data } = await api.get<{ badge: number }>('/pms/inbox/badge');
  return Number(data.badge) || 0;
}

// ---------- Inbox: /pms/inbox/* ----------

export type ChatStatus = 'needs_reply' | 'waiting_customer' | 'snoozed' | 'closed';
export const CHAT_TYPES = ['sales_lead', 'existing_guest', 'owner', 'broker', 'complaint', 'supplier', 'influencer', 'collaboration', 'hr', 'spam', 'other'] as const;
export type ChatType = (typeof CHAT_TYPES)[number] | 'unknown';

export interface InboxMe {
  access: boolean;
  user?: { id: number; name: string; role: string };
  /** Inbox permission names (lib/inbox/permissions.js), e.g. conv.view_all. */
  permissions?: string[];
  stages?: { key: string; name_en: string; kind: 'open' | 'won' | 'lost'; requires_follow_up?: number | boolean }[];
  rules?: { allow_agent_claim?: boolean };
}

export interface ConversationRow {
  id: number;
  status: ChatStatus;
  type: ChatType;
  priority: 'normal' | 'high' | 'urgent' | null;
  channel_kind: string;
  channel_name: string | null;
  customer_name: string | null;
  phone: string | null;
  last_message_at: number | null;
  last_message_preview: string | null;
  unread_count: number;
  sla_due_at: number | null;
  assignees: { id: number; name: string }[];
  stage_key: string | null;
}

export interface ConversationCounts {
  mine: number;
  unassigned: number;
  open: number;
  states: { unread: number; needs_reply: number; overdue: number; snoozed: number; total: number; unclassified?: number };
}

export type InboxView = 'mine' | 'open' | 'all';
export type InboxState = 'unread' | 'needs_reply' | 'overdue' | 'snoozed';

export interface ConversationQuery {
  view: InboxView;
  state?: InboxState;
  search?: string;
  assigned?: 'none';
  /** Classification filter; 'unknown' lists chats nobody has classified yet. */
  type?: ChatType;
}

export interface ChatMessage {
  id: number;
  direction: 'in' | 'out';
  sender_type: string;
  user_id: number | null;
  user_name: string | null;
  body: string | null;
  attachments: { type?: string; url?: string; name?: string }[];
  delivery_status: string | null;
  error: string | null;
  created_at: number;
}

export interface ConversationDetail {
  conversation: ConversationRow & {
    email: string | null;
    window?: { open: boolean; closes_at?: number | null } | null;
    assigned_user_id: number | null;
    current_lead_id?: number | null;
  };
  messages: ChatMessage[];
  /** More messages exist before the first one returned (load them with getOlderMessages). */
  has_older_messages?: boolean;
  notes: { id: number; user_name: string | null; body: string; created_at: number }[];
  leads: { id: number; stage_key: string; project: string | null; unit_title: string | null }[];
}

export async function inboxMe(): Promise<InboxMe> {
  const { data } = await api.get<InboxMe>('/pms/inbox/me');
  return data;
}

export async function listConversations(q: ConversationQuery): Promise<{ items: ConversationRow[]; counts: ConversationCounts }> {
  const params: Record<string, string> = { view: q.view };
  if (q.state) params.state = q.state;
  if (q.search?.trim()) params.search = q.search.trim();
  if (q.assigned) params.assigned = q.assigned;
  if (q.type) params.type = q.type;
  const { data } = await api.get('/pms/inbox/conversations', { params });
  return { items: data.items ?? [], counts: data.counts };
}

export async function getConversation(id: number): Promise<ConversationDetail> {
  const { data } = await api.get<ConversationDetail>(`/pms/inbox/conversations/${id}`);
  return data;
}

/** Older messages of a chat, before the given message (oldest first). */
export async function getOlderMessages(id: number, before: Pick<ChatMessage, 'id' | 'created_at'>, limit = 200): Promise<{ messages: ChatMessage[]; has_older: boolean }> {
  const { data } = await api.get<{ messages: ChatMessage[]; has_older: boolean }>(`/pms/inbox/conversations/${id}/messages`, {
    params: { before_at: before.created_at, before_id: before.id, limit },
  });
  return data;
}

export async function sendChatReply(id: number, text: string): Promise<ChatMessage> {
  const { data } = await api.post<{ message: ChatMessage }>(`/pms/inbox/conversations/${id}/messages`, { text });
  return data.message;
}

/** The server only lets people take or leave a chat themselves (chats are otherwise routed automatically). */
export async function setOnChat(id: number, userId: number, onIt: boolean): Promise<void> {
  await api.post(`/pms/inbox/conversations/${id}/assign`, { user_id: userId, ...(onIt ? {} : { remove: true }) });
}

export async function setChatStatus(id: number, status: Exclude<ChatStatus, 'closed' | 'snoozed'> | { snoozeUntil: number }): Promise<void> {
  const body = typeof status === 'string' ? { status } : { status: 'snoozed', snooze_until: status.snoozeUntil };
  await api.post(`/pms/inbox/conversations/${id}/status`, body);
}

/** What happened to an open sales lead when its chat closes: Booked, a Lost status, or open with a follow-up date. */
export interface LeadOutcome {
  stage: string;
  follow_up_at?: number;
}

/** Closing needs the conversation type (the server refuses "unknown"), and an outcome for an open sales lead. */
export async function closeChat(id: number, type: ChatType, note?: string, outcome?: LeadOutcome): Promise<void> {
  await api.post(`/pms/inbox/conversations/${id}/close`, { type, ...(note?.trim() ? { note: note.trim() } : {}), ...(outcome ? { lead_outcome: outcome } : {}) });
}

/** Who this chat is (not a lead): existing guest, owner, complaint… */
export async function setChatType(id: number, type: ChatType): Promise<void> {
  await api.post(`/pms/inbox/conversations/${id}/type`, { type });
}

/** Starts this chat's lead with a status (the server makes the chat a sales lead). */
export async function createChatLead(id: number, stage: string): Promise<void> {
  await api.post(`/pms/inbox/conversations/${id}/leads`, { stage_key: stage });
}

export async function markChatRead(id: number): Promise<void> {
  await api.post(`/pms/inbox/conversations/${id}/read`);
}

export async function addChatNote(id: number, body: string): Promise<void> {
  await api.post(`/pms/inbox/conversations/${id}/notes`, { body });
}

export interface GuestStay {
  id: number;
  check_in: string;
  check_out: string;
  status: string;
  unit_title?: string | null;
  unit_number?: string | null;
  compound?: string | null;
}

/** PMS stays for the chat's phone number (past, upcoming, in-house). */
export async function conversationGuest(id: number): Promise<{ phone: string | null; reservations: GuestStay[] }> {
  const { data } = await api.get(`/pms/inbox/conversations/${id}/guest`);
  return { phone: data.phone ?? null, reservations: data.reservations ?? [] };
}

// ---------- CRM: leads (/pms/inbox/leads) ----------

export interface Lead {
  id: number;
  stage_key: string;
  stage_name: string;
  stage_kind: 'open' | 'won' | 'lost';
  customer_name: string | null;
  phone: string | null;
  email: string | null;
  owner_name: string | null;
  project: string | null;
  source: string | null;
  check_in: string | null;
  check_out: string | null;
  guests: number | null;
  budget: string | number | null;
  temperature: string | null;
  conversation_id: number | null;
  channel_kind: string | null;
  next_follow_up: number | null;
  lost_reason: string | null;
  booking_ref: string | null;
  reservation_id: number | null;
  created_at: number;
  updated_at: number;
}

export async function listLeads(filters: { stage?: string; search?: string }): Promise<{ items: Lead[]; canSeeAll: boolean }> {
  const params: Record<string, string> = {};
  if (filters.stage) params.stage = filters.stage;
  if (filters.search?.trim()) params.search = filters.search.trim();
  const { data } = await api.get('/pms/inbox/leads', { params });
  return { items: data.items ?? [], canSeeAll: !!data.can_see_all };
}

export async function changeLeadStage(id: number, stage: string, followUpAt?: number): Promise<Lead> {
  const { data } = await api.post<{ lead: Lead }>(`/pms/inbox/leads/${id}/stage`, { stage, ...(followUpAt ? { follow_up_at: followUpAt } : {}) });
  return data.lead;
}

// ---------- Inventory: /pms/units ----------

export interface PmsUnit {
  /** UUID */
  id: string;
  slug: string | null;
  title: string | null;
  unit_number: string | null;
  status: string | null;
  ops_status: string | null;
  compound: string | null;
  project: string | null;
  area: string | null;
  beds: number | null;
  baths: number | null;
  guests: number | null;
  size_m2: number | null;
  floor: string | null;
  view: string | null;
  property_type: string | null;
  cover_url: string | null;
  photo_urls: string[] | null;
  amenities: string[] | null;
  min_nights: number | null;
  listing_type: string | null;
  owner_name: string | null;
  other_details?: unknown;
}

export interface UnitStatusCounts {
  total: number;
  published: number;
  unpublished: number;
  draft: number;
}

export async function listPmsUnits(filters: { search?: string; status?: string }): Promise<PmsUnit[]> {
  const params: Record<string, string> = {};
  if (filters.search?.trim()) params.search = filters.search.trim();
  if (filters.status) params.status = filters.status;
  const { data } = await api.get<PmsUnit[]>('/pms/units', { params });
  return Array.isArray(data) ? data : [];
}

export async function unitStatusCounts(): Promise<UnitStatusCounts> {
  const { data } = await api.get<UnitStatusCounts>('/pms/units/status-counts');
  return data;
}

/** Website listing on/off. Publishing checks the listing is complete; the server answers with what is missing. */
export async function setUnitPublished(id: string, published: boolean): Promise<PmsUnit & { listing_completeness?: { complete: boolean; missing: string[] } }> {
  const { data } = await api.patch(`/pms/units/${id}/${published ? 'publish' : 'unpublish'}`);
  return data;
}

// ---------- Bookings: /pms/reservations (scoped by the server to what this person may see) ----------

export interface Reservation {
  id: number;
  guest_name: string | null;
  guest_phone: string | null;
  /** SOUL-XXXXXXXX reference from the booking emails; null for manual reservations. */
  reference?: string | null;
  guest_email: string | null;
  /** Unit UUID */
  unit_id: string | null;
  unit_name: string | null;
  unit_title: string | null;
  project: string | null;
  check_in: string;
  check_out: string;
  nights: number | null;
  status: string;
  payment_status: string | null;
  total_amount: number | string | null;
  amount_paid: number | string | null;
  amount_to_pay?: number;
  currency: string | null;
  booking_source: string | null;
  notes: string | null;
  booking_notes?: string | null;
  sales_person_name: string | null;
  created_by_name: string | null;
  created_at: string | null;
}

export async function listReservations(): Promise<Reservation[]> {
  const { data } = await api.get<Reservation[]>('/pms/reservations');
  return Array.isArray(data) ? data : [];
}

export async function getReservation(id: number): Promise<Reservation> {
  const { data } = await api.get<Reservation>(`/pms/reservations/${id}`);
  return data;
}

/**
 * Operations check-in and check-out (Server/src/routes/pms/opsCheckins.js). The server checks the money is
 * collected, housekeeping is done and the deposit is settled; the app only asks.
 */
export async function handOverStay(id: number, comment: string): Promise<void> {
  await api.post(`/pms/ops/checkins-today/${id}/handover`, { comment: comment.trim() });
}

export async function completeCheckout(id: number): Promise<void> {
  await api.post(`/pms/ops/checkouts-today/${id}/complete`);
}
