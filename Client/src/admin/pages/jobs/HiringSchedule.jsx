import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Download, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/axios';
import { useAuth } from '../../context/AuthContext';
import ConfirmDialog from '../../components/ui/ConfirmDialog';
import LoadingSpinner from '../../components/ui/LoadingSpinner';
import SearchFilter from '../../components/ui/SearchFilter';
import { Cell } from './HiringSheet';

/**
 * Hiring schedule: HR's interview sheet, month by month, laid out like their Excel file
 * (purple header, gridlines, one tab per month). Every cell edits in place; Export gives the same look in Excel.
 */

const FEEDBACK = ['accepted', 'rejected', 'no show', 'not interested', 'no answer', 'move meeting', 'cancel meeting', 'waiting list', 'good'];
const FEEDBACK_CLASS = {
  accepted: 'text-emerald-700',
  good: 'text-emerald-700',
  rejected: 'text-red-700',
  'not interested': 'text-red-700',
  'no show': 'text-amber-700',
  'no answer': 'text-amber-700',
};
const TITLES = [
  'Marketing', 'Reservation Agent', 'Acquisition Agent', 'Reservation Supervisor', 'Operation', 'Finance manager',
  'accountant', 'E-commerce', 'T.L', 'Sales resale', 'Sales primary', 'office boy',
];
const SOURCES = ['Facebook', 'Linkedin', 'Connection', 'Referrals', 'head Hunt', "old cv's", 'Website'];

// Column widths follow the Excel sheet.
const COLS = [
  { key: '#', label: '#', w: 'w-10' },
  { key: 'calling_date', label: 'Calling date', w: 'w-[118px]' },
  { key: 'interview_date', label: 'Interview Date', w: 'w-[118px]' },
  { key: 'interview_time', label: 'Time', w: 'w-[84px]' },
  { key: 'second_interview', label: 'Second interview', w: 'w-[120px]' },
  { key: 'hr_name', label: 'HR', w: 'w-[84px]' },
  { key: 'full_name', label: 'Name', w: 'w-[150px]' },
  { key: 'title', label: 'Title', w: 'w-[150px]' },
  { key: 'phone', label: 'Phone Number', w: 'w-[130px]' },
  { key: 'source', label: 'Source Channel', w: 'w-[112px]' },
  { key: 'feedback', label: 'Feedback', w: 'w-[122px]' },
  { key: 'comment', label: 'comment', w: 'w-[200px]' },
  { key: 'salary', label: 'Salary', w: 'w-[92px]' },
  { key: 'hiring_date', label: 'Hiring date', w: 'w-[118px]' },
  { key: 'del', label: '', w: 'w-8' },
];

const thisMonth = () => new Date().toLocaleDateString('en-CA').slice(0, 7);
const today = () => new Date().toLocaleDateString('en-CA');
const monthLabel = (m) => new Date(`${m}-01T12:00:00Z`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });

export default function HiringSchedule() {
  const qc = useQueryClient();
  const { user } = useAuth();
  const [month, setMonth] = useState(thisMonth());
  const [search, setSearch] = useState('');
  const [newName, setNewName] = useState('');
  const [toDelete, setToDelete] = useState(null);
  const [exporting, setExporting] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['hiring-schedule'],
    queryFn: () => api.get('/recruitment/schedule').then((r) => r.data),
  });
  const rows = useMemo(() => data?.items ?? [], [data]);
  const refresh = () => qc.invalidateQueries({ queryKey: ['hiring-schedule'] });

  const save = useMutation({
    mutationFn: ({ id, patch }) => api.patch(`/recruitment/schedule/${id}`, patch).then((r) => r.data),
    onSuccess: refresh,
    onError: (err) => {
      toast.error(err.response?.data?.error || 'Could not save');
      refresh();
    },
  });

  const add = useMutation({
    mutationFn: (full_name) =>
      api
        .post('/recruitment/schedule', { full_name, calling_date: today(), hr_name: (user?.full_name || '').split(' ')[0] })
        .then((r) => r.data),
    onSuccess: (row) => {
      setNewName('');
      setMonth(row.month);
      refresh();
    },
    onError: (err) => toast.error(err.response?.data?.error || 'Could not add the row'),
  });

  const remove = useMutation({
    mutationFn: (id) => api.delete(`/recruitment/schedule/${id}`),
    onSuccess: () => {
      toast.success('Row removed');
      setToDelete(null);
      refresh();
    },
    onError: (err) => toast.error(err.response?.data?.error || 'Could not remove'),
  });

  const months = useMemo(() => [...new Set([...rows.map((r) => r.month), thisMonth()].filter(Boolean))].sort(), [rows]);

  const term = search.trim().toLowerCase();
  const shown = rows.filter((r) => {
    if (month && r.month !== month) return false;
    if (!term) return true;
    const digits = term.replace(/\D/g, '');
    const text = [r.full_name, r.title, r.hr_name, r.source, r.feedback, r.comment].join(' ').toLowerCase();
    return text.includes(term) || (digits.length >= 4 && String(r.phone || '').replace(/\D/g, '').includes(digits));
  });

  const counts = FEEDBACK.reduce((acc, f) => ({ ...acc, [f]: shown.filter((r) => r.feedback === f).length }), {});
  const hired = shown.filter((r) => r.hiring_date).length;

  const set = (id, field) => (value) => save.mutate({ id, patch: { [field]: value } });

  const exportExcel = async () => {
    setExporting(true);
    try {
      const res = await api.get('/recruitment/schedule/export', { params: month ? { month } : {}, responseType: 'blob' });
      const url = URL.createObjectURL(res.data);
      const a = document.createElement('a');
      a.href = url;
      a.download = `hiring_schedule_${month || 'all'}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error('Could not export');
    } finally {
      setExporting(false);
    }
  };

  if (isLoading) return <LoadingSpinner />;

  const td = 'border border-slate-300 px-0.5 py-0.5 align-middle';

  return (
    <div className="space-y-4">
      <datalist id="schedule-titles">{TITLES.map((t) => <option key={t} value={t} />)}</datalist>
      <datalist id="schedule-sources">{SOURCES.map((s) => <option key={s} value={s} />)}</datalist>

      <SearchFilter value={search} onChange={setSearch} placeholder="Search name, phone, title, HR, comment…" />

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">
          {shown.length} {shown.length === 1 ? 'person' : 'people'}
          {' · '}{counts.accepted + counts.good} accepted or good · {counts.rejected} rejected · {counts['no show']} no show · {hired} hired
        </p>
        <button type="button" className="btn-secondary" onClick={exportExcel} disabled={exporting || !rows.length}>
          <Download className="h-4 w-4" />
          {exporting ? 'Exporting…' : month ? `Export ${monthLabel(month)}` : 'Export all months'}
        </button>
      </div>

      <div className="overflow-hidden rounded-lg border border-slate-300 bg-white shadow-sm">
        <div className="overflow-x-auto">
          <table className="min-w-[1700px] w-full table-fixed border-collapse text-sm">
            <colgroup>
              {COLS.map((c) => <col key={c.key} className={c.w} />)}
            </colgroup>
            <thead>
              <tr>
                {COLS.map((c) => (
                  <th key={c.key} className="border border-black bg-[#351C75] px-1 py-1.5 text-center text-xs font-bold text-white">
                    {c.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="text-center">
              {shown.map((r, i) => (
                <tr key={r.id} className="hover:bg-violet-50/40">
                  <td className={`${td} bg-slate-50 text-xs tabular-nums text-slate-500`}>{i + 1}</td>
                  <td className={td}><Cell type="date" label="Calling date" value={r.calling_date} onSave={set(r.id, 'calling_date')} className="!px-0.5 text-xs tabular-nums" /></td>
                  <td className={td}><Cell type="date" label="Interview date" value={r.interview_date} onSave={set(r.id, 'interview_date')} className="!px-0.5 text-xs tabular-nums" /></td>
                  <td className={td}><Cell type="time" label="Interview time" value={r.interview_time} onSave={set(r.id, 'interview_time')} className="!px-0.5 text-xs tabular-nums" /></td>
                  <td className={td}><Cell label="Second interview" value={r.second_interview} onSave={set(r.id, 'second_interview')} className="text-center text-xs" /></td>
                  <td className={td}><Cell label="HR" value={r.hr_name} onSave={set(r.id, 'hr_name')} className="text-center text-xs" /></td>
                  <td className={td}><Cell label="Name" value={r.full_name} onSave={set(r.id, 'full_name')} className="text-center font-medium text-slate-900" /></td>
                  <td className={td}><Cell label="Title" value={r.title} onSave={set(r.id, 'title')} list="schedule-titles" className="text-center text-xs" /></td>
                  <td className={td}><Cell type="tel" label="Phone number" value={r.phone} onSave={set(r.id, 'phone')} className="text-center text-xs tabular-nums" /></td>
                  <td className={td}><Cell label="Source channel" value={r.source} onSave={set(r.id, 'source')} list="schedule-sources" className="text-center text-xs" /></td>
                  <td className={td}>
                    <select
                      className={`w-full appearance-none truncate rounded border border-transparent bg-transparent px-1 py-1 text-center text-xs font-medium hover:border-slate-200 ${FEEDBACK_CLASS[r.feedback] || 'text-slate-700'}`}
                      value={r.feedback || ''}
                      onChange={(e) => set(r.id, 'feedback')(e.target.value)}
                      aria-label={`Feedback for ${r.full_name}`}
                    >
                      <option value="">—</option>
                      {FEEDBACK.map((f) => <option key={f} value={f}>{f}</option>)}
                    </select>
                  </td>
                  <td className={td}><Cell label="Comment" value={r.comment} onSave={set(r.id, 'comment')} className="text-center text-xs" /></td>
                  <td className={td}><Cell type="number" label="Salary" value={r.salary} onSave={set(r.id, 'salary')} className="!px-0.5 text-center text-xs tabular-nums" /></td>
                  <td className={td}><Cell type="date" label="Hiring date" value={r.hiring_date} onSave={set(r.id, 'hiring_date')} className="!px-0.5 text-xs tabular-nums" /></td>
                  <td className={td}>
                    <button type="button" className="rounded p-1 text-slate-400 hover:text-red-600" onClick={() => setToDelete(r)} aria-label={`Remove ${r.full_name}`} title="Remove row">
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </td>
                </tr>
              ))}
              {/* The empty row at the bottom, as in Excel: type a name to add someone. */}
              <tr className="bg-white">
                <td className={`${td} bg-slate-50 text-xs text-slate-400`}>{shown.length + 1}</td>
                <td className={`${td} text-left`} colSpan={5}>
                  <span className="px-1.5 text-xs text-slate-400">New row: calling date today, HR you</span>
                </td>
                <td className={td}>
                  <input
                    className="block w-full rounded border border-dashed border-slate-300 bg-transparent px-1.5 py-0.5 text-center text-sm placeholder:text-slate-400 focus:border-soul-blue focus:outline-none"
                    placeholder="Type a name…"
                    aria-label="New row name"
                    value={newName}
                    disabled={add.isPending}
                    onChange={(e) => setNewName(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && newName.trim() && !add.isPending) add.mutate(newName.trim());
                      if (e.key === 'Escape') setNewName('');
                    }}
                    onBlur={() => newName.trim() && !add.isPending && add.mutate(newName.trim())}
                  />
                </td>
                <td className={td} colSpan={COLS.length - 7} />
              </tr>
            </tbody>
          </table>
        </div>
        {/* Month tabs along the bottom, like the sheet tabs in Excel. */}
        <div className="flex items-center gap-1 overflow-x-auto border-t border-slate-300 bg-slate-100 px-2 py-1" role="tablist" aria-label="Months">
          {[...months.map((m) => ({ key: m, label: monthLabel(m) })), { key: '', label: 'All months' }].map((t) => (
            <button
              key={t.key || 'all'}
              type="button"
              role="tab"
              aria-selected={month === t.key}
              onClick={() => setMonth(t.key)}
              className={`shrink-0 rounded-b-md border px-3 py-1 text-xs font-medium ${
                month === t.key ? 'border-slate-300 border-t-white bg-white text-[#351C75] shadow-sm' : 'border-transparent text-slate-600 hover:bg-white/60'
              }`}
            >
              {t.label}
              <span className="ml-1 tabular-nums text-slate-400">{t.key ? rows.filter((r) => r.month === t.key).length : rows.length}</span>
            </button>
          ))}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(toDelete)}
        onClose={() => setToDelete(null)}
        onConfirm={() => remove.mutate(toDelete.id)}
        title="Remove row"
        message={toDelete ? `Remove ${toDelete.full_name} from the hiring schedule? This can't be undone.` : ''}
        confirmText="Remove"
        danger
        loading={remove.isPending}
      />
    </div>
  );
}
