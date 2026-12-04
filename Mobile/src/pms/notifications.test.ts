import { notificationHref, type StaffNotification } from './notifications';

const n = (over: Partial<StaffNotification>): StaffNotification => ({ id: 1, type: 'x', title: '', message: '', entity_type: null, entity_id: null, is_read: 0, created_at: '', ...over });

describe('where a notification opens in the app', () => {
  it('follows the website bell rules with the app screens', () => {
    expect(notificationHref(n({ type: 'request_approved', entity_type: 'leave_request', entity_id: 4 }))).toBe('/staff/requests');
    expect(notificationHref(n({ type: 'request_submitted', entity_type: 'wfh_request', entity_id: 4 }))).toBe('/staff/hr/review');
    expect(notificationHref(n({ type: 'new_booking', entity_type: 'booking', entity_id: 9 }))).toBe('/staff/records/website-requests');
    expect(notificationHref(n({ type: 'reservation_created', entity_type: 'reservation', entity_id: 501 }))).toBe('/staff/bookings/501');
    expect(notificationHref(n({ type: 'shift_reminder', entity_type: 'shift', entity_id: 1 }))).toBe('/staff/clock');
    expect(notificationHref(n({ type: 'inbox_message', entity_type: 'inbox_conversation', entity_id: 41 }))).toBe('/staff/inbox/41');
  });
});
