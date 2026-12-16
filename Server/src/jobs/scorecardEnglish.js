/**
 * Scorecards in English, repeated rows merged (requested 2026-12-16). Runs once at start-up.
 *
 * For every scorecard, in its own transaction:
 *   1. rows that repeat an item only to change its target are folded into one row with targets
 *      by week (the same merge as HR's "Merge them" button);
 *   2. label, definition, data source and basis note are translated when the text is exactly one
 *      of the Arabic texts from the checklist workbooks (kpiScorecardEnglish.json). Text someone
 *      changed in Soul OS is left as it is and counted.
 * Migration 201 backs up all rows and weekly numbers first; the audit log keeps every old row.
 * Both steps are safe to repeat, so a run that fails is released and tried again on the next start.
 */
const { pool } = require('../config/db');
const { logAudit } = require('../lib/audit');
const { mergeRepeatedInCard } = require('../lib/kpiScorecardMerge');
const { TEXT_FIELDS: FIELDS, translatedFields } = require('../lib/kpiScorecardEnglish');

const JOB = 'scorecard_merge_translate_2026_12_16';
const BACKUPS = ['backup_20261216_scorecard_items', 'backup_20261216_scorecard_entries'];
const ARABIC = /[\u0600-\u06FF]/;

async function tableExists(db, name) {
  const { rows } = await db.query('SELECT to_regclass($1) AS t', [`public.${name}`]);
  return Boolean(rows[0]?.t);
}

async function runCard(db, card) {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const merged = await mergeRepeatedInCard(client, card.id);
    const { rows: items } = await client.query(
      'SELECT id, item_no, archived, label, definition, data_source, basis_note FROM kpi_scorecard_items WHERE scorecard_id = $1 ORDER BY item_no FOR UPDATE',
      [card.id]
    );
    const translated = [];
    const leftArabic = [];
    for (const item of items) {
      const next = translatedFields(item);
      const cols = Object.keys(next);
      if (cols.length) {
        await client.query(
          `UPDATE kpi_scorecard_items SET ${cols.map((c, i) => `${c} = $${i + 2}`).join(', ')} WHERE id = $1`,
          [item.id, ...cols.map((c) => next[c])]
        );
        translated.push({ id: item.id, item_no: item.item_no, before: Object.fromEntries(cols.map((c) => [c, item[c]])) });
      }
      const after = { ...item, ...next };
      if (FIELDS.some((f) => typeof after[f] === 'string' && ARABIC.test(after[f]))) leftArabic.push(item.item_no);
    }
    await client.query('COMMIT');
    return { merged, translated, leftArabic };
  } catch (err) {
    try { await client.query('ROLLBACK'); } catch { /* ignore */ }
    throw err;
  } finally {
    client.release();
  }
}

async function runScorecardEnglish({ db = pool, audit = logAudit } = {}) {
  for (const name of BACKUPS) {
    if (!(await tableExists(db, name))) return { skipped: `backup ${name} missing` };
  }
  const { rows: claimed } = await db.query(
    'INSERT INTO one_time_jobs (name) VALUES ($1) ON CONFLICT (name) DO NOTHING RETURNING name',
    [JOB]
  );
  if (!claimed.length) return { skipped: 'already ran' };

  try {
    const { rows: cards } = await db.query('SELECT id, title FROM kpi_scorecards ORDER BY id');
    const summary = [];
    for (const card of cards) {
      const { merged, translated, leftArabic } = await runCard(db, card);
      if (merged.length) {
        await audit({ action: 'KPI_SCORECARD_ITEMS_MERGE', entityType: 'kpi_scorecard', entityId: card.id, details: { title: card.title, by: JOB, merged } });
      }
      if (translated.length) {
        await audit({ action: 'KPI_SCORECARD_ITEMS_TRANSLATE', entityType: 'kpi_scorecard', entityId: card.id, details: { title: card.title, by: JOB, translated } });
      }
      summary.push({
        scorecard_id: card.id,
        title: card.title,
        merged: merged.map((m) => ({ item_no: m.item_no, absorbed: m.absorbed, moved: m.moved })),
        translated: translated.length,
        left_arabic: leftArabic,
      });
    }
    const result = {
      scorecards: summary.length,
      merged_groups: summary.reduce((n, c) => n + c.merged.length, 0),
      translated_items: summary.reduce((n, c) => n + c.translated, 0),
      left_arabic: summary.reduce((n, c) => n + c.left_arabic.length, 0),
      cards: summary,
    };
    await db.query('UPDATE one_time_jobs SET finished_at = now(), result = $2 WHERE name = $1', [JOB, JSON.stringify(result)]);
    console.log(`[scorecards] merged ${result.merged_groups} groups, translated ${result.translated_items} items, ${result.left_arabic} left in Arabic`);
    return result;
  } catch (err) {
    // Every step can be repeated safely: release the claim so the next start tries again.
    await db.query('DELETE FROM one_time_jobs WHERE name = $1 AND finished_at IS NULL', [JOB]).catch(() => {});
    throw err;
  }
}

module.exports = { runScorecardEnglish, JOB };
