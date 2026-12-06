import { api } from '../client';

/**
 * Operations, HR and Promo Codes calls on the existing /api/pms endpoints (Server/src/routes/pms/opsCheckins.js,
 * hr.js, promoCodesAdmin.js, index.js). The server checks roles, page access, assignment and every business rule;
 * the app only asks and shows the server's answer.
 */

// ---------------- Operations ----------------

export type OpsRange = 'today' | 'tomorrow' | 'week' | 'month';

export interface OpsCheckin {
  id: number;
  guest_name: string | null;
  guest_phone: string | null;
  unit_number: string | null;
  unit_title: string | null;
  project: string | null;
  check_in: string;
  check_out: string;
  status: string;
  total_amount: number;
  amount_paid: number;
  remaining_amount: number;
  payment_status: string | null;
  ops_money_collected: boolean;
  ops_handed_over: boolean;
  ops_assigned_to: number | null;
  ops_assignee_name: string | null;
  ops_handover_comment: string | null;
  hk_cleaned: boolean;
  hk_task_status: string | null;
  can_handover: boolean;
  nights: number;
  notes: string | null;
}

export interface OpsCheckout {
  id: number;
  guest_name: string | null;
  guest_phone: string | null;
  unit_number: string | null;
  unit_title: string | null;
  project: string | null;
  check_in: string;
  check_out: string;
  status: string;
  insurance_refund_status: string | null;
  ops_checkout_assigned_to: number | null;
  ops_checkout_assignee_name: string | null;
  checkout_handler_name: string | null;
  notes: string | null;
}

export interface CleanTask {
  task_id: number;
  task_status: string;
  phase?: string;
  clean_date: string | null;
  reservation_id: number | null;
  guest_name: string | null;
  check_in: string | null;
  unit_number: string | null;
  unit_title: string | null;
  project: string | null;
  cleaned: boolean;
  in_progress: boolean;
  assigned_to: number | null;
  assignee_name: string | null;
}

export interface CheckinComment {
  id: number;
  guest_name: string | null;
  unit_number: string | null;
  unit_title: string | null;
  project: string | null;
  check_in: string;
  comment: string | null;
  comment_at: string | null;
  comment_by_name: string | null;
  reviewed: boolean;
}

export interface OpsAgent {
  id: number;
  full_name: string | null;
  username: string | null;
  staff_code: string | null;
}

export async function opsCheckins(range: OpsRange): Promise<OpsCheckin[]> {
  const { data } = await api.get('/pms/ops/checkins-today', { params: { range } });
  return data.items ?? [];
}

export async function opsCheckouts(range: OpsRange): Promise<OpsCheckout[]> {
  const { data } = await api.get('/pms/ops/checkouts-today', { params: { range } });
  return data.items ?? [];
}

export async function todayCleans(range: OpsRange): Promise<CleanTask[]> {
  const { data } = await api.get('/pms/housekeeping/today-cleans', { params: { range } });
  return data.items ?? [];
}

export async function checkinComments(status: 'pending' | 'reviewed' | 'all'): Promise<CheckinComment[]> {
  const { data } = await api.get('/pms/ops/checkin-comments', { params: { status } });
  return data.items ?? [];
}

/** Active operations agents (supervisors only). */
export async function opsAgents(): Promise<OpsAgent[]> {
  const { data } = await api.get<OpsAgent[]>('/pms/ops/agents');
  return Array.isArray(data) ? data : [];
}

/** Changing an existing assignment needs a reason (server rule). staffId null = unassign. */
export async function assignCheckin(id: number, staffId: number | null, reason?: string) {
  await api.post(`/pms/ops/checkins-today/${id}/assign`, { staff_id: staffId, ...(reason?.trim() ? { reason: reason.trim() } : {}) });
}

export async function assignCheckout(id: number, staffId: number | null, reason?: string) {
  await api.post(`/pms/ops/checkouts-today/${id}/assign`, { staff_id: staffId, ...(reason?.trim() ? { reason: reason.trim() } : {}) });
}

export async function assignClean(taskId: number, staffId: number | null, reason?: string) {
  await api.post(`/pms/housekeeping/today-cleans/${taskId}/assign`, { staff_id: staffId, ...(reason?.trim() ? { reason: reason.trim() } : {}) });
}

export type CollectMethod = 'cash' | 'instapay' | 'bank_transfer';

/**
 * Collect the remaining balance at the door. The server works out the amount (the full remaining balance),
 * records the payment and refuses anything inconsistent; InstaPay needs the receiving account (ADIB or CIB).
 */
export async function collectCheckin(id: number, method: CollectMethod, bankAccount?: 'adib' | 'cib', comment?: string) {
  await api.post(`/pms/ops/checkins-today/${id}/collect`, {
    collect_mode: 'full',
    payment_method: method,
    ...(method === 'instapay' ? { bank_account: bankAccount } : {}),
    ...(comment?.trim() ? { comment: comment.trim() } : {}),
  });
}

export async function commentCheckin(id: number, comment: string) {
  await api.post(`/pms/ops/checkins-today/${id}/comment`, { comment: comment.trim() });
}

export async function startClean(taskId: number) {
  await api.post(`/pms/housekeeping/today-cleans/${taskId}/start`);
}

export async function finishClean(taskId: number) {
  await api.post(`/pms/housekeeping/today-cleans/${taskId}/cleaned`);
}

export async function reviewCheckinComment(id: number, reviewed: boolean) {
  await api.post(`/pms/ops/checkin-comments/${id}/reviewed`, { reviewed });
}

// ---------------- HR ----------------

export type RequestKind = 'leave' | 'loan' | 'wfh';
export const LEAVE_TYPES = ['casual', 'annual', 'sick', 'unpaid', 'paid_excuse', 'mission'] as const;
export type LeaveType = (typeof LEAVE_TYPES)[number];

export interface StaffRequest {
  id: number;
  request_kind: RequestKind;
  staff_user_id: number;
  full_name?: string | null;
  staff_name?: string | null;
  role?: string | null;
  status: string;
  leave_type?: string | null;
  start_date?: string | null;
  end_date?: string | null;
  start_time?: string | null;
  end_time?: string | null;
  work_date?: string | null;
  amount?: number | string | null;
  reason?: string | null;
  review_note?: string | null;
  approval_label?: string | null;
  can_review_slots?: string[];
  created_at?: string | null;
}

const REQUEST_PATH: Record<RequestKind, string> = { leave: 'leave-requests', loan: 'loans', wfh: 'wfh' };

/** mine = this person's own requests; otherwise the requests they may see or review (server-scoped). */
export async function listRequests(kind: RequestKind, opts: { mine?: boolean; history?: boolean } = {}): Promise<StaffRequest[]> {
  const params: Record<string, string> = {};
  if (opts.mine) params.mine = '1';
  if (opts.history) params.history = '1';
  const { data } = await api.get(`/pms/hr/${REQUEST_PATH[kind]}`, { params });
  const rows: StaffRequest[] = Array.isArray(data) ? data : (data?.items ?? []);
  return rows.map((r) => ({ ...r, request_kind: r.request_kind ?? kind }));
}

export type NewRequest =
  | { kind: 'leave'; leave_type: LeaveType; start_date: string; end_date: string; start_time?: string; end_time?: string; reason?: string }
  | { kind: 'loan'; amount: number; reason?: string }
  | { kind: 'wfh'; work_date: string; reason?: string };

export async function createRequest(r: NewRequest): Promise<void> {
  const { kind, ...body } = r;
  await api.post(`/pms/hr/${REQUEST_PATH[kind]}`, body);
}

export async function reviewRequest(kind: RequestKind, id: number, status: 'approved' | 'rejected', note?: string): Promise<void> {
  await api.post(`/pms/hr/${REQUEST_PATH[kind]}/${id}/review`, { status, ...(note?.trim() ? { review_note: note.trim() } : {}) });
}

export interface LeaveBalance {
  casual_available: number;
  annual_available: number;
  unpaid_available: number | null;
  unpaid_unlimited: boolean;
  paid_excuse_remaining: number;
  paid_excuse_max: number;
}

export async function myLeave(): Promise<LeaveBalance> {
  const { data } = await api.get<LeaveBalance>('/pms/hr/my-leave');
  return data;
}

export interface Payslip {
  year: number;
  month: number;
  full_name: string | null;
  status: 'paid' | 'unpaid';
  paid_at: string | null;
  base_salary: number;
  bonuses?: number;
  penalties: number;
  deductions: number;
  net_pay: number;
  bonus_items?: { id?: number; amount: number; reason?: string | null; note?: string | null }[];
  penalty_items?: { amount: number; reason?: string | null; label?: string | null; date?: string | null }[];
  deduction_items?: { amount: number; reason?: string | null; label?: string | null; date?: string | null }[];
}

export async function myPayslip(year: number, month: number): Promise<Payslip> {
  const { data } = await api.get<Payslip>('/pms/hr/payslip', { params: { year, month } });
  return data;
}

/** Staff directory (HR roles; the server leaves owners out for HR). Salary fields are never shown in the app. */
export interface Employee {
  id: number;
  username: string | null;
  email: string | null;
  full_name: string | null;
  role: string;
  is_active: number | boolean;
  staff_code: string | null;
  leave_casual_days?: number;
  leave_annual_days?: number;
  manager_ids?: number[];
  created_at?: string | null;
}

export async function listEmployees(): Promise<Employee[]> {
  const { data } = await api.get<Employee[]>('/pms/users');
  return Array.isArray(data) ? data.map(({ id, username, email, full_name, role, is_active, staff_code, leave_casual_days, leave_annual_days, manager_ids, created_at }) => ({ id, username, email, full_name, role, is_active, staff_code, leave_casual_days, leave_annual_days, manager_ids, created_at })) : [];
}

export interface AttendanceMonth {
  year: number;
  month: number;
  days: string[];
  staff: { id: number; full_name: string | null; role: string; staff_code?: string | null }[];
  cells: Record<string, { status: string; check_in?: string | null; check_out?: string | null; notes?: string | null }>;
}

export async function attendanceMonth(year: number, month: number): Promise<AttendanceMonth> {
  const { data } = await api.get('/pms/hr/attendance', { params: { year, month } });
  return {
    year: data.year,
    month: data.month,
    days: data.days ?? [],
    staff: (data.staff ?? []).map((s: AttendanceMonth['staff'][number]) => ({ id: s.id, full_name: s.full_name, role: s.role, staff_code: s.staff_code })),
    cells: data.cells ?? {},
  };
}

// ---------------- Promo codes ----------------

export interface PromoCode {
  id: number;
  code: string;
  description: string | null;
  discount_percent: number | null;
  discount_amount: number | null;
  max_uses: number | null;
  used_count: number;
  redemption_count?: number;
  expires_at: string | null;
  active: boolean;
  once_per_guest: boolean;
  applies_to: string;
  sales_person_name?: string | null;
  created_at?: string | null;
}

export interface PromoInput {
  code: string;
  description: string;
  discount_percent: number | '';
  discount_amount: number | '';
  max_uses: number | '';
  /** YYYY-MM-DD or '' for no expiry */
  expires_at: string;
  once_per_guest: boolean;
  active: boolean;
}

export async function listPromoCodes(): Promise<PromoCode[]> {
  const { data } = await api.get<PromoCode[]>('/pms/promo-codes');
  return Array.isArray(data) ? data : [];
}

/** Exactly one of percent or amount; the server checks the same rules and answers in words. */
export async function savePromoCode(input: PromoInput, id?: number): Promise<PromoCode> {
  const body = {
    code: input.code,
    description: input.description,
    discount_percent: input.discount_percent === '' ? null : input.discount_percent,
    discount_amount: input.discount_amount === '' ? null : input.discount_amount,
    max_uses: input.max_uses === '' ? null : input.max_uses,
    expires_at: input.expires_at ? `${input.expires_at}T23:59:59+02:00` : null,
    once_per_guest: input.once_per_guest,
    active: input.active,
  };
  const { data } = id ? await api.put<PromoCode>(`/pms/promo-codes/${id}`, body) : await api.post<PromoCode>('/pms/promo-codes', body);
  return data;
}

export type PointsRate = { points: number; egp: number } | null;

/** Soul Points rate ("X points = Y EGP"); null when spending points is off. */
export async function getPointsRate(): Promise<PointsRate> {
  const { data } = await api.get<{ rate: PointsRate }>('/pms/promo-codes/points-rate');
  return data?.rate ?? null;
}

/** Saves the rate, or switches spending off with null. The server validates it. */
export async function savePointsRate(rate: { points: number; egp: number } | null): Promise<PointsRate> {
  const { data } = await api.put<{ rate: PointsRate }>('/pms/promo-codes/points-rate', rate ?? { enabled: false });
  return data?.rate ?? null;
}

export async function setPromoActive(id: number, active: boolean): Promise<PromoCode> {
  const { data } = await api.put<PromoCode>(`/pms/promo-codes/${id}`, { active });
  return data;
}
