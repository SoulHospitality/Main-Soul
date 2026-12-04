import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Href } from 'expo-router';
import { api } from '@/api/client';
import { useSession } from '@/auth/session-store';
import type { IconName } from '@/components/ui';

export interface StaffNotification {
  id: number;
  type: string;
  title: string;
  message: string;
  entity_type: string | null;
  entity_id: number | null;
  is_read: number | boolean | null;
  created_at: string;
}

/** The website PMS bell's notifications (GET /pms/notifications), refreshed every 30 s like the website. */
export function useStaffNotifications() {
  const enabled = useSession((s) => s.status === 'staff');
  return useQuery({
    queryKey: ['pms', 'notifications'],
    queryFn: async () => (await api.get<{ notifications: StaffNotification[]; unreadCount: number }>('/pms/notifications', { params: { limit: 50 } })).data,
    enabled,
    refetchInterval: 30_000,
    staleTime: 15_000,
  });
}

export function useMarkNotifications() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: number | 'all') => {
      if (id === 'all') await api.put('/pms/notifications/read-all');
      else await api.put(`/pms/notifications/${id}/read`);
    },
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['pms', 'notifications'] }),
  });
}

const REQUEST_KINDS = new Set(['leave_request', 'wfh_request', 'loan_request']);
const OWN_REQUEST_TYPES = new Set(['request_approved', 'request_rejected', 'request_progress']);

/** Where a notification opens in the app (the website's notificationHref rules, with the app's screens). */
export function notificationHref(n: StaffNotification): Href {
  if (n.entity_type && REQUEST_KINDS.has(n.entity_type)) return OWN_REQUEST_TYPES.has(n.type) ? '/staff/requests' : '/staff/hr/review';
  if (n.type === 'new_booking' || n.entity_type === 'booking' || n.type === 'booking_accepted' || n.type === 'booking_rejected') return '/staff/records/website-requests';
  if (n.entity_type === 'owner_comment') return '/staff/records/owner-comments';
  if (n.entity_type === 'unit_inspection') return '/staff/records/inspections';
  if (n.entity_type === 'reservation' && n.entity_id) return `/staff/bookings/${n.entity_id}`;
  if (n.type === 'shift_reminder') return '/staff/clock';
  if (n.entity_type === 'inbox_conversation' && n.entity_id) return `/staff/inbox/${n.entity_id}`;
  return '/staff/bookings';
}

export function notificationIcon(n: StaffNotification): IconName {
  if (n.entity_type && REQUEST_KINDS.has(n.entity_type)) return 'document-text-outline';
  if (n.type.includes('payment')) return 'card-outline';
  if (n.type.includes('booking') || n.entity_type === 'reservation') return 'calendar-outline';
  if (n.type === 'shift_reminder') return 'finger-print-outline';
  if (n.entity_type === 'inbox_conversation') return 'chatbubbles-outline';
  if (n.type.includes('cancel')) return 'warning-outline';
  return 'notifications-outline';
}
