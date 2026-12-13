/**
 * Reads HR's hiring workbook ("hiring soul hospitality.xlsx"):
 *  - month tabs (header "Calling date … Name … Feedback", or the shorter "DATE, TIME, NAMES …") → Hiring schedule rows
 *  - the "data banks" tab (header "HR, Name, Title, Phone Number, Source Channel") → Phone Screening rows
 *  - any other tab (e.g. the hiring plan "Request") is ignored.
 * Pure parsing: no database. Every row goes through the same checks as rows typed on the website.
 */
const ExcelJS = require('exceljs');
const { FEEDBACK, cleanScheduleInput } = require('./hiringSchedule');
const { cleanSheetInput } = require('./hiringSheet');

/** A cell's plain value (rich text, formulas and links flattened). */
function plain(v) {
  if (v == null) return null;
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if (Array.isArray(v.richText)) return v.richText.map((t) => t.text).join('');
    if ('result' in v) return plain(v.result);
    if ('text' in v) return plain(v.text);
    if ('hyperlink' in v) return String(v.hyperlink);
    return null;
  }
  return v;
}

const text = (v) => {
  const p = plain(v);
  if (p == null) return null;
  const s = (p instanceof Date ? p.toISOString() : String(p)).replace(/\s+/g, ' ').trim();
  return s || null;
};

const isTimeOnly = (d) => d instanceof Date && d.getUTCFullYear() < 1901;

/** 'YYYY-MM-DD' from an Excel date (or "d-m-yyyy" / "d/m/yyyy" text), else null. */
function dateOf(v) {
  const p = plain(v);
  if (p instanceof Date) return isTimeOnly(p) || Number.isNaN(p.getTime()) ? null : p.toISOString().slice(0, 10);
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(String(p ?? '').trim());
  if (m) return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(String(p ?? '').trim()) ? String(p).trim() : null;
}

/** 'HH:MM' from an Excel time (a 1899 date or a day fraction) or "HH:MM" text, else null. */
function timeOf(v) {
  const p = plain(v);
  if (p instanceof Date) return isTimeOnly(p) ? p.toISOString().slice(11, 16) : null;
  if (typeof p === 'number' && p > 0 && p < 1) {
    const mins = Math.round(p * 24 * 60);
    return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
  }
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(p ?? '').trim());
  return m && +m[1] < 24 ? `${m[1].padStart(2, '0')}:${m[2]}` : null;
}

/** Egyptian mobiles saved as numbers lose their leading 0 (1036252584 → 01036252584). */
function phoneOf(v) {
  const p = plain(v);
  if (p == null || p === '') return null;
  let s = typeof p === 'number' ? String(Math.round(p)) : String(p).trim();
  if (/^1\d{9}$/.test(s)) s = `0${s}`;
  return s || null;
}

const joinNotes = (...parts) => parts.filter(Boolean).join(' · ') || null;

/** Feedback text from the sheet: one of the options goes to Feedback, anything else to the comment. */
function splitFeedback(v) {
  const t = text(v);
  if (!t) return { feedback: null, note: null };
  const k = t.toLowerCase();
  return FEEDBACK.includes(k) ? { feedback: k, note: null } : { feedback: null, note: t };
}

/** Finds the header row (within the first 6 rows) and maps header text → column number. */
function headerMap(ws) {
  for (let r = 1; r <= Math.min(6, ws.rowCount); r += 1) {
    const map = {};
    ws.getRow(r).eachCell((cell, n) => {
      const h = text(cell.value);
      if (h) map[h.toLowerCase()] = n;
    });
    if (map.name || map.names) return { row: r, map };
  }
  return null;
}

function kindOf(map) {
  if (map['calling date'] && map.name) return 'schedule';
  if (map.date && map.names) return 'schedule_short';
  if (map.name && map['phone number'] && map['source channel'] && map.hr) return 'screening';
  return null;
}

/** Runs a row through the website's own checks; a bad phone moves to the note instead of losing the row. */
function checked(clean, values, noteField) {
  let { values: out, error } = clean(values, { create: true });
  if (error && values.phone) {
    const moved = { ...values, phone: null, [noteField]: joinNotes(values[noteField], `Phone: ${values.phone}`) };
    ({ values: out, error } = clean(moved, { create: true }));
  }
  return { values: out, error };
}

const SCHEDULE_DATES = ['calling_date', 'interview_date', 'hiring_date'];

/**
 * A month tab's dates almost all share one year; a date typed with another year (2025-08-06 or 2926-08-11
 * in the August 2026 tab) is a typo. It gets the tab's year, and the comment says what was changed.
 */
function fixYearTypos(rows) {
  const years = new Map();
  for (const r of rows) for (const f of SCHEDULE_DATES) if (r[f]) years.set(r[f].slice(0, 4), (years.get(r[f].slice(0, 4)) || 0) + 1);
  const [main, n] = [...years.entries()].sort((a, b) => b[1] - a[1])[0] || [];
  const total = [...years.values()].reduce((a, b) => a + b, 0);
  if (!main || n / total < 0.8) return; // no clear year: leave the dates as typed
  for (const r of rows) {
    for (const f of SCHEDULE_DATES) {
      if (!r[f] || r[f].startsWith(main)) continue;
      const fixed = `${main}${r[f].slice(4)}`;
      if (new Date(`${fixed}T12:00:00Z`).toISOString().slice(0, 10) !== fixed) continue; // e.g. 29 Feb in a non-leap year
      r.comment = joinNotes(r.comment, `Year fixed (was ${r[f]})`);
      r[f] = fixed;
    }
  }
}

/**
 * @param {Buffer} buffer the .xlsx file
 * @returns {Promise<{ schedule: object[], screening: object[], skipped: {sheet: string, row: number, reason: string}[], sheets: {name: string, kind: string|null, rows: number}[] }>}
 */
async function parseHiringWorkbook(buffer) {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buffer);
  const schedule = [];
  const screening = [];
  const skipped = [];
  const sheets = [];
  for (const ws of wb.worksheets) {
    const head = headerMap(ws);
    const kind = head ? kindOf(head.map) : null;
    let count = 0;
    if (kind) {
      const col = (row, name) => (head.map[name] ? row.getCell(head.map[name]).value : null);
      for (let r = head.row + 1; r <= ws.rowCount; r += 1) {
        const row = ws.getRow(r);
        const name = text(col(row, kind === 'schedule_short' ? 'names' : 'name'));
        if (!name) continue;
        let input;
        let clean = cleanScheduleInput;
        let noteField = 'comment';
        if (kind === 'schedule') {
          const fb = splitFeedback(col(row, 'feedback'));
          const second = col(row, 'second interview');
          input = {
            full_name: name,
            calling_date: dateOf(col(row, 'calling date')),
            interview_date: dateOf(col(row, 'interview date')),
            second_interview: timeOf(second) || dateOf(second) || text(second),
            hr_name: text(col(row, 'hr')),
            title: text(col(row, 'title')),
            phone: phoneOf(col(row, 'phone number')),
            source: text(col(row, 'source channel')),
            feedback: fb.feedback,
            comment: joinNotes(fb.note, text(col(row, 'comment'))),
            salary: (() => {
              const s = plain(col(row, 'salary'));
              return typeof s === 'number' ? s : null;
            })(),
            hiring_date: dateOf(col(row, 'hiring date')),
          };
          const rawSalary = plain(col(row, 'salary'));
          if (rawSalary != null && typeof rawSalary !== 'number') input.comment = joinNotes(input.comment, `Salary: ${text(rawSalary)}`);
        } else if (kind === 'schedule_short') {
          const fb = splitFeedback(col(row, 'comment'));
          const rawTime = plain(col(row, 'time'));
          const time = timeOf(rawTime);
          // The last column has no header in HR's sheet but holds extra notes.
          const extra = head.map.comment ? text(row.getCell(head.map.comment + 1).value) : null;
          input = {
            full_name: name,
            interview_date: dateOf(col(row, 'date')),
            interview_time: time,
            title: text(col(row, 'title')),
            phone: phoneOf(col(row, 'numbers')),
            source: text(col(row, 'source')),
            feedback: fb.feedback,
            comment: joinNotes(fb.note, extra, !time && rawTime != null ? `Time: ${text(rawTime)}` : null),
          };
        } else {
          clean = cleanSheetInput;
          noteField = 'feedback';
          const titleCol = head.map.title;
          const lastNamed = Math.max(...Object.values(head.map));
          const note = text(row.getCell(lastNamed + 1).value) || text(row.getCell(lastNamed).value);
          input = {
            full_name: name,
            hr_name: text(col(row, 'hr')),
            current_title: titleCol ? text(row.getCell(titleCol).value) : null,
            phone: phoneOf(col(row, 'phone number')),
            source_channel: text(col(row, 'source channel')),
            source: 'headhunted',
            hr_status: 'Pending',
            feedback: note && note !== text(col(row, 'source channel')) ? note : null,
          };
        }
        const { values, error } = checked(clean, input, noteField);
        if (error) {
          skipped.push({ sheet: ws.name.trim(), row: r, reason: error });
          continue;
        }
        (kind === 'screening' ? screening : schedule).push({ ...values, _sheet: ws.name.trim(), _row: r });
        count += 1;
      }
      if (kind !== 'screening') fixYearTypos(schedule.filter((x) => x._sheet === ws.name.trim()));
    }
    sheets.push({ name: ws.name.trim(), kind: kind === 'schedule_short' ? 'schedule' : kind, rows: count });
  }
  return { schedule, screening, skipped, sheets };
}

/** A key that spots the same person twice (so importing the file again adds nothing new). */
const personKey = (r) =>
  [String(r.full_name || '').trim().toLowerCase(), String(r.phone || '').replace(/\D/g, ''), r.interview_date || r.calling_date || ''].join('|');

/** A key for Phone Screening rows: the same name and phone is the same candidate. */
const candidateKey = (r) => [String(r.full_name || '').trim().toLowerCase(), String(r.phone || '').replace(/\D/g, '')].join('|');

const insertSql = (table, row) => {
  const cols = Object.keys(row);
  const placeholders = cols.map((_, i) => `$${i + 1}`).join(', ');
  return { text: `INSERT INTO ${table} (${cols.join(', ')}) VALUES (${placeholders})`, values: Object.values(row) };
};
const strip = (r) => Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith('_')));

/**
 * The same person listed twice in the file (e.g. carried over from the September tab to October) becomes one row:
 * later copies fill in or update the values, so the newest feedback wins.
 */
function mergeDuplicates(rows, key) {
  const byKey = new Map();
  for (const r of rows) {
    const k = key(r);
    const prev = byKey.get(k);
    if (!prev) {
      byKey.set(k, { ...r });
      continue;
    }
    for (const [f, v] of Object.entries(r)) {
      if (f.startsWith('_') || v == null || v === '') continue;
      if (f === 'comment' && prev.comment && prev.comment !== v && !prev.comment.includes(v)) prev.comment = `${prev.comment} · ${v}`;
      else prev[f] = v;
    }
  }
  return [...byKey.values()];
}

/**
 * Adds parsed rows in one transaction, skipping people already in the sheets (safe to run twice).
 * @param {{schedule: object[], screening: object[]}} parsed from parseHiringWorkbook
 * @param {{ pool: import('pg').Pool, userId: number|null }} opts
 */
async function importHiringData(parsed, { pool, userId = null }) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const have = await client.query(
      "SELECT full_name, phone, COALESCE(interview_date::text, calling_date::text) AS d FROM hiring_schedule"
    );
    const seen = new Set(have.rows.map((r) => personKey({ full_name: r.full_name, phone: r.phone, interview_date: r.d })));
    const haveApps = await client.query('SELECT full_name, phone FROM job_applications');
    const seenApps = new Set(haveApps.rows.map(candidateKey));
    let schedule = 0;
    let screening = 0;
    const scheduleRows = mergeDuplicates(parsed.schedule, personKey);
    const screeningRows = mergeDuplicates(parsed.screening, candidateKey);
    for (const r of scheduleRows) {
      const key = personKey(r);
      if (seen.has(key)) continue;
      seen.add(key);
      const q = insertSql('hiring_schedule', { ...strip(r), created_by: userId });
      await client.query(q.text, q.values);
      schedule += 1;
    }
    for (const r of screeningRows) {
      const key = candidateKey(r);
      if (seenApps.has(key)) continue;
      seenApps.add(key);
      const q = insertSql('job_applications', { ...strip(r), status: 'Pending', created_by: userId, updated_at: new Date() });
      await client.query(q.text, q.values);
      screening += 1;
    }
    await client.query('COMMIT');
    return {
      schedule,
      screening,
      // already in the sheets before this import
      scheduleSkipped: scheduleRows.length - schedule,
      screeningSkipped: screeningRows.length - screening,
      // listed more than once in the file, merged into one row
      scheduleMerged: parsed.schedule.length - scheduleRows.length,
      screeningMerged: parsed.screening.length - screeningRows.length,
    };
  } catch (err) {
    await client.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    client.release();
  }
}

module.exports = { parseHiringWorkbook, importHiringData, mergeDuplicates, personKey, candidateKey, dateOf, timeOf, phoneOf };
