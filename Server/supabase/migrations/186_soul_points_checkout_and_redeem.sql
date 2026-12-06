-- Soul Points: earned once when a stay is checked out (any stay whose guest email matches a Soul account),
-- and spent at booking as a discount at a rate set on the promo codes page.
-- Additive only: no rows change. The old "one earn per booking" index is replaced by narrower ones so a
-- booking can carry an earn, a redemption and a refund of that redemption.

ALTER TABLE public.soul_points_ledger
  ADD COLUMN IF NOT EXISTS reservation_id integer REFERENCES public.reservations(id) ON DELETE SET NULL;

DROP INDEX IF EXISTS public.soul_points_ledger_booking_earn_uidx;

-- One earn per booking (the old acceptance award, or the checkout award for that booking).
CREATE UNIQUE INDEX IF NOT EXISTS soul_points_ledger_booking_earn_once
  ON public.soul_points_ledger (booking_id)
  WHERE booking_id IS NOT NULL AND points > 0 AND reason <> 'redeem_refund';

-- One earn per reservation (staff-made stays have no booking).
CREATE UNIQUE INDEX IF NOT EXISTS soul_points_ledger_reservation_earn_once
  ON public.soul_points_ledger (reservation_id)
  WHERE reservation_id IS NOT NULL AND points > 0;

-- One redemption and at most one refund of it per booking.
CREATE UNIQUE INDEX IF NOT EXISTS soul_points_ledger_booking_redeem_once
  ON public.soul_points_ledger (booking_id)
  WHERE booking_id IS NOT NULL AND reason = 'redeem';
CREATE UNIQUE INDEX IF NOT EXISTS soul_points_ledger_booking_refund_once
  ON public.soul_points_ledger (booking_id)
  WHERE booking_id IS NOT NULL AND reason = 'redeem_refund';

CREATE INDEX IF NOT EXISTS soul_points_ledger_reason_idx ON public.soul_points_ledger (reason);

-- What a booking spent, for the guest's receipt and the staff view.
ALTER TABLE public.bookings
  ADD COLUMN IF NOT EXISTS points_used integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS points_discount_egp numeric(12,2) NOT NULL DEFAULT 0;
