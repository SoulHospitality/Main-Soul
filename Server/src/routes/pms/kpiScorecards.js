/**
 * Department scorecards (weekly department checklists).
 *
 * Who can do what (checked here on every request):
 *  - admin and HR (hr, hr_supervisor): see every scorecard and the company summary, import
 *    workbooks, choose which staff accounts enter numbers, mark HR's sample checks, export.
 *  - staff HR added to a scorecard: see that scorecard and enter its weekly numbers.
 *  - everyone else: nothing.
 * Mounted at /scorecards (not under /kpi) so access follows HR's assignments rather than the
 * KPI page's read/write grant.
 */
const express = require('express');
const ExcelJS = require('exceljs');
const { query, pool } = require('../../config/db');
const { logAudit } = require('../../lib/audit');
const { excelUpload } = require('../../config/cloudinary');
const { HR_TEAM_ROLES } = require('../../lib/hrRules');
const {
  weekStart,
  weekForDate,
  weekFlag,
  isDue,
  itemAtWeek,
  mergeRepeatedItems,
  hasNumber,
  passes,
  scoreWeek,
  hitRate,
  isLate,
  deadlineFor,
  lowStreaks,
  addDays,
  validateItemInput,
} = require('../../lib/kpiScorecard');
const { parseScorecardWorkbook } = require('../../lib/kpiScorecardImport');
const { AUTO_SOURCES, detectAutoSource, computeAutoValues } = require('../../lib/kpiScorecardAuto');
const { personMeasureFor, measureByPerson, totalsByPerson } = require('../../lib/kpiMeasures');

/**
 * Who a shared measure's number is made of this week (the same measure personal KPIs use):
 * { itemId: [{ staff_id, name, amount }] } for due items backed by a per-person measure.
 */
async function peopleBehind(card, items, week) {
  const out = {};
  const cache = new Map();
  for (const item of items) {
    const pm = personMeasureFor(item.auto_source);
    if (!pm) continue;
    const from = pm.sinceStart ? card.starts_on : weekStart(card.starts_on, week);
    const to = addDays(weekStart(card.starts_on, week), 6);
    const key = [pm.key, pm.area, from, to].join('|');
    if (!cache.has(key)) cache.set(key, totalsByPerson(await measureByPerson(query, pm.key, { from, to, area: pm.area })));
    const totals = cache.get(key);
    if (totals.length) out[item.id] = totals;
  }
  const ids = [...new Set(Object.values(out).flat().map((p) => p.staff_id))];
  if (!ids.length) return out;
  const { rows } = await query('SELECT id, full_name FROM staff_users WHERE id = ANY($1::int[])', [ids]);
  const names = new Map(rows.map((r) => [Number(r.id), r.full_name]));
  for (const list of Object.values(out)) for (const p of list) p.name = names.get(p.staff_id) || 'Former staff';
  return out;
}

const router = express.Router();

const NOTE_MAX = 500;
const MAX_FILES = 20;

function fail(status, message) {
  return Object.assign(new Error(message), { status });
}

function handle(fn) {
  return async (req, res, next) => {
    try {
      await fn(req, res);
    } catch (err) {
      if (err.status) return res.status(err.status).json({ error: err.message });
      next(err);
    }
  };
}

function canManage(user) {
  return Boolean(user && (user.role === 'admin' || HR_TEAM_ROLES.includes(user.role)));
}

function cairoToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

function isoDay(v) {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v || '').slice(0, 10);
}

function positiveInt(v) {
  const n = Number(v);
  return Number.isInteger(n) && n > 0 ? n : null;
}

/** The week in progress: 0 before the first week, `weeks` after the last one. */
function currentWeek(card, today) {
  if (today < card.starts_on) return 0;
  return weekForDate(card.starts_on, card.weeks, today) || card.weeks;
}

function normalizeCard(row) {
  return { ...row, starts_on: isoDay(row.starts_on), weeks: Number(row.weeks) };
}

function normalizeItem(row) {
  return {
    ...row,
    target: row.target === null ? null : Number(row.target),
    from_week: Number(row.from_week),
    to_week: Number(row.to_week),
    weight: Number(row.weight),
    item_no: Number(row.item_no),
    steps: Array.isArray(row.steps) && row.steps.length ? row.steps : null,
  };
}

async function loadCard(id) {
  const scorecardId = positiveInt(id);
  if (!scorecardId) throw fail(404, 'Scorecard not found');
  const { rows } = await query('SELECT * FROM kpi_scorecards WHERE id = $1', [scorecardId]);
  if (!rows[0]) throw fail(404, 'Scorecard not found');
  return normalizeCard(rows[0]);
}

async function isMember(cardId, userId) {
  const { rows } = await query(
    'SELECT 1 FROM kpi_scorecard_members WHERE scorecard_id = $1 AND staff_user_id = $2',
    [cardId, userId]
  );
  return rows.length > 0;
}

async function assertCanUse(user, card) {
  if (canManage(user)) return;
  if (!(await isMember(card.id, user.id))) throw fail(403, 'You are not assigned to this scorecard');
}

function assertManager(user) {
  if (!canManage(user)) throw fail(403, 'Only HR can do this');
}

async function loadItems(cardIds) {
  if (!cardIds.length) return [];
  const { rows } = await query(
    `SELECT * FROM kpi_scorecard_items
     WHERE scorecard_id = ANY($1::int[]) AND NOT archived
     ORDER BY scorecard_id, item_no`,
    [cardIds]
  );
  return rows.map(normalizeItem);
}

async function loadEntries(itemIds) {
  if (!itemIds.length) return [];
  const { rows } = await query(
    `SELECT e.item_id, e.week, e.value, e.source, e.auto_value, e.note, e.entered_at, e.checked_at, e.check_ok, e.check_note,
            eb.full_name AS entered_by_name, cb.full_name AS checked_by_name
     FROM kpi_scorecard_entries e
     LEFT JOIN staff_users eb ON eb.id = e.entered_by
     LEFT JOIN staff_users cb ON cb.id = e.checked_by
     WHERE e.item_id = ANY($1::int[])`,
    [itemIds]
  );
  return rows.map((r) => ({
    ...r,
    week: Number(r.week),
    value: Number(r.value),
    auto_value: r.auto_value === null ? null : Number(r.auto_value),
  }));
}

/** Map item id → Map week → value. */
function valuesByItem(entries) {
  const out = new Map();
  for (const e of entries) {
    if (!out.has(e.item_id)) out.set(e.item_id, new Map());
    out.get(e.item_id).set(e.week, e.value);
  }
  return out;
}

/** Scores for every week of one scorecard. */
function weekScores(card, items, byItem) {
  const weeks = [];
  for (let week = 1; week <= card.weeks; week += 1) {
    const values = new Map(items.map((i) => [i.id, byItem.get(i.id)?.get(week) ?? null]));
    const flag = weekFlag(card.starts_on, week);
    const r = scoreWeek(items, values, week, flag);
    weeks.push({
      week,
      starts_on: weekStart(card.starts_on, week),
      deadline: deadlineFor(card.starts_on, week),
      flag,
      score: r.score,
      missing: r.missing,
      due: r.due,
      sections: r.sections,
    });
  }
  return weeks;
}

/** Low streaks only over weeks that have started. */
function lowWeeks(scores, current) {
  return lowStreaks(scores.slice(0, current).map((w) => w.score));
}

/* ───────────────────────── list + company summary ───────────────────────── */

router.get('/scorecards', handle(async (req, res) => {
  const manage = canManage(req.user);
  const today = cairoToday();
  const { rows } = manage
    ? await query('SELECT * FROM kpi_scorecards ORDER BY title')
    : await query(
      `SELECT s.* FROM kpi_scorecards s
       JOIN kpi_scorecard_members m ON m.scorecard_id = s.id AND m.staff_user_id = $1
       ORDER BY s.title`,
      [req.user.id]
    );
  const cards = rows.map(normalizeCard);
  const items = await loadItems(cards.map((c) => c.id));
  const byItem = valuesByItem(await loadEntries(items.map((i) => i.id)));
  const { rows: memberRows } = await query(
    `SELECT m.scorecard_id, s.id, s.full_name, s.role
     FROM kpi_scorecard_members m JOIN staff_users s ON s.id = m.staff_user_id
     WHERE m.scorecard_id = ANY($1::int[])
     ORDER BY s.full_name`,
    [cards.map((c) => c.id)]
  );

  const scorecards = cards.map((card) => {
    const cardItems = items.filter((i) => i.scorecard_id === card.id);
    const scores = weekScores(card, cardItems, byItem);
    const current = currentWeek(card, today);
    return {
      id: card.id,
      title: card.title,
      owner_note: card.owner_note,
      starts_on: card.starts_on,
      weeks: card.weeks,
      item_count: cardItems.length,
      current_week: current,
      members: memberRows.filter((m) => m.scorecard_id === card.id).map(({ id, full_name: name, role }) => ({ id, name, role })),
      scores: scores.map((w) => ({ week: w.week, score: w.score, missing: w.missing, due: w.due })),
      low_weeks: lowWeeks(scores, current),
    };
  });

  let staff = [];
  if (manage) {
    const { rows: staffRows } = await query(
      `SELECT id, full_name AS name, role FROM staff_users
       WHERE COALESCE(is_active, 1)::int = 1 AND role <> 'owner'
       ORDER BY full_name`
    );
    staff = staffRows;
  }
  res.json({ today, can_manage: manage, scorecards, staff });
}));

/* ───────────────────────── one scorecard ───────────────────────── */

router.get('/scorecards/:id', handle(async (req, res) => {
  const card = await loadCard(req.params.id);
  await assertCanUse(req.user, card);
  const today = cairoToday();
  const current = currentWeek(card, today);
  const requested = positiveInt(req.query.week);
  const week = requested && requested <= card.weeks ? requested : Math.max(current, 1);

  const items = await loadItems([card.id]);
  const entries = await loadEntries(items.map((i) => i.id));
  const byItem = valuesByItem(entries);
  const scores = weekScores(card, items, byItem);

  const itemById = new Map(items.map((i) => [i.id, i]));
  const entryMap = {};
  for (const e of entries) {
    const item = itemById.get(e.item_id);
    entryMap[e.item_id] = entryMap[e.item_id] || {};
    entryMap[e.item_id][e.week] = {
      value: e.value,
      // null when the item was not due that week or has no target yet.
      pass: isDue(item, e.week, weekFlag(card.starts_on, e.week)) ? passes(itemAtWeek(item, e.week), e.value) : null,
      source: e.source,
      auto_value: e.auto_value,
      note: e.note,
      entered_by: e.entered_by_name,
      entered_at: e.entered_at,
      // Numbers Soul OS saved on its own are never late.
      late: e.source === 'auto' && !e.entered_by_name ? false : isLate(card.starts_on, e.week, e.entered_at),
      check_ok: e.check_ok,
      checked_by: e.checked_by_name,
      checked_at: e.checked_at,
      check_note: e.check_note,
    };
  }

  const flag = weekFlag(card.starts_on, week);
  const autoItems = items.filter((i) => i.auto_source && isDue(i, week, flag));
  const auto = await computeAutoValues(query, [...new Set(autoItems.map((i) => i.auto_source))], {
    startsOn: card.starts_on,
    week,
    today,
  });
  const suggestions = {};
  for (const item of autoItems) {
    const v = auto.get(item.auto_source);
    if (v !== undefined && v !== null) suggestions[item.id] = v;
  }

  const { rows: members } = await query(
    `SELECT s.id, s.full_name AS name, s.role FROM kpi_scorecard_members m
     JOIN staff_users s ON s.id = m.staff_user_id
     WHERE m.scorecard_id = $1 ORDER BY s.full_name`,
    [card.id]
  );

  res.json({
    today,
    can_manage: canManage(req.user),
    scorecard: { ...card, current_week: current, members },
    week,
    week_open: weekStart(card.starts_on, week) <= today,
    due_item_ids: items.filter((i) => isDue(i, week, flag)).map((i) => i.id),
    // Every week each item is due in (for the all-weeks sheet).
    due_weeks: Object.fromEntries(items.map((i) => [i.id, scores.filter((w) => isDue(i, w.week, w.flag)).map((w) => w.week)])),
    // Rows that repeat an item only to change its target, which HR can merge into one item.
    repeated_items: canManage(req.user)
      ? mergeRepeatedItems(items).map((p) => ({ item_no: p.keep.item_no, label: p.keep.label, absorb: p.absorb.map((a) => a.item_no) }))
      : [],
    items: items.map((i) => ({
      id: i.id,
      item_no: i.item_no,
      section: i.section,
      label: i.label,
      definition: i.definition,
      data_source: i.data_source,
      direction: i.direction,
      // The target and weight for the week shown; steps lists them all when they change over the weeks.
      target: (itemAtWeek(i, week) || i).target,
      from_week: i.from_week,
      to_week: i.to_week,
      weight: (itemAtWeek(i, week) || i).weight,
      steps: i.steps,
      basis: i.basis,
      basis_note: i.basis_note,
      frequency: i.frequency,
      auto_source: i.auto_source,
      auto_label: i.auto_source ? AUTO_SOURCES[i.auto_source] || null : null,
      hit_rate: hitRate(i, byItem.get(i.id) || new Map(), card.starts_on),
    })),
    entries: entryMap,
    weeks: scores,
    low_weeks: lowWeeks(scores, current),
    suggestions,
    // Shared measures: who the number is made of (personal KPIs on the same measure add up to it).
    people: await peopleBehind(card, items.filter((i) => isDue(i, week, flag)), week),
  });
}));

/* ───────────────────────── weekly numbers ───────────────────────── */

router.put('/scorecards/:id/weeks/:week', handle(async (req, res) => {
  const card = await loadCard(req.params.id);
  await assertCanUse(req.user, card);
  const week = positiveInt(req.params.week);
  if (!week || week > card.weeks) throw fail(400, `Choose a week from 1 to ${card.weeks}`);
  const today = cairoToday();
  if (weekStart(card.starts_on, week) > today) throw fail(400, 'This week has not started yet');

  const incoming = Array.isArray(req.body?.entries) ? req.body.entries : null;
  if (!incoming || !incoming.length) throw fail(400, 'Nothing to save');
  if (incoming.length > 500) throw fail(400, 'Too many rows');

  const items = await loadItems([card.id]);
  const itemById = new Map(items.map((i) => [i.id, i]));
  const flag = weekFlag(card.starts_on, week);
  const clean = [];
  for (const row of incoming) {
    const item = itemById.get(Number(row?.item_id));
    if (!item) throw fail(400, 'One of the items is not on this scorecard');
    if (!isDue(item, week, flag)) throw fail(400, `Item ${item.item_no} is not due in week ${week}`);
    const empty = row.value === null || row.value === undefined || row.value === '';
    if (!empty && !hasNumber(row.value)) throw fail(400, `Item ${item.item_no}: enter a number`);
    const note = row.note == null ? null : String(row.note).trim().slice(0, NOTE_MAX) || null;
    clean.push({ item, value: empty ? null : Number(row.value), note });
  }

  const autoSources = [...new Set(clean.map((c) => c.item.auto_source).filter(Boolean))];
  const auto = await computeAutoValues(query, autoSources, { startsOn: card.starts_on, week, today });

  const client = await pool.connect();
  let saved = 0;
  let cleared = 0;
  try {
    await client.query('BEGIN');
    for (const { item, value, note } of clean) {
      if (value === null) {
        const r = await client.query('DELETE FROM kpi_scorecard_entries WHERE item_id = $1 AND week = $2', [item.id, week]);
        cleared += r.rowCount;
        continue;
      }
      const autoValue = item.auto_source ? auto.get(item.auto_source) ?? null : null;
      const source = autoValue !== null && Math.abs(autoValue - value) < 1e-9 ? 'auto' : 'manual';
      // A changed number clears HR's earlier check of the old number.
      await client.query(
        `INSERT INTO kpi_scorecard_entries (item_id, week, value, source, auto_value, note, entered_by, entered_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, now())
         ON CONFLICT (item_id, week) DO UPDATE SET
           note = EXCLUDED.note,
           entered_by = CASE WHEN kpi_scorecard_entries.value = EXCLUDED.value THEN kpi_scorecard_entries.entered_by ELSE EXCLUDED.entered_by END,
           entered_at = CASE WHEN kpi_scorecard_entries.value = EXCLUDED.value THEN kpi_scorecard_entries.entered_at ELSE EXCLUDED.entered_at END,
           checked_by = CASE WHEN kpi_scorecard_entries.value = EXCLUDED.value THEN kpi_scorecard_entries.checked_by END,
           checked_at = CASE WHEN kpi_scorecard_entries.value = EXCLUDED.value THEN kpi_scorecard_entries.checked_at END,
           check_ok = CASE WHEN kpi_scorecard_entries.value = EXCLUDED.value THEN kpi_scorecard_entries.check_ok END,
           check_note = CASE WHEN kpi_scorecard_entries.value = EXCLUDED.value THEN kpi_scorecard_entries.check_note END,
           source = EXCLUDED.source,
           auto_value = EXCLUDED.auto_value,
           value = EXCLUDED.value`,
        [item.id, week, value, source, autoValue, note, req.user.id]
      );
      saved += 1;
    }
    await client.query('UPDATE kpi_scorecards SET updated_at = now() WHERE id = $1', [card.id]);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  await logAudit({
    userId: req.user.id,
    action: 'KPI_SCORECARD_ENTRIES',
    entityType: 'kpi_scorecard',
    entityId: card.id,
    details: { title: card.title, week, saved, cleared },
  });
  res.json({ ok: true, saved, cleared });
}));

/* ───────────────────────── HR: sample check ───────────────────────── */

router.post('/scorecards/:id/checks', handle(async (req, res) => {
  assertManager(req.user);
  const card = await loadCard(req.params.id);
  const itemId = positiveInt(req.body?.item_id);
  const week = positiveInt(req.body?.week);
  if (!itemId || !week) throw fail(400, 'Choose the item and week');
  const ok = req.body?.ok === true ? true : req.body?.ok === false ? false : null;
  const note = req.body?.note == null ? null : String(req.body.note).trim().slice(0, NOTE_MAX) || null;
  if (ok === false && !note) throw fail(400, 'Write what the source shows');
  const { rows } = await query(
    `UPDATE kpi_scorecard_entries e
     SET check_ok = $3,
         check_note = $4,
         checked_by = CASE WHEN $3::boolean IS NULL THEN NULL ELSE $5::int END,
         checked_at = CASE WHEN $3::boolean IS NULL THEN NULL ELSE now() END
     FROM kpi_scorecard_items i
     WHERE e.item_id = i.id AND i.scorecard_id = $6 AND e.item_id = $1 AND e.week = $2
     RETURNING e.item_id`,
    [itemId, week, ok, ok === null ? null : note, req.user.id, card.id]
  );
  if (!rows.length) throw fail(404, 'There is no number for this item and week to check');
  await logAudit({
    userId: req.user.id,
    action: 'KPI_SCORECARD_CHECK',
    entityType: 'kpi_scorecard',
    entityId: card.id,
    details: { title: card.title, item_id: itemId, week, ok },
  });
  res.json({ ok: true });
}));

/* ───────────────────────── HR: who enters the numbers ───────────────────────── */

router.put('/scorecards/:id/members', handle(async (req, res) => {
  assertManager(req.user);
  const card = await loadCard(req.params.id);
  const ids = Array.isArray(req.body?.staff_user_ids) ? [...new Set(req.body.staff_user_ids.map(positiveInt))] : null;
  if (!ids || ids.some((id) => !id)) throw fail(400, 'Choose staff accounts');
  if (ids.length > 50) throw fail(400, 'Too many people');
  if (ids.length) {
    const { rows } = await query(
      `SELECT id FROM staff_users WHERE id = ANY($1::int[]) AND COALESCE(is_active, 1)::int = 1 AND role <> 'owner'`,
      [ids]
    );
    if (rows.length !== ids.length) throw fail(400, 'One of the accounts is inactive or not a staff account');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query('DELETE FROM kpi_scorecard_members WHERE scorecard_id = $1 AND NOT (staff_user_id = ANY($2::int[]))', [card.id, ids]);
    for (const id of ids) {
      await client.query(
        `INSERT INTO kpi_scorecard_members (scorecard_id, staff_user_id, added_by)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [card.id, id, req.user.id]
      );
    }
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  await logAudit({
    userId: req.user.id,
    action: 'KPI_SCORECARD_MEMBERS',
    entityType: 'kpi_scorecard',
    entityId: card.id,
    details: { title: card.title, staff_user_ids: ids },
  });
  res.json({ ok: true });
}));

/* ───────────────────────── HR: edit a scorecard and its items ───────────────────────── */

const TITLE_MAX = 120;
const OWNER_NOTE_MAX = 500;

router.patch('/scorecards/:id', handle(async (req, res) => {
  assertManager(req.user);
  const card = await loadCard(req.params.id);
  const title = String(req.body?.title ?? card.title).replace(/\s+/g, ' ').trim();
  const ownerNote = String(req.body?.owner_note ?? card.owner_note ?? '').replace(/\s+/g, ' ').trim() || null;
  if (!title) throw fail(400, 'The department name is required');
  if (title.length > TITLE_MAX) throw fail(400, `The department name is too long (max ${TITLE_MAX} characters)`);
  if (ownerNote && ownerNote.length > OWNER_NOTE_MAX) throw fail(400, `The owner line is too long (max ${OWNER_NOTE_MAX} characters)`);
  const { rows: clash } = await query('SELECT 1 FROM kpi_scorecards WHERE lower(title) = lower($1) AND id <> $2', [title, card.id]);
  if (clash.length) throw fail(409, 'Another scorecard already has this name');
  await query('UPDATE kpi_scorecards SET title = $2, owner_note = $3, updated_at = now() WHERE id = $1', [card.id, title, ownerNote]);
  await logAudit({
    userId: req.user.id,
    action: 'KPI_SCORECARD_UPDATE',
    entityType: 'kpi_scorecard',
    entityId: card.id,
    details: { before: { title: card.title, owner_note: card.owner_note }, after: { title, owner_note: ownerNote } },
  });
  res.json({ ok: true, title, owner_note: ownerNote });
}));

function checkedItem(body, card) {
  const { item, problems } = validateItemInput(body, card.weeks);
  if (problems.length) throw fail(400, problems.join('. '));
  return item;
}

async function loadCardItem(card, itemId) {
  const id = positiveInt(itemId);
  if (!id) throw fail(404, 'Item not found');
  const { rows } = await query('SELECT * FROM kpi_scorecard_items WHERE id = $1 AND scorecard_id = $2 AND NOT archived', [id, card.id]);
  if (!rows[0]) throw fail(404, 'Item not found');
  return normalizeItem(rows[0]);
}

const ITEM_FIELDS = ['section', 'label', 'definition', 'data_source', 'direction', 'target', 'from_week', 'to_week', 'weight', 'basis', 'basis_note', 'frequency', 'steps'];
const stepsJson = (steps) => (steps && steps.length ? JSON.stringify(steps) : null);
const pickItem = (row) => Object.fromEntries(ITEM_FIELDS.map((k) => [k, row[k] ?? null]));

router.post('/scorecards/:id/items', handle(async (req, res) => {
  assertManager(req.user);
  const card = await loadCard(req.params.id);
  const item = checkedItem(req.body, card);
  const { rows } = await query(
    `INSERT INTO kpi_scorecard_items
       (scorecard_id, item_no, section, label, definition, data_source, direction, target,
        from_week, to_week, weight, basis, basis_note, frequency, auto_source, steps)
     SELECT $1, COALESCE(MAX(item_no), 0) + 1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15::jsonb
     FROM kpi_scorecard_items WHERE scorecard_id = $1
     RETURNING id, item_no`,
    [
      card.id, item.section, item.label, item.definition, item.data_source, item.direction, item.target,
      item.from_week, item.to_week, item.weight, item.basis, item.basis_note, item.frequency,
      detectAutoSource(card.title, item.label), stepsJson(item.steps),
    ]
  );
  await logAudit({
    userId: req.user.id,
    action: 'KPI_SCORECARD_ITEM_ADD',
    entityType: 'kpi_scorecard',
    entityId: card.id,
    details: { title: card.title, item_id: rows[0].id, item },
  });
  res.status(201).json({ ok: true, id: rows[0].id, item_no: rows[0].item_no });
}));

router.patch('/scorecards/:id/items/:itemId', handle(async (req, res) => {
  assertManager(req.user);
  const card = await loadCard(req.params.id);
  const before = await loadCardItem(card, req.params.itemId);
  const item = checkedItem({ ...pickItem(before), ...(req.body || {}) }, card);
  await query(
    `UPDATE kpi_scorecard_items SET
       section = $2, label = $3, definition = $4, data_source = $5, direction = $6, target = $7,
       from_week = $8, to_week = $9, weight = $10, basis = $11, basis_note = $12, frequency = $13, auto_source = $14,
       steps = $15::jsonb
     WHERE id = $1`,
    [
      before.id, item.section, item.label, item.definition, item.data_source, item.direction, item.target,
      item.from_week, item.to_week, item.weight, item.basis, item.basis_note, item.frequency,
      detectAutoSource(card.title, item.label), stepsJson(item.steps),
    ]
  );
  await logAudit({
    userId: req.user.id,
    action: 'KPI_SCORECARD_ITEM_UPDATE',
    entityType: 'kpi_scorecard',
    entityId: card.id,
    details: { title: card.title, item_id: before.id, before: pickItem(before), after: item },
  });
  res.json({ ok: true });
}));

router.delete('/scorecards/:id/items/:itemId', handle(async (req, res) => {
  assertManager(req.user);
  const card = await loadCard(req.params.id);
  const item = await loadCardItem(card, req.params.itemId);
  const { rows: used } = await query('SELECT 1 FROM kpi_scorecard_entries WHERE item_id = $1 LIMIT 1', [item.id]);
  // An item with numbers is hidden, not deleted, so past weeks keep their history.
  if (used.length) await query('UPDATE kpi_scorecard_items SET archived = true WHERE id = $1', [item.id]);
  else await query('DELETE FROM kpi_scorecard_items WHERE id = $1', [item.id]);
  await logAudit({
    userId: req.user.id,
    action: 'KPI_SCORECARD_ITEM_REMOVE',
    entityType: 'kpi_scorecard',
    entityId: card.id,
    details: { title: card.title, item_id: item.id, label: item.label, hidden: used.length > 0 },
  });
  res.json({ ok: true, hidden: used.length > 0 });
}));

/* ───────────────────────── HR: merge items that repeat only to change their target ───────────────────────── */

/**
 * Inside a transaction: folds each group of repeated rows into its lowest-numbered row, which gets the
 * targets by week. Weekly numbers move with it (a week the kept row already has stays on the old row,
 * which is then hidden, not deleted). Returns what changed, including the old rows and their numbers.
 */
async function mergeRepeatedInCard(client, cardId) {
  const { rows } = await client.query(
    'SELECT * FROM kpi_scorecard_items WHERE scorecard_id = $1 AND NOT archived ORDER BY item_no FOR UPDATE',
    [cardId]
  );
  const merged = [];
  for (const plan of mergeRepeatedItems(rows.map(normalizeItem))) {
    const before = [];
    let moved = 0;
    for (const old of plan.absorb) {
      const { rows: entries } = await client.query('SELECT * FROM kpi_scorecard_entries WHERE item_id = $1 ORDER BY week', [old.id]);
      before.push({ item: old, entries });
      const { rowCount } = await client.query(
        `UPDATE kpi_scorecard_entries SET item_id = $1
         WHERE item_id = $2 AND week NOT IN (SELECT week FROM kpi_scorecard_entries WHERE item_id = $1)`,
        [plan.keep.id, old.id]
      );
      moved += rowCount;
      const { rows: left } = await client.query('SELECT 1 FROM kpi_scorecard_entries WHERE item_id = $1 LIMIT 1', [old.id]);
      if (left.length) await client.query('UPDATE kpi_scorecard_items SET archived = true WHERE id = $1', [old.id]);
      else await client.query('DELETE FROM kpi_scorecard_items WHERE id = $1', [old.id]);
    }
    const { steps } = plan;
    await client.query(
      'UPDATE kpi_scorecard_items SET steps = $2::jsonb, from_week = $3, to_week = $4, target = $5, weight = $6 WHERE id = $1',
      [plan.keep.id, JSON.stringify(steps), steps[0].from_week, steps[steps.length - 1].to_week, steps[0].target, steps[0].weight]
    );
    merged.push({ item_id: plan.keep.id, item_no: plan.keep.item_no, label: plan.keep.label, absorbed: plan.absorb.map((a) => a.item_no), moved, steps, before });
  }
  return merged;
}

router.post('/scorecards/:id/merge-repeated', handle(async (req, res) => {
  assertManager(req.user);
  const card = await loadCard(req.params.id);
  const client = await pool.connect();
  let merged;
  try {
    await client.query('BEGIN');
    merged = await mergeRepeatedInCard(client, card.id);
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
  if (merged.length) {
    await logAudit({
      userId: req.user.id,
      action: 'KPI_SCORECARD_ITEMS_MERGE',
      entityType: 'kpi_scorecard',
      entityId: card.id,
      // The old rows and their numbers are kept here so a merge can be traced and undone by hand.
      details: { title: card.title, merged },
    });
  }
  res.json({ ok: true, merged: merged.map(({ item_no, label, absorbed, moved, steps }) => ({ item_no, label, absorbed, moved, steps })) });
}));

/* ───────────────────────── HR: import workbooks ───────────────────────── */

async function importOne(parsed, userId) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const { rows: existing } = await client.query(
      'SELECT * FROM kpi_scorecards WHERE lower(title) = lower($1) FOR UPDATE',
      [parsed.title]
    );
    let card = existing[0] ? normalizeCard(existing[0]) : null;
    let created = false;
    if (card) {
      if (card.starts_on !== parsed.starts_on || card.weeks !== parsed.weeks) {
        const { rows: used } = await client.query(
          `SELECT 1 FROM kpi_scorecard_entries e JOIN kpi_scorecard_items i ON i.id = e.item_id
           WHERE i.scorecard_id = $1 LIMIT 1`,
          [card.id]
        );
        if (used.length) {
          throw fail(409, `"${parsed.title}" already has numbers for ${card.weeks} weeks from ${card.starts_on}; this file has ${parsed.weeks} weeks from ${parsed.starts_on}`);
        }
      }
      await client.query(
        `UPDATE kpi_scorecards SET owner_note = $2, starts_on = $3, weeks = $4, updated_at = now() WHERE id = $1`,
        [card.id, parsed.owner_note, parsed.starts_on, parsed.weeks]
      );
    } else {
      const { rows } = await client.query(
        `INSERT INTO kpi_scorecards (title, owner_note, starts_on, weeks, created_by)
         VALUES ($1, $2, $3, $4, $5) RETURNING *`,
        [parsed.title, parsed.owner_note, parsed.starts_on, parsed.weeks, userId]
      );
      card = normalizeCard(rows[0]);
      created = true;
    }

    let added = 0;
    let updated = 0;
    for (const item of parsed.items) {
      const { rows } = await client.query(
        `INSERT INTO kpi_scorecard_items
           (scorecard_id, item_no, section, label, definition, data_source, direction, target,
            from_week, to_week, weight, basis, basis_note, frequency, auto_source, steps, archived)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,false)
         ON CONFLICT (scorecard_id, item_no) DO UPDATE SET
           section = EXCLUDED.section, label = EXCLUDED.label, definition = EXCLUDED.definition,
           data_source = EXCLUDED.data_source, direction = EXCLUDED.direction, target = EXCLUDED.target,
           from_week = EXCLUDED.from_week, to_week = EXCLUDED.to_week, weight = EXCLUDED.weight,
           basis = EXCLUDED.basis, basis_note = EXCLUDED.basis_note, frequency = EXCLUDED.frequency,
           auto_source = EXCLUDED.auto_source, steps = EXCLUDED.steps, archived = false
         RETURNING (xmax = 0) AS inserted`,
        [
          card.id, item.item_no, item.section, item.label, item.definition, item.data_source, item.direction,
          item.target, item.from_week, item.to_week, item.weight, item.basis, item.basis_note, item.frequency,
          detectAutoSource(parsed.title, item.label), stepsJson(item.steps),
        ]
      );
      if (rows[0].inserted) added += 1;
      else updated += 1;
    }

    // Items no longer in the file: removed when they have no numbers, otherwise kept out of sight.
    const keep = parsed.items.map((i) => i.item_no);
    const { rowCount: removed } = await client.query(
      `DELETE FROM kpi_scorecard_items i
       WHERE i.scorecard_id = $1 AND NOT (i.item_no = ANY($2::int[]))
         AND NOT EXISTS (SELECT 1 FROM kpi_scorecard_entries e WHERE e.item_id = i.id)`,
      [card.id, keep]
    );
    const { rowCount: archived } = await client.query(
      `UPDATE kpi_scorecard_items SET archived = true
       WHERE scorecard_id = $1 AND NOT (item_no = ANY($2::int[])) AND NOT archived`,
      [card.id, keep]
    );
    // Rows that repeat an item only to change its target become one item with a target by week.
    const merged = await mergeRepeatedInCard(client, card.id);
    await client.query('COMMIT');
    return { id: card.id, title: card.title, created, added, updated, removed, archived, merged };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

router.post(
  '/scorecards/import',
  (req, res, next) => {
    if (!canManage(req.user)) return res.status(403).json({ error: 'Only HR can do this' });
    excelUpload.array('files', MAX_FILES)(req, res, (err) => {
      if (!err) return next();
      const message = err.code === 'LIMIT_FILE_SIZE' ? 'A file is too large (max 20 MB)'
        : err.code === 'LIMIT_UNEXPECTED_FILE' ? `Upload at most ${MAX_FILES} files at once`
          : 'Upload the department checklist workbooks (.xlsx) only';
      return res.status(400).json({ error: message });
    });
  },
  handle(async (req, res) => {
    const files = req.files || [];
    if (!files.length) throw fail(400, 'Choose one or more checklist workbooks (.xlsx)');
    const results = [];
    const mergedDetails = [];
    for (const file of files) {
      try {
        const parsed = await parseScorecardWorkbook(file.buffer);
        const r = await importOne(parsed, req.user.id);
        // The response gives a short summary; the audit entry keeps the old rows and their numbers.
        if (r.merged.length) mergedDetails.push({ title: r.title, merged: r.merged });
        results.push({ file: file.originalname, ok: true, items: parsed.items.length, ...r, merged: r.merged.map(({ item_no, label, absorbed, moved }) => ({ item_no, label, absorbed, moved })) });
      } catch (err) {
        if (!err.status) console.error('[scorecards import]', err);
        results.push({ file: file.originalname, ok: false, error: err.status ? err.message : 'Could not import this file' });
      }
    }
    await logAudit({
      userId: req.user.id,
      action: 'KPI_SCORECARD_IMPORT',
      entityType: 'kpi_scorecard',
      details: {
        files: results.map(({ file, ok, title, added, updated, removed, archived, merged, error }) => ({ file, ok, title, added, updated, removed, archived, merged: merged?.length || 0, error })),
        merged: mergedDetails,
      },
    });
    res.json({ results });
  })
);

/* ───────────────────────── HR: delete an unused scorecard ───────────────────────── */

router.delete('/scorecards/:id', handle(async (req, res) => {
  assertManager(req.user);
  const card = await loadCard(req.params.id);
  const { rows } = await query(
    `SELECT 1 FROM kpi_scorecard_entries e JOIN kpi_scorecard_items i ON i.id = e.item_id
     WHERE i.scorecard_id = $1 LIMIT 1`,
    [card.id]
  );
  if (rows.length) throw fail(409, 'This scorecard already has weekly numbers and cannot be deleted');
  await query('DELETE FROM kpi_scorecards WHERE id = $1', [card.id]);
  await logAudit({
    userId: req.user.id,
    action: 'KPI_SCORECARD_DELETE',
    entityType: 'kpi_scorecard',
    entityId: card.id,
    details: { title: card.title },
  });
  res.json({ ok: true });
}));

/* ───────────────────────── export (same layout as the workbook) ───────────────────────── */

const DIRECTION_SIGN = { '>=': '≥', '<=': '≤' };
const FREQUENCY_LABEL = { weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly' };

router.get('/scorecards/:id/export', handle(async (req, res) => {
  const card = await loadCard(req.params.id);
  await assertCanUse(req.user, card);
  const items = await loadItems([card.id]);
  const byItem = valuesByItem(await loadEntries(items.map((i) => i.id)));
  const scores = weekScores(card, items, byItem);

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(card.title.slice(0, 31).replace(/[\\/*?:[\]]/g, '-'), { views: [{ rightToLeft: false, state: 'frozen', xSplit: 3, ySplit: 5 }] });
  const fixed = ['#', 'Section', 'Item', 'Definition / Formula', 'Data Source', 'Direction', 'Target', 'From Week', 'To Week', 'Weight', 'Status', 'Target Basis', 'Frequency'];
  const weekLabels = scores.map((w) => {
    const d = new Date(`${w.starts_on}T00:00:00Z`);
    return `W${w.week} ${d.getUTCDate()}/${d.getUTCMonth() + 1}`;
  });
  ws.addRow(['Weekly Checklist', card.title]);
  ws.addRow([`Owner: ${card.owner_note || ''}`]);
  ws.addRow([...fixed.map(() => null), ...scores.map((w) => w.flag)]);
  const header = ws.addRow([...fixed, ...weekLabels, 'Hit Rate']);
  header.font = { bold: true };
  ws.addRow([...fixed.map(() => null), ...scores.map((w) => w.week)]);

  let section = null;
  for (const item of items) {
    if (item.section !== section) {
      section = item.section;
      ws.addRow([null, section]).font = { bold: true };
    }
    const values = byItem.get(item.id) || new Map();
    // A target that steps up is written as one row per step with the same # (the import reads it back).
    const parts = item.steps || [{ from_week: item.from_week, to_week: item.to_week, target: item.target, weight: item.weight }];
    parts.forEach((part, p) => {
      const inPart = (week) => week >= part.from_week && week <= part.to_week;
      const row = ws.addRow([
        item.item_no, item.section, item.label, item.definition, item.data_source, DIRECTION_SIGN[item.direction],
        part.target, part.from_week, part.to_week, part.weight, item.basis, item.basis_note, FREQUENCY_LABEL[item.frequency],
        ...scores.map((w) => (inPart(w.week) && values.has(w.week) ? values.get(w.week) : null)),
        p === 0 ? hitRate(item, values, card.starts_on) : null,
      ]);
      scores.forEach((w, i) => {
        if (!inPart(w.week) || !isDue(item, w.week, w.flag)) return;
        const ok = passes(itemAtWeek(item, w.week), values.get(w.week));
        if (ok === null) return;
        row.getCell(fixed.length + 1 + i).fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: ok ? 'FFD9F2E3' : 'FFFADBD8' } };
      });
    });
  }
  const sections = [...new Set(items.map((i) => i.section))];
  for (const s of sections) {
    ws.addRow([null, null, `Section Score: ${s}`, ...Array(fixed.length - 3).fill(null),
      ...scores.map((w) => {
        const sec = w.sections.find((x) => x.section === s);
        return sec && sec.score !== null ? sec.score / 100 : null;
      })]);
  }
  ws.addRow([null, null, 'Department Score (Week)', ...Array(fixed.length - 3).fill(null), ...scores.map((w) => (w.score === null ? null : w.score / 100))]).font = { bold: true };
  ws.addRow([null, null, 'Missing Entries (required, not filled)', ...Array(fixed.length - 3).fill(null), ...scores.map((w) => w.missing)]);

  const file = `Checklist_${card.title.replace(/[^A-Za-z0-9]+/g, '_').replace(/^_|_$/g, '')}_${addDays(cairoToday(), 0)}.xlsx`;
  res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
  res.setHeader('Content-Disposition', `attachment; filename="${file}"`);
  res.send(Buffer.from(await wb.xlsx.writeBuffer()));
}));

module.exports = router;
