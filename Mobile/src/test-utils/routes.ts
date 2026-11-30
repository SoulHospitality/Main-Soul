// The real route files, passed inline: renderRouter's appDir loader gives routes their own React copy in Jest.
/* eslint-disable @typescript-eslint/no-require-imports */
const ROUTES = {
  _layout: require('../app/_layout').default,
  index: require('../app/index').default,
  '(auth)/sign-in': require('../app/(auth)/sign-in').default,
  '(auth)/sign-up': require('../app/(auth)/sign-up').default,
  '(auth)/staff-sign-in': require('../app/(auth)/staff-sign-in').default,
  'change-password': require('../app/change-password').default,
  'payment-result': require('../app/payment-result').default,
  'guest/_layout': require('../app/guest/_layout').default,
  'guest/(tabs)/_layout': require('../app/guest/(tabs)/_layout').default,
  'guest/(tabs)/index': require('../app/guest/(tabs)/index').default,
  'guest/(tabs)/explore': require('../app/guest/(tabs)/explore').default,
  'guest/(tabs)/bookings': require('../app/guest/(tabs)/bookings').default,
  'guest/(tabs)/support': require('../app/guest/(tabs)/support').default,
  'guest/(tabs)/profile': require('../app/guest/(tabs)/profile').default,
  'guest/unit/[slug]': require('../app/guest/unit/[slug]').default,
  'guest/book/[slug]': require('../app/guest/book/[slug]').default,
  'guest/checkout': require('../app/guest/checkout').default,
  'guest/booking/[id]': require('../app/guest/booking/[id]').default,
  'guest/wishlist': require('../app/guest/wishlist').default,
  'guest/chat': require('../app/guest/chat').default,
  'staff/_layout': require('../app/staff/_layout').default,
  'staff/(tabs)/_layout': require('../app/staff/(tabs)/_layout').default,
  'staff/(tabs)/index': require('../app/staff/(tabs)/index').default,
  'staff/(tabs)/inbox': require('../app/staff/(tabs)/inbox').default,
  'staff/(tabs)/bookings': require('../app/staff/(tabs)/bookings').default,
  'staff/(tabs)/operations': require('../app/staff/(tabs)/operations').default,
  'staff/(tabs)/more': require('../app/staff/(tabs)/more').default,
  'staff/module/[key]': require('../app/staff/module/[key]').default,
};
/* eslint-enable @typescript-eslint/no-require-imports */
export const APP = ROUTES;
