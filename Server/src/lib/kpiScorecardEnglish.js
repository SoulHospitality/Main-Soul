/**
 * The checklist workbooks were written in Arabic; scorecards are kept in English (2026-12-16).
 * kpiScorecardEnglish.json maps each Arabic label, definition, data source and basis note from
 * those workbooks to its English text. Only exact matches are translated, so text someone typed
 * in Soul OS is never changed.
 */
const ENGLISH = require('./kpiScorecardEnglish.json');

const TEXT_FIELDS = ['label', 'definition', 'data_source', 'basis_note'];

/** The English text for each field that is a known Arabic text; {} when nothing changes. */
function translatedFields(item) {
  const out = {};
  for (const field of TEXT_FIELDS) {
    const text = item[field];
    if (typeof text === 'string' && Object.prototype.hasOwnProperty.call(ENGLISH, text)) out[field] = ENGLISH[text];
  }
  return out;
}

module.exports = { ENGLISH, TEXT_FIELDS, translatedFields };
