const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { parseHiringWorkbook, mergeDuplicates, phoneOf, timeOf, dateOf, personKey } = require('./hiringImport');

async function workbook() {
  const wb = new ExcelJS.Workbook();
  const plan = wb.addWorksheet('Request');
  plan.addRow(['Division', 'Department', 'Role / Position']);
  plan.addRow(['Hospitality', 'Reservations', 'Reservations Agent']);
  const banks = wb.addWorksheet('data  banks');
  banks.addRow(['#', 'HR', 'Name', 'Title', 'Phone Number', 'Source Channel', ' ']);
  banks.addRow([1, 'jilan ', 'Alaa abdelbar ', 'Marketing ', 1142155378, 'Facebook', 'schedule interview ']);
  banks.addRow([2, 'jilan', '', 'x', 1, 'Facebook', null]); // no name: ignored
  const aug = wb.addWorksheet('August');
  aug.addRow(['#', 'Calling date', 'Interview Date', 'Second interview', 'HR', 'Name', 'Title', 'Phone Number', 'Source Channel', 'Feedback', 'comment', 'Salary', 'Hiring date']);
  aug.addRow([1, new Date(Date.UTC(2026, 6, 29)), new Date(Date.UTC(2026, 7, 2)), new Date(Date.UTC(1899, 11, 30, 6, 30)), 'jilan ', 'Roula', 'Reservation Agent', 1036252584, 'Connection', 'No Show', null, 9000, new Date(Date.UTC(2026, 7, 10))]);
  aug.addRow([2, null, null, null, 'hana', 'Odd', null, 'call me', null, 'maybe later', 'note', 'ten k', null]);
  const nov = wb.addWorksheet('November');
  nov.addRow(['DATE', 'TIME', 'NAMES', 'TITLE', 'numbers', 'source', 'comment']);
  nov.addRow([new Date(Date.UTC(2026, 10, 2)), 3, 'Khloud', 'B2B', null, 'Linkedin', 'move meeting', 'overqualified']);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

describe('parseHiringWorkbook', () => {
  it('reads month tabs into the schedule and data banks into Phone Screening; ignores other tabs', async () => {
    const r = await parseHiringWorkbook(await workbook());
    assert.deepEqual(r.sheets.map((s) => [s.name, s.kind, s.rows]), [['Request', null, 0], ['data  banks', 'screening', 1], ['August', 'schedule', 2], ['November', 'schedule', 1]]);
    assert.equal(r.skipped.length, 0);
    const [roula, odd, khloud] = r.schedule;
    assert.equal(roula.full_name, 'Roula');
    assert.equal(roula.phone, '01036252584');
    assert.equal(roula.calling_date, '2026-07-29');
    assert.equal(roula.interview_date, '2026-08-02');
    assert.equal(roula.second_interview, '06:30');
    assert.equal(roula.hr_name, 'jilan');
    assert.equal(roula.feedback, 'no show');
    assert.equal(roula.salary, 9000);
    assert.equal(roula.hiring_date, '2026-08-10');
    // Nothing is lost: an unknown feedback, a bad phone and a text salary go into the comment.
    assert.equal(odd.feedback, null);
    assert.equal(odd.phone, null);
    assert.match(odd.comment, /maybe later/);
    assert.match(odd.comment, /Salary: ten k/);
    assert.match(odd.comment, /Phone: call me/);
    assert.equal(khloud.interview_date, '2026-11-02');
    assert.equal(khloud.feedback, 'move meeting');
    assert.match(khloud.comment, /overqualified/);
    assert.match(khloud.comment, /Time: 3/);
    const [alaa] = r.screening;
    assert.deepEqual(
      { name: alaa.full_name, phone: alaa.phone, title: alaa.current_title, hr: alaa.hr_name, ch: alaa.source_channel, fb: alaa.feedback, src: alaa.source },
      { name: 'Alaa abdelbar', phone: '01142155378', title: 'Marketing', hr: 'jilan', ch: 'Facebook', fb: 'schedule interview', src: 'headhunted' }
    );
  });
});

describe('year typos', () => {
  it('a date typed with the wrong year gets the tab\'s year, and the comment says so', async () => {
    const wb = new ExcelJS.Workbook();
    const aug = wb.addWorksheet('August');
    aug.addRow(['#', 'Calling date', 'Interview Date', 'HR', 'Name']);
    for (let i = 0; i < 8; i += 1) aug.addRow([i + 1, new Date(Date.UTC(2026, 7, 1)), new Date(Date.UTC(2026, 7, 3)), 'jilan', 'P' + i]);
    aug.addRow([9, new Date(Date.UTC(2026, 7, 10)), new Date(Date.UTC(2926, 7, 11)), 'jilan', 'marwan']);
    const r = await parseHiringWorkbook(Buffer.from(await wb.xlsx.writeBuffer()));
    const marwan = r.schedule.find((x) => x.full_name === 'marwan');
    assert.equal(marwan.interview_date, '2026-08-11');
    assert.match(marwan.comment, /Year fixed \(was 2926-08-11\)/);
    assert.equal(r.schedule.filter((x) => /Year fixed/.test(x.comment || '')).length, 1);
  });
});

describe('import helpers', () => {
  it('phones, times, dates and the duplicate key', () => {
    assert.equal(phoneOf(1036252584), '01036252584');
    assert.equal(phoneOf('01115466706-01011240109'), '01115466706-01011240109');
    assert.equal(timeOf(0.5), '12:00');
    assert.equal(timeOf('9:15'), '09:15');
    assert.equal(dateOf('2/8/2026'), '2026-08-02');
    assert.equal(personKey({ full_name: ' Roula ', phone: '010-36', interview_date: '2026-08-02' }), 'roula|01036|2026-08-02');
  });
});

describe('mergeDuplicates', () => {
  it('one row per person; the later copy updates feedback and adds to the comment', () => {
    const rows = mergeDuplicates([
      { full_name: 'Amr haikl', phone: '011', interview_date: '2026-09-23', feedback: 'move meeting', comment: 'first call', _sheet: 'September' },
      { full_name: 'Amr haikl', phone: '011', interview_date: '2026-09-23', feedback: 'rejected', comment: 'no fit', salary: null, _sheet: 'october' },
      { full_name: 'Other', phone: '012', interview_date: '2026-09-23' },
    ], personKey);
    assert.equal(rows.length, 2);
    assert.equal(rows[0].feedback, 'rejected');
    assert.equal(rows[0].comment, 'first call · no fit');
  });
});
