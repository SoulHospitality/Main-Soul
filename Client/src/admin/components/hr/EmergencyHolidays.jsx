import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CloudRain, Plus, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import api from '../../api/axios';
import Modal from '../ui/Modal';
import { ROLE_LABELS } from '../../utils/permissions';

const SCOPES = [
  { id: 'all', label: 'Everyone' },
  { id: 'roles', label: 'Some roles' },
  { id: 'staff', label: 'Some people' },
];

function cairoToday() {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Africa/Cairo' });
}

function dayLabel(iso) {
  return new Date(`${iso}T12:00:00Z`).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
}

function rangeLabel(h) {
  return h.start_date === h.end_date ? dayLabel(h.start_date) : `${dayLabel(h.start_date)} → ${dayLabel(h.end_date)}`;
}

function scopeLabel(h) {
  if (h.applies_to === 'all') return 'Everyone';
  if (h.applies_to === 'roles') return (h.roles || []).map((r) => ROLE_LABELS[r] || r).join(', ');
  return (h.staff_names || []).join(', ') || `${(h.staff_ids || []).length} people`;
}

/**
 * Emergency paid holidays (heavy rain, storms, road closures, national emergencies), for HR and the HR manager.
 * The server makes those days paid days off for the people covered: no lateness or no-show deductions, no leave
 * balance used, and fewer hours owed for people paid by hours.
 */
export default function EmergencyHolidays({ staff = [] }) {
  const qc = useQueryClient();
  const [form, setForm] = useState(null);
  const [removing, setRemoving] = useState(null);
  const { data, isLoading } = useQuery({
    queryKey: ['hr-emergency-holidays'],
    queryFn: () => api.get('/hr/emergency-holidays').then((r) => r.data.items || []),
  });
  const items = data || [];
  const roles = [...new Set(staff.map((s) => s.role).filter(Boolean))].sort((a, b) => (ROLE_LABELS[a] || a).localeCompare(ROLE_LABELS[b] || b));

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['hr-emergency-holidays'] });
    qc.invalidateQueries({ queryKey: ['hr-attendance'] });
    qc.invalidateQueries({ queryKey: ['hr-deductions'] });
    qc.invalidateQueries({ queryKey: ['hr-payroll'] });
  };

  const save = useMutation({
    mutationFn: (body) => api.post('/hr/emergency-holidays', body).then((r) => r.data),
    onSuccess: (res) => {
      toast.success(`Emergency holiday added · ${res.affected_staff} staff get these days paid`);
      setForm(null);
      refresh();
    },
    onError: (e) => toast.error(e.response?.data?.error || 'Could not add the emergency holiday'),
  });

  const remove = useMutation({
    mutationFn: (id) => api.delete(`/hr/emergency-holidays/${id}`),
    onSuccess: () => {
      toast.success('Emergency holiday removed');
      setRemoving(null);
      refresh();
    },
    onError: (e) => toast.error(e.response?.data?.error || 'Could not remove it'),
  });

  const open = () => setForm({ start_date: cairoToday(), end_date: cairoToday(), reason: '', applies_to: 'all', roles: [], staff_ids: [] });
  const toggle = (key, value) => setForm((f) => ({ ...f, [key]: f[key].includes(value) ? f[key].filter((x) => x !== value) : [...f[key], value] }));
  const canSave =
    form &&
    form.start_date &&
    form.end_date &&
    form.end_date >= form.start_date &&
    form.reason.trim().length >= 3 &&
    (form.applies_to === 'all' || (form.applies_to === 'roles' ? form.roles.length : form.staff_ids.length));

  return (
    <div className="card space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold text-soul-blue">
            <CloudRain size={18} /> Emergency paid holidays
          </h2>
          <p className="text-sm text-soul-muted">
            Days off nobody planned: heavy rain, storms, roads closed. They are paid: no late or no-show deduction, no
            leave balance used, and fewer hours owed for people paid by hours.
          </p>
        </div>
        <button type="button" className="btn-primary inline-flex items-center gap-2" onClick={open}>
          <Plus size={16} /> Add emergency holiday
        </button>
      </div>

      {isLoading ? (
        <p className="text-sm text-soul-muted">Loading…</p>
      ) : items.length ? (
        <ul className="divide-y divide-soul-line rounded-xl border border-soul-line">
          {items.map((h) => (
            <li key={h.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-soul-blue">{rangeLabel(h)}</div>
                <div className="text-sm text-soul-blue">{h.reason}</div>
                <div className="text-xs text-soul-muted">
                  {scopeLabel(h)}
                  {h.created_by_name ? ` · added by ${h.created_by_name}` : ''}
                </div>
              </div>
              <button
                type="button"
                className="btn-secondary inline-flex items-center gap-1.5 text-red-700"
                onClick={() => setRemoving(h)}
                aria-label={`Remove emergency holiday ${rangeLabel(h)}`}
              >
                <Trash2 size={14} /> Remove
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-soul-muted">No emergency holidays yet.</p>
      )}

      <Modal
        open={!!form}
        onClose={() => setForm(null)}
        title="Add an emergency paid holiday"
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setForm(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn-primary"
              disabled={!canSave || save.isPending}
              onClick={() =>
                save.mutate({
                  start_date: form.start_date,
                  end_date: form.end_date,
                  reason: form.reason.trim(),
                  applies_to: form.applies_to,
                  roles: form.applies_to === 'roles' ? form.roles : [],
                  staff_ids: form.applies_to === 'staff' ? form.staff_ids : [],
                })
              }
            >
              {save.isPending ? 'Saving…' : 'Add paid holiday'}
            </button>
          </div>
        }
      >
        {form ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label">First day</label>
                <input type="date" className="input" value={form.start_date} onChange={(e) => setForm((f) => ({ ...f, start_date: e.target.value, end_date: f.end_date < e.target.value ? e.target.value : f.end_date }))} />
              </div>
              <div>
                <label className="label">Last day</label>
                <input type="date" className="input" min={form.start_date} value={form.end_date} onChange={(e) => setForm((f) => ({ ...f, end_date: e.target.value }))} />
              </div>
            </div>
            <div>
              <label className="label">Reason</label>
              <input
                className="input"
                maxLength={300}
                placeholder="Heavy rain, roads closed"
                value={form.reason}
                onChange={(e) => setForm((f) => ({ ...f, reason: e.target.value }))}
              />
            </div>
            <div>
              <label className="label">Applies to</label>
              <div className="flex flex-wrap gap-2">
                {SCOPES.map((s) => (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => setForm((f) => ({ ...f, applies_to: s.id }))}
                    className={`rounded-xl border px-3 py-2 text-sm font-semibold ${form.applies_to === s.id ? 'border-soul-blue ring-2 ring-soul-blue/20' : 'border-soul-line'}`}
                  >
                    {s.label}
                  </button>
                ))}
              </div>
            </div>
            {form.applies_to === 'roles' ? (
              <div className="flex flex-wrap gap-2">
                {roles.map((r) => (
                  <label key={r} className="inline-flex items-center gap-2 rounded-lg border border-soul-line px-2 py-1 text-sm">
                    <input type="checkbox" checked={form.roles.includes(r)} onChange={() => toggle('roles', r)} />
                    {ROLE_LABELS[r] || r}
                  </label>
                ))}
              </div>
            ) : null}
            {form.applies_to === 'staff' ? (
              <div className="max-h-56 space-y-1 overflow-auto rounded-xl border border-soul-line p-2">
                {staff.map((s) => (
                  <label key={s.id} className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={form.staff_ids.includes(s.id)} onChange={() => toggle('staff_ids', s.id)} />
                    <span className="font-medium text-soul-blue">{s.full_name}</span>
                    <span className="text-xs text-soul-muted">{ROLE_LABELS[s.role] || s.role}</span>
                  </label>
                ))}
              </div>
            ) : null}
            <p className="rounded-xl bg-sky-50 p-3 text-xs text-sky-900">
              Late or no-show deductions already on these days are removed. People who still came in keep their attendance
              record at no cost. A payroll month that is already paid can't change.
            </p>
          </div>
        ) : null}
      </Modal>

      <Modal
        open={!!removing}
        onClose={() => setRemoving(null)}
        title="Remove this emergency holiday?"
        footer={
          <div className="flex justify-end gap-2">
            <button type="button" className="btn-secondary" onClick={() => setRemoving(null)}>
              Keep it
            </button>
            <button type="button" className="btn-primary bg-red-600" disabled={remove.isPending} onClick={() => remove.mutate(removing.id)}>
              {remove.isPending ? 'Removing…' : 'Remove'}
            </button>
          </div>
        }
      >
        {removing ? (
          <p className="text-sm text-soul-blue">
            {rangeLabel(removing)} · {removing.reason}. Those days stop being paid holidays. Deductions removed when it was
            added don't come back on their own: re-mark the days in Attendance if they should.
          </p>
        ) : null}
      </Modal>
    </div>
  );
}
