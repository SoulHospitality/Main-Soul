/**
 * Saves the numbers Soul OS can measure into the department scorecards, every hour, so nobody
 * has to copy them by hand.
 *
 *  - Covers this week and last week on every scorecard (late bookings can still change last week).
 *  - Never overwrites a number a person typed: on a person's row it only refreshes auto_value,
 *    which the page shows beside it ("Soul OS showed …").
 *  - When Soul OS has no number any more (no data to judge), its own saved number is removed and
 *    the item goes back to being typed by the department.
 *  - Items imported or edited before a source existed get it here (same detection as the import).
 */
const cron = require('node-cron');
const { query: dbQuery } = require('../config/db');
const { weekForDate, weekStart, weekFlag, isDue } = require('../lib/kpiScorecard');
const { detectAutoSource, computeAutoValues } = require('../lib/kpiScorecardAuto');

function cairoToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Africa/Cairo', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

async function backfillSources(query) {
  const { rows } = await query(
    `SELECT i.id, i.label, s.title FROM kpi_scorecard_items i
     JOIN kpi_scorecards s ON s.id = i.scorecard_id
     WHERE i.auto_source IS NULL AND NOT i.archived`
  );
  let set = 0;
  for (const r of rows) {
    const source = detectAutoSource(r.title, r.label);
    if (!source) continue;
    await query('UPDATE kpi_scorecard_items SET auto_source = $2 WHERE id = $1 AND auto_source IS NULL', [r.id, source]);
    set += 1;
  }
  return set;
}

async function syncWeek(query, card, items, week, today) {
  const flag = weekFlag(card.starts_on, week);
  const due = items.filter((i) => i.auto_source && isDue(i, week, flag));
  if (!due.length) return { saved: 0, removed: 0 };
  const values = await computeAutoValues(query, [...new Set(due.map((i) => i.auto_source))], { startsOn: card.starts_on, week, today });
  let saved = 0;
  let removed = 0;
  for (const item of due) {
    const v = values.get(item.auto_source);
    if (v === undefined) continue;
    if (v === null || !Number.isFinite(Number(v))) {
      const r = await query(`DELETE FROM kpi_scorecard_entries WHERE item_id = $1 AND week = $2 AND source = 'auto'`, [item.id, week]);
      removed += r.rowCount;
      await query(`UPDATE kpi_scorecard_entries SET auto_value = NULL WHERE item_id = $1 AND week = $2 AND auto_value IS NOT NULL`, [item.id, week]);
      continue;
    }
    const r = await query(
      `INSERT INTO kpi_scorecard_entries (item_id, week, value, source, auto_value, entered_by, entered_at)
       VALUES ($1, $2, $3, 'auto', $3, NULL, now())
       ON CONFLICT (item_id, week) DO UPDATE SET
         value = CASE WHEN kpi_scorecard_entries.source = 'auto' THEN EXCLUDED.value ELSE kpi_scorecard_entries.value END,
         entered_at = CASE WHEN kpi_scorecard_entries.source = 'auto' THEN now() ELSE kpi_scorecard_entries.entered_at END,
         auto_value = EXCLUDED.auto_value
       WHERE (kpi_scorecard_entries.source = 'auto' AND kpi_scorecard_entries.value IS DISTINCT FROM EXCLUDED.value)
          OR kpi_scorecard_entries.auto_value IS DISTINCT FROM EXCLUDED.auto_value`,
      [item.id, week, Number(v)]
    );
    saved += r.rowCount;
  }
  return { saved, removed };
}

async function runScorecardAutoSync({ query = dbQuery, today = cairoToday() } = {}) {
  const sourcesSet = await backfillSources(query);
  const { rows: cards } = await query('SELECT id, title, starts_on::text AS starts_on, weeks FROM kpi_scorecards');
  const { rows: itemRows } = await query(
    `SELECT id, scorecard_id, from_week, to_week, frequency, steps, auto_source FROM kpi_scorecard_items
     WHERE NOT archived AND auto_source IS NOT NULL`
  );
  let saved = 0;
  let removed = 0;
  for (const c of cards) {
    const card = { ...c, weeks: Number(c.weeks) };
    const items = itemRows
      .filter((i) => i.scorecard_id === card.id)
      .map((i) => ({ ...i, from_week: Number(i.from_week), to_week: Number(i.to_week) }));
    if (!items.length) continue;
    // Before week 1 there is nothing to save; after the last week, the last two weeks still settle.
    let current = weekForDate(card.starts_on, card.weeks, today);
    if (!current && weekStart(card.starts_on, card.weeks + 1) <= today) current = card.weeks + 1;
    if (!current) continue;
    for (const week of [current - 1, current]) {
      if (week < 1 || week > card.weeks || weekStart(card.starts_on, week) > today) continue;
      const r = await syncWeek(query, card, items, week, today);
      saved += r.saved;
      removed += r.removed;
    }
  }
  return { sourcesSet, saved, removed };
}

function startScorecardAutoSyncJob() {
  const run = (why) =>
    runScorecardAutoSync()
      .then((r) => {
        if (r.sourcesSet || r.saved || r.removed) console.log(`[scorecard-auto] ${why}`, JSON.stringify(r));
      })
      .catch((err) => console.error('[scorecard-auto] failed:', err.message));
  setTimeout(() => run('startup'), 60_000).unref?.();
  cron.schedule('20 * * * *', () => run('hourly'), { timezone: 'Africa/Cairo' });
}

module.exports = { runScorecardAutoSync, startScorecardAutoSyncJob };
