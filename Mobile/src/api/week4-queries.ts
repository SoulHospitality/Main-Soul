import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/auth/session-store';
import { canOpenPage } from '@/pms/access';
import {
  assignCheckin,
  assignCheckout,
  assignClean,
  attendanceMonth,
  checkinComments,
  collectCheckin,
  commentCheckin,
  createRequest,
  finishClean,
  listEmployees,
  listPromoCodes,
  listRequests,
  myLeave,
  myPayslip,
  opsAgents,
  opsCheckins,
  opsCheckouts,
  reviewCheckinComment,
  reviewRequest,
  savePromoCode,
  setPromoActive,
  getPointsRate,
  savePointsRate,
  startClean,
  todayCleans,
  type CollectMethod,
  type NewRequest,
  type OpsRange,
  type PromoInput,
  type RequestKind,
} from './endpoints/pms-week4';
import { completeCheckout, handOverStay } from './endpoints/pms';
import { pmsKeys } from './pms-queries';

export const w4Keys = {
  checkins: (r: OpsRange) => ['pms', 'ops', 'checkins', r] as const,
  checkouts: (r: OpsRange) => ['pms', 'ops', 'checkouts', r] as const,
  cleans: (r: OpsRange) => ['pms', 'ops', 'cleans', r] as const,
  comments: (s: string) => ['pms', 'ops', 'comments', s] as const,
  agents: ['pms', 'ops', 'agents'] as const,
  requests: (k: RequestKind, mine: boolean) => ['pms', 'hr', 'requests', k, mine] as const,
  leave: ['pms', 'hr', 'my-leave'] as const,
  payslip: (y: number, m: number) => ['pms', 'hr', 'payslip', y, m] as const,
  employees: ['pms', 'hr', 'employees'] as const,
  attendance: (y: number, m: number) => ['pms', 'hr', 'attendance', y, m] as const,
  promos: ['pms', 'promo-codes'] as const,
};

function useCan(page: string) {
  return useSession((s) => canOpenPage(s.staffUser, page));
}

// ---------------- Operations ----------------

export function useOpsCheckins(range: OpsRange) {
  return useQuery({ queryKey: w4Keys.checkins(range), queryFn: () => opsCheckins(range), enabled: useCan('ops_checkins') });
}
export function useOpsCheckouts(range: OpsRange) {
  return useQuery({ queryKey: w4Keys.checkouts(range), queryFn: () => opsCheckouts(range), enabled: useCan('ops_checkins') });
}
export function useCleans(range: OpsRange) {
  return useQuery({ queryKey: w4Keys.cleans(range), queryFn: () => todayCleans(range), enabled: useCan('hk_today') });
}
export function useCheckinComments(status: 'pending' | 'reviewed' | 'all') {
  return useQuery({ queryKey: w4Keys.comments(status), queryFn: () => checkinComments(status), enabled: useCan('ops_comments') });
}
export function useOpsAgents(enabled: boolean) {
  return useQuery({ queryKey: w4Keys.agents, queryFn: opsAgents, enabled, staleTime: 10 * 60_000 });
}

/** After any operations change: every operations list, the bookings and the dashboard (all may show it). */
function useOpsRefresh() {
  const qc = useQueryClient();
  return () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['pms', 'ops'] }),
      qc.invalidateQueries({ queryKey: pmsKeys.reservations }),
      qc.invalidateQueries({ queryKey: ['pms', 'reservation'] }),
      qc.invalidateQueries({ queryKey: pmsKeys.dashboard }),
    ]);
}

export type OpsAction =
  | { kind: 'assign-checkin' | 'assign-checkout' | 'assign-clean'; id: number; staffId: number | null; reason?: string }
  | { kind: 'collect'; id: number; method: CollectMethod; bankAccount?: 'adib' | 'cib'; comment?: string }
  | { kind: 'comment'; id: number; comment: string }
  | { kind: 'handover'; id: number; comment: string }
  | { kind: 'checkout'; id: number }
  | { kind: 'start-clean' | 'finish-clean'; id: number }
  | { kind: 'review-comment'; id: number; reviewed: boolean };

export function useOpsAction() {
  const refresh = useOpsRefresh();
  return useMutation({
    mutationFn: (a: OpsAction) => {
      switch (a.kind) {
        case 'assign-checkin':
          return assignCheckin(a.id, a.staffId, a.reason);
        case 'assign-checkout':
          return assignCheckout(a.id, a.staffId, a.reason);
        case 'assign-clean':
          return assignClean(a.id, a.staffId, a.reason);
        case 'collect':
          return collectCheckin(a.id, a.method, a.bankAccount, a.comment);
        case 'comment':
          return commentCheckin(a.id, a.comment);
        case 'handover':
          return handOverStay(a.id, a.comment);
        case 'checkout':
          return completeCheckout(a.id);
        case 'start-clean':
          return startClean(a.id);
        case 'finish-clean':
          return finishClean(a.id);
        case 'review-comment':
          return reviewCheckinComment(a.id, a.reviewed);
      }
    },
    // Refresh on failure too: a 409 means someone else changed it first.
    onSettled: () => refresh(),
  });
}

// ---------------- HR ----------------

export function useRequests(kind: RequestKind, mine: boolean) {
  return useQuery({ queryKey: w4Keys.requests(kind, mine), queryFn: () => listRequests(kind, { mine }), enabled: useCan('requests') });
}
export function useMyLeave(enabled = true) {
  return useQuery({ queryKey: w4Keys.leave, queryFn: myLeave, enabled: useCan('requests') && enabled });
}
export function usePayslip(year: number, month: number) {
  return useQuery({ queryKey: w4Keys.payslip(year, month), queryFn: () => myPayslip(year, month), enabled: useCan('payslip'), retry: false });
}
export function useEmployees() {
  return useQuery({ queryKey: w4Keys.employees, queryFn: listEmployees, enabled: useCan('users') });
}
export function useAttendance(year: number, month: number) {
  return useQuery({ queryKey: w4Keys.attendance(year, month), queryFn: () => attendanceMonth(year, month), enabled: useCan('attendance') });
}

export function useCreateRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (r: NewRequest) => createRequest(r),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['pms', 'hr'] }),
  });
}

export function useReviewRequest() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { kind: RequestKind; id: number; status: 'approved' | 'rejected'; note?: string }) => reviewRequest(v.kind, v.id, v.status, v.note),
    onSettled: () => qc.invalidateQueries({ queryKey: ['pms', 'hr'] }),
  });
}

// ---------------- Promo codes ----------------

export function usePromoCodes() {
  return useQuery({ queryKey: w4Keys.promos, queryFn: listPromoCodes, enabled: useCan('promo_codes') });
}

export function useSavePromo() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { input: PromoInput; id?: number }) => savePromoCode(v.input, v.id),
    onSuccess: () => qc.invalidateQueries({ queryKey: w4Keys.promos }),
  });
}

export function usePointsRate() {
  return useQuery({ queryKey: ['pms', 'soul-points-rate'], queryFn: getPointsRate, enabled: useCan('promo_codes') });
}

export function useSavePointsRate() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: savePointsRate,
    onSuccess: (rate) => qc.setQueryData(['pms', 'soul-points-rate'], rate),
  });
}

export function usePromoActive() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (v: { id: number; active: boolean }) => setPromoActive(v.id, v.active),
    onSettled: () => qc.invalidateQueries({ queryKey: w4Keys.promos }),
  });
}
