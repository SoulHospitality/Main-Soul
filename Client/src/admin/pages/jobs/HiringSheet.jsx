import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileText, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import * as XLSX from 'xlsx';
import api from '../../api/axios';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import LoadingSpinner from '../../components/ui/LoadingSpinner';
import SearchFilter from '../../components/ui/SearchFilter';
import { useAuth } from '../../context/AuthContext';
import { Cell, ImportWorkbookButton, NewRowInput, PickerCell, SHEET_TABLE, TD, TH } from './SheetGrid';
import { SOURCES, TITLES } from './HiringSchedule';

/**
 * Phone Screening (was "Hiring sheet"): every careers-page applicant lands here automatically; HR adds headhunted candidates
 * and fills in status, feedback and dates. Laid out like the Hiring Schedule (HR's Excel look) and fits the screen. The figures at the top are worked out on the server.
 */

const HR_STATUSES = ['Pending', 'Accepted', 'Rejected'];
const STATUS_CLASS = {
  Pending: 'bg-amber-50 text-amber-800 border-amber-200',
  Accepted: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  Rejected: 'bg-red-50 text-red-800 border-red-200',
};
const SOURCE_LABEL = { website: 'Website', headhunted: 'Headhunted' };
const EMPTY_NEW = {
  full_name: '', phone: '', email: '', current_title: '', department: '', company: '',
  current_salary: '', expected_salary: '', hr_status: 'Pending', source: 'headhunted', feedback: '', sheet_date: '',
  hr_name: '', source_channel: '',
};

// Percentage widths, so the sheet fits the screen (same look as the Hiring Schedule).
const SHEET_COLS = [
  ['#', '#', 'w-[3%]'],
  ['date', 'Date', 'w-[7.5%]'],
  ['hr', 'HR', 'w-[5%]'],
  ['name', 'Name', 'w-[10.5%]'],
  ['title', 'Title', 'w-[8.5%]'],
  ['phone', 'Phone Number', 'w-[8.5%]'],
  ['email', 'Email', 'w-[8%]'],
  ['company', 'Company', 'w-[6.5%]'],
  ['department', 'Department', 'w-[6.5%]'],
  ['channel', 'Source Channel', 'w-[7%]'],
  ['now', 'Salary now', 'w-[5.5%]', 'Current salary, EGP a month'],
  ['wants', 'Salary wants', 'w-[5.5%]', 'Expected salary, EGP a month'],
  ['status', 'HR status', 'w-[7%]'],
  ['feedback', 'Feedback', 'w-[8%]'],
  ['cv', 'CV', 'w-[3%]'],
];

const egp = (n) => (n == null || n === '' ? '—' : `EGP ${Math.round(Number(n)).toLocaleString('en-US')}`);
const people = (n) => `${n} ${n === 1 ? 'person' : 'people'}`;
const pctText = (n) => (n == null ? '—' : `${n}%`);
const monthLabel = (m) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

function Tile({ label, value, note, tone = 'slate' }) {
  const tones = {
    slate: 'border-slate-200 bg-white',
    green: 'border-emerald-200 bg-emerald-50/60',
    red: 'border-red-200 bg-red-50/60',
    amber: 'border-amber-200 bg-amber-50/60',
  };
  return (
    <div className={`rounded-2xl border p-4 shadow-sm ${tones[tone]}`}>
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">{label}</p>
      <p className="mt-1.5 text-2xl font-bold tabular-nums text-[#283f5e]">{value}</p>
      {note ? <p className="mt-1 text-xs text-slate-500">{note}</p> : null}
    </div>
  );
}

/** One measure, one hue: a thin bar per row with the numbers written beside it (no colour-only meaning). */
function BarList({ title, rows, empty }) {
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-500">{title}</p>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-slate-400">{empty}</p>
      ) : (
        <ul className="mt-3 space-y-2.5">
          {rows.map((r) => (
            <li key={r.key} title={`${r.label}: ${r.count} candidate${r.count === 1 ? '' : 's'}, ${r.accepted} accepted`}>
              <div className="flex items-baseline justify-between gap-3 text-xs">
                <span className="truncate font-medium text-slate-700">{r.label}</span>
                <span className="shrink-0 tabular-nums text-slate-500">
                  {r.count} · {r.accepted} accepted
                </span>
              </div>
              <div className="mt-1 h-1.5 rounded-full bg-slate-100">
                <div className="h-1.5 rounded-full bg-[#283f5e]" style={{ width: `${(r.count / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Summary({ s }) {
  if (!s) return null;
  const web = s.sources.website;
  const hunt = s.sources.headhunted;
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Candidates" value={s.total} note={`${web.count} applied · ${hunt.count} headhunted`} />
        <Tile tone="green" label="Accepted" value={pctText(s.acceptedPct)} note={`${people(s.status.Accepted)}${s.decidedAcceptancePct != null ? ` · ${s.decidedAcceptancePct}% of decided` : ''}`} />
        <Tile tone="red" label="Rejected" value={pctText(s.rejectedPct)} note={people(s.status.Rejected)} />
        <Tile tone="amber" label="Pending" value={pctText(s.pendingPct)} note={people(s.status.Pending)} />
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Tile label="Applied on website" value={pctText(web.pct)} note={`${people(web.count)} · ${web.acceptancePct}% accepted`} />
        <Tile label="Headhunted by HR" value={pctText(hunt.pct)} note={`${people(hunt.count)} · ${hunt.acceptancePct}% accepted`} />
        <Tile label="Avg current salary" value={egp(s.avgCurrentSalary)} note="a month" />
        <Tile
          label="Avg expected salary"
          value={egp(s.avgExpectedSalary)}
          note={s.avgRaisePct != null ? `${s.avgRaisePct > 0 ? '+' : ''}${s.avgRaisePct}% on current, on average` : 'a month'}
        />
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <BarList
          title="By department"
          rows={s.departments.map((d) => ({ key: d.department, label: d.department, count: d.count, accepted: d.accepted }))}
          empty="No candidates yet."
        />
        <BarList
          title="By month"
          rows={[...s.months].reverse().slice(0, 8).map((m) => ({ key: m.month, label: monthLabel(m.month), count: m.count, accepted: m.accepted }))}
          empty="No candidates yet."
        />
      </div>
    </div>
  );
}

export default function HiringSheet({ jobs = [] }) {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [search, setSearch] = useState('');
  const [dept, setDept] = useState('');
  const [status, setStatus] = useState('');
  const [source, setSource] = useState('');
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState(EMPTY_NEW);
  const [cv, setCv] = useState(null);
  const [toDelete, setToDelete] = useState(null);

  const { data, isLoading } = useQuery({
    queryKey: ['hiring-sheet'],
    queryFn: () => api.get('/recruitment/sheet').then((r) => r.data),
  });
  const rows = useMemo(() => data?.items ?? [], [data]);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['hiring-sheet'] });
    qc.invalidateQueries({ queryKey: ['recruitment-summary'] });
    qc.invalidateQueries({ queryKey: ['recruitment-applications'] });
  };

  const save = useMutation({
    mutationFn: ({ id, patch }) => api.patch(`/recruitment/sheet/${id}`, patch).then((r) => r.data),
    onSuccess: refresh,
    onError: (err) => {
      toast.error(err.response?.data?.error || 'Could not save');
      refresh();
    },
  });

  const add = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      for (const [k, v] of Object.entries(draft)) if (String(v).trim() !== '') fd.append(k, String(v).trim());
      if (cv) fd.append('cv', cv);
      return api.post('/recruitment/sheet', fd).then((r) => r.data);
    },
    onSuccess: () => {
      toast.success('Candidate added');
      setDraft(EMPTY_NEW);
      setCv(null);
      setAdding(false);
      refresh();
    },
    onError: (err) => toast.error(err.response?.data?.error || 'Could not add the candidate'),
  });

  // The empty last row: a name is enough; HR is you, the date is today.
  const quickAdd = useMutation({
    mutationFn: (full_name) => {
      const fd = new FormData();
      fd.append('full_name', full_name);
      fd.append('source', 'headhunted');
      fd.append('sheet_date', new Date().toLocaleDateString('en-CA'));
      const me = (user?.full_name || '').split(' ')[0];
      if (me) fd.append('hr_name', me);
      return api.post('/recruitment/sheet', fd).then((r) => r.data);
    },
    onSuccess: refresh,
    onError: (err) => toast.error(err.response?.data?.error || 'Could not add the candidate'),
  });

  const remove = useMutation({
    mutationFn: (id) => api.delete(`/recruitment/applications/${id}`),
    onSuccess: () => {
      toast.success('Candidate removed');
      setToDelete(null);
      refresh();
    },
    onError: (err) => toast.error(err.response?.data?.error || 'Could not remove'),
  });

  const departments = useMemo(
    () => [...new Set([...rows.map((r) => r.department), ...jobs.map((j) => j.department || j.title)].filter(Boolean))].sort(),
    [rows, jobs]
  );

  const filtered = rows.filter((r) => {
    if (dept && r.department !== dept) return false;
    if (status && r.hr_status !== status) return false;
    if (source && r.source !== source) return false;
    const term = search.trim().toLowerCase();
    if (!term) return true;
    const digits = term.replace(/\D/g, '');
    const text = [r.full_name, r.email, r.current_title, r.department, r.company, r.job_title, r.feedback, r.hr_name, r.source_channel].join(' ').toLowerCase();
    return text.includes(term) || (digits.length >= 4 && String(r.phone || '').replace(/\D/g, '').includes(digits));
  });

  const set = (id, field) => (value) => save.mutate({ id, patch: { [field]: value } });

  const exportExcel = () => {
    const sheet = filtered.map((r) => ({
      Date: r.sheet_date || '',
      'Candidate name': r.full_name || '',
      'Phone number': r.phone || '',
      Email: r.email || '',
      'Current title': r.current_title || '',
      Department: r.department || '',
      Company: r.company || '',
      'Current salary': r.current_salary ?? '',
      'Expected salary': r.expected_salary ?? '',
      HR: r.hr_name || '',
      'Source channel': r.source_channel || SOURCE_LABEL[r.source] || r.source,
      'HR status': r.hr_status,
      Feedback: r.feedback || '',
      CV: r.resume_url || '',
      'Job post': r.job_title || '',
    }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(sheet), 'Phone Screening');
    XLSX.writeFile(wb, `phone_screening_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  if (isLoading) return <LoadingSpinner />;

  const field = (k, props = {}) => (
    <input className="input" value={draft[k]} onChange={(e) => setDraft((d) => ({ ...d, [k]: e.target.value }))} {...props} />
  );

  return (
    <div className="space-y-5">
      <Summary s={data?.summary} />

      <SearchFilter value={search} onChange={setSearch} placeholder="Search name, phone, title, company, feedback…">
        <select className="input w-44" value={dept} onChange={(e) => setDept(e.target.value)}>
          <option value="">All departments</option>
          {departments.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
        <select className="input w-36" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All statuses</option>
          {HR_STATUSES.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>
        <select className="input w-36" value={source} onChange={(e) => setSource(e.target.value)}>
          <option value="">All sources</option>
          <option value="website">Website</option>
          <option value="headhunted">Headhunted</option>
        </select>
      </SearchFilter>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">
          {filtered.length} of {rows.length} candidates · click any cell to edit it; it saves when you click away
        </p>
        <div className="flex gap-2">
          <ImportWorkbookButton />
          <button type="button" className="btn-secondary" onClick={exportExcel} disabled={!filtered.length}>
            <Download className="h-4 w-4" />
            Export Excel
          </button>
          <button type="button" className="btn-primary" onClick={() => setAdding((v) => !v)}>
            <Plus className="h-4 w-4" />
            Add candidate
          </button>
        </div>
      </div>

      {adding ? (
        <form
          className="rounded-2xl border border-soul-line bg-white p-4 shadow-sm"
          onSubmit={(e) => {
            e.preventDefault();
            add.mutate();
          }}
        >
          <p className="mb-3 font-semibold text-soul-blue">New candidate</p>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <label className="text-xs text-slate-500">Candidate name *{field('full_name', { required: true })}</label>
            <label className="text-xs text-slate-500">Phone number{field('phone', { type: 'tel' })}</label>
            <label className="text-xs text-slate-500">Email{field('email', { type: 'email' })}</label>
            <label className="text-xs text-slate-500">Current title{field('current_title')}</label>
            <label className="text-xs text-slate-500">
              Department
              <input className="input" list="hiring-departments" value={draft.department} onChange={(e) => setDraft((d) => ({ ...d, department: e.target.value }))} />
              <datalist id="hiring-departments">
                {departments.map((d) => (
                  <option key={d} value={d} />
                ))}
              </datalist>
            </label>
            <label className="text-xs text-slate-500">Company{field('company')}</label>
            <label className="text-xs text-slate-500">HR{field('hr_name')}</label>
            <label className="text-xs text-slate-500">Source channel{field('source_channel', { list: 'schedule-sources' })}</label>
            <label className="text-xs text-slate-500">Current salary (EGP){field('current_salary', { type: 'number', min: 0 })}</label>
            <label className="text-xs text-slate-500">Expected salary (EGP){field('expected_salary', { type: 'number', min: 0 })}</label>
            <label className="text-xs text-slate-500">
              Source
              <select className="input" value={draft.source} onChange={(e) => setDraft((d) => ({ ...d, source: e.target.value }))}>
                <option value="headhunted">Headhunted</option>
                <option value="website">Website</option>
              </select>
            </label>
            <label className="text-xs text-slate-500">
              HR status
              <select className="input" value={draft.hr_status} onChange={(e) => setDraft((d) => ({ ...d, hr_status: e.target.value }))}>
                {HR_STATUSES.map((s) => (
                  <option key={s} value={s}>{s}</option>
                ))}
              </select>
            </label>
            <label className="text-xs text-slate-500">Date{field('sheet_date', { type: 'date' })}</label>
            <label className="text-xs text-slate-500">
              CV (optional)
              <input className="input" type="file" accept=".pdf,.doc,.docx" onChange={(e) => setCv(e.target.files?.[0] || null)} />
            </label>
            <label className="text-xs text-slate-500 sm:col-span-2 lg:col-span-4">Feedback{field('feedback')}</label>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setAdding(false)}>Cancel</button>
            <button type="submit" className="btn-primary" disabled={add.isPending}>
              {add.isPending ? 'Adding…' : 'Add to sheet'}
            </button>
          </div>
        </form>
      ) : null}

      <datalist id="schedule-titles">{TITLES.map((t) => <option key={t} value={t} />)}</datalist>
      <datalist id="schedule-sources">{SOURCES.map((x) => <option key={x} value={x} />)}</datalist>
      <datalist id="hiring-departments-cells">{departments.map((d) => <option key={d} value={d} />)}</datalist>

      {/* Same look as the Hiring Schedule: purple header, gridlines, fits the screen. */}
      <div className="overflow-hidden rounded-lg border border-slate-300 bg-white shadow-sm">
        <table className={SHEET_TABLE}>
          <colgroup>
            {SHEET_COLS.map(([k, , w]) => <col key={k} className={w} />)}
          </colgroup>
          <thead>
            <tr>
              {SHEET_COLS.map(([k, label, , hint]) => <th key={k} className={TH} title={hint}>{label}</th>)}
            </tr>
          </thead>
          <tbody className="text-center">
            {filtered.map((r, i) => (
              <tr key={r.id} className="hover:bg-violet-50/40">
                <td className={`${TD} bg-slate-50 tabular-nums text-slate-500`}>{i + 1}</td>
                <td className={TD}><PickerCell label="Date" value={r.sheet_date} onSave={set(r.id, 'sheet_date')} /></td>
                <td className={TD}><Cell label="HR" value={r.hr_name} onSave={set(r.id, 'hr_name')} className="text-center" /></td>
                <td className={TD}>
                  <Cell label="Name" value={r.full_name} onSave={set(r.id, 'full_name')} className="text-center font-medium text-slate-900" />
                </td>
                <td className={TD}><Cell label="Title" value={r.current_title} onSave={set(r.id, 'current_title')} list="schedule-titles" placeholder={r.job_title ? `for ${r.job_title}` : ''} className="text-center" /></td>
                <td className={TD}><Cell type="tel" label="Phone number" value={r.phone} onSave={set(r.id, 'phone')} className="text-center tabular-nums" /></td>
                <td className={TD}><Cell type="email" label="Email" value={r.email} onSave={set(r.id, 'email')} className="text-center" /></td>
                <td className={TD}><Cell label="Company" value={r.company} onSave={set(r.id, 'company')} className="text-center" /></td>
                <td className={TD}><Cell label="Department" value={r.department} onSave={set(r.id, 'department')} list="hiring-departments-cells" className="text-center" /></td>
                <td className={TD}>
                  <Cell label="Source channel" value={r.source_channel} onSave={set(r.id, 'source_channel')} list="schedule-sources" placeholder={SOURCE_LABEL[r.source] || ''} className="text-center" />
                </td>
                <td className={TD}><Cell type="number" label="Current salary" value={r.current_salary} onSave={set(r.id, 'current_salary')} className="text-center tabular-nums text-slate-600" /></td>
                <td className={TD}><Cell type="number" label="Expected salary" value={r.expected_salary} onSave={set(r.id, 'expected_salary')} className="text-center font-semibold tabular-nums" /></td>
                <td className={TD}>
                  <select
                    className={`w-full appearance-none rounded-full border px-0.5 py-0.5 text-center text-[11px] font-semibold ${STATUS_CLASS[r.hr_status] || ''}`}
                    value={r.hr_status}
                    onChange={(e) => set(r.id, 'hr_status')(e.target.value)}
                    aria-label={`HR status for ${r.full_name}`}
                  >
                    {HR_STATUSES.map((st) => <option key={st} value={st}>{st}</option>)}
                  </select>
                </td>
                <td className={TD}><Cell label="Feedback" value={r.feedback} onSave={set(r.id, 'feedback')} placeholder="—" className="text-center" /></td>
                <td className={TD}>
                  <div className="flex items-center justify-center gap-1">
                    {r.resume_url ? (
                      <a href={r.resume_url} target="_blank" rel="noreferrer" className="text-soul-blue hover:text-soul-blue/70" title="Open CV" aria-label={`Open ${r.full_name}'s CV`}>
                        <FileText className="h-3.5 w-3.5" />
                      </a>
                    ) : null}
                    <button type="button" className="rounded text-slate-400 hover:text-red-600" onClick={() => setToDelete(r)} aria-label={`Remove ${r.full_name}`} title="Remove">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
            {filtered.length === 0 && rows.length > 0 ? (
              <tr>
                <td colSpan={SHEET_COLS.length} className={`${TD} py-6 text-slate-400`}>No candidates match these filters.</td>
              </tr>
            ) : null}
            {/* The empty row at the bottom, as in Excel: type a name to add someone. */}
            <tr>
              <td className={`${TD} bg-slate-50 text-slate-400`}>{filtered.length + 1}</td>
              <td className={`${TD} text-left text-[11px] text-slate-400`} colSpan={2}>
                <span className="px-1">New row: today, HR you</span>
              </td>
              <td className={TD}>
                <NewRowInput busy={quickAdd.isPending} onAdd={(name, done) => quickAdd.mutate(name, { onSuccess: done })} />
              </td>
              <td className={TD} colSpan={SHEET_COLS.length - 4} />
            </tr>
          </tbody>
        </table>
      </div>

      <ConfirmDialog
        open={Boolean(toDelete)}
        onClose={() => setToDelete(null)}
        onConfirm={() => remove.mutate(toDelete.id)}
        title="Remove candidate"
        message={toDelete ? `Remove ${toDelete.full_name} from phone screening? This can't be undone.` : ''}
        confirmText="Remove"
        danger
        loading={remove.isPending}
      />
    </div>
  );
}
