const test = require('node:test');
const assert = require('node:assert/strict');
const { cleanRate, pointsValueEgp, planRedemption, stayPoints } = require('./soulPoints');

test('cleanRate accepts positive values and rejects the rest', () => {
  assert.deepEqual(cleanRate({ points: 100, egp: 10 }), { points: 100, egp: 10 });
  assert.deepEqual(cleanRate({ points: '50', egp: '2.555' }), { points: 50, egp: 2.56 });
  assert.equal(cleanRate({ points: 0, egp: 10 }), null);
  assert.equal(cleanRate({ points: 10, egp: -1 }), null);
  assert.equal(cleanRate(null), null);
  assert.equal(cleanRate({ points: 'abc', egp: 1 }), null);
});

test('pointsValueEgp floors to whole EGP and is 0 without a rate', () => {
  const rate = { points: 100, egp: 10 };
  assert.equal(pointsValueEgp(1050, rate), 105);
  assert.equal(pointsValueEgp(99, rate), 9);
  assert.equal(pointsValueEgp(1000, null), 0);
  assert.equal(pointsValueEgp(0, rate), 0);
});

test('planRedemption uses what the balance is worth, capped by the total', () => {
  const rate = { points: 100, egp: 10 };
  assert.deepEqual(planRedemption({ balance: 1000, total: 5000, rate }), { pointsUsed: 1000, discount: 100 });
  // Enough points to cover the whole stay: only the points needed are spent.
  assert.deepEqual(planRedemption({ balance: 100000, total: 2500, rate }), { pointsUsed: 25000, discount: 2500 });
  assert.deepEqual(planRedemption({ balance: 5, total: 2500, rate }), { pointsUsed: 0, discount: 0 });
  assert.deepEqual(planRedemption({ balance: 1000, total: 0, rate }), { pointsUsed: 0, discount: 0 });
  assert.deepEqual(planRedemption({ balance: 1000, total: 5000, rate: null }), { pointsUsed: 0, discount: 0 });
});

test('planRedemption never spends more points than the balance', () => {
  const rate = { points: 3, egp: 1 };
  const plan = planRedemption({ balance: 10, total: 1000, rate });
  assert.equal(plan.discount, 3);
  assert.ok(plan.pointsUsed <= 10);
});

test('stayPoints: 1 per EGP, USD converted, owner stays earn nothing', () => {
  assert.equal(stayPoints({ total_amount: 4200.4, currency: 'EGP' }), 4200);
  assert.equal(stayPoints({ total_amount: 100, currency: 'USD', exchange_rate: 50 }), 5000);
  assert.equal(stayPoints({ total_amount: 4200, is_owner_reservation: 1 }), 0);
  assert.equal(stayPoints(null), 0);
});
