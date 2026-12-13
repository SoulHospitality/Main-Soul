const express = require('express');
const { query } = require('../config/db');
const { upload, attachCloudinaryUrls } = require('../config/cloudinary');
const { authStaff, requireRoles } = require('../middleware/auth');
const { cleanSheetInput, hiringSummary } = require('../lib/hiringSheet');
const { FEEDBACK, cleanScheduleInput, scheduleMonth } = require('../lib/hiringSchedule');
const { logAudit } = require('../lib/audit');

const router = express.Router();

const STATUS_OPTIONS = ['Pending', 'Reviewed', 'Shortlisted', 'Rejected'];
const staffRecruitment = [authStaff, requireRoles('admin', 'hr', 'hr_supervisor')];

function normalizeStatus(value) {
  const raw = String(value || 'Pending').trim();
  const map = {
    new: 'Pending',
    pending: 'Pending',
    reviewing: 'Reviewed',
    reviewed: 'Reviewed',
    interview: 'Shortlisted',
    shortlisted: 'Shortlisted',
    hired: 'Shortlisted',
    rejected: 'Rejected',
  };
  const key = raw.toLowerCase();
  if (STATUS_OPTIONS.includes(raw)) return raw;
  return map[key] || 'Pending';
}

function parseBool(value, fallback = true) {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value === 'boolean') return value;
  const s = String(value).trim().toLowerCase();
  if (s === 'true' || s === '1' || s === 'yes') return true;
  if (s === 'false' || s === '0' || s === 'no') return false;
  return fallback;
}

/** What's wrong with an application's contact details, or null. Name, phone and email are all required (and a CV). */
function applicantError({ fullName, email, phone }) {
  if (!String(fullName || '').trim() || !String(email || '').trim() || !String(phone || '').trim()) {
    return 'Full name, phone number and email are required';
  }
  const digits = String(phone).replace(/\D/g, '');
  if (!/^\+?[\d\s-]+$/.test(String(phone).trim()) || digits.length < 7 || digits.length > 15) return 'Enter a valid phone number';
  if (!/^\S+@\S+\.\S+$/.test(String(email).trim())) return 'Enter a valid email address';
  return null;
}

function mapApplication(row) {
  return {
    ...row,
    status: normalizeStatus(row.status),
    cvUrl: row.resume_url,
    fullName: row.full_name,
  };
}

router.get('/jobs', async (req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT * FROM jobs WHERE is_open = true ORDER BY created_at DESC`
    );
    res.json({ items: rows });
  } catch (err) {
    next(err);
  }
});

router.get('/jobs/manage', ...staffRecruitment, async (_req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT j.*,
              COUNT(a.id)::int AS application_count,
              COUNT(a.id) FILTER (
                WHERE a.status IN ('Pending', 'new')
              )::int AS pending_count
       FROM jobs j
       LEFT JOIN job_applications a ON a.job_id = j.id
       GROUP BY j.id
       ORDER BY j.is_open DESC, j.created_at DESC`
    );
    res.json({ items: rows });
  } catch (err) {
    next(err);
  }
});

router.post('/jobs', ...staffRecruitment, async (req, res, next) => {
  try {
    const { title, description, department, location, requirements, is_open } = req.body || {};
    if (!title || !description) {
      return res.status(400).json({ error: 'Title and description are required' });
    }
    const { rows } = await query(
      `INSERT INTO jobs (title, description, department, location, requirements, is_open)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING *`,
      [
        String(title).trim(),
        String(description).trim(),
        department ? String(department).trim() : null,
        location ? String(location).trim() : null,
        requirements ? String(requirements).trim() : null,
        parseBool(is_open, true),
      ]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.patch('/jobs/:id', ...staffRecruitment, async (req, res, next) => {
  try {
    const { title, description, department, location, requirements, is_open } = req.body || {};
    const { rows: existing } = await query(`SELECT * FROM jobs WHERE id = $1`, [req.params.id]);
    if (!existing[0]) return res.status(404).json({ error: 'Not found' });
    const cur = existing[0];
    const nextTitle = title != null ? String(title).trim() : cur.title;
    const nextDescription = description != null ? String(description).trim() : cur.description;
    if (!nextTitle || !nextDescription) {
      return res.status(400).json({ error: 'Title and description are required' });
    }
    const { rows } = await query(
      `UPDATE jobs
       SET title = $1,
           description = $2,
           department = $3,
           location = $4,
           requirements = $5,
           is_open = $6
       WHERE id = $7
       RETURNING *`,
      [
        nextTitle,
        nextDescription,
        department !== undefined ? (String(department).trim() || null) : cur.department,
        location !== undefined ? (String(location).trim() || null) : cur.location,
        requirements !== undefined ? (String(requirements).trim() || null) : cur.requirements,
        is_open !== undefined ? parseBool(is_open, cur.is_open) : cur.is_open,
        req.params.id,
      ]
    );
    res.json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.delete('/jobs/:id', ...staffRecruitment, async (req, res, next) => {
  try {
    const { rows } = await query(`DELETE FROM jobs WHERE id = $1 RETURNING id`, [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

router.get('/applications', ...staffRecruitment, async (req, res, next) => {
  try {
    const params = [];
    let sql = `SELECT a.*,
              j.title AS job_title,
              j.department AS job_department,
              j.location AS job_location
       FROM job_applications a
       LEFT JOIN jobs j ON j.id = a.job_id
       WHERE TRUE`;
    if (req.query.job_id) {
      params.push(req.query.job_id);
      sql += ` AND a.job_id = $${params.length}`;
    }
    if (req.query.status) {
      params.push(normalizeStatus(req.query.status));
      sql += ` AND (a.status = $${params.length} OR lower(a.status) = lower($${params.length}))`;
    }
    sql += ` ORDER BY a.created_at DESC LIMIT 500`;
    const { rows } = await query(sql, params);
    res.json({ items: rows.map(mapApplication) });
  } catch (err) {
    next(err);
  }
});

router.get('/summary', ...staffRecruitment, async (_req, res, next) => {
  try {
    const { rows: byStatus } = await query(
      `SELECT status, count(*)::int AS c FROM job_applications GROUP BY status`
    );
    const { rows: jobs } = await query(
      `SELECT count(*)::int AS open_jobs FROM jobs WHERE is_open = true`
    );
    const { rows: total } = await query(
      `SELECT count(*)::int AS total FROM job_applications`
    );
    const { rows: pending } = await query(
      `SELECT count(*)::int AS pending
       FROM job_applications
       WHERE status IN ('Pending', 'new')`
    );
    const { rows: recent } = await query(
      `SELECT a.id, a.full_name, a.email, a.status, a.created_at, j.title AS job_title
       FROM job_applications a
       LEFT JOIN jobs j ON j.id = a.job_id
       ORDER BY a.created_at DESC
       LIMIT 5`
    );
    res.json({
      openJobs: jobs[0]?.open_jobs || 0,
      totalApplications: total[0]?.total || 0,
      pendingApplications: pending[0]?.pending || 0,
      byStatus: byStatus.map((r) => ({ ...r, status: normalizeStatus(r.status) })),
      recent,
    });
  } catch (err) {
    next(err);
  }
});

const applyUpload = upload.fields([
  { name: 'resume', maxCount: 1 },
  { name: 'cv', maxCount: 1 },
]);

router.post('/apply', applyUpload, attachCloudinaryUrls, async (req, res, next) => {
  try {
    const file =
      (req.files?.resume && req.files.resume[0]) ||
      (req.files?.cv && req.files.cv[0]) ||
      req.file ||
      null;

    const jobId = req.body.job_id || req.body.jobId || null;
    const fullName = req.body.full_name || req.body.fullName;
    const email = req.body.email;
    const phone = req.body.phone || null;
    const coverLetter = req.body.cover_letter || req.body.coverLetter || null;
    const resumeUrl = file?.path || file?.secure_url || null;

    const problem = applicantError({ fullName, email, phone });
    if (problem) return res.status(400).json({ error: problem });
    const extra = cleanSheetInput({
      current_title: req.body.current_title,
      department: req.body.department,
      company: req.body.company,
      current_salary: req.body.current_salary,
      expected_salary: req.body.expected_salary,
    });
    if (extra.error) return res.status(400).json({ error: extra.error });
    if (!resumeUrl) {
      return res.status(400).json({ error: 'CV / resume file is required' });
    }
    let job = null;
    if (jobId) {
      const { rows: jobs } = await query(`SELECT id, title, department FROM jobs WHERE id = $1 AND is_open = true`, [
        jobId,
      ]);
      if (!jobs[0]) return res.status(404).json({ error: 'Job not found or closed' });
      job = jobs[0];
    }
    const x = extra.values;

    const { rows } = await query(
      `INSERT INTO job_applications (job_id, full_name, email, phone, resume_url, cover_letter, status,
         current_title, department, company, current_salary, expected_salary, source, hr_status, sheet_date)
       VALUES ($1,$2,$3,$4,$5,$6,'Pending',$7,$8,$9,$10,$11,'website','Pending',(now() AT TIME ZONE 'Africa/Cairo')::date)
       RETURNING id, created_at`,
      [jobId, fullName, email, phone, resumeUrl, coverLetter,
        x.current_title ?? null, x.department || job?.department || job?.title || null, x.company ?? null,
        x.current_salary ?? null, x.expected_salary ?? null]
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    next(err);
  }
});

router.patch('/applications/:id/status', ...staffRecruitment, async (req, res, next) => {
  try {
    const status = normalizeStatus(req.body?.status);
    if (!STATUS_OPTIONS.includes(status)) {
      return res.status(400).json({ error: `Status must be one of: ${STATUS_OPTIONS.join(', ')}` });
    }
    const { rows } = await query(
      `UPDATE job_applications SET status = $1 WHERE id = $2 RETURNING *`,
      [status, req.params.id]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
    res.json(mapApplication(rows[0]));
  } catch (err) {
    next(err);
  }
});

router.delete('/applications/:id', ...staffRecruitment, async (req, res, next) => {
  try {
    const { rows } = await query(`DELETE FROM job_applications WHERE id = $1 RETURNING id`, [
      req.params.id,
    ]);
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

// ── Hiring sheet: every applicant plus candidates HR adds (headhunted) ──

const SHEET_COLUMNS = `a.id, a.job_id, a.full_name, a.email, a.phone, a.resume_url, a.current_title, a.department, a.company,
  a.current_salary::float AS current_salary, a.expected_salary::float AS expected_salary, a.hr_status, a.feedback,
  a.sheet_date::text AS sheet_date, a.source, a.hr_name, a.source_channel, a.created_at, a.updated_at, a.created_by,
  j.title AS job_title, su.full_name AS created_by_name`;

async function sheetRow(id) {
  const { rows } = await query(
    `SELECT ${SHEET_COLUMNS} FROM job_applications a
     LEFT JOIN jobs j ON j.id = a.job_id LEFT JOIN staff_users su ON su.id = a.created_by
     WHERE a.id = $1`,
    [id]
  );
  return rows[0] || null;
}

router.get('/sheet', ...staffRecruitment, async (_req, res, next) => {
  try {
    const { rows } = await query(
      `SELECT ${SHEET_COLUMNS} FROM job_applications a
       LEFT JOIN jobs j ON j.id = a.job_id LEFT JOIN staff_users su ON su.id = a.created_by
       ORDER BY a.sheet_date DESC NULLS LAST, a.created_at DESC
       LIMIT 5000`
    );
    res.json({ items: rows, summary: hiringSummary(rows) });
  } catch (err) {
    next(err);
  }
});

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

router.post('/sheet', ...staffRecruitment, applyUpload, attachCloudinaryUrls, async (req, res, next) => {
  try {
    const { values, error } = cleanSheetInput({ source: 'headhunted', ...req.body }, { create: true });
    if (error) return res.status(400).json({ error });
    const file = (req.files?.cv && req.files.cv[0]) || (req.files?.resume && req.files.resume[0]) || null;
    const jobId = UUID.test(String(req.body.job_id || '')) ? req.body.job_id : null;
    const cols = ['job_id', 'resume_url', 'created_by', 'status', 'updated_at', ...Object.keys(values)];
    const vals = [jobId, file?.path || file?.secure_url || null, req.user.id, 'Pending', new Date(), ...Object.values(values)];
    const { rows } = await query(
      `INSERT INTO job_applications (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      vals
    );
    await logAudit({ userId: req.user.id, action: 'HIRING_SHEET_ADD', entityType: 'job_application', entityId: rows[0].id, details: { name: values.full_name, source: values.source } }).catch(() => {});
    res.status(201).json(await sheetRow(rows[0].id));
  } catch (err) {
    next(err);
  }
});

router.patch('/sheet/:id', ...staffRecruitment, async (req, res, next) => {
  try {
    if (!UUID.test(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const { values, error } = cleanSheetInput(req.body || {});
    if (error) return res.status(400).json({ error });
    if ('job_id' in (req.body || {})) values.job_id = UUID.test(String(req.body.job_id || '')) ? req.body.job_id : null;
    const keys = Object.keys(values);
    if (!keys.length) return res.status(400).json({ error: 'Nothing to change' });
    if (keys.includes('sheet_date') && !values.sheet_date) delete values.sheet_date; // the date can't be blank
    const set = Object.keys(values).map((k, i) => `${k} = $${i + 2}`);
    const { rows } = await query(
      `UPDATE job_applications SET ${[...set, 'updated_at = now()'].join(', ')} WHERE id = $1 RETURNING id`,
      [req.params.id, ...Object.values(values)]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
    res.json(await sheetRow(rows[0].id));
  } catch (err) {
    next(err);
  }
});

// ── Hiring schedule: HR's month-by-month interview sheet ──

const SCHEDULE_COLUMNS = `s.id, s.calling_date::text AS calling_date, s.interview_date::text AS interview_date,
  to_char(s.interview_time, 'HH24:MI') AS interview_time, s.second_interview, s.hr_name, s.full_name, s.title, s.phone,
  s.source, s.feedback, s.comment, s.salary::float AS salary, s.hiring_date::text AS hiring_date,
  s.created_by, s.created_at, s.updated_at`;

async function scheduleRow(id) {
  const { rows } = await query(`SELECT ${SCHEDULE_COLUMNS} FROM hiring_schedule s WHERE s.id = $1`, [id]);
  return rows[0] || null;
}

async function allScheduleRows() {
  const { rows } = await query(
    `SELECT ${SCHEDULE_COLUMNS} FROM hiring_schedule s
     ORDER BY COALESCE(s.interview_date, s.calling_date, s.created_at::date), s.interview_time NULLS LAST, s.id
     LIMIT 10000`
  );
  return rows.map((r) => ({ ...r, month: scheduleMonth(r) }));
}

router.get('/schedule', ...staffRecruitment, async (_req, res, next) => {
  try {
    res.json({ items: await allScheduleRows(), feedback: FEEDBACK });
  } catch (err) {
    next(err);
  }
});

const SCHEDULE_ID = /^\d{1,10}$/;

router.post('/schedule', ...staffRecruitment, async (req, res, next) => {
  try {
    const { values, error } = cleanScheduleInput(req.body || {}, { create: true });
    if (error) return res.status(400).json({ error });
    const cols = ['created_by', ...Object.keys(values)];
    const vals = [req.user.id, ...Object.values(values)];
    const { rows } = await query(
      `INSERT INTO hiring_schedule (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')}) RETURNING id`,
      vals
    );
    await logAudit({ userId: req.user.id, action: 'HIRING_SCHEDULE_ADD', entityType: 'hiring_schedule', entityId: rows[0].id, details: { name: values.full_name } }).catch(() => {});
    const row = await scheduleRow(rows[0].id);
    res.status(201).json({ ...row, month: scheduleMonth(row) });
  } catch (err) {
    next(err);
  }
});

router.patch('/schedule/:id', ...staffRecruitment, async (req, res, next) => {
  try {
    if (!SCHEDULE_ID.test(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const { values, error } = cleanScheduleInput(req.body || {});
    if (error) return res.status(400).json({ error });
    const keys = Object.keys(values);
    if (!keys.length) return res.status(400).json({ error: 'Nothing to change' });
    const set = keys.map((k, i) => `${k} = $${i + 2}`);
    const { rows } = await query(
      `UPDATE hiring_schedule SET ${[...set, 'updated_at = now()'].join(', ')} WHERE id = $1 RETURNING id`,
      [req.params.id, ...Object.values(values)]
    );
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
    const row = await scheduleRow(rows[0].id);
    res.json({ ...row, month: scheduleMonth(row) });
  } catch (err) {
    next(err);
  }
});

router.delete('/schedule/:id', ...staffRecruitment, async (req, res, next) => {
  try {
    if (!SCHEDULE_ID.test(req.params.id)) return res.status(404).json({ error: 'Not found' });
    const { rows } = await query('DELETE FROM hiring_schedule WHERE id = $1 RETURNING id, full_name', [req.params.id]);
    if (!rows[0]) return res.status(404).json({ error: 'Not found' });
    await logAudit({ userId: req.user.id, action: 'HIRING_SCHEDULE_DELETE', entityType: 'hiring_schedule', entityId: rows[0].id, details: { name: rows[0].full_name } }).catch(() => {});
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

/** Import HR's hiring workbook: month tabs go to the schedule, the "data banks" tab to Phone Screening. */
const workbookUpload = require('multer')({ storage: require('multer').memoryStorage(), limits: { fileSize: 10 * 1024 * 1024, files: 1 } });
router.post('/import', ...staffRecruitment, workbookUpload.single('file'), async (req, res, next) => {
  try {
    const file = req.file;
    if (!file || !/\.xlsx$/i.test(file.originalname || '')) return res.status(400).json({ error: 'Upload the hiring Excel file (.xlsx)' });
    const { parseHiringWorkbook, importHiringData } = require('../lib/hiringImport');
    let parsed;
    try {
      parsed = await parseHiringWorkbook(file.buffer);
    } catch {
      return res.status(400).json({ error: 'Could not read that Excel file' });
    }
    const { pool } = require('../config/db');
    const added = await importHiringData(parsed, { pool, userId: req.user.id });
    await logAudit({ userId: req.user.id, action: 'HIRING_IMPORT', entityType: 'hiring_schedule', entityId: null, details: { file: file.originalname, ...added } }).catch(() => {});
    res.json({ ...added, skipped: parsed.skipped, sheets: parsed.sheets });
  } catch (err) {
    next(err);
  }
});

/** The schedule as an Excel workbook that looks like HR's own sheet: one tab per month, purple header, borders. */
router.get('/schedule/export', ...staffRecruitment, async (req, res, next) => {
  try {
    const { buildScheduleWorkbook } = require('../lib/hiringScheduleWorkbook');
    const month = /^\d{4}-\d{2}$/.test(String(req.query.month || '')) ? String(req.query.month) : null;
    const rows = (await allScheduleRows()).filter((r) => !month || r.month === month);
    const buf = await buildScheduleWorkbook(rows);
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="hiring_schedule_${month || 'all'}.xlsx"`);
    res.send(buf);
  } catch (err) {
    next(err);
  }
});

module.exports = router;

module.exports.applicantError = applicantError;
