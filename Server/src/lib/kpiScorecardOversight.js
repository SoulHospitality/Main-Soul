/**
 * HR's oversight numbers for one week number, read from the department scorecards themselves:
 *  - onTimeShare: share of scorecards whose every item due that week had a number by the
 *    Thursday 5 PM deadline (numbers Soul OS saved on its own count as on time)
 *  - checked: numbers HR sample-checked against their source
 *  - wrong:   of those, numbers that did not match
 */
const { isDue, weekFlag, isLate } = require('./kpiScorecard');

/** Pure part, for tests: cards [{ starts_on, weeks, items: [{ id, from_week, to_week, frequency }] }], entries by item id. */
function oversightFor(cards, entriesByItem, week) {
  let counted = 0;
  let onTime = 0;
  let checked = 0;
  let wrong = 0;
  for (const card of cards) {
    if (week > card.weeks) continue;
    const flag = weekFlag(card.starts_on, week);
    const due = card.items.filter((i) => isDue(i, week, flag));
    if (!due.length) continue;
    counted += 1;
    const complete = due.every((i) => {
      const e = entriesByItem.get(i.id);
      return e && (e.source === 'auto' || !isLate(card.starts_on, week, e.entered_at));
    });
    if (complete) onTime += 1;
    for (const i of card.items) {
      const e = entriesByItem.get(i.id);
      if (e && e.checked_at) {
        checked += 1;
        if (e.check_ok === false) wrong += 1;
      }
    }
  }
  return { onTimeShare: counted ? onTime / counted : null, checked, wrong };
}

async function loadScorecardWeekStatus(query, week) {
  const { rows: cardRows } = await query('SELECT id, starts_on::text AS starts_on, weeks FROM kpi_scorecards');
  const { rows: itemRows } = await query(
    'SELECT id, scorecard_id, from_week, to_week, frequency, steps FROM kpi_scorecard_items WHERE NOT archived'
  );
  const { rows: entryRows } = await query(
    'SELECT item_id, source, entered_at, checked_at, check_ok FROM kpi_scorecard_entries WHERE week = $1',
    [week]
  );
  const cards = cardRows.map((c) => ({
    starts_on: c.starts_on,
    weeks: Number(c.weeks),
    items: itemRows
      .filter((i) => i.scorecard_id === c.id)
      .map((i) => ({ id: i.id, from_week: Number(i.from_week), to_week: Number(i.to_week), frequency: i.frequency, steps: i.steps })),
  }));
  return oversightFor(cards, new Map(entryRows.map((e) => [e.item_id, e])), Number(week));
}

module.exports = { oversightFor, loadScorecardWeekStatus };
