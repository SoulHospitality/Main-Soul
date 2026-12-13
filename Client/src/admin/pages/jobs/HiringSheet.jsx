import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, FileText, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import * as XLSX from 'xlsx';
import api from '../../api/axios';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import LoadingSpinner from '../../components/ui/LoadingSpinner';
import SearchFilter from '../../components/ui/SearchFilter';

/**
 * Phone Screening (was "Hiring sheet"): every careers-page applicant lands here automatically; HR adds headhunted candidates
 * and fills in status, feedback and dates. The figures at the top are worked out on the server.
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
};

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

/** A sheet cell that saves when you leave it (only if the value changed). */
export function Cell({ value, onSave, type = 'text', className = '', placeholder = '', label, multiline = false, list }) {
  const [draft, setDraft] = useState(null);
  const shown = draft ?? (value ?? '');
  const props = {
    value: shown,
    placeholder,
    list,
    'aria-label': label,
    title: shown ? String(shown) : label,
    onChange: (e) => setDraft(e.target.value),
    onBlur: () => {
      if (draft !== null && String(draft) !== String(value ?? '')) onSave(draft);
      setDraft(null);
    },
    onKeyDown: (e) => {
      if (e.key === 'Enter' && !(multiline && e.shiftKey)) {
        e.preventDefault();
        e.currentTarget.blur();
      }
      if (e.key === 'Escape') {
        setDraft(null);
        e.currentTarget.blur();
      }
    },
    className: `block w-full min-w-0 ${multiline ? '' : 'truncate'} [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none rounded-md border border-transparent bg-transparent px-1.5 py-0.5 text-sm placeholder:text-slate-300 hover:border-slate-200 focus:border-soul-blue focus:bg-white focus:outline-none ${className}`,
  };
  if (multiline) return <textarea rows={3} {...props} className={`${props.className} resize-none`} />;
  return <input type={type} {...props} />;
}

export default function HiringSheet({ jobs = [] }) {
  const qc = useQueryClient();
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
    const text = [r.full_name, r.email, r.current_title, r.department, r.company, r.job_title, r.feedback].join(' ').toLowerCase();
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
      Source: SOURCE_LABEL[r.source] || r.source,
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
          {filtered.length} of {rows.length} candidates · click any value to edit it; it saves when you click away
        </p>
        <div className="flex gap-2">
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

      {/* Fits the page: related fields share a column (stacked), every field still edits in place. */}
      <div className="table-wrapper">
        <table className="table w-full table-fixed text-sm [&_td]:!px-1.5 [&_td]:!py-2 [&_th]:!px-2">
          <colgroup>
            <col className="w-[11%]" />
            <col className="w-[18%]" />
            <col className="w-[14%]" />
            <col className="w-[10%]" />
            <col className="w-[12%]" />
            <col className="w-[10%]" />
            <col className="w-[10%]" />
            <col className="w-[11%]" />
            <col className="w-[4%]" />
          </colgroup>
          <thead>
            <tr>
              <th>Date</th>
              <th>Candidate</th>
              <th>Current role</th>
              <th>Department</th>
              <th className="!text-right" title="Monthly, EGP">Salary</th>
              <th>Source</th>
              <th>HR status</th>
              <th>Feedback</th>
              <th>CV</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-10 text-center text-slate-400">
                  {rows.length ? 'No candidates match these filters.' : 'No candidates yet. Applicants from the careers page appear here, or add one.'}
                </td>
              </tr>
            ) : (
              filtered.map((r) => (
                <tr key={r.id} className="align-top">
                  <td><Cell type="date" label="Date" value={r.sheet_date} onSave={set(r.id, 'sheet_date')} className="!px-0.5 text-xs tabular-nums" /></td>
                  <td>
                    <Cell label="Candidate name" value={r.full_name} onSave={set(r.id, 'full_name')} className="font-medium text-slate-900" />
                    <Cell type="tel" label="Phone number" value={r.phone} onSave={set(r.id, 'phone')} placeholder="Phone" className="text-xs text-slate-600" />
                    <Cell type="email" label="Email" value={r.email} onSave={set(r.id, 'email')} placeholder="Email" className="text-xs text-slate-600" />
                    {r.job_title ? <p className="truncate px-1.5 text-[11px] text-slate-400" title={r.job_title}>for {r.job_title}</p> : null}
                  </td>
                  <td>
                    <Cell label="Current title" value={r.current_title} onSave={set(r.id, 'current_title')} placeholder="Title" />
                    <Cell label="Company" value={r.company} onSave={set(r.id, 'company')} placeholder="Company" className="text-xs text-slate-600" />
                  </td>
                  <td><Cell label="Department" value={r.department} onSave={set(r.id, 'department')} className="text-xs" /></td>
                  <td>
                    <div className="flex items-center gap-1">
                      <span className="w-8 shrink-0 text-[10px] text-slate-400">Now</span>
                      <Cell type="number" label="Current salary" value={r.current_salary} onSave={set(r.id, 'current_salary')} className="!px-0.5 text-right text-xs tabular-nums text-slate-600" />
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="w-8 shrink-0 text-[10px] text-slate-400">Wants</span>
                      <Cell type="number" label="Expected salary" value={r.expected_salary} onSave={set(r.id, 'expected_salary')} className="!px-0.5 text-right text-xs font-semibold tabular-nums text-slate-900" />
                    </div>
                  </td>
                  <td>
                    <select
                      className="w-full appearance-none truncate rounded-md border border-transparent bg-transparent px-1 py-1 text-xs hover:border-slate-200"
                      value={r.source}
                      onChange={(e) => set(r.id, 'source')(e.target.value)}
                      aria-label={`Source for ${r.full_name}`}
                    >
                      <option value="website">Website</option>
                      <option value="headhunted">Headhunted</option>
                    </select>
                  </td>
                  <td>
                    <select
                      className={`w-full appearance-none rounded-full border px-1 py-1 text-center text-xs font-semibold ${STATUS_CLASS[r.hr_status] || ''}`}
                      value={r.hr_status}
                      onChange={(e) => set(r.id, 'hr_status')(e.target.value)}
                      aria-label={`HR status for ${r.full_name}`}
                    >
                      {HR_STATUSES.map((st) => (
                        <option key={st} value={st}>{st}</option>
                      ))}
                    </select>
                  </td>
                  <td><Cell multiline label="Feedback" value={r.feedback} onSave={set(r.id, 'feedback')} placeholder="Add feedback" className="text-xs" /></td>
                  <td>
                    <div className="flex flex-col items-start gap-2">
                      {r.resume_url ? (
                        <a href={r.resume_url} target="_blank" rel="noreferrer" className="text-soul-blue hover:text-soul-blue/70" title="Open CV" aria-label={`Open ${r.full_name}'s CV`}>
                          <FileText className="h-4 w-4" />
                        </a>
                      ) : (
                        <span className="text-slate-300" title="No CV">—</span>
                      )}
                      <button type="button" className="rounded text-slate-400 hover:text-red-600" onClick={() => setToDelete(r)} aria-label={`Remove ${r.full_name}`} title="Remove">
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            )}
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
