const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { cleanScheduleInput, scheduleMonth, FEEDBACK } = require('./hiringSchedule');

describe('cleanScheduleInput', () => {
  it('needs a name when creating', () => {
    assert.equal(cleanScheduleInput({}, { create: true }).error, 'Name is required');
    assert.equal(cleanScheduleInput({ full_name: '  ' }, { create: true }).error, 'Name is required');
  });

  it('keeps the sheet fields and trims text', () => {
    const { values, error } = cleanScheduleInput({
      full_name: ' Roula ', title: 'Reservation Agent', phone: '01036252584', source: 'Connection', hr_name: 'jilan ',
      calling_date: '2026-07-29', interview_date: '2026-08-02', interview_time: '13:30', second_interview: 'Tue 10:00',
      feedback: 'No Show', comment: 'late', salary: '12,000', hiring_date: '2026-08-10', junk: 'x',
    }, { create: true });
    assert.equal(error, null);
    assert.deepEqual(values, {
      full_name: 'Roula', title: 'Reservation Agent', phone: '01036252584', source: 'Connection', hr_name: 'jilan',
      second_interview: 'Tue 10:00', comment: 'late', calling_date: '2026-07-29', interview_date: '2026-08-02',
      hiring_date: '2026-08-10', interview_time: '13:30', feedback: 'no show', salary: 12000,
    });
  });

  it('allows two phone numbers in one cell, like the Excel sheet', () => {
    assert.equal(cleanScheduleInput({ phone: '01115466706-01011240109' }).error, null);
    assert.match(cleanScheduleInput({ phone: 'call me' }).error, /phone/);
  });

  it('feedback must be one of the sheet options; empty clears it', () => {
    assert.ok(FEEDBACK.includes('waiting list'));
    assert.match(cleanScheduleInput({ feedback: 'maybe' }).error, /Feedback/);
    assert.equal(cleanScheduleInput({ feedback: '' }).values.feedback, null);
  });

  it('checks dates, time and salary', () => {
    assert.match(cleanScheduleInput({ interview_date: '2026-02-30' }).error, /Interview date/);
    assert.match(cleanScheduleInput({ calling_date: '02/08/2026' }).error, /Calling date/);
    assert.match(cleanScheduleInput({ interview_time: '25:00' }).error, /time/);
    assert.match(cleanScheduleInput({ salary: '-5' }).error, /Salary/);
    assert.equal(cleanScheduleInput({ hiring_date: '' }).values.hiring_date, null);
  });
});

describe('scheduleMonth', () => {
  it('uses the interview date, then the calling date, then when it was added', () => {
    assert.equal(scheduleMonth({ interview_date: '2026-09-03', calling_date: '2026-08-30' }), '2026-09');
    assert.equal(scheduleMonth({ calling_date: '2026-08-30' }), '2026-08');
    assert.equal(scheduleMonth({ created_at: new Date('2026-12-05T10:00:00Z') }), '2026-12');
  });
});

describe('buildScheduleWorkbook', () => {
  it('one tab per month, purple header, dates as real dates, feedback drop-down', async () => {
    const ExcelJS = require('exceljs');
    const { buildScheduleWorkbook } = require('./hiringScheduleWorkbook');
    const buf = await buildScheduleWorkbook([
      { month: '2026-08', full_name: 'Roula', calling_date: '2026-07-29', interview_date: '2026-08-02', feedback: 'no show', salary: 9000 },
      { month: '2026-09', full_name: 'Rahma', interview_date: '2026-09-03' },
    ]);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(buf);
    assert.deepEqual(wb.worksheets.map((w) => w.name), ['August 2026', 'September 2026']);
    const ws = wb.getWorksheet('August 2026');
    assert.equal(ws.getCell('A1').value, '#');
    assert.equal(ws.getCell('G1').value, 'Name');
    assert.equal(ws.getCell('A1').fill.fgColor.argb, 'FF351C75');
    assert.equal(ws.getCell('A1').font.bold, true);
    assert.equal(ws.getCell('G2').value, 'Roula');
    assert.ok(ws.getCell('C2').value instanceof Date);
    assert.equal(ws.getCell('C2').value.toISOString().slice(0, 10), '2026-08-02');
    assert.equal(ws.getCell('K2').dataValidation.type, 'list');
    assert.equal(ws.getCell('B2').border.top.style, 'thin');
  });
});
