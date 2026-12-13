import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Sparkles,
  Upload,
  UserPlus,
  X,
} from 'lucide-react';
import api from '../../api/axios';
import LoadingSpinner from '../../components/ui/LoadingSpinner';
import EmptyState from '../../components/ui/EmptyState';
import { ROLE_LABELS } from '../../utils/permissions';

/*
 * Department scorecards: the weekly department checklists (Checklist_<Department>.xlsx).
 * Scores, due items and pass/fail come from the server; this page only shows them and
 * gives instant feedback while a number is being typed.
 */

const LOW_SCORE = 70;
const BASIS = {
  V: { label: 'Backed', tone: 'badge-green', help: 'Backed by research, a contract or a decision' },
  A: { label: 'Assumed', tone: 'badge-yellow', help: 'An assumption to review once real numbers come in' },
  C: { label: 'Calculated', tone: 'badge-blue', help: 'Calculated from the plan' },
  U: { label: 'No target yet', tone: 'badge-gray', help: 'The target is set after the first weeks of measuring' },
};
const SIGN = { '>=': '≥', '<=': '≤' };

const numberFmt = new Intl.NumberFormat('en-US', { maximumFractionDigits: 4 });
const dayFmt = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const longDayFmt = new Intl.DateTimeFormat('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

function fmtNumber(v) {
  return v === null || v === undefined || v === '' ? '—' : numberFmt.format(Number(v));
}
function fmtDay(iso, long = false) {
  return (long ? longDayFmt : dayFmt).format(new Date(`${iso}T00:00:00Z`));
}
function addDays(iso, n) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function fmtScore(score) {
  return score === null || score === undefined ? '—' : `${Math.round(score)}%`;
}
function scoreTone(score) {
  if (score === null || score === undefined) return 'text-soul-muted';
  return score >= LOW_SCORE ? 'text-emerald-700' : 'text-rose-700';
}
/** Items whose numbers are fractions of 1 (0.7 = 70%), shown with a percent beside them. */
function isRatio(item) {
  const t = Number(item.target);
  return item.target !== null && t > 0 && t <= 1 && /%|÷/.test(`${item.definition || ''} ${item.label}`);
}
function draftPass(item, raw) {
  if (raw === '' || raw === null || raw === undefined || item.target === null) return null;
  const v = Number(raw);
  if (!Number.isFinite(v)) return null;
  return item.direction === '<=' ? v <= Number(item.target) : v >= Number(item.target);
}
function errorText(err, fallback) {
  return err?.response?.data?.error || fallback;
}

/* ───────────────────────── import ───────────────────────── */

function ImportButton() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [results, setResults] = useState(null);
  const pick = async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length) return;
    setBusy(true);
    try {
      const fd = new FormData();
      files.forEach((f) => fd.append('files', f));
      const { data } = await api.post('/scorecards/import', fd);
      setResults(data.results);
      const ok = data.results.filter((r) => r.ok).length;
      if (ok) toast.success(`Imported ${ok} of ${data.results.length} checklist${data.results.length === 1 ? '' : 's'}`);
      qc.invalidateQueries({ queryKey: ['scorecards'] });
      qc.invalidateQueries({ queryKey: ['scorecard'] });
    } catch (err) {
      toast.error(errorText(err, 'Could not import those files'));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-col items-end gap-2">
      <label className={`btn-secondary cursor-pointer ${busy ? 'pointer-events-none opacity-60' : ''}`}>
        <Upload className="h-4 w-4" aria-hidden="true" />
        {busy ? 'Importing…' : 'Import checklists'}
        <input type="file" accept=".xlsx" multiple className="sr-only" onChange={pick} disabled={busy} aria-label="Import department checklist workbooks" />
      </label>
      {results ? (
        <div className="w-full max-w-xl rounded-xl border border-soul-line bg-white p-3 text-sm" role="status">
          <div className="mb-2 flex items-center justify-between">
            <strong className="text-soul-blue">Import results</strong>
            <button type="button" className="text-soul-muted hover:text-soul-blue" onClick={() => setResults(null)} aria-label="Close import results">
              <X className="h-4 w-4" />
            </button>
          </div>
          <ul className="space-y-1.5">
            {results.map((r) => (
              <li key={r.file} className="flex gap-2">
                {r.ok ? <Check className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" aria-hidden="true" /> : <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" aria-hidden="true" />}
                <span className="min-w-0">
                  <span className="font-medium text-soul-blue">{r.ok ? r.title : r.file}</span>
                  <span className="block whitespace-pre-line text-soul-muted">
                    {r.ok
                      ? `${r.created ? 'New' : 'Updated'}: ${r.items} items${r.added && !r.created ? `, ${r.added} added` : ''}${r.removed ? `, ${r.removed} removed` : ''}${r.archived ? `, ${r.archived} hidden (they have numbers)` : ''}`
                      : r.error}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

/* ───────────────────────── company overview (HR) ───────────────────────── */

function Overview({ data, onOpen }) {
  const cards = data.scorecards;
  if (!cards.length) {
    return (
      <EmptyState
        title="No department checklists yet"
        subtitle="Import the Checklist_<Department>.xlsx workbooks to create one scorecard per department."
      />
    );
  }
  return (
    <div className="table-wrapper">
      <table className="table">
        <thead>
          <tr>
            <th>Department</th>
            <th>Enters the numbers</th>
            <th className="text-right">This week</th>
            <th className="text-right">Last week</th>
            <th className="text-right">Missing</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {cards.map((c) => {
            const w = c.current_week;
            const now = w ? c.scores[w - 1] : null;
            const prev = w > 1 ? c.scores[w - 2] : null;
            const flagged = c.low_weeks.some((x) => x >= w - 1);
            return (
              <tr key={c.id} className="cursor-pointer" onClick={() => onOpen(c.id)}>
                <td>
                  <button type="button" className="text-left font-semibold text-soul-blue hover:underline" onClick={(e) => { e.stopPropagation(); onOpen(c.id); }}>
                    {c.title}
                  </button>
                  <span className="block text-xs text-soul-muted">{c.item_count} items</span>
                </td>
                <td className="whitespace-normal">
                  {c.members.length ? c.members.map((m) => m.name).join(', ') : <span className="text-amber-700">Nobody assigned</span>}
                </td>
                <td className={`text-right font-semibold tabular-nums ${scoreTone(now?.score)}`}>{w ? fmtScore(now?.score) : '—'}</td>
                <td className={`text-right tabular-nums ${scoreTone(prev?.score)}`}>{fmtScore(prev?.score)}</td>
                <td className="text-right tabular-nums">{now ? `${now.missing} of ${now.due}` : '—'}</td>
                <td>
                  {!w ? (
                    <span className="badge-gray">Starts {fmtDay(c.starts_on, true)}</span>
                  ) : flagged ? (
                    <span className="badge-red">Below {LOW_SCORE}% two weeks running</span>
                  ) : (
                    <span className="text-soul-muted">Week {w} of {c.weeks}</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

/* ───────────────────────── who enters the numbers (HR) ───────────────────────── */

function Members({ scorecard, staff }) {
  const qc = useQueryClient();
  const [ids, setIds] = useState(() => scorecard.members.map((m) => m.id));
  const [adding, setAdding] = useState('');
  useEffect(() => setIds(scorecard.members.map((m) => m.id)), [scorecard.id, scorecard.members]);
  const byId = useMemo(() => new Map(staff.map((s) => [s.id, s])), [staff]);
  const changed = ids.slice().sort().join() !== scorecard.members.map((m) => m.id).sort().join();
  const save = useMutation({
    mutationFn: () => api.put(`/scorecards/${scorecard.id}/members`, { staff_user_ids: ids }),
    onSuccess: () => {
      toast.success('Saved who enters the numbers');
      qc.invalidateQueries({ queryKey: ['scorecards'] });
      qc.invalidateQueries({ queryKey: ['scorecard', scorecard.id] });
    },
    onError: (err) => toast.error(errorText(err, 'Could not save')),
  });
  return (
    <section className="rounded-2xl border border-soul-line bg-white p-4" aria-labelledby="members-title">
      <h3 id="members-title" className="text-sm font-semibold text-soul-blue">Who enters the numbers</h3>
      <p className="mt-0.5 text-sm text-soul-muted">These accounts see this scorecard and can enter its weekly numbers. HR and admins always can.</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        {ids.map((id) => (
          <span key={id} className="inline-flex items-center gap-1.5 rounded-full bg-soul-blue-50 py-1 pl-3 pr-1.5 text-sm text-soul-blue">
            {byId.get(id)?.name || `#${id}`}
            <button type="button" className="rounded-full p-0.5 hover:bg-white" onClick={() => setIds(ids.filter((x) => x !== id))} aria-label={`Remove ${byId.get(id)?.name || id}`}>
              <X className="h-3.5 w-3.5" />
            </button>
          </span>
        ))}
        {!ids.length ? <span className="text-sm text-amber-700">Nobody assigned yet</span> : null}
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor={`add-member-${scorecard.id}`}>Add a person</label>
        <select
          id={`add-member-${scorecard.id}`}
          className="input max-w-xs"
          value={adding}
          onChange={(e) => setAdding(e.target.value)}
        >
          <option value="">Choose a person…</option>
          {staff.filter((s) => !ids.includes(s.id)).map((s) => (
            <option key={s.id} value={s.id}>{s.name} · {ROLE_LABELS[s.role] || s.role}</option>
          ))}
        </select>
        <button type="button" className="btn-secondary btn-sm" disabled={!adding} onClick={() => { setIds([...ids, Number(adding)]); setAdding(''); }}>
          <UserPlus className="h-4 w-4" aria-hidden="true" /> Add
        </button>
        <button type="button" className="btn-primary btn-sm" disabled={!changed || save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? 'Saving…' : 'Save'}
        </button>
      </div>
    </section>
  );
}

/* ───────────────────────── HR sample check ───────────────────────── */

function CheckControl({ scorecardId, item, week, entry }) {
  const qc = useQueryClient();
  const [note, setNote] = useState('');
  const [asking, setAsking] = useState(false);
  const mark = useMutation({
    mutationFn: (body) => api.post(`/scorecards/${scorecardId}/checks`, { item_id: item.id, week, ...body }),
    onSuccess: () => {
      setAsking(false);
      setNote('');
      qc.invalidateQueries({ queryKey: ['scorecard', scorecardId] });
    },
    onError: (err) => toast.error(errorText(err, 'Could not save the check')),
  });
  if (entry.check_ok !== null && entry.check_ok !== undefined) {
    return (
      <span className="inline-flex items-center gap-2 text-xs">
        <span className={entry.check_ok ? 'badge-green' : 'badge-red'} title={entry.check_note || undefined}>
          {entry.check_ok ? 'Matches the source' : 'Differs from the source'}
        </span>
        <button type="button" className="text-soul-muted underline underline-offset-2 hover:text-soul-blue" onClick={() => mark.mutate({ ok: null })}>
          Undo
        </button>
      </span>
    );
  }
  if (asking) {
    return (
      <span className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor={`check-note-${item.id}`}>What the source shows</label>
        <input id={`check-note-${item.id}`} className="input h-8 max-w-xs py-1 text-xs" placeholder="What the source shows" value={note} onChange={(e) => setNote(e.target.value)} />
        <button type="button" className="btn-danger btn-sm" disabled={!note.trim() || mark.isPending} onClick={() => mark.mutate({ ok: false, note })}>Save</button>
        <button type="button" className="text-xs text-soul-muted hover:text-soul-blue" onClick={() => setAsking(false)}>Cancel</button>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-2 text-xs">
      <span className="text-soul-muted">HR check:</span>
      <button type="button" className="font-medium text-emerald-700 hover:underline" disabled={mark.isPending} onClick={() => mark.mutate({ ok: true })}>Matches</button>
      <button type="button" className="font-medium text-rose-700 hover:underline" onClick={() => setAsking(true)}>Differs</button>
    </span>
  );
}

/* ───────────────────────── weekly entry ───────────────────────── */

function ItemRow({ item, entry, draft, onDraft, suggestion, editable, canManage, scorecardId, week }) {
  const value = draft !== undefined ? draft.value : entry ? String(entry.value) : '';
  const dirty = draft !== undefined;
  const pass = dirty ? draftPass(item, value) : entry ? entry.pass : null;
  const basis = BASIS[item.basis];
  const ratio = isRatio(item);
  const id = `item-${item.id}`;
  const showSuggestion = suggestion !== undefined && (value === '' || Number(value) !== Number(suggestion));
  return (
    <li className="grid gap-3 border-t border-soul-line/70 py-4 first:border-t-0 md:grid-cols-[minmax(0,1fr)_15rem]">
      <div className="min-w-0">
        <label htmlFor={id} className="block font-medium leading-snug text-soul-blue" dir="auto">{item.label}</label>
        {item.definition ? <p className="mt-1 text-sm text-soul-muted" dir="auto">{item.definition}</p> : null}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-soul-muted">
          <span className="font-semibold text-soul-blue">
            Target {item.target === null ? 'not set' : `${SIGN[item.direction]} ${fmtNumber(item.target)}${ratio ? ` (${Math.round(item.target * 100)}%)` : ''}`}
          </span>
          <span>Weight {item.weight}</span>
          {item.frequency !== 'weekly' ? <span className="capitalize">{item.frequency}</span> : null}
          {basis ? <span className={basis.tone} title={[basis.help, item.basis_note].filter(Boolean).join(' — ')}>{basis.label}</span> : null}
          {item.data_source ? <span dir="auto">Source: {item.data_source}</span> : null}
        </div>
        {entry && !dirty ? (
          <p className="mt-2 text-xs text-soul-muted">
            {entry.source === 'auto' ? 'Soul OS number' : 'Entered'} by {entry.entered_by || 'someone'}
            {entry.late ? <span className="ml-1 font-semibold text-amber-700">· after Thursday 5 PM</span> : null}
            {entry.source === 'manual' && entry.auto_value !== null ? ` · Soul OS showed ${fmtNumber(entry.auto_value)}` : ''}
            {entry.note ? <span className="block text-soul-blue/80" dir="auto">Note: {entry.note}</span> : null}
          </p>
        ) : null}
        {canManage && entry && !dirty ? <div className="mt-2"><CheckControl scorecardId={scorecardId} item={item} week={week} entry={entry} /></div> : null}
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          <input
            id={id}
            type="number"
            inputMode="decimal"
            step="any"
            className={`input tabular-nums ${dirty ? 'border-soul-blue' : ''}`}
            value={value}
            disabled={!editable}
            placeholder={item.target === null ? 'Number' : `${SIGN[item.direction]} ${fmtNumber(item.target)}`}
            onChange={(e) => onDraft(item.id, { value: e.target.value, note: draft?.note ?? entry?.note ?? '' })}
            aria-describedby={`${id}-result`}
          />
          <span id={`${id}-result`} className="w-20 shrink-0 text-xs font-semibold" aria-live="polite">
            {pass === true ? <span className="text-emerald-700">Met</span> : pass === false ? <span className="text-rose-700">Not met</span> : null}
          </span>
        </div>
        {ratio && value !== '' && Number.isFinite(Number(value)) ? (
          <span className={`text-xs ${Number(value) > 1 ? 'font-semibold text-amber-700' : 'text-soul-muted'}`}>
            {Number(value) > 1 ? 'Enter a share as a fraction: 0.7 = 70%' : `= ${Math.round(Number(value) * 1000) / 10}%`}
          </span>
        ) : null}
        {showSuggestion && editable ? (
          <button
            type="button"
            className="inline-flex items-center gap-1.5 self-start rounded-lg bg-soul-blue-50 px-2 py-1 text-xs text-soul-blue hover:bg-soul-blue-50/70"
            onClick={() => onDraft(item.id, { value: String(suggestion), note: draft?.note ?? entry?.note ?? '' })}
            title={item.auto_label || undefined}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            Soul OS: {fmtNumber(suggestion)}{ratio ? ` (${Math.round(suggestion * 1000) / 10}%)` : ''} · Use
          </button>
        ) : null}
        {dirty ? (
          <>
            <label className="sr-only" htmlFor={`${id}-note`}>Note</label>
            <input
              id={`${id}-note`}
              className="input py-1.5 text-xs"
              placeholder="Note (optional)"
              maxLength={500}
              value={draft.note}
              onChange={(e) => onDraft(item.id, { ...draft, note: e.target.value })}
            />
          </>
        ) : null}
      </div>
    </li>
  );
}

function WeekEntry({ data, drafts, setDrafts }) {
  const { scorecard, items, entries, week, suggestions, can_manage: canManage } = data;
  const due = new Set(data.due_item_ids);
  const sections = useMemo(() => {
    const out = [];
    for (const item of items) {
      if (!due.has(item.id)) continue;
      let s = out.find((x) => x.name === item.section);
      if (!s) { s = { name: item.section, items: [] }; out.push(s); }
      s.items.push(item);
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items, data.due_item_ids]);
  const onDraft = (itemId, next) => setDrafts((cur) => ({ ...cur, [itemId]: next }));
  if (!sections.length) return <EmptyState title="Nothing is due this week" subtitle="No item on this checklist is active in this week." />;
  return (
    <div className="space-y-4">
      {sections.map((s) => {
        const sec = data.weeks[week - 1]?.sections.find((x) => x.section === s.name);
        return (
          <section key={s.name} className="rounded-2xl border border-soul-line bg-white px-4 pb-1 pt-4 sm:px-5" aria-labelledby={`sec-${s.name}`}>
            <div className="flex items-baseline justify-between gap-3">
              <h3 id={`sec-${s.name}`} className="text-base font-semibold text-soul-blue">{s.name}</h3>
              {sec?.score !== null && sec?.score !== undefined ? (
                <span className={`text-sm font-semibold tabular-nums ${scoreTone(sec.score)}`}>{fmtScore(sec.score)}</span>
              ) : null}
            </div>
            <ul>
              {s.items.map((item) => (
                <ItemRow
                  key={item.id}
                  item={item}
                  entry={entries[item.id]?.[week]}
                  draft={drafts[item.id]}
                  onDraft={onDraft}
                  suggestion={suggestions[item.id]}
                  editable={data.week_open}
                  canManage={canManage}
                  scorecardId={scorecard.id}
                  week={week}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/* ───────────────────────── all weeks ───────────────────────── */

function AllWeeks({ data, onPickWeek }) {
  const { items, entries, weeks, due_weeks: dueWeeks, scorecard } = data;
  let lastSection = null;
  return (
    <div className="table-wrapper max-h-[70vh]">
      <table className="table text-xs">
        <thead className="sticky top-0 z-10">
          <tr>
            <th className="sticky left-0 z-20 min-w-[16rem] bg-[#f7f4ee]">Item</th>
            <th className="text-right">Target</th>
            {weeks.map((w) => (
              <th key={w.week} className="px-2 text-center">
                <button type="button" className={`hover:text-soul-blue ${w.week === scorecard.current_week ? 'text-soul-blue underline underline-offset-4' : ''}`} onClick={() => onPickWeek(w.week)} title={`Week ${w.week}, from ${fmtDay(w.starts_on, true)}`}>
                  W{w.week}
                </button>
              </th>
            ))}
            <th className="text-right">Hit rate</th>
          </tr>
        </thead>
        <tbody>
          {items.map((item) => {
            const header = item.section !== lastSection ? item.section : null;
            lastSection = item.section;
            const due = new Set(dueWeeks[item.id] || []);
            return [
              header ? (
                <tr key={`s-${item.id}`} className="bg-slate-50/70">
                  <td colSpan={weeks.length + 3} className="sticky left-0 py-2 font-semibold text-soul-blue">{header}</td>
                </tr>
              ) : null,
              <tr key={item.id}>
                <td className="sticky left-0 z-[1] bg-white">
                  {/* Table cells ignore max-width; the inner block sets the column width and lets long items wrap. */}
                  <div className="w-[18rem] whitespace-normal leading-snug" dir="auto">{item.label}</div>
                </td>
                <td className="text-right tabular-nums">{item.target === null ? '—' : `${SIGN[item.direction]} ${fmtNumber(item.target)}`}</td>
                {weeks.map((w) => {
                  const e = entries[item.id]?.[w.week];
                  const isDue = due.has(w.week);
                  const tone = !isDue ? 'bg-slate-100/70 text-slate-400' : e?.pass === true ? 'bg-emerald-50 text-emerald-800' : e?.pass === false ? 'bg-rose-50 text-rose-800' : '';
                  return (
                    <td key={w.week} className={`px-2 text-center tabular-nums ${tone}`} title={!isDue ? 'Not due this week' : undefined}>
                      {e ? fmtNumber(e.value) : isDue && w.week <= scorecard.current_week ? <span className="text-amber-600">·</span> : ''}
                    </td>
                  );
                })}
                <td className="text-right tabular-nums">{item.hit_rate === null ? '—' : `${Math.round(item.hit_rate * 100)}%`}</td>
              </tr>,
            ];
          })}
          <tr className="border-t-2 border-soul-line font-semibold">
            <td className="sticky left-0 z-[1] bg-white">Department score</td>
            <td />
            {weeks.map((w) => <td key={w.week} className={`px-2 text-center tabular-nums ${scoreTone(w.score)}`}>{w.score === null ? '' : Math.round(w.score)}</td>)}
            <td />
          </tr>
          <tr>
            <td className="sticky left-0 z-[1] bg-white text-soul-muted">Missing numbers</td>
            <td />
            {weeks.map((w) => <td key={w.week} className="px-2 text-center tabular-nums text-soul-muted">{w.week <= scorecard.current_week ? w.missing : ''}</td>)}
            <td />
          </tr>
        </tbody>
      </table>
    </div>
  );
}

/* ───────────────────────── one scorecard ───────────────────────── */

function ScorecardView({ id, staff, onBack }) {
  const qc = useQueryClient();
  const [week, setWeek] = useState(null);
  const [mode, setMode] = useState('week');
  const [drafts, setDrafts] = useState({});
  const { data, isLoading, error, isFetching } = useQuery({
    queryKey: ['scorecard', id, week],
    queryFn: () => api.get(`/scorecards/${id}`, { params: week ? { week } : {} }).then((r) => r.data),
    placeholderData: (prev) => (prev?.scorecard?.id === id ? prev : undefined),
  });
  const shownWeek = data?.week;
  useEffect(() => setDrafts({}), [id, shownWeek]);

  const save = useMutation({
    mutationFn: () => api.put(`/scorecards/${id}/weeks/${data.week}`, {
      entries: Object.entries(drafts).map(([itemId, d]) => ({ item_id: Number(itemId), value: d.value === '' ? null : d.value, note: d.note || null })),
    }),
    onSuccess: (res) => {
      toast.success(`Saved week ${data.week}${res.data.cleared ? ` (${res.data.cleared} cleared)` : ''}`);
      setDrafts({});
      qc.invalidateQueries({ queryKey: ['scorecard', id] });
      qc.invalidateQueries({ queryKey: ['scorecards'] });
    },
    onError: (err) => toast.error(errorText(err, 'Could not save these numbers')),
  });

  const exportFile = async () => {
    try {
      const res = await api.get(`/scorecards/${id}/export`, { responseType: 'blob' });
      const name = /filename="([^"]+)"/.exec(res.headers['content-disposition'] || '')?.[1] || 'scorecard.xlsx';
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      toast.error('Could not export this scorecard');
    }
  };

  if (isLoading) return <LoadingSpinner />;
  if (error) return <EmptyState title={errorText(error, 'Could not open this scorecard')} />;

  const { scorecard, weeks } = data;
  const w = weeks[data.week - 1];
  const changes = Object.keys(drafts).length;
  const goWeek = (n) => {
    if (changes && !window.confirm('You have numbers that are not saved. Leave this week without saving?')) return;
    setWeek(n);
    setMode('week');
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          {onBack ? (
            <button type="button" className="mb-1 inline-flex items-center gap-1 text-sm text-soul-muted hover:text-soul-blue" onClick={onBack}>
              <ArrowLeft className="h-4 w-4" aria-hidden="true" /> All departments
            </button>
          ) : null}
          <h2 className="text-xl font-semibold text-soul-blue">{scorecard.title}</h2>
          {scorecard.owner_note ? <p className="text-sm text-soul-muted">{scorecard.owner_note}</p> : null}
        </div>
        <button type="button" className="btn-secondary btn-sm" onClick={exportFile}>
          <Download className="h-4 w-4" aria-hidden="true" /> Export Excel
        </button>
      </div>

      {data.can_manage ? <Members scorecard={scorecard} staff={staff} /> : null}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-soul-line bg-white p-3 sm:p-4">
        <div className="flex items-center gap-2">
          <button type="button" className="btn-secondary btn-sm px-2" onClick={() => goWeek(data.week - 1)} disabled={data.week <= 1} aria-label="Previous week">
            <ChevronLeft className="h-4 w-4" />
          </button>
          <div className="min-w-[11rem] text-center">
            <div className="font-semibold text-soul-blue">Week {data.week} of {scorecard.weeks}</div>
            <div className="text-xs text-soul-muted">
              {fmtDay(w.starts_on)} – {fmtDay(addDays(w.starts_on, 6))}
              {w.flag === 2 ? ' · quarter end' : w.flag === 1 ? ' · month end' : ''}
            </div>
          </div>
          <button type="button" className="btn-secondary btn-sm px-2" onClick={() => goWeek(data.week + 1)} disabled={data.week >= scorecard.weeks} aria-label="Next week">
            <ChevronRight className="h-4 w-4" />
          </button>
          {scorecard.current_week && data.week !== scorecard.current_week ? (
            <button type="button" className="text-sm text-soul-blue underline underline-offset-2" onClick={() => goWeek(scorecard.current_week)}>This week</button>
          ) : null}
        </div>
        <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-1 text-sm">
          <div className="flex items-baseline gap-2">
            <dt className="text-soul-muted">Score</dt>
            <dd className={`text-2xl font-semibold tabular-nums ${scoreTone(w.score)}`}>{fmtScore(w.score)}</dd>
          </div>
          <div className="flex items-baseline gap-2">
            <dt className="text-soul-muted">Entered</dt>
            <dd className="font-semibold tabular-nums text-soul-blue">{w.due - w.missing} of {w.due}</dd>
          </div>
          <div className="flex items-baseline gap-2">
            <dt className="text-soul-muted">Due</dt>
            <dd className="text-soul-blue">{fmtDay(w.deadline.slice(0, 10), true).replace(/ \d{4}$/, '')}, 5 PM</dd>
          </div>
        </dl>
      </div>

      {data.low_weeks.length && data.low_weeks.some((x) => x >= scorecard.current_week - 1) ? (
        <p className="flex items-start gap-2 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800" role="status">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          Below {LOW_SCORE}% two weeks running. Write the correction plan (cause, action, date) and share it with HR.
        </p>
      ) : null}

      <div className="flex gap-1 rounded-xl bg-slate-100 p-1 sm:w-fit" role="tablist" aria-label="View">
        {[{ id: 'week', label: 'This week’s numbers' }, { id: 'all', label: 'All weeks' }].map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={mode === t.id}
            onClick={() => setMode(t.id)}
            className={`flex-1 rounded-lg px-4 py-2 text-sm font-medium transition sm:flex-none ${mode === t.id ? 'bg-white text-soul-blue shadow-sm' : 'text-slate-500 hover:text-soul-blue'}`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {mode === 'week' ? (
        <>
          {!data.week_open ? (
            <p className="rounded-xl bg-slate-50 px-4 py-3 text-sm text-soul-muted">This week starts on {fmtDay(w.starts_on, true)}. Numbers can be entered from then.</p>
          ) : null}
          <WeekEntry data={data} drafts={drafts} setDrafts={setDrafts} />
          {changes ? (
            <div className="sticky bottom-3 z-20 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-soul-line bg-white/95 px-4 py-3 shadow-[0_8px_30px_rgba(40,63,94,0.12)]">
              <span className="text-sm text-soul-blue">{changes} unsaved {changes === 1 ? 'number' : 'numbers'} for week {data.week}</span>
              <div className="flex gap-2">
                <button type="button" className="btn-secondary btn-sm" onClick={() => setDrafts({})} disabled={save.isPending}>Discard</button>
                <button type="button" className="btn-primary btn-sm" onClick={() => save.mutate()} disabled={save.isPending || isFetching}>
                  {save.isPending ? 'Saving…' : 'Save numbers'}
                </button>
              </div>
            </div>
          ) : null}
        </>
      ) : (
        <AllWeeks data={data} onPickWeek={goWeek} />
      )}
    </div>
  );
}

/* ───────────────────────── tab ───────────────────────── */

export function useScorecardList() {
  return useQuery({
    queryKey: ['scorecards'],
    queryFn: () => api.get('/scorecards').then((r) => r.data),
    staleTime: 30_000,
  });
}

export default function DepartmentScorecards() {
  const { data, isLoading, error } = useScorecardList();
  const [openId, setOpenId] = useState(null);
  if (isLoading) return <LoadingSpinner />;
  if (error) return <EmptyState title={errorText(error, 'Could not load the department scorecards')} />;

  const single = !data.can_manage && data.scorecards.length === 1 ? data.scorecards[0].id : null;
  const current = openId || single;
  if (!data.can_manage && !data.scorecards.length) {
    return <EmptyState title="No department scorecard yet" subtitle="HR has not added you to a department scorecard." />;
  }

  if (current) {
    return <ScorecardView id={current} staff={data.staff} onBack={single ? null : () => setOpenId(null)} />;
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-soul-muted">
          Each department enters its numbers for the week by Thursday 5 PM. A department scores the share of its weighted items that met
          their target; below {LOW_SCORE}% two weeks running needs a correction plan.
        </p>
        {data.can_manage ? <ImportButton /> : null}
      </div>
      {data.can_manage ? (
        <Overview data={data} onOpen={setOpenId} />
      ) : (
        <ul className="divide-y divide-soul-line rounded-2xl border border-soul-line bg-white">
          {data.scorecards.map((c) => (
            <li key={c.id}>
              <button type="button" className="flex w-full items-center justify-between px-4 py-3 text-left hover:bg-soul-blue-50/50" onClick={() => setOpenId(c.id)}>
                <span className="font-medium text-soul-blue">{c.title}</span>
                <ChevronRight className="h-4 w-4 text-soul-muted" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
