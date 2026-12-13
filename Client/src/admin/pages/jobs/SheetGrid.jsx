import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Upload } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/axios';

/**
 * Shared pieces for the Excel-style HR sheets (Phone Screening and Hiring Schedule):
 * the purple header, gridline cells, and cells that edit in place and save when you leave them.
 * Columns use percentage widths so the whole sheet fits the screen without scrolling sideways.
 */

export const TH = 'border border-black bg-[#351C75] px-1 py-1.5 text-center text-[11px] font-bold leading-tight text-white whitespace-normal';
export const TD = 'border border-slate-300 px-0.5 py-0.5 align-middle';
export const SHEET_TABLE = 'w-full table-fixed border-collapse text-xs';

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
    className: `block w-full min-w-0 ${multiline ? '' : 'truncate'} [appearance:textfield] [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none rounded border border-transparent bg-transparent px-1 py-0.5 text-xs placeholder:text-slate-300 hover:border-slate-200 focus:border-soul-blue focus:bg-white focus:outline-none ${className}`,
  };
  if (multiline) return <textarea rows={3} {...props} className={`${props.className} resize-none`} />;
  return <input type={type} {...props} />;
}

/** 'YYYY-MM-DD' as Excel shows it in HR's sheet: d-m-yyyy. */
export const sheetDate = (d) => {
  const [y, m, day] = String(d || '').slice(0, 10).split('-').map(Number);
  return y && m && day ? `${day}-${m}-${y}` : '';
};

/**
 * A date or time cell that stays narrow: it shows the value as text (2-8-2026, 13:30) and turns into the
 * browser's date or time picker when clicked.
 */
export function PickerCell({ type = 'date', value, onSave, label, className = '' }) {
  const [editing, setEditing] = useState(false);
  const shown = type === 'date' ? sheetDate(value) : String(value || '').slice(0, 5);
  if (editing) {
    return (
      <input
        type={type}
        autoFocus
        defaultValue={value ? String(value).slice(0, type === 'date' ? 10 : 5) : ''}
        aria-label={label}
        onFocus={(e) => {
          try {
            e.currentTarget.showPicker?.();
          } catch {
            /* some browsers only open the picker on a click */
          }
        }}
        onBlur={(e) => {
          setEditing(false);
          if (e.currentTarget.value !== (value ? String(value).slice(0, type === 'date' ? 10 : 5) : '')) onSave(e.currentTarget.value);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur();
          if (e.key === 'Escape') setEditing(false);
        }}
        className="block w-full min-w-0 rounded border border-soul-blue bg-white px-0.5 py-0.5 text-[11px] focus:outline-none"
      />
    );
  }
  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      aria-label={`${label}: ${shown || 'empty'}`}
      title={shown ? `${label}: ${shown}` : `Set ${label.toLowerCase()}`}
      className={`block w-full truncate rounded px-0 py-0.5 text-center text-[11px] tabular-nums tracking-tight hover:bg-slate-100 ${className}`}
    >
      {shown || <span className="text-slate-300">—</span>}
    </button>
  );
}

/** The empty last row: type a name and press Enter (or click away) to add a person. */
export function NewRowInput({ onAdd, busy, placeholder = 'Type a name…' }) {
  const [name, setName] = useState('');
  const submit = () => {
    const n = name.trim();
    if (!n || busy) return;
    onAdd(n, () => setName(''));
  };
  return (
    <input
      className="block w-full rounded border border-dashed border-slate-300 bg-transparent px-1 py-0.5 text-center text-xs placeholder:text-slate-400 focus:border-soul-blue focus:outline-none"
      placeholder={placeholder}
      aria-label="New row name"
      value={name}
      disabled={busy}
      onChange={(e) => setName(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') submit();
        if (e.key === 'Escape') setName('');
      }}
      onBlur={submit}
    />
  );
}

/**
 * Imports HR's hiring workbook: the month tabs go to the Hiring Schedule, the "data banks" tab to Phone Screening.
 * People already in the sheets are skipped, so the same file can be imported again safely.
 */
export function ImportWorkbookButton() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState(false);
  const pick = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const { data } = await api.post('/recruitment/import', fd);
      toast.success(
        `Imported ${data.schedule} to the Hiring Schedule and ${data.screening} to Phone Screening` +
          (data.scheduleSkipped + data.screeningSkipped ? ` (${data.scheduleSkipped + data.screeningSkipped} already there)` : ''),
        { duration: 6000 }
      );
      if (data.skipped?.length) toast.error(`${data.skipped.length} rows could not be read`, { duration: 6000 });
      ['hiring-schedule', 'hiring-sheet', 'recruitment-summary', 'recruitment-applications'].forEach((k) => qc.invalidateQueries({ queryKey: [k] }));
    } catch (err) {
      toast.error(err.response?.data?.error || 'Could not import that file');
    } finally {
      setBusy(false);
    }
  };
  return (
    <label className={`btn-secondary cursor-pointer ${busy ? 'pointer-events-none opacity-60' : ''}`} title="Import HR's hiring Excel file">
      <Upload className="h-4 w-4" />
      {busy ? 'Importing…' : 'Import Excel'}
      <input type="file" accept=".xlsx" className="sr-only" onChange={pick} disabled={busy} aria-label="Import hiring Excel file" />
    </label>
  );
}
