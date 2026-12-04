/**
 * A guest deletes their own account (App Store guideline 5.1.1(v), Google Play account-deletion policy).
 *
 * Removed: the login (and the Supabase auth user when that sign-in is used), name, email, phone, password and the
 * saved-homes list. Kept: bookings, payments and reviews, which the business must hold for accounting and guest
 * registration; they are unlinked from the account. The profile row stays as an empty, deleted shell so ledgers that
 * point at it keep working, and the email is freed so the person can sign up again later.
 */

/** Text the guest types to confirm (any case). */
const CONFIRM_WORD = 'DELETE';

const deletedEmail = (id) => `deleted+${id}@deleted.invalid`;

/**
 * @param {(sql: string, params?: unknown[]) => Promise<{ rows: any[] }>} query
 * @param {string} guestId profiles.id (uuid)
 * @param {{ deleteAuthUser?: (id: string) => Promise<void> }} [opts]
 */
async function deleteGuestAccount(query, guestId, { deleteAuthUser } = {}) {
  if (!guestId) {
    const err = new Error('Unauthorized');
    err.status = 401;
    throw err;
  }
  const { rows } = await query(`SELECT id, deleted_at FROM profiles WHERE id = $1`, [guestId]);
  if (rows[0]?.deleted_at) {
    const err = new Error('This account was already deleted');
    err.status = 410;
    throw err;
  }

  // The sign-in goes first: if it can't be removed, nothing else changes and the guest can try again.
  if (deleteAuthUser) await deleteAuthUser(guestId);

  await query(`DELETE FROM wishlist_items WHERE user_id = $1`, [guestId]);
  // Phones and the notification list go too (tables from migration 185; skipped if not there yet).
  await query(`DELETE FROM guest_push_tokens WHERE profile_id = $1`, [guestId]).catch((e) => { if (e.code !== '42P01') throw e; });
  await query(`DELETE FROM guest_notifications WHERE profile_id = $1`, [guestId]).catch((e) => { if (e.code !== '42P01') throw e; });
  await query(`UPDATE bookings SET user_id = NULL WHERE user_id = $1`, [guestId]);
  await query(`UPDATE reviews SET guest_user_id = NULL WHERE guest_user_id = $1`, [guestId]);
  if (rows[0]) {
    await query(
      `UPDATE profiles SET
         email = $2, full_name = NULL, phone = NULL, password_hash = NULL,
         password_reset_token_hash = NULL, password_reset_expires_at = NULL,
         deleted_at = now(), updated_at = now()
       WHERE id = $1`,
      [guestId, deletedEmail(guestId)]
    );
  } else {
    // A sign-in without a profile row: leave a deleted marker so old tokens stop working.
    await query(
      `INSERT INTO profiles (id, email, deleted_at) VALUES ($1, $2, now())
       ON CONFLICT (id) DO UPDATE SET deleted_at = now()`,
      [guestId, deletedEmail(guestId)]
    );
  }
  return { ok: true };
}

/** True when this guest id belongs to a deleted account (its tokens must stop working). */
async function isDeletedGuest(query, guestId) {
  if (!guestId) return false;
  const { rows } = await query(`SELECT 1 FROM profiles WHERE id = $1 AND deleted_at IS NOT NULL`, [guestId]);
  return rows.length > 0;
}

module.exports = { CONFIRM_WORD, deleteGuestAccount, isDeletedGuest, deletedEmail };
