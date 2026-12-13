/**
 * Builds the hiring schedule workbook so it looks like HR's own Excel sheet:
 * one tab per month ("August 2026"), a purple header row with white bold text, thin black borders,
 * centred cells, and the same Feedback / Title drop-down lists.
 */
const ExcelJS = require('exceljs');
const { FEEDBACK } = require('./hiringSchedule');

const PURPLE = 'FF351C75';
const BORDER = { style: 'thin', color: { argb: 'FF000000' } };
const BOX = { top: BORDER, left: BORDER, bottom: BORDER, right: BORDER };
const TITLES = [
  'Marketing', 'Reservation Agent', 'Acquisition Agent', 'Reservation Supervisor', 'Operation', 'Finance manager',
  'accountant', 'E-commerce', 'T.L', 'Sales resale', 'Sales primary', 'office boy',
];

const COLUMNS = [
  { header: '#', width: 5 },
  { header: 'Calling date', key: 'calling_date', width: 13, date: true },
  { header: 'Interview Date', key: 'interview_date', width: 15, date: true },
  { header: 'Time', key: 'interview_time', width: 8 },
  { header: 'Second interview', key: 'second_interview', width: 17 },
  { header: 'HR', key: 'hr_name', width: 11 },
  { header: 'Name', key: 'full_name', width: 22 },
  { header: 'Title', key: 'title', width: 24 },
  { header: 'Phone Number', key: 'phone', width: 22 },
  { header: 'Source Channel', key: 'source', width: 16 },
  { header: 'Feedback', key: 'feedback', width: 16 },
  { header: 'comment', key: 'comment', width: 40 },
  { header: 'Salary', key: 'salary', width: 12 },
  { header: 'Hiring date', key: 'hiring_date', width: 13, date: true },
];

const monthTitle = (m) =>
  new Date(`${m}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

/** A 'YYYY-MM-DD' string as an Excel date (midday UTC, so no time zone moves it to another day). */
const asDate = (s) => (s ? new Date(`${String(s).slice(0, 10)}T12:00:00Z`) : null);

function addMonthSheet(wb, name, rows) {
  const ws = wb.addWorksheet(name.slice(0, 31), { views: [{ state: 'frozen', ySplit: 1 }] });
  ws.columns = COLUMNS.map((c) => ({ width: c.width }));
  const header = ws.addRow(COLUMNS.map((c) => c.header));
  header.height = 18;
  header.eachCell((cell) => {
    cell.font = { bold: true, size: 11, color: { argb: 'FFFFFFFF' }, name: 'Calibri' };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: PURPLE } };
    cell.alignment = { horizontal: 'center', vertical: 'middle' };
    cell.border = BOX;
  });
  rows.forEach((r, i) => {
    const row = ws.addRow(COLUMNS.map((c) => (c.key ? (c.date ? asDate(r[c.key]) : r[c.key] ?? null) : i + 1)));
    row.eachCell({ includeEmpty: true }, (cell, n) => {
      const col = COLUMNS[n - 1];
      if (!col) return;
      cell.font = { size: 11, name: 'Arial' };
      cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: col.key === 'comment' };
      cell.border = BOX;
      if (col.date) cell.numFmt = 'd-m-yyyy';
      if (col.key === 'salary') cell.numFmt = '#,##0';
    });
  });
  // The same drop-downs as the sheet HR used, on the filled rows and room for more.
  const last = Math.max(rows.length + 1, 200);
  const fbCol = COLUMNS.findIndex((c) => c.key === 'feedback') + 1;
  const titleCol = COLUMNS.findIndex((c) => c.key === 'title') + 1;
  for (let r = 2; r <= last; r += 1) {
    ws.getCell(r, fbCol).dataValidation = { type: 'list', allowBlank: true, showErrorMessage: true, formulae: [`"${FEEDBACK.join(',')}"`] };
    ws.getCell(r, titleCol).dataValidation = { type: 'list', allowBlank: true, showErrorMessage: false, formulae: [`"${TITLES.join(',')}"`] };
  }
  ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: COLUMNS.length } };
  return ws;
}

/** @param rows schedule rows, each with a `month` ('YYYY-MM') */
async function buildScheduleWorkbook(rows) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Soul Hospitality';
  const months = [...new Set(rows.map((r) => r.month).filter(Boolean))].sort();
  if (!months.length) addMonthSheet(wb, 'Hiring schedule', []);
  for (const m of months) addMonthSheet(wb, monthTitle(m), rows.filter((r) => r.month === m));
  return Buffer.from(await wb.xlsx.writeBuffer());
}

module.exports = { buildScheduleWorkbook, COLUMNS, TITLES };
