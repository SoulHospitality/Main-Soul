/**
 * Reads one department checklist workbook ("Checklist_<Department>.xlsx", one sheet):
 *   row 1  "Weekly Checklist" | <department>
 *   row 2  "Owner: …"
 *   row 3  month-end flags per week (1 = month end, 2 = quarter end)
 *   row 4  headers: # | Section | Item | Definition / Formula | Data Source | Direction | Target |
 *          From Week | To Week | Weight | Status | Target Basis | Frequency | W1 3/1 | … | Hit Rate
 *   rows   items (# is a number); section header rows and score rows are skipped.
 * Pure parsing: no database. Weekly numbers in the sheet are not imported.
 */
const ExcelJS = require('exceljs');
const { weekFlag, FREQUENCIES, BASIS_CODES, normalizeSteps } = require('./kpiScorecard');

function plain(v) {
  if (v == null) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if ('result' in v) return plain(v.result);
    if ('text' in v) return plain(v.text);
    return null;
  }
  return v;
}

function text(v) {
  const p = plain(v);
  if (p == null) return '';
  return String(p instanceof Date ? p.toISOString() : p).replace(/\s+/g, ' ').trim();
}

function num(v) {
  const p = plain(v);
  if (p === null || p === '') return null;
  const n = typeof p === 'number' ? p : Number(String(p).replace(/[,\s]/g, ''));
  return Number.isFinite(n) ? n : null;
}

const HEADERS = {
  no: '#',
  section: 'section',
  label: 'item',
  definition: 'definition / formula',
  data_source: 'data source',
  direction: 'direction',
  target: 'target',
  from_week: 'from week',
  to_week: 'to week',
  weight: 'weight',
  basis: 'status',
  basis_note: 'target basis',
  frequency: 'frequency',
};

function badFile(message) {
  return Object.assign(new Error(message), { status: 400 });
}

function direction(raw) {
  const s = String(raw || '').trim();
  if (s === '≥' || s === '>=') return '>=';
  if (s === '≤' || s === '<=') return '<=';
  return null;
}

/** "W1 3/1" (day/month) → the nearest year in which that date is a Sunday. */
function startDate(day, month, today = new Date()) {
  const year = today.getUTCFullYear();
  const candidates = [year - 1, year, year + 1, year + 2]
    .map((y) => new Date(Date.UTC(y, month - 1, day)))
    .filter((d) => d.getUTCMonth() === month - 1 && d.getUTCDay() === 0);
  if (!candidates.length) return null;
  candidates.sort((a, b) => Math.abs(a - today) - Math.abs(b - today));
  return candidates[0].toISOString().slice(0, 10);
}

function parseSheet(ws, { today } = {}) {
  let headerRow = null;
  ws.eachRow((row, n) => {
    if (headerRow) return;
    if (text(row.getCell(1).value) === '#' && text(row.getCell(2).value).toLowerCase() === 'section') headerRow = n;
  });
  if (!headerRow) throw badFile('This is not a department checklist: no "# | Section | Item" header row');

  const header = ws.getRow(headerRow);
  const col = {};
  const weekCols = [];
  header.eachCell((cell, c) => {
    const h = text(cell.value).toLowerCase();
    for (const [key, name] of Object.entries(HEADERS)) if (h === name && !col[key]) col[key] = c;
    const m = /^w(\d+)\s+(\d{1,2})\/(\d{1,2})$/.exec(h);
    if (m) weekCols.push({ week: Number(m[1]), day: Number(m[2]), month: Number(m[3]), col: c });
  });
  const missingHeaders = Object.keys(HEADERS).filter((k) => !col[k]);
  if (missingHeaders.length) throw badFile(`Missing columns: ${missingHeaders.map((k) => HEADERS[k]).join(', ')}`);
  if (!weekCols.length || weekCols[0].week !== 1) throw badFile('Missing the week columns (W1 3/1, W2 10/1, …)');
  weekCols.sort((a, b) => a.week - b.week);
  const weeks = weekCols.length;
  if (weekCols.some((w, i) => w.week !== i + 1)) throw badFile('The week columns must run W1, W2, W3 … without gaps');

  const startsOn = startDate(weekCols[0].day, weekCols[0].month, today);
  if (!startsOn) throw badFile('W1 must start on a Sunday');

  // The flag row above the headers must agree with our calendar.
  const flagRow = ws.getRow(headerRow - 1);
  const mismatch = weekCols.filter((w) => {
    const sheet = num(flagRow.getCell(w.col).value);
    return sheet !== null && sheet !== weekFlag(startsOn, w.week);
  });
  if (mismatch.length) {
    throw badFile(`The month-end weeks in this file do not match the calendar (weeks ${mismatch.map((w) => w.week).join(', ')})`);
  }

  const title = text(ws.getRow(1).getCell(2).value) || text(ws.getRow(1).getCell(1).value).replace(/^weekly checklist\s*\|?\s*/i, '');
  if (!title) throw badFile('The department name is missing from row 1');
  const ownerNote = text(ws.getRow(2).getCell(1).value).replace(/^owner:\s*/i, '');

  const items = [];
  const errors = [];
  const steppedRows = new Map();
  for (let n = headerRow + 1; n <= ws.rowCount; n += 1) {
    const row = ws.getRow(n);
    const no = num(row.getCell(col.no).value);
    if (no === null) continue;
    const get = (k) => row.getCell(col[k]).value;
    const item = {
      item_no: no,
      section: text(get('section')),
      label: text(get('label')),
      definition: text(get('definition')) || null,
      data_source: text(get('data_source')) || null,
      direction: direction(text(get('direction'))),
      target: num(get('target')),
      from_week: num(get('from_week')),
      to_week: num(get('to_week')),
      weight: num(get('weight')),
      basis: text(get('basis')).toUpperCase() || null,
      basis_note: text(get('basis_note')) || null,
      frequency: text(get('frequency')).toLowerCase(),
    };
    const problems = [];
    if (!item.section) problems.push('no section');
    if (!item.label) problems.push('no item text');
    if (!item.direction) problems.push('direction must be ≥ or ≤');
    if (!Number.isInteger(item.from_week) || !Number.isInteger(item.to_week) || item.from_week < 1 || item.to_week > weeks || item.from_week > item.to_week) {
      problems.push(`weeks must be between 1 and ${weeks}, From ≤ To`);
    }
    if (!Number.isInteger(item.weight) || item.weight < 1 || item.weight > 5) problems.push('weight must be 1–5');
    if (!FREQUENCIES.includes(item.frequency)) problems.push('frequency must be Weekly, Monthly or Quarterly');
    if (item.basis && !BASIS_CODES.includes(item.basis)) problems.push('status must be A, V, C or U');
    // The same # again for the same item is the next step of its target (how the PMS export writes it).
    const earlier = items.find((i) => i.item_no === no);
    const sameItem = earlier && ['section', 'label', 'direction', 'frequency'].every((k) => earlier[k] === item[k]);
    if (earlier && !sameItem) problems.push('number used twice');
    if (problems.length) errors.push(`Item ${no} (row ${n}): ${problems.join('; ')}`);
    else if (earlier) {
      if (!steppedRows.has(no)) steppedRows.set(no, [{ from_week: earlier.from_week, to_week: earlier.to_week, target: earlier.target, weight: earlier.weight }]);
      steppedRows.get(no).push({ from_week: item.from_week, to_week: item.to_week, target: item.target, weight: item.weight });
    } else items.push(item);
  }
  for (const [no, raw] of steppedRows) {
    const { list, steps, problems } = normalizeSteps(raw, weeks);
    if (problems.length) {
      errors.push(`Item ${no}: ${problems.join('; ')}`);
      continue;
    }
    const item = items.find((i) => i.item_no === no);
    Object.assign(item, { from_week: list[0].from_week, to_week: list[list.length - 1].to_week, target: list[0].target, weight: list[0].weight, steps });
  }
  if (errors.length) throw badFile(`Fix these rows and import again:\n${errors.join('\n')}`);
  if (!items.length) throw badFile('No items found under the header row');

  return { title, owner_note: ownerNote || null, starts_on: startsOn, weeks, items };
}

async function parseScorecardWorkbook(buffer, options = {}) {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(buffer);
  } catch {
    throw badFile('Could not open this file. Upload the .xlsx checklist (protected files must be saved unprotected first)');
  }
  const ws = wb.worksheets[0];
  if (!ws) throw badFile('The workbook has no sheets');
  return parseSheet(ws, options);
}

module.exports = { parseScorecardWorkbook, startDate };
