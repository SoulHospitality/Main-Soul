const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

// A fake database: one booking row and its reservations; records every write.
let booking;
let reservations;
const writes = [];
async function fakeQuery(sql, params) {
  if (/^SELECT \* FROM bookings WHERE id/.test(sql.trim())) return { rows: booking && booking.id === params[0] ? [{ ...booking }] : [] };
  if (/FROM reservations WHERE booking_id/.test(sql)) {
    const paid = reservations.reduce((s, r) => s + (r.amount_paid || 0), 0);
    return { rows: [{ paid, live: reservations.filter((r) => r.status !== 'cancelled').length }] };
  }
  if (/UPDATE bookings SET\s+status = 'cancelled'/.test(sql)) {
    writes.push({ kind: 'cancel', params });
    booking.status = 'cancelled';
    return { rows: [{ ...booking }] };
  }
  if (/UPDATE bookings SET deleted_at/.test(sql)) {
    writes.push({ kind: 'delete', params });
    if (booking.deleted_at) return { rows: [] };
    booking = { ...booking, deleted_at: new Date(), deleted_by: params[1], delete_reason: params[2] };
    return { rows: [{ ...booking }] };
  }
  throw new Error(`unexpected query: ${sql}`);
}
const stub = (rel, exports) => {
  const file = require.resolve(path.join(__dirname, rel));
  require.cache[file] = { id: file, filename: file, loaded: true, exports };
};
stub('../config/db', { query: fakeQuery });
stub('./guestEmails', { sendBookingAcceptedEmail: async () => {} });
stub('./guestWhatsApp', { sendBookingAcceptedWhatsApp: async () => {} });

const { deleteWebsiteBooking } = require('./bookingWorkflow');

const CEO = { id: 1, role: 'admin', full_name: 'CEO' };
const AGENT = { id: 9, role: 'reservations_web', full_name: 'Agent' };
const REASON = 'Duplicate of an earlier request from the same guest';

describe('deleting an online request', () => {
  beforeEach(() => {
    booking = { id: 'b-1', status: 'pending', payment_status: 'pending', assigned_sales_id: null, deleted_at: null };
    reservations = [];
    writes.length = 0;
  });

  it('needs a written reason', async () => {
    await assert.rejects(deleteWebsiteBooking('b-1', CEO, ''), { status: 400 });
    await assert.rejects(deleteWebsiteBooking('b-1', CEO, '  spam  '), { status: 400 });
    assert.equal(writes.length, 0);
  });

  it('cancels an open request (releasing its dates) and hides it, keeping who, when and why', async () => {
    const out = await deleteWebsiteBooking('b-1', CEO, REASON);
    assert.deepEqual(writes.map((w) => w.kind), ['cancel', 'delete']);
    assert.match(writes[0].params[1], /^\[deleted\] Duplicate/);
    assert.equal(out.deleted_by, 1);
    assert.equal(out.delete_reason, REASON);
    assert.ok(out.deleted_at);
  });

  it('a cancelled request is hidden without another cancel', async () => {
    booking.status = 'cancelled';
    await deleteWebsiteBooking('b-1', CEO, REASON);
    assert.deepEqual(writes.map((w) => w.kind), ['delete']);
  });

  it('refuses a request that money was received for', async () => {
    booking.payment_status = 'paid';
    await assert.rejects(deleteWebsiteBooking('b-1', CEO, REASON), { status: 409, message: /reject it instead/ });
    booking.payment_status = 'pending';
    reservations = [{ status: 'cancelled', amount_paid: 500 }];
    await assert.rejects(deleteWebsiteBooking('b-1', CEO, REASON), { status: 409 });
    assert.equal(writes.length, 0);
  });

  it('refuses a request that is already a reservation', async () => {
    booking.status = 'confirmed';
    await assert.rejects(deleteWebsiteBooking('b-1', CEO, REASON), { status: 409, message: /already a reservation/ });
    booking.status = 'pending';
    reservations = [{ status: 'confirmed', amount_paid: 0 }];
    await assert.rejects(deleteWebsiteBooking('b-1', CEO, REASON), { status: 409 });
  });

  it('an agent must have the request assigned to them first', async () => {
    await assert.rejects(deleteWebsiteBooking('b-1', AGENT, REASON), { status: 403 });
    booking.assigned_sales_id = 9;
    await deleteWebsiteBooking('b-1', AGENT, REASON);
    assert.equal(booking.deleted_by, 9);
  });

  it('a deleted request cannot be deleted again; a missing one is 404', async () => {
    await deleteWebsiteBooking('b-1', CEO, REASON);
    await assert.rejects(deleteWebsiteBooking('b-1', CEO, REASON), { status: 409 });
    await assert.rejects(deleteWebsiteBooking('nope', CEO, REASON), { status: 404 });
  });
});
