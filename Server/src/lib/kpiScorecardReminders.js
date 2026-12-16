/**
 * Department checklist reminders (phase 3):
 *  - Wednesday: the people on each checklist with numbers still missing for the week get a reminder.
 *  - Sunday: the CEO (admin) and HR get a summary of the week that just ended.
 * Pure message builders first (tested), then the loader that reads the scorecards.
 */
const { weekForDate, weekFlag, scoreWeek, isDue, passes, itemAtWeek, hitRate, LOW_SCORE } = require('./kpiScorecard');

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const pct = (v) => `${Math.round(v)}%`;
const short = (text, max = 60) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** One reminder per checklist that has missing numbers and people assigned to it. */
function missingReminders(cards) {
  return cards
    .filter((c) => c.missing > 0 && c.members.length)
    .map((c) => ({
      card: c,
      userIds: c.members,
      title: `${c.title}: ${plural(c.missing, 'number', 'numbers')} missing`,
      message: `Week ${c.week} of your department checklist is due Thursday 5 PM. Open KPI → Department scorecards to fill it in.`,
    }));
}

/** The Sunday summary: average score, departments below 70%, missing numbers and the 3 weakest items. */
function weeklyDigest(cards) {
  if (!cards.length) return null;
  const scored = cards.filter((c) => c.score !== null && c.score !== undefined);
  const lines = [];
  if (!scored.length) lines.push('No department has a score for last week yet.');
  else {
    const avg = scored.reduce((n, c) => n + c.score, 0) / scored.length;
    lines.push(`Average ${pct(avg)} across ${plural(scored.length, 'department', 'departments')}.`);
    const low = scored.filter((c) => c.score < LOW_SCORE).sort((a, b) => a.score - b.score);
    if (low.length) lines.push(`Below ${LOW_SCORE}%: ${low.map((c) => `${c.title} ${pct(c.score)}`).join(', ')}.`);
  }
  const missing = cards.filter((c) => c.missing > 0);
  if (missing.length) {
    lines.push(`Missing numbers: ${missing.reduce((n, c) => n + c.missing, 0)} in ${plural(missing.length, 'department', 'departments')}.`);
  }
  // Items that missed their target last week, weakest hit rate first, heavier items first on a tie.
  const weakest = cards
    .flatMap((c) => c.failing.map((f) => ({ ...f, title: c.title })))
    .sort((a, b) => (a.hit_rate ?? 1) - (b.hit_rate ?? 1) || b.weight - a.weight)
    .slice(0, 3);
  if (weakest.length) {
    lines.push(`Weakest items: ${weakest.map((w) => `${w.title} – ${short(w.label)} (${w.hit_rate === null ? '—' : pct(w.hit_rate * 100)})`).join('; ')}.`);
  }
  return { title: 'Department checklists: last week', message: lines.join('\n') };
}

/**
 * Each scorecard's state for the week containing `day` (offset -1 = the week before):
 * { id, title, week, score, missing, due, members: [staff ids], failing: [{ label, hit_rate, weight }] }.
 */
async function loadChecklistWeek(query, day, offset = 0) {
  const { rows: cards } = await query('SELECT id, title, starts_on::text AS starts_on, weeks FROM kpi_scorecards ORDER BY title');
  if (!cards.length) return [];
  const { rows: items } = await query(
    `SELECT id, scorecard_id, item_no, label, direction, target, from_week, to_week, weight, frequency, steps
     FROM kpi_scorecard_items WHERE NOT archived`
  );
  const { rows: entries } = await query(
    'SELECT e.item_id, e.week, e.value FROM kpi_scorecard_entries e JOIN kpi_scorecard_items i ON i.id = e.item_id WHERE NOT i.archived'
  );
  const { rows: members } = await query('SELECT m.scorecard_id, m.staff_user_id FROM kpi_scorecard_members m JOIN staff_users s ON s.id = m.staff_user_id WHERE COALESCE(s.is_active, 1) = 1');
  const byItem = new Map();
  for (const e of entries) {
    if (!byItem.has(e.item_id)) byItem.set(e.item_id, new Map());
    byItem.get(e.item_id).set(Number(e.week), Number(e.value));
  }
  const out = [];
  for (const c of cards) {
    const weeks = Number(c.weeks);
    const current = weekForDate(c.starts_on, weeks, day);
    const week = current ? current + offset : null;
    if (!week || week < 1 || week > weeks) continue;
    const flag = weekFlag(c.starts_on, week);
    const list = items
      .filter((i) => i.scorecard_id === c.id)
      .map((i) => ({ ...i, target: i.target === null ? null : Number(i.target), from_week: Number(i.from_week), to_week: Number(i.to_week), weight: Number(i.weight) }));
    const values = new Map(list.map((i) => [i.id, byItem.get(i.id)?.get(week) ?? null]));
    const r = scoreWeek(list, values, week, flag);
    const failing = list
      .filter((i) => isDue(i, week, flag) && passes(itemAtWeek(i, week), values.get(i.id)) === false)
      .map((i) => ({ label: i.label, weight: itemAtWeek(i, week).weight, hit_rate: hitRate(i, byItem.get(i.id) || new Map(), c.starts_on) }));
    out.push({
      id: c.id,
      title: c.title,
      week,
      score: r.score,
      missing: r.missing,
      due: r.due,
      members: members.filter((m) => m.scorecard_id === c.id).map((m) => Number(m.staff_user_id)),
      failing,
    });
  }
  return out;
}

module.exports = { missingReminders, weeklyDigest, loadChecklistWeek };
