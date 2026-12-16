import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import {
  AlertTriangle,
  ArrowRight,
  Building2,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Download,
  Gauge,
  LayoutGrid,
  ListChecks,
  Merge,
  Pencil,
  Plus,
  Sparkles,
  Table2,
  Trash2,
  TrendingUp,
  Upload,
  UserPlus,
  Users,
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

/** "≥ 150,000 (W1–8) → 300,000 (W9–17)" for an item whose target steps up over the weeks. */
function stepsText(item) {
  if (!item.steps?.length) return null;
  return `${SIGN[item.direction]} ${item.steps.map((s) => `${s.target === null ? '—' : fmtNumber(s.target)} (W${s.from_week}–${s.to_week})`).join(' → ')}`;
}
/** The next step after this week, if the target changes later. */
function nextStep(item, week) {
  return item.steps?.find((s) => s.from_week > week) || null;
}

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
/** "Done / sent / approved" items: the definition reads "1 = …" and the target is 1. */
function isYesNo(item) {
  return /^\s*1\s*=/.test(item.definition || '') && Number(item.target) === 1 && item.direction === '>=';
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

/* ───────────────────────── shared pieces (Operations look) ───────────────────────── */

/** Thin bar under a number, as on the Operations today board. */
function Bar({ pct, tone }) {
  const width = Math.max(0, Math.min(100, Math.round(pct || 0)));
  return (
    <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-gray-100" aria-hidden="true">
      <div className={`h-full rounded-full ${tone}`} style={{ width: `${width}%` }} />
    </div>
  );
}
function barTone(score) {
  if (score === null || score === undefined) return 'bg-gray-300';
  return score >= LOW_SCORE ? 'bg-emerald-500' : 'bg-rose-500';
}

function Tile({ label, icon: Icon, children, sub, bar, onClick }) {
  const Tag = onClick ? 'button' : 'div';
  return (
    <Tag
      {...(onClick ? { type: 'button', onClick } : {})}
      className={`card p-4 text-left ${onClick ? 'group transition hover:border-soul-blue/30 hover:shadow-md' : ''}`}
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">{label}</span>
        <Icon className="h-4 w-4 text-gray-400 group-hover:text-soul-blue" aria-hidden="true" />
      </div>
      <div className="mt-2 flex items-baseline gap-1.5">{children}</div>
      {sub ? <div className="mt-0.5 text-xs text-gray-500">{sub}</div> : null}
      {bar}
    </Tag>
  );
}

function CountPill({ n }) {
  return <span className="rounded-full bg-gray-100 px-2 py-0.5 text-xs font-semibold tabular-nums text-gray-600">{n}</span>;
}

function weekSummary(c) {
  const w = c.current_week;
  const now = w ? c.scores[w - 1] : null;
  const prev = w > 1 ? c.scores[w - 2] : null;
  const flagged = Boolean(w) && c.low_weeks.some((x) => x >= w - 1);
  return { w, now, prev, flagged };
}

/** One department, as a card (company overview and a member's own list). */
function DepartmentCard({ card, onOpen, showMembers }) {
  const { w, now, prev, flagged } = weekSummary(card);
  return (
    <button
      type="button"
      onClick={() => onOpen(card.id)}
      className="card group flex flex-col p-4 text-left transition hover:border-soul-blue/30 hover:shadow-md"
    >
      <div className="flex items-start justify-between gap-2">
        <span className="min-w-0">
          <span className="block font-semibold text-gray-900">{card.title}</span>
          <span className="block text-xs text-gray-500">{card.item_count} items</span>
        </span>
        <ArrowRight className="mt-1 h-4 w-4 shrink-0 text-gray-400 group-hover:text-soul-blue" aria-hidden="true" />
      </div>
      {w ? (
        <>
          <div className="mt-3 flex items-baseline gap-1.5">
            <span className={`text-3xl font-bold tabular-nums ${now?.score == null ? 'text-gray-300' : scoreTone(now.score)}`}>{fmtScore(now?.score)}</span>
            <span className="text-sm text-gray-500">this week</span>
          </div>
          <div className="mt-0.5 text-xs text-gray-500">
            Last week {fmtScore(prev?.score)} · {now ? `${now.missing} of ${now.due} numbers missing` : 'nothing due'}
          </div>
          <Bar pct={now?.score} tone={barTone(now?.score)} />
        </>
      ) : (
        <div className="mt-3 inline-flex items-center gap-1.5 text-sm text-gray-500">
          <CalendarClock className="h-4 w-4 text-gray-400" aria-hidden="true" /> Starts {fmtDay(card.starts_on, true)}
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px] font-medium">
        {flagged ? <span className="rounded-full bg-rose-50 px-2 py-0.5 text-rose-700">Below {LOW_SCORE}% two weeks running</span> : null}
        {w && !flagged ? <span className="rounded-full bg-gray-100 px-2 py-0.5 text-gray-600">Week {w} of {card.weeks}</span> : null}
        {showMembers ? (
          card.members.length ? (
            <span className="inline-flex min-w-0 items-center gap-1 text-gray-500">
              <Users className="h-3 w-3 shrink-0" aria-hidden="true" />
              <span className="truncate">{card.members.map((m) => m.name).join(', ')}</span>
            </span>
          ) : (
            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800">Nobody assigned</span>
          )
        ) : null}
      </div>
    </button>
  );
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
        <div className="card w-full max-w-xl p-4 text-sm" role="status">
          <div className="mb-2 flex items-center justify-between">
            <strong className="text-gray-900">Import results</strong>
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
  const rows = cards.map((c) => ({ c, ...weekSummary(c) }));
  const running = rows.filter((r) => r.w);
  const scored = running.filter((r) => r.now?.score !== null && r.now?.score !== undefined);
  const onTarget = scored.filter((r) => r.now.score >= LOW_SCORE).length;
  const flagged = running.filter((r) => r.flagged).length;
  const missing = running.reduce((n, r) => n + (r.now?.missing || 0), 0);
  const due = running.reduce((n, r) => n + (r.now?.due || 0), 0);
  const unassigned = cards.filter((c) => !c.members.length).length;
  const firstStart = cards.map((c) => c.starts_on).sort()[0];
  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Tile label="Departments" icon={Building2} sub={unassigned ? `${unassigned} with nobody assigned` : 'Everyone has someone entering numbers'}>
          <span className="text-3xl font-bold tabular-nums text-gray-900">{cards.length}</span>
          <span className="text-sm text-gray-500">checklists</span>
        </Tile>
        <Tile label="On target" icon={Gauge} sub={running.length ? `Scoring ${LOW_SCORE}% or more this week` : `Weeks start ${fmtDay(firstStart, true)}`}
          bar={scored.length ? <Bar pct={(onTarget / scored.length) * 100} tone="bg-emerald-500" /> : null}>
          <span className="text-3xl font-bold tabular-nums text-gray-900">{running.length ? onTarget : '—'}</span>
          {running.length ? <span className="text-sm text-gray-500">of {scored.length || running.length}</span> : null}
        </Tile>
        <Tile label="Needs a plan" icon={AlertTriangle} sub={`Below ${LOW_SCORE}% two weeks running`}>
          <span className={`text-3xl font-bold tabular-nums ${flagged ? 'text-rose-700' : 'text-gray-900'}`}>{running.length ? flagged : '—'}</span>
          {running.length ? <span className="text-sm text-gray-500">{flagged === 1 ? 'department' : 'departments'}</span> : null}
        </Tile>
        <Tile label="Missing numbers" icon={ClipboardList} sub={running.length ? 'Due this week, not entered yet' : 'Nothing is due yet'}
          bar={due ? <Bar pct={((due - missing) / due) * 100} tone={missing ? 'bg-amber-500' : 'bg-emerald-500'} /> : null}>
          <span className={`text-3xl font-bold tabular-nums ${missing ? 'text-amber-700' : 'text-gray-900'}`}>{running.length ? missing : '—'}</span>
          {due ? <span className="text-sm text-gray-500">of {due}</span> : null}
        </Tile>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((c) => <DepartmentCard key={c.id} card={c} onOpen={onOpen} showMembers />)}
      </div>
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
    <section className="card overflow-hidden p-0" aria-labelledby="members-title">
      <header className="flex items-center justify-between gap-3 border-b px-4 py-3">
        <div className="min-w-0">
          <h2 id="members-title" className="inline-flex items-center gap-2 font-semibold text-gray-900">
            <Users className="h-4 w-4 text-gray-400" aria-hidden="true" /> Who enters the numbers
          </h2>
          <p className="text-xs text-gray-500">These accounts see this scorecard and can enter its weekly numbers. HR and admins always can.</p>
        </div>
        <CountPill n={ids.length} />
      </header>
      <div className="px-4 pb-4">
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

function ItemRow({ item, entry, draft, onDraft, suggestion, editable, canManage, scorecardId, week, people }) {
  const value = draft !== undefined ? draft.value : entry ? String(entry.value) : '';
  const dirty = draft !== undefined;
  const pass = dirty ? draftPass(item, value) : entry ? entry.pass : null;
  const basis = BASIS[item.basis];
  const ratio = isRatio(item);
  const id = `item-${item.id}`;
  const showSuggestion = suggestion !== undefined && (value === '' || Number(value) !== Number(suggestion));
  const yesNo = isYesNo(item);
  const bySoulOs = entry && entry.source === 'auto' && !entry.entered_by;
  const setValue = (v) => onDraft(item.id, { value: v, note: draft?.note ?? entry?.note ?? '' });
  return (
    <li className="grid gap-3 px-4 py-4 md:grid-cols-[minmax(0,1fr)_15rem]">
      <div className="min-w-0">
        <label id={`${id}-label`} htmlFor={yesNo ? undefined : id} className="block font-medium leading-snug text-gray-900" dir="auto">{item.label}</label>
        {item.definition ? <p className="mt-1 text-sm text-gray-500" dir="auto">{item.definition}</p> : null}
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
          <span className="font-semibold text-soul-blue">
            Target {item.target === null ? 'not set' : `${SIGN[item.direction]} ${fmtNumber(item.target)}${ratio ? ` (${Math.round(item.target * 100)}%)` : ''}`}
          </span>
          {nextStep(item, week) ? (
            <span className="inline-flex items-center gap-1 text-soul-blue" title={stepsText(item)}>
              <TrendingUp className="h-3 w-3" aria-hidden="true" />
              {nextStep(item, week).target === null ? 'No target' : `${SIGN[item.direction]} ${fmtNumber(nextStep(item, week).target)}`} from week {nextStep(item, week).from_week}
            </span>
          ) : null}
          <span>Weight {item.weight}</span>
          {item.frequency !== 'weekly' ? <span className="capitalize">{item.frequency}</span> : null}
          {basis ? <span className={basis.tone} title={[basis.help, item.basis_note].filter(Boolean).join(' — ')}>{basis.label}</span> : null}
          {item.data_source ? <span dir="auto">Source: {item.data_source}</span> : null}
        </div>
        {people?.length ? (
          <p className="mt-1.5 inline-flex flex-wrap items-center gap-x-1.5 text-xs text-gray-500" title="The same measure as the personal KPIs: each person's share of this week's number">
            <Users className="h-3 w-3 text-gray-400" aria-hidden="true" />
            <span className="font-medium text-gray-600">By person:</span>
            {people.map((p, i) => (
              <span key={p.staff_id}>
                {p.name} <span className="font-semibold tabular-nums text-gray-700">{fmtNumber(p.amount)}</span>{i < people.length - 1 ? ' ·' : ''}
              </span>
            ))}
          </p>
        ) : null}
        {entry && !dirty ? (
          <p className="mt-2 text-xs text-soul-muted">
            {bySoulOs ? (
              <span className="inline-flex items-center gap-1 font-medium text-soul-blue">
                <Sparkles className="h-3 w-3" aria-hidden="true" /> Saved by Soul OS · updates every hour; type a number to replace it
              </span>
            ) : (
              <>{entry.source === 'auto' ? 'Soul OS number' : 'Entered'} by {entry.entered_by || 'someone'}</>
            )}
            {entry.late ? <span className="ml-1 font-semibold text-amber-700">· after Thursday 5 PM</span> : null}
            {entry.source === 'manual' && entry.auto_value !== null ? ` · Soul OS showed ${fmtNumber(entry.auto_value)}` : ''}
            {entry.note ? <span className="block text-soul-blue/80" dir="auto">Note: {entry.note}</span> : null}
          </p>
        ) : null}
        {canManage && entry && !dirty && entry.source !== 'auto' ? <div className="mt-2"><CheckControl scorecardId={scorecardId} item={item} week={week} entry={entry} /></div> : null}
      </div>
      <div className="flex flex-col gap-2">
        <div className="flex items-center gap-2">
          {yesNo ? (
            <div className="flex flex-1 gap-1 rounded-xl bg-gray-100 p-1" role="radiogroup" aria-labelledby={`${id}-label`}>
              {[{ v: '1', label: 'Done' }, { v: '0', label: 'Not done' }].map((o) => {
                const on = value !== '' && Number(value) === Number(o.v);
                return (
                  <button
                    key={o.v}
                    type="button"
                    role="radio"
                    aria-checked={on}
                    disabled={!editable}
                    onClick={() => setValue(o.v)}
                    className={`flex-1 rounded-lg px-3 py-1.5 text-sm font-medium transition-colors disabled:opacity-50 ${
                      on ? (o.v === '1' ? 'bg-emerald-600 text-white shadow-sm' : 'bg-white text-rose-700 shadow-sm') : 'text-gray-600 hover:bg-white/60'
                    }`}
                  >
                    {o.label}
                  </button>
                );
              })}
            </div>
          ) : (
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
          )}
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
          <section key={s.name} className="card overflow-hidden p-0" aria-labelledby={`sec-${s.name}`}>
            <header className="flex items-center justify-between gap-3 border-b px-4 py-3">
              <h2 id={`sec-${s.name}`} className="font-semibold text-gray-900" dir="auto">{s.name}</h2>
              <span className="flex items-center gap-2">
                {sec?.score !== null && sec?.score !== undefined ? (
                  <span className={`text-sm font-semibold tabular-nums ${scoreTone(sec.score)}`}>{fmtScore(sec.score)}</span>
                ) : null}
                <CountPill n={s.items.length} />
              </span>
            </header>
            <ul className="divide-y">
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
                  people={data.people?.[item.id]}
                />
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/* ───────────────────────── HR: edit the checklist ───────────────────────── */

const EMPTY_ITEM = {
  section: '', label: '', definition: '', data_source: '', direction: '>=', target: '',
  from_week: 1, to_week: null, weight: 1, basis: '', basis_note: '', frequency: 'weekly', steps: null,
};
const FREQ_LABEL = { weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly' };

function itemDraft(item, weeks, section) {
  if (!item) return { ...EMPTY_ITEM, section: section || '', to_week: weeks };
  return {
    section: item.section, label: item.label, definition: item.definition || '', data_source: item.data_source || '',
    direction: item.direction, target: item.target === null ? '' : String(item.target), from_week: item.from_week,
    to_week: item.to_week, weight: item.weight, basis: item.basis || '', basis_note: item.basis_note || '', frequency: item.frequency,
    steps: item.steps?.length ? item.steps.map((s) => ({ ...s, target: s.target === null ? '' : String(s.target) })) : null,
  };
}

function Field({ label, htmlFor, wide, children, hint }) {
  return (
    <div className={wide ? 'sm:col-span-2 lg:col-span-4' : ''}>
      <label htmlFor={htmlFor} className="mb-1 block text-xs font-semibold text-gray-600">{label}</label>
      {children}
      {hint ? <p className="mt-1 text-xs text-gray-500">{hint}</p> : null}
    </div>
  );
}

function ItemForm({ scorecardId, weeks, item, section, sections, onDone }) {
  const qc = useQueryClient();
  const [f, setF] = useState(() => itemDraft(item, weeks, section));
  const set = (k) => (e) => setF((cur) => ({ ...cur, [k]: e.target.value }));
  const key = item ? `edit-${item.id}` : `new-${section || 'item'}`;
  const stepped = Array.isArray(f.steps) && f.steps.length > 0;
  const setStep = (i, k) => (e) => setF((cur) => ({ ...cur, steps: cur.steps.map((x, j) => (j === i ? { ...x, [k]: e.target.value } : x)) }));
  const startSteps = () => setF((cur) => {
    const from = Number(cur.from_week) || 1;
    const to = Number(cur.to_week) || weeks;
    const mid = Math.min(Math.max(from, Math.floor((from + to) / 2)), to - 1);
    const first = { from_week: from, to_week: mid, target: cur.target, weight: cur.weight };
    return { ...cur, steps: to > from ? [first, { from_week: mid + 1, to_week: to, target: cur.target, weight: cur.weight }] : [first] };
  });
  const addStep = () => setF((cur) => {
    const last = cur.steps[cur.steps.length - 1];
    const from = Math.min((Number(last.to_week) || 0) + 1, weeks);
    return { ...cur, steps: [...cur.steps, { from_week: from, to_week: weeks, target: last.target, weight: last.weight }] };
  });
  const removeStep = (i) => setF((cur) => {
    const left = cur.steps.filter((_, j) => j !== i);
    // Back to one target: the remaining step becomes the item's own weeks, target and weight.
    if (left.length === 1) return { ...cur, ...left[0], steps: null };
    return { ...cur, steps: left };
  });
  const save = useMutation({
    mutationFn: () => {
      const body = { ...f, target: f.target === '' ? null : f.target };
      body.steps = stepped && f.steps.length > 1
        ? f.steps.map((x) => ({ from_week: x.from_week, to_week: x.to_week, target: x.target === '' ? null : x.target, weight: x.weight }))
        : null;
      if (stepped && f.steps.length === 1) Object.assign(body, f.steps[0], { target: f.steps[0].target === '' ? null : f.steps[0].target });
      return item
        ? api.patch(`/scorecards/${scorecardId}/items/${item.id}`, body)
        : api.post(`/scorecards/${scorecardId}/items`, body);
    },
    onSuccess: () => {
      toast.success(item ? 'Item saved' : 'Item added');
      qc.invalidateQueries({ queryKey: ['scorecard', scorecardId] });
      qc.invalidateQueries({ queryKey: ['scorecards'] });
      onDone();
    },
    onError: (err) => toast.error(errorText(err, 'Could not save this item')),
  });
  const id = (k) => `${key}-${k}`;
  return (
    <form
      className="space-y-3 bg-gray-50 px-4 py-4"
      onSubmit={(e) => { e.preventDefault(); save.mutate(); }}
    >
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="Item" htmlFor={id('label')} wide>
          <input id={id('label')} className="input" dir="auto" required maxLength={300} value={f.label} onChange={set('label')} />
        </Field>
        <Field label="Definition / formula" htmlFor={id('def')} wide>
          <input id={id('def')} className="input" dir="auto" maxLength={500} value={f.definition} onChange={set('definition')} placeholder="e.g. 1 = done, %, number of units" />
        </Field>
        <Field label="Section" htmlFor={id('section')}>
          <input id={id('section')} className="input" dir="auto" required maxLength={120} list={id('sections')} value={f.section} onChange={set('section')} />
          <datalist id={id('sections')}>{sections.map((s) => <option key={s} value={s} />)}</datalist>
        </Field>
        <Field label="Data source" htmlFor={id('src')}>
          <input id={id('src')} className="input" dir="auto" maxLength={200} value={f.data_source} onChange={set('data_source')} />
        </Field>
        <Field label="Direction" htmlFor={id('dir')}>
          <select id={id('dir')} className="input" value={f.direction} onChange={set('direction')}>
            <option value=">=">≥ at least the target</option>
            <option value="<=">≤ at most the target</option>
          </select>
        </Field>
        {stepped ? null : (
          <>
            <Field label="Target" htmlFor={id('target')} hint="Shares as a fraction: 0.9 = 90%. Empty = no target yet.">
              <input id={id('target')} className="input tabular-nums" type="number" step="any" inputMode="decimal" value={f.target} onChange={set('target')} />
            </Field>
            <Field label="From week" htmlFor={id('from')}>
              <input id={id('from')} className="input tabular-nums" type="number" min={1} max={weeks} required value={f.from_week} onChange={set('from_week')} />
            </Field>
            <Field label="To week" htmlFor={id('to')}>
              <input id={id('to')} className="input tabular-nums" type="number" min={1} max={weeks} required value={f.to_week} onChange={set('to_week')} />
            </Field>
            <Field label="Weight" htmlFor={id('weight')}>
              <select id={id('weight')} className="input" value={f.weight} onChange={set('weight')}>
                {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </Field>
          </>
        )}
        <div className="sm:col-span-2 lg:col-span-4">
          {stepped ? (
            <fieldset className="rounded-xl border border-soul-line bg-white p-3">
              <legend className="px-1 text-xs font-semibold text-gray-600">Target by week</legend>
              <p className="mb-2 text-xs text-gray-500">Each step sets the target and weight for its weeks. Weeks between steps are not due. Shares as a fraction: 0.9 = 90%.</p>
              <div className="space-y-2">
                {f.steps.map((st, i) => (
                  <div key={i} className="grid grid-cols-2 items-end gap-2 border-t border-soul-line pt-2 first:border-t-0 first:pt-0 sm:grid-cols-[repeat(4,minmax(0,1fr))_auto] sm:border-t-0 sm:pt-0">
                    <label className="text-xs text-gray-500">
                      From week
                      <input className="input mt-1 tabular-nums" type="number" min={1} max={weeks} required value={st.from_week} onChange={setStep(i, 'from_week')} aria-label={`Step ${i + 1} from week`} />
                    </label>
                    <label className="text-xs text-gray-500">
                      To week
                      <input className="input mt-1 tabular-nums" type="number" min={1} max={weeks} required value={st.to_week} onChange={setStep(i, 'to_week')} aria-label={`Step ${i + 1} to week`} />
                    </label>
                    <label className="text-xs text-gray-500">
                      Target {SIGN[f.direction]}
                      <input className="input mt-1 tabular-nums" type="number" step="any" inputMode="decimal" value={st.target} onChange={setStep(i, 'target')} aria-label={`Step ${i + 1} target`} />
                    </label>
                    <label className="text-xs text-gray-500">
                      Weight
                      <select className="input mt-1" value={st.weight} onChange={setStep(i, 'weight')} aria-label={`Step ${i + 1} weight`}>
                        {[1, 2, 3, 4, 5].map((n) => <option key={n} value={n}>{n}</option>)}
                      </select>
                    </label>
                    <button type="button" className="col-span-2 mb-0.5 justify-self-end rounded-lg p-2 text-gray-500 hover:bg-rose-50 hover:text-rose-700 sm:col-span-1" onClick={() => removeStep(i)} aria-label={`Remove step ${i + 1}`} title="Remove step">
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                ))}
              </div>
              <button type="button" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-soul-blue hover:underline" onClick={addStep}>
                <Plus className="h-3.5 w-3.5" aria-hidden="true" /> Add a step
              </button>
            </fieldset>
          ) : (
            <button type="button" className="inline-flex items-center gap-1 text-xs font-medium text-soul-blue hover:underline" onClick={startSteps}>
              <TrendingUp className="h-3.5 w-3.5" aria-hidden="true" /> Step up the target over the weeks
            </button>
          )}
        </div>
        <Field label="Frequency" htmlFor={id('freq')}>
          <select id={id('freq')} className="input" value={f.frequency} onChange={set('frequency')}>
            {Object.entries(FREQ_LABEL).map(([v, l]) => <option key={v} value={v}>{l}</option>)}
          </select>
        </Field>
        <Field label="Status" htmlFor={id('basis')}>
          <select id={id('basis')} className="input" value={f.basis} onChange={set('basis')}>
            <option value="">Not set</option>
            {Object.entries(BASIS).map(([v, b]) => <option key={v} value={v}>{b.label}</option>)}
          </select>
        </Field>
        <Field label="Target basis" htmlFor={id('note')}>
          <input id={id('note')} className="input" dir="auto" maxLength={500} value={f.basis_note} onChange={set('basis_note')} placeholder="Where the target comes from" />
        </Field>
      </div>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn-secondary btn-sm" onClick={onDone} disabled={save.isPending}>Cancel</button>
        <button type="submit" className="btn-primary btn-sm" disabled={save.isPending}>
          {save.isPending ? 'Saving…' : item ? 'Save item' : 'Add item'}
        </button>
      </div>
    </form>
  );
}

function ScorecardDetails({ scorecard, onDone }) {
  const qc = useQueryClient();
  const [title, setTitle] = useState(scorecard.title);
  const [owner, setOwner] = useState(scorecard.owner_note || '');
  const save = useMutation({
    mutationFn: () => api.patch(`/scorecards/${scorecard.id}`, { title, owner_note: owner }),
    onSuccess: () => {
      toast.success('Scorecard saved');
      qc.invalidateQueries({ queryKey: ['scorecard', scorecard.id] });
      qc.invalidateQueries({ queryKey: ['scorecards'] });
      onDone();
    },
    onError: (err) => toast.error(errorText(err, 'Could not save')),
  });
  return (
    <form className="card space-y-3 p-4" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Department" htmlFor="sc-title">
          <input id="sc-title" className="input" required maxLength={120} value={title} onChange={(e) => setTitle(e.target.value)} />
        </Field>
        <Field label="Owner" htmlFor="sc-owner">
          <input id="sc-owner" className="input" maxLength={500} value={owner} onChange={(e) => setOwner(e.target.value)} />
        </Field>
      </div>
      <div className="flex justify-end gap-2">
        <button type="button" className="btn-secondary btn-sm" onClick={onDone} disabled={save.isPending}>Cancel</button>
        <button type="submit" className="btn-primary btn-sm" disabled={save.isPending || !title.trim()}>{save.isPending ? 'Saving…' : 'Save'}</button>
      </div>
    </form>
  );
}

function MergeRepeated({ scorecardId, repeated }) {
  const qc = useQueryClient();
  const merge = useMutation({
    mutationFn: () => api.post(`/scorecards/${scorecardId}/merge-repeated`).then((r) => r.data),
    onSuccess: (res) => {
      const n = res.merged.length;
      toast.success(`Merged into ${n} item${n === 1 ? '' : 's'}; weekly numbers moved with them`);
      qc.invalidateQueries({ queryKey: ['scorecard', scorecardId] });
      qc.invalidateQueries({ queryKey: ['scorecards'] });
    },
    onError: (err) => toast.error(errorText(err, 'Could not merge these items')),
  });
  return (
    <section className="card border-amber-200 bg-amber-50/60 p-4" aria-labelledby="repeated-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 max-w-2xl">
          <h2 id="repeated-title" className="inline-flex items-center gap-2 font-semibold text-gray-900">
            <Merge className="h-4 w-4 text-amber-700" aria-hidden="true" />
            {repeated.length} item{repeated.length === 1 ? ' is' : 's are'} listed more than once, only to change the target
          </h2>
          <p className="mt-1 text-sm text-gray-600">
            Merging keeps the first row with a target by week, and moves the weekly numbers already entered onto it. Scores stay the same.
          </p>
          <ul className="mt-2 space-y-1 text-sm text-gray-700">
            {repeated.map((r) => (
              <li key={r.item_no} dir="auto">
                <span className="tabular-nums text-gray-500">#{r.item_no}</span> {r.label}{' '}
                <span className="text-xs text-gray-500">(with {r.absorb.map((n) => `#${n}`).join(', ')})</span>
              </li>
            ))}
          </ul>
        </div>
        <button type="button" className="btn-primary btn-sm" disabled={merge.isPending} onClick={() => merge.mutate()}>
          {merge.isPending ? 'Merging…' : 'Merge them'}
        </button>
      </div>
    </section>
  );
}

function EditItems({ data }) {
  const qc = useQueryClient();
  const { scorecard, items } = data;
  const [open, setOpen] = useState(null); // item id, 'new:<section>' or 'new-section'
  const sections = useMemo(() => [...new Set(items.map((i) => i.section))], [items]);
  const remove = useMutation({
    mutationFn: (item) => api.delete(`/scorecards/${scorecard.id}/items/${item.id}`).then((r) => r.data),
    onSuccess: (res) => {
      toast.success(res.hidden ? 'Item removed; its past numbers are kept' : 'Item removed');
      qc.invalidateQueries({ queryKey: ['scorecard', scorecard.id] });
      qc.invalidateQueries({ queryKey: ['scorecards'] });
    },
    onError: (err) => toast.error(errorText(err, 'Could not remove this item')),
  });
  const close = () => setOpen(null);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm text-gray-500">
          Changes apply to every week, past ones included, and scores are worked out again. Importing this department’s Excel file again replaces these edits.
        </p>
        <button type="button" className="btn-primary btn-sm" onClick={() => setOpen('new-section')}>
          <ListChecks className="h-4 w-4" aria-hidden="true" /> Add item
        </button>
      </div>
      {data.repeated_items?.length ? <MergeRepeated scorecardId={scorecard.id} repeated={data.repeated_items} /> : null}
      {open === 'new-section' ? (
        <section className="card overflow-hidden p-0">
          <header className="border-b px-4 py-3"><h2 className="font-semibold text-gray-900">New item</h2></header>
          <ItemForm scorecardId={scorecard.id} weeks={scorecard.weeks} sections={sections} onDone={close} />
        </section>
      ) : null}
      {sections.map((sec) => {
        const list = items.filter((i) => i.section === sec);
        return (
          <section key={sec} className="card overflow-hidden p-0">
            <header className="flex items-center justify-between gap-3 border-b px-4 py-3">
              <h2 className="font-semibold text-gray-900" dir="auto">{sec}</h2>
              <span className="flex items-center gap-2">
                <CountPill n={list.length} />
                <button type="button" className="text-xs font-medium text-soul-blue hover:underline" onClick={() => setOpen(`new:${sec}`)}>Add to this section</button>
              </span>
            </header>
            <ul className="divide-y">
              {list.map((item) => (
                <li key={item.id}>
                  {open === item.id ? (
                    <ItemForm scorecardId={scorecard.id} weeks={scorecard.weeks} item={item} sections={sections} onDone={close} />
                  ) : (
                    <div className="flex items-start gap-3 px-4 py-3">
                      <div className="min-w-0 flex-1">
                        <div className="font-medium leading-snug text-gray-900" dir="auto">{item.label}</div>
                        <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-500">
                          {item.steps?.length ? (
                            <span className="inline-flex items-center gap-1 font-semibold text-soul-blue">
                              <TrendingUp className="h-3 w-3" aria-hidden="true" /> Target {stepsText(item)}
                            </span>
                          ) : (
                            <>
                              <span className="font-semibold text-soul-blue">
                                Target {item.target === null ? 'not set' : `${SIGN[item.direction]} ${fmtNumber(item.target)}`}
                              </span>
                              <span>Weeks {item.from_week}–{item.to_week}</span>
                            </>
                          )}
                          <span>Weight {item.steps?.length ? [...new Set(item.steps.map((x) => x.weight))].join(' → ') : item.weight}</span>
                          <span>{FREQ_LABEL[item.frequency]}</span>
                          {BASIS[item.basis] ? <span className={BASIS[item.basis].tone}>{BASIS[item.basis].label}</span> : null}
                        </div>
                      </div>
                      <div className="flex shrink-0 gap-1">
                        <button type="button" className="rounded-lg p-2 text-gray-500 hover:bg-soul-blue-50 hover:text-soul-blue" onClick={() => setOpen(item.id)} aria-label={`Edit ${item.label}`} title="Edit">
                          <Pencil className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          className="rounded-lg p-2 text-gray-500 hover:bg-rose-50 hover:text-rose-700"
                          disabled={remove.isPending}
                          onClick={() => window.confirm(`Remove "${item.label}" from this checklist? Numbers already entered for it are kept.`) && remove.mutate(item)}
                          aria-label={`Remove ${item.label}`}
                          title="Remove"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  )}
                </li>
              ))}
              {open === `new:${sec}` ? (
                <li><ItemForm scorecardId={scorecard.id} weeks={scorecard.weeks} section={sec} sections={sections} onDone={close} /></li>
              ) : null}
            </ul>
          </section>
        );
      })}
      {!items.length && open !== 'new-section' ? <EmptyState title="This checklist has no items" subtitle="Add the first item." /> : null}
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
                <td className="text-right tabular-nums" title={stepsText(item) || undefined}>
                  {item.steps?.length
                    ? <span className="whitespace-nowrap">{SIGN[item.direction]} {item.steps.map((x) => (x.target === null ? '—' : fmtNumber(x.target))).join(' → ')}</span>
                    : item.target === null ? '—' : `${SIGN[item.direction]} ${fmtNumber(item.target)}`}
                </td>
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

function ScorecardView({ id, staff, cards, onOpen, onBack }) {
  const qc = useQueryClient();
  const [week, setWeek] = useState(null);
  const [mode, setMode] = useState('week');
  const [editingDetails, setEditingDetails] = useState(false);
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

  const leave = (fn) => {
    if (changes && !window.confirm('You have numbers that are not saved. Leave without saving?')) return;
    fn();
  };
  const entered = w.due - w.missing;
  const dueDay = fmtDay(w.deadline.slice(0, 10), true).replace(/ \d{4}$/, '');

  return (
    <div className="space-y-5">
      {cards.length > 1 ? (
        <nav className="-mx-1 flex gap-1 overflow-x-auto px-1 pb-1 no-scrollbar" aria-label="Departments">
          {onBack ? (
            <button
              type="button"
              onClick={() => leave(onBack)}
              className="flex shrink-0 items-center gap-2 rounded-full border border-gray-200 bg-white px-4 py-2 text-sm font-semibold text-gray-600 transition-colors hover:border-soul-blue/40 hover:text-gray-900"
            >
              <LayoutGrid className="h-4 w-4" aria-hidden="true" /> All departments
            </button>
          ) : null}
          {cards.map((c) => {
            const active = c.id === scorecard.id;
            return (
              <button
                key={c.id}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => (active ? null : leave(() => onOpen(c.id)))}
                className={`shrink-0 rounded-full border px-4 py-2 text-sm font-semibold transition-colors ${
                  active
                    ? 'border-soul-blue bg-soul-blue text-white shadow-sm'
                    : 'border-gray-200 bg-white text-gray-600 hover:border-soul-blue/40 hover:text-gray-900'
                }`}
              >
                {c.title}
              </button>
            );
          })}
        </nav>
      ) : null}

      {editingDetails ? (
        <ScorecardDetails scorecard={scorecard} onDone={() => setEditingDetails(false)} />
      ) : (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-xl font-semibold text-gray-900">{scorecard.title}</h2>
            {scorecard.owner_note ? <p className="text-sm text-gray-500">{scorecard.owner_note}</p> : null}
          </div>
          <div className="flex flex-wrap gap-2">
            {data.can_manage ? (
              <button type="button" className="btn-secondary inline-flex items-center gap-1.5 text-sm" onClick={() => setEditingDetails(true)}>
                <Pencil className="h-3.5 w-3.5" aria-hidden="true" /> Rename
              </button>
            ) : null}
            <button type="button" className="btn-secondary inline-flex items-center gap-1.5 text-sm" onClick={exportFile}>
              <Download className="h-3.5 w-3.5" aria-hidden="true" /> Export Excel
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <div className="card p-4">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wide text-gray-500">Week</span>
            <CalendarClock className="h-4 w-4 text-gray-400" aria-hidden="true" />
          </div>
          <div className="mt-2 flex items-center gap-1.5">
            <button type="button" className="rounded-lg border border-gray-200 p-1 text-gray-600 hover:border-soul-blue/40 hover:text-soul-blue disabled:opacity-40" onClick={() => goWeek(data.week - 1)} disabled={data.week <= 1} aria-label="Previous week">
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="text-3xl font-bold tabular-nums text-gray-900">{data.week}</span>
            <span className="text-sm text-gray-500">of {scorecard.weeks}</span>
            <button type="button" className="rounded-lg border border-gray-200 p-1 text-gray-600 hover:border-soul-blue/40 hover:text-soul-blue disabled:opacity-40" onClick={() => goWeek(data.week + 1)} disabled={data.week >= scorecard.weeks} aria-label="Next week">
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-0.5 text-xs text-gray-500">
            {fmtDay(w.starts_on)} – {fmtDay(addDays(w.starts_on, 6))}
            {w.flag === 2 ? ' · quarter end' : w.flag === 1 ? ' · month end' : ''}
          </div>
          {scorecard.current_week && data.week !== scorecard.current_week ? (
            <button type="button" className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-soul-blue" onClick={() => goWeek(scorecard.current_week)}>
              Back to this week <ArrowRight className="h-3 w-3" aria-hidden="true" />
            </button>
          ) : null}
        </div>
        <Tile label="Score" icon={Gauge} sub={`Target ${LOW_SCORE}% or more`} bar={<Bar pct={w.score} tone={barTone(w.score)} />}>
          <span className={`text-3xl font-bold tabular-nums ${w.score == null ? 'text-gray-300' : scoreTone(w.score)}`}>{fmtScore(w.score)}</span>
        </Tile>
        <Tile label="Entered" icon={CheckCircle2} sub={w.missing ? `${w.missing} still missing` : w.due ? 'All numbers in' : 'Nothing due'}
          bar={w.due ? <Bar pct={(entered / w.due) * 100} tone={w.missing ? 'bg-amber-500' : 'bg-emerald-500'} /> : null}>
          <span className="text-3xl font-bold tabular-nums text-gray-900">{entered}</span>
          <span className="text-sm text-gray-500">of {w.due}</span>
        </Tile>
        <Tile label="Due" icon={ClipboardList} sub="Numbers for the week, by 5 PM">
          <span className="text-2xl font-bold text-gray-900">{dueDay}</span>
        </Tile>
      </div>

      {data.low_weeks.length && data.low_weeks.some((x) => x >= scorecard.current_week - 1) ? (
        <p className="flex items-start gap-2 rounded-xl bg-rose-50 px-4 py-3 text-sm text-rose-800" role="status">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          Below {LOW_SCORE}% two weeks running. Write the correction plan (cause, action, date) and share it with HR.
        </p>
      ) : null}

      {data.can_manage ? <Members scorecard={scorecard} staff={staff} /> : null}

      <div className="flex gap-1 overflow-x-auto rounded-xl bg-gray-100 p-1 no-scrollbar sm:w-fit" role="tablist" aria-label="View">
        {[{ id: 'week', label: 'This week’s numbers', icon: ListChecks }, { id: 'all', label: 'All weeks', icon: Table2 }, data.can_manage ? { id: 'edit', label: 'Edit items', icon: Pencil } : null].filter(Boolean).map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={mode === t.id}
              onClick={() => setMode(t.id)}
              className={`flex shrink-0 items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition-colors ${
                mode === t.id ? 'bg-white text-soul-blue shadow-sm' : 'text-gray-600 hover:bg-white/60 hover:text-gray-900'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {t.label}
            </button>
          );
        })}
      </div>

      {mode === 'week' ? (
        <>
          {!data.week_open ? (
            <p className="rounded-xl bg-gray-100 px-4 py-3 text-sm text-gray-600">This week starts on {fmtDay(w.starts_on, true)}. Numbers can be entered from then.</p>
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
      ) : mode === 'edit' && data.can_manage ? (
        <EditItems data={data} />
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

/** "My day": the department checklists this person enters numbers for. */
export function MyChecklists({ cards, onOpen }) {
  if (!cards.length) return null;
  return (
    <section aria-labelledby="my-checklists-title" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="my-checklists-title" className="inline-flex items-center gap-2 font-semibold text-gray-900">
          <ClipboardList className="h-4 w-4 text-gray-400" aria-hidden="true" /> My department checklist{cards.length === 1 ? '' : 's'}
        </h2>
        <p className="text-xs text-gray-500">Numbers for the week are due Thursday 5 PM.</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {cards.map((c) => <DepartmentCard key={c.id} card={c} onOpen={onOpen} />)}
      </div>
    </section>
  );
}

export default function DepartmentScorecards({ initialOpenId = null }) {
  const { data, isLoading, error } = useScorecardList();
  const [openId, setOpenId] = useState(initialOpenId);
  if (isLoading) return <LoadingSpinner />;
  if (error) return <EmptyState title={errorText(error, 'Could not load the department scorecards')} />;

  const single = !data.can_manage && data.scorecards.length === 1 ? data.scorecards[0].id : null;
  const current = openId || single;
  if (!data.can_manage && !data.scorecards.length) {
    return <EmptyState title="No department scorecard yet" subtitle="HR has not added you to a department scorecard." />;
  }

  if (current) {
    return (
      <ScorecardView
        key={current}
        id={current}
        staff={data.staff}
        cards={data.scorecards}
        onOpen={setOpenId}
        onBack={single ? null : () => setOpenId(null)}
      />
    );
  }
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-2xl text-sm text-gray-500">
          Each department enters its numbers for the week by Thursday 5 PM. A department scores the share of its weighted items that met
          their target; below {LOW_SCORE}% two weeks running needs a correction plan.
        </p>
        {data.can_manage ? <ImportButton /> : null}
      </div>
      {data.can_manage ? (
        <Overview data={data} onOpen={setOpenId} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {data.scorecards.map((c) => <DepartmentCard key={c.id} card={c} onOpen={setOpenId} />)}
        </div>
      )}
    </div>
  );
}
