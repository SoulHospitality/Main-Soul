const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { parseScorecardWorkbook, startDate } = require('./kpiScorecardImport');

const TODAY = new Date('2026-12-13T00:00:00Z');
const FLAGS = [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 2, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 2, 0];
const HEAD = ['#', 'Section', 'Item', 'Definition / Formula', 'Data Source', 'Direction', 'Target', 'From Week', 'To Week', 'Weight', 'Status', 'Target Basis', 'Frequency'];

async function workbook({ flags = FLAGS, rows }) {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Finance');
  ws.addRow(['Weekly Checklist', 'Finance']);
  ws.addRow(['Owner: CFO + Accounts Manager']);
  ws.addRow([...HEAD.map(() => null), ...flags]);
  const weeks = flags.map((_, i) => {
    const d = new Date(Date.UTC(2027, 0, 3 + i * 7));
    return `W${i + 1} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
  });
  ws.addRow([...HEAD, ...weeks, 'Hit Rate']);
  ws.addRow([null, null, null, null, null, null, null, null, null, null, null, null, null, ...flags.map((_, i) => i + 1)]);
  ws.addRow([null, 'Cash & Banks']);
  for (const r of rows) ws.addRow(r);
  ws.addRow([null, null, 'Section Score: Cash & Banks']);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

test('W1 3/1 resolves to Sunday 3 January 2027', () => {
  assert.equal(startDate(3, 1, TODAY), '2027-01-03');
  assert.equal(startDate(4, 1, TODAY), '2026-01-04'); // 4 Jan is a Sunday in 2026, not 2027
  assert.equal(startDate(6, 1, TODAY), null); // 6 Jan is a Sunday in none of 2025–2028
});

test('reads the department, owner, calendar and items', async () => {
  const buf = await workbook({
    rows: [
      [1, 'Cash & Banks', 'تقرير رصيد الكاش', 'عدد الأيام', 'إيميل', '≥', 5, 1, 26, 2, 'A', '', 'Weekly'],
      [2, 'Cash & Banks', 'متوسط قيمة الصفقة', 'جنيه', '', '≥', '', 14, 26, 2, 'U', 'يتحط من دراسة الجدوى', 'Monthly'],
      [3, 'Cash & Banks', 'تحويلات مجهولة', 'العدد', '', '≤', 0, 1, 26, 3, 'V', '', 'Quarterly'],
    ],
  });
  const r = await parseScorecardWorkbook(buf, { today: TODAY });
  assert.equal(r.title, 'Finance');
  assert.equal(r.owner_note, 'CFO + Accounts Manager');
  assert.equal(r.starts_on, '2027-01-03');
  assert.equal(r.weeks, 26);
  assert.equal(r.items.length, 3);
  assert.deepEqual(r.items[0], {
    item_no: 1, section: 'Cash & Banks', label: 'تقرير رصيد الكاش', definition: 'عدد الأيام', data_source: 'إيميل',
    direction: '>=', target: 5, from_week: 1, to_week: 26, weight: 2, basis: 'A', basis_note: null, frequency: 'weekly',
  });
  assert.equal(r.items[1].target, null);
  assert.equal(r.items[1].frequency, 'monthly');
  assert.equal(r.items[2].direction, '<=');
  assert.equal(r.items[2].target, 0);
});

test('rejects a file whose month-end weeks disagree with the calendar', async () => {
  const flags = FLAGS.slice();
  flags[4] = 1;
  const buf = await workbook({ flags, rows: [[1, 'A', 'x', '', '', '≥', 1, 1, 26, 1, 'A', '', 'Weekly']] });
  await assert.rejects(parseScorecardWorkbook(buf, { today: TODAY }), /weeks 5/);
});

test('lists every bad row instead of importing part of the file', async () => {
  const buf = await workbook({
    rows: [
      [1, 'A', 'ok', '', '', '≥', 1, 1, 26, 1, 'A', '', 'Weekly'],
      [2, 'A', 'bad weeks', '', '', '≥', 1, 20, 10, 1, 'A', '', 'Weekly'],
      [3, 'A', 'bad direction', '', '', '=', 1, 1, 26, 9, 'X', '', 'Daily'],
    ],
  });
  await assert.rejects(parseScorecardWorkbook(buf, { today: TODAY }), (err) => {
    assert.equal(err.status, 400);
    assert.match(err.message, /Item 2 .*From ≤ To/);
    assert.match(err.message, /Item 3 .*direction.*weight.*frequency.*status/);
    return true;
  });
});

test('a file that is not an xlsx gives a clear message', async () => {
  await assert.rejects(parseScorecardWorkbook(Buffer.from('not a workbook'), { today: TODAY }), /Could not open this file/);
});

test('a repeated # for the same item is read as a target that steps up (the PMS export writes it this way)', async () => {
  const buf = await workbook({
    rows: [
      [16, 'Cash & Banks', 'قيمة الحجوزات', '', '', '≥', 150000, 1, 8, 2, 'A', '', 'Weekly'],
      [16, 'Cash & Banks', 'قيمة الحجوزات', '', '', '≥', 300000, 9, 17, 3, 'A', '', 'Weekly'],
      [17, 'Cash & Banks', 'تاني', '', '', '≥', 1, 1, 26, 1, 'A', '', 'Weekly'],
    ],
  });
  const r = await parseScorecardWorkbook(buf, { today: TODAY });
  assert.equal(r.items.length, 2);
  const item = r.items[0];
  assert.deepEqual([item.from_week, item.to_week, item.target, item.weight], [1, 17, 150000, 2]);
  assert.deepEqual(item.steps, [
    { from_week: 1, to_week: 8, target: 150000, weight: 2 },
    { from_week: 9, to_week: 17, target: 300000, weight: 3 },
  ]);
  assert.equal(r.items[1].steps, undefined);
});

test('a repeated # for a different item, or overlapping weeks, is still an error', async () => {
  const other = await workbook({
    rows: [
      [1, 'A', 'one', '', '', '≥', 1, 1, 8, 1, 'A', '', 'Weekly'],
      [1, 'A', 'two', '', '', '≥', 2, 9, 26, 1, 'A', '', 'Weekly'],
    ],
  });
  await assert.rejects(parseScorecardWorkbook(other, { today: TODAY }), /Item 1 .*number used twice/);
  const overlap = await workbook({
    rows: [
      [1, 'A', 'one', '', '', '≥', 1, 1, 9, 1, 'A', '', 'Weekly'],
      [1, 'A', 'one', '', '', '≥', 2, 9, 26, 1, 'A', '', 'Weekly'],
    ],
  });
  await assert.rejects(parseScorecardWorkbook(overlap, { today: TODAY }), /overlap/i);
});
