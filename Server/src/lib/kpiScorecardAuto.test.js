const test = require('node:test');
const assert = require('node:assert/strict');
const { detectAutoSource, summarizeNewBookings, computeAutoValues } = require('./kpiScorecardAuto');

test('auto sources attach only to the matching department items', () => {
  assert.equal(detectAutoSource('Reservations', 'نصيب المنصات والموقع من قيمة الحجوزات الجديدة الأسبوع ده'), 'platform_share');
  assert.equal(detectAutoSource('Reservations', 'قيمة الحجوزات الجديدة من المنصات والموقع'), 'platform_value');
  assert.equal(detectAutoSource('Reservations', 'إشغال الـ 30 يوم الجاية (محجوز فعلاً) لوحدات الجونة'), 'occupancy_gouna');
  assert.equal(detectAutoSource('Reservations', 'إشغال الـ 30 يوم الجاية لوحدات السخنة'), 'occupancy_sokhna');
  assert.equal(detectAutoSource('Reservations', 'حجوزات متسجل عليها القناة (Airbnb / Booking / الموقع / واتساب)'), 'channel_recorded');
  assert.equal(detectAutoSource('Sales', 'حجوزات متسجل عليها القناة واسم البروكر أو الشركة'), 'channel_and_broker_recorded');
  assert.equal(detectAutoSource('Sales', 'حجوزات جاية من بروكرز (الموسم)'), 'broker_bookings');
  assert.equal(detectAutoSource('Sales', 'قيمة الحجوزات الجديدة من المبيعات (بروكرز + مباشر + شركات)'), 'sales_value');
  assert.equal(detectAutoSource('Finance', 'ضيوف دخلوا من غير ما يدفعوا الحجز كامل'), 'unpaid_checkins');
  assert.equal(detectAutoSource('Technology', 'حجز مزدوج'), 'double_bookings');
  assert.equal(detectAutoSource('Finance', 'حجز مزدوج'), null);
  assert.equal(detectAutoSource('Operations – North Coast', 'متوسط تقييم الضيوف (كل المنصات)'), 'guest_rating_north_coast');
  assert.equal(detectAutoSource('Operations – Sokhna & Gouna', 'متوسط تقييم الضيوف (كل المنصات)'), 'guest_rating_sokhna_gouna');
  assert.equal(detectAutoSource('Acquisition', 'الساحل: إجمالي الموقع (تراكمي)'), 'units_signed_north_coast_total');
  assert.equal(detectAutoSource('Human Resources – Head of HR', 'أرقام مكتوبة غلط في القوائم (من العينة)'), 'wrong_numbers');
  assert.equal(detectAutoSource('Marketing (Agency)', 'شكاوى ملاك اتقفلت خلال 48 ساعة'), null);
});

test('new bookings split by channel; owner stays are left out', () => {
  const s = summarizeNewBookings([
    { booking_source: 'Airbnb', total_amount: 10000 },
    { booking_source: 'sales', total_amount: 20000 },
    { booking_source: null, booking_id: 'WEB-1', total_amount: 10000 }, // website booking id
    { booking_source: 'Broker', total_amount: 5000, is_repeat: true },
    { booking_source: 'Private', broker_name: 'Ahmed', total_amount: 5000 },
    { booking_source: '', total_amount: 0 },
    { booking_source: 'Manual', total_amount: 0 },
    { booking_source: 'Owner', total_amount: 99999 },
    { booking_source: 'sales', is_owner_reservation: 1, total_amount: 99999 },
  ]);
  assert.equal(s.platform_value, 20000);
  assert.equal(s.sales_value, 30000);
  assert.equal(s.platform_share, 0.4);
  assert.equal(s.broker_bookings, 2);
  assert.equal(s.repeat_guest_bookings, 1);
  assert.equal(s.channel_recorded, 5 / 7);
});

test('no new bookings leaves the shares for the head to enter', () => {
  const s = summarizeNewBookings([]);
  assert.equal(s.platform_share, null);
  assert.equal(s.channel_recorded, null);
  assert.equal(s.platform_value, 0);
});

test('a week that has not started gets no suggestions', async () => {
  const out = await computeAutoValues(() => { throw new Error('no query expected'); }, ['platform_value'], {
    startsOn: '2027-01-03', week: 3, today: '2027-01-10',
  });
  assert.equal(out.size, 0);
});
