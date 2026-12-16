/**
 * Folding repeated scorecard rows into one row with targets by week, inside a transaction.
 * Used by the HR "Merge them" button, by every import, and by the one-time merge job.
 */
const { mergeRepeatedItems } = require('./kpiScorecard');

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

module.exports = { normalizeItem, mergeRepeatedInCard };
