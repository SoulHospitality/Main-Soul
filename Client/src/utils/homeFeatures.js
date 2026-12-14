// Search filters built from what each home already records: its view, its own amenities,
// and its compound's facilities. Matching is by words, so spelling variants still match.

const text = (v) => String(v || '').toLowerCase();
const list = (v) => (Array.isArray(v) ? v : []).map((x) => text(typeof x === 'string' ? x : x?.name || x?.label));
const anyMatch = (values, re) => values.some((v) => re.test(v));

export const HOME_FEATURES = [
  { key: 'sea', labelKey: 'search.feature.sea', test: (u) => /sea/.test(text(u.view)) },
  { key: 'pool', labelKey: 'search.feature.pool', test: (u) => /pool/.test(text(u.view)) || anyMatch(list(u.amenities), /pool/) || anyMatch(list(u.facilities), /pool/) },
  { key: 'private_pool', labelKey: 'search.feature.privatePool', test: (u) => anyMatch(list(u.amenities), /private pool/) },
  { key: 'lagoon', labelKey: 'search.feature.lagoon', test: (u) => /lagoon/.test(text(u.view)) || anyMatch(list(u.facilities), /lagoon/) },
  { key: 'beach', labelKey: 'search.feature.beach', test: (u) => anyMatch(list(u.amenities), /beach/) || anyMatch(list(u.facilities), /beach/) },
  { key: 'family', labelKey: 'search.feature.family', test: (u) => anyMatch(list(u.facilities), /kids/) },
  { key: 'outdoor', labelKey: 'search.feature.outdoor', test: (u) => anyMatch(list(u.amenities), /terrace|balcony|outdoor|garden|bbq/) || /garden/.test(text(u.view)) },
  { key: 'wifi', labelKey: 'search.feature.wifi', test: (u) => anyMatch(list(u.amenities), /wi-?fi/) },
  { key: 'kitchen', labelKey: 'search.feature.kitchen', test: (u) => anyMatch(list(u.amenities), /full kitchen|dishwasher|oven/) },
  { key: 'laundry', labelKey: 'search.feature.laundry', test: (u) => anyMatch(list(u.amenities), /washer|dryer/) },
];

const BY_KEY = Object.fromEntries(HOME_FEATURES.map((f) => [f.key, f]));

/** Feature keys from a URL value like "sea,pool" (unknown keys are dropped). */
export function parseFeatures(value) {
  return String(value || '').split(',').map((s) => s.trim()).filter((k) => BY_KEY[k]);
}

/** True when the home has every selected feature. */
export function hasFeatures(unit, keys) {
  return keys.every((k) => BY_KEY[k]?.test(unit));
}
