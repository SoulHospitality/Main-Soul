const test = require('node:test');
const assert = require('node:assert/strict');
const { ENGLISH, translatedFields } = require('./kpiScorecardEnglish');
const { mergeRepeatedItems } = require('./kpiScorecard');
const { detectAutoSource } = require('./kpiScorecardAuto');

const ARABIC = /[\u0600-\u06FF]/;

test('every Arabic scorecard text has an English translation with no Arabic left', () => {
  const entries = Object.entries(ENGLISH);
  assert.ok(entries.length >= 500);
  for (const [ar, en] of entries) {
    assert.ok(ARABIC.test(ar), `key is not Arabic: ${ar}`);
    assert.equal(typeof en, 'string');
    assert.ok(en.trim().length > 0, `empty translation for ${ar}`);
    assert.ok(!ARABIC.test(en), `Arabic left in: ${en}`);
  }
});

test('repeated rows still merge once translated', () => {
  const row = (id, ar, from, to, target, extra = {}) => ({
    id, item_no: id, section: 'S', direction: '>=', frequency: 'weekly', weight: 3,
    label: ENGLISH[ar], from_week: from, to_week: to, target, ...extra,
  });
  const plans = mergeRepeatedItems([
    row(3, 'حجوزات جاية من بروكرز', 1, 17, 2),
    row(4, 'حجوزات جاية من بروكرز (الموسم)', 18, 26, 8),
    row(5, 'متوسط وقت أول رد على استفسارات المنصات والموقع (8 ص – 12 بالليل)', 1, 12, 15, { direction: '<=' }),
    row(6, 'متوسط وقت أول رد (بعد تشغيل النظام الموحد)', 13, 26, 5, { direction: '<=' }),
    row(14, 'نصيب المنصات والموقع من قيمة الحجوزات الجديدة الأسبوع ده', 1, 13, 0.1),
    row(15, 'نصيب المنصات والموقع من قيمة الحجوزات الجديدة', 14, 26, 0.15),
    row(20, 'عقود شركات سياحة موقعة (أسعار صافية أو Allotment) تراكمي', 1, 13, 2),
    row(21, 'عقود شركات سياحة موقعة تراكمي', 14, 26, 4),
  ]);
  assert.deepEqual(plans.map((p) => [p.keep.item_no, p.absorb.map((a) => a.item_no)]).sort((a, b) => a[0] - b[0]),
    [[3, [4]], [5, [6]], [14, [15]], [20, [21]]]);
});

test('auto numbers still attach to translated labels', () => {
  const en = (ar) => ENGLISH[ar];
  assert.equal(detectAutoSource('Reservations', en('نصيب المنصات والموقع من قيمة الحجوزات الجديدة الأسبوع ده')), 'platform_share');
  assert.equal(detectAutoSource('Reservations', en('إشغال الـ 30 يوم الجاية لوحدات السخنة')), 'occupancy_sokhna');
  assert.equal(detectAutoSource('Sales', en('حجوزات جاية من بروكرز (الموسم)')), 'broker_bookings');
  assert.equal(detectAutoSource('Acquisition', en('الساحل: إجمالي الموقع (تراكمي)')), 'units_signed_north_coast_total');
  assert.equal(detectAutoSource('Finance', en('حجز مزدوج')), null);
  assert.equal(detectAutoSource('Reservations', 'Something typed by hand'), null);
});

test('only known Arabic text is translated', () => {
  const item = {
    label: 'حجز مزدوج',
    definition: 'نص كتبه حد بإيده',
    data_source: 'Soul OS + الدفاتر',
    basis_note: null,
  };
  assert.deepEqual(translatedFields(item), { label: 'Double bookings', data_source: 'Soul OS + the books' });
  assert.deepEqual(translatedFields({ label: 'Double bookings' }), {});
});
