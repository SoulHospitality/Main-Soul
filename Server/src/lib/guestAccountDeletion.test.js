const { describe, it, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { deleteGuestAccount, isDeletedGuest, deletedEmail } = require('./guestAccountDeletion');

const ID = '0b7c1f9e-1111-4a5b-9c8d-222233334444';
let profile;
let calls;
async function query(sql, params = []) {
  calls.push(sql.replace(/\s+/g, ' ').trim());
  if (/^SELECT id, deleted_at FROM profiles/.test(calls.at(-1))) return { rows: profile ? [{ ...profile }] : [] };
  if (/^SELECT 1 FROM profiles/.test(calls.at(-1))) return { rows: profile?.deleted_at ? [{}] : [] };
  if (/^UPDATE profiles SET/.test(calls.at(-1))) {
    profile = { ...profile, email: params[1], full_name: null, phone: null, password_hash: null, deleted_at: new Date() };
    return { rows: [] };
  }
  if (/^INSERT INTO profiles/.test(calls.at(-1))) {
    profile = { id: params[0], email: params[1], deleted_at: new Date() };
    return { rows: [] };
  }
  return { rows: [] };
}

describe('guest account deletion', () => {
  beforeEach(() => {
    profile = { id: ID, email: 'guest@example.test', full_name: 'Guest', phone: '+20100', password_hash: 'x', deleted_at: null };
    calls = [];
  });

  it('removes the sign-in and personal details, unlinks bookings and reviews, keeps the records', async () => {
    const removed = [];
    await deleteGuestAccount(query, ID, { deleteAuthUser: async (id) => removed.push(id) });
    assert.deepEqual(removed, [ID]);
    assert.ok(calls.some((c) => c.startsWith('DELETE FROM wishlist_items')));
    assert.ok(calls.some((c) => c.startsWith('UPDATE bookings SET user_id = NULL')));
    assert.ok(calls.some((c) => c.startsWith('UPDATE reviews SET guest_user_id = NULL')));
    assert.ok(!calls.some((c) => /DELETE FROM (bookings|payments|reservations|profiles)/.test(c)));
    assert.equal(profile.email, deletedEmail(ID));
    assert.equal(profile.full_name, null);
    assert.equal(profile.phone, null);
    assert.equal(profile.password_hash, null);
    assert.equal(await isDeletedGuest(query, ID), true);
  });

  it('changes nothing when the sign-in cannot be removed', async () => {
    await assert.rejects(
      deleteGuestAccount(query, ID, {
        deleteAuthUser: async () => {
          throw Object.assign(new Error('auth down'), { status: 502 });
        },
      }),
      { status: 502 }
    );
    assert.ok(!calls.some((c) => /^(UPDATE|DELETE)/.test(c)));
    assert.equal(profile.email, 'guest@example.test');
  });

  it('a deleted account cannot be deleted again', async () => {
    await deleteGuestAccount(query, ID);
    await assert.rejects(deleteGuestAccount(query, ID), { status: 410 });
  });

  it('a sign-in without a profile row still gets a deleted marker', async () => {
    profile = null;
    await deleteGuestAccount(query, ID);
    assert.equal(await isDeletedGuest(query, ID), true);
  });
});
