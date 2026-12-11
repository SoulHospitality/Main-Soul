/**
 * Socket.IO events verified in Server/src/config/socket.js and lib/inbox/realtime.js (docs/mobile/API_AUDIT.md §C).
 * Only these names exist; nothing here is invented.
 */
export type InboxEventType =
  | 'conversation'
  | 'message'
  | 'comment'
  | 'lead'
  | 'follow_up'
  | 'settings'
  | 'presence'
  | 'viewers'
  | 'users'
  | 'notification'
  | 'urgent_call'
  | 'alarm';

export interface ServerEvents {
  /** Staff notification (bell). Also sent as sales:notification / NEW_NOTIFICATION, which the app ignores. */
  'pms:notification': (payload: Record<string, unknown>) => void;
  /** HR requests changed: refresh request badges. */
  'pms:requests': (payload: Record<string, unknown>) => void;
  /** The background mail check saw a change in this person's own mailbox (Server/src/jobs/mailPoller.js). */
  'mail:changed': (payload: { unread?: number; new?: number }) => void;
  /** Live inbox (Week 3), only after inbox:join succeeds. */
  'inbox:event': (payload: { type: InboxEventType; data: unknown }) => void;
}

export interface ClientEvents {
  'inbox:join': (ack: (result: { ok: boolean; viewers?: Record<string, number[]>; error?: string }) => void) => void;
  'inbox:heartbeat': (payload: { viewing: number | null }) => void;
  'inbox:leave': () => void;
}
