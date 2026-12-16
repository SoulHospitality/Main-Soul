import { useState, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import {
  Plus,
  Edit2,
  Trash2,
  Key,
  Users as UsersIcon,
  UserCircle,
  CheckCircle,
  XCircle,
  Check,
  X,
  Link2,
  Eye,
  Download,
} from 'lucide-react';
import toast from 'react-hot-toast';
import * as XLSX from 'xlsx';
import api from '../api/axios';
import { usePermissions } from '../hooks/usePermissions';
import { useSortableTable } from '../hooks/useSortableTable';
import Modal from '../components/ui/Modal';
import ConfirmDialog from '../components/ui/ConfirmDialog';
import LoadingSpinner from '../components/ui/LoadingSpinner';
import EmptyState from '../components/ui/EmptyState';
import SearchFilter from '../components/ui/SearchFilter';
import SortTh from '../components/ui/SortTh';
import SearchableSelect from '../components/ui/SearchableSelect';
import PageAccessEditor from '../components/users/PageAccessEditor';
import { FIXED_ACCESS_ROLES } from '../utils/pageCatalog';
import {
  ROLE_LABELS,
  ROLE_COLORS,
  creatableRoles,
  canEditStaffCompensation,
  isLineManagerRole,
  HR_STAFF_FILTER_ROLES,
  ADMIN_STAFF_FILTER_ROLES,
} from '../utils/permissions';
import { getRoleTheme } from '../utils/roleTheme';
import { currency, formatDate } from '../utils/formatters';

const TABS = [
  { id: 'staff', label: 'Staff', icon: UsersIcon },
  { id: 'owners', label: 'Owners', icon: UserCircle },
];

function avatarStyle(role) {
  return { background: getRoleTheme(role).avatarBg };
}

const WEEKDAY_OPTIONS = [
  { value: 'sun', label: 'Sunday' },
  { value: 'mon', label: 'Monday' },
  { value: 'tue', label: 'Tuesday' },
  { value: 'wed', label: 'Wednesday' },
  { value: 'thu', label: 'Thursday' },
  { value: 'fri', label: 'Friday' },
  { value: 'sat', label: 'Saturday' },
];

const WEEKDAY_SHORT = {
  sun: 'Sun',
  mon: 'Mon',
  tue: 'Tue',
  wed: 'Wed',
  thu: 'Thu',
  fri: 'Fri',
  sat: 'Sat',
};

function parseOwnerUnits(stat) {
  let units = stat?.units;
  if (typeof units === 'string') {
    try {
      units = JSON.parse(units);
    } catch {
      units = [];
    }
  }
  if (Array.isArray(units)) {
    const parsed = units.filter((unit) => unit && (unit.id || unit.unit_number || unit.title));
    if (parsed.length) return parsed;
  }
  const text = String(stat?.unit_numbers || '').trim();
  if (!text) return [];
  return text
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((unit_number) => ({ unit_number }));
}

function ownerUnitLabel(unit) {
  const name = unit?.unit_number || unit?.title || (unit?.id ? `Unit ${unit.id}` : '');
  const project = unit?.project || unit?.compound || '';
  return [name, project].filter(Boolean).join(' · ');
}

function formatHireDate(d) {
  const [y, m, day] = String(d).slice(0, 10).split('-').map(Number);
  if (!y || !m || !day) return String(d);
  return new Date(y, m - 1, day).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
}

function formatDaysOff(days) {
  const picked = new Set(Array.isArray(days) ? days : []);
  const labels = WEEKDAY_OPTIONS.filter((day) => picked.has(day.value)).map((day) => WEEKDAY_SHORT[day.value]);
  return labels.length ? labels.join(', ') : 'Not set';
}

/** Shift times every 30 minutes, 05:00–23:30. */
const SHIFT_TIME_OPTIONS = Array.from({ length: 38 }, (_, i) => {
  const minutes = 5 * 60 + i * 30;
  return `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
});

/** Roles that are usually paid by hours per week; the form picks it for them (it can be changed). */
const WEEKLY_HOURS_ROLES = new Set(['marketing_pr', 'web_developer']);

const PAY_BASIS_OPTIONS = [
  { value: 'shift', label: 'Shifts & attendance', hint: 'Lateness, leaving early and no-shows are deducted against this shift.' },
  { value: 'weekly_hours', label: 'Hours per week', hint: 'No attendance deductions. Each hour short of the week costs 2 × hourly rate (daily rate ÷ 8).' },
];

function minutesOfTime(value) {
  const m = String(value || '').match(/^(\d{1,2}):(\d{2})/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
}

function formatShiftAndPay(u) {
  const shift = `Shift ${u.shift_start || '11:00'}–${u.shift_end || '19:00'}`;
  return u.pay_basis === 'weekly_hours' ? `${shift} · Paid by hours: ${Number(u.weekly_hours) || 0} h/week` : shift;
}

const EMPTY_STAFF_FORM = {
  full_name: '',
  email: '',
  role: 'reservations',
  base_salary: '',
  is_active: 1,
  sales_commission_pct: '',
  leave_casual_days: '0',
  leave_annual_days: '0',
  leave_unpaid_days: '0',
  days_off: ['fri'],
  hire_date: '',
  shift_start: '11:00',
  shift_end: '19:00',
  pay_basis: 'shift',
  weekly_hours: '',
  staff_code: '',
  manager_id: '',
  manager_ids: [],
  petty_cash_location: '',
  kpis: [],
  page_access: null,
  page_access_initial: 'null',
};

const PETTY_CASH_SCOPES = [
  { value: 'north_coast', label: 'North Coast' },
  { value: 'sokhna', label: 'Sokhna' },
  { value: 'both', label: 'Both' },
];

const EMPTY_OWNER_FORM = {
  full_name: '',
  phone: '',
  email: '',
  is_active: 1,
  unit_ids: [],
};

function OwnerUnitPicker({ selectedIds, onChange, ownerId, enabled }) {
  const [search, setSearch] = useState('');
  const { data: units = [], isLoading } = useQuery({
    queryKey: ['owner-linkable-units', ownerId || 'new'],
    queryFn: () =>
      api
        .get('/users/owners/linkable-units', {
          params: ownerId ? { owner_id: ownerId } : undefined,
        })
        .then((r) => r.data),
    enabled: Boolean(enabled),
  });

  const selected = new Set((selectedIds || []).map((id) => String(id)));
  const q = search.trim().toLowerCase();
  const allUnits = Array.isArray(units) ? units : [];

  const matchesSearch = (u) => {
    if (!q) return true;
    const hay = [u.name, u.unit_number, u.title, u.project, u.unit_owner_name, u.unit_owner_phone]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();
    return hay.includes(q);
  };

  const unitLabel = (u) => u.name || u.unit_number || u.title || `Unit #${u.id}`;
  const unitMeta = (u) =>
    [u.project, u.unit_owner_name ? `Listing owner: ${u.unit_owner_name}` : null]
      .filter(Boolean)
      .join(' · ') || '—';

  const linkedUnits = allUnits.filter((u) => selected.has(String(u.id))).filter(matchesSearch);
  const availableUnits = allUnits
    .filter((u) => !selected.has(String(u.id)))
    .filter(matchesSearch);

  // Keep selected units that might not be in the latest list (edge case) visible for unlink.
  const linkedIdsInList = new Set(allUnits.map((u) => String(u.id)));
  const orphanLinkedIds = [...selected].filter((id) => !linkedIdsInList.has(id));

  const linkUnit = (id) => {
    const sid = String(id);
    if (selected.has(sid)) return;
    onChange([...(selectedIds || []), sid]);
  };

  const unlinkUnit = (id) => {
    const sid = String(id);
    onChange((selectedIds || []).filter((x) => String(x) !== sid));
  };

  const unlinkAll = () => onChange([]);

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <label className="label mb-0">Units for this owner</label>
        <span className="text-[11px] text-slate-400">
          {selected.size} linked · check or use Link / Unlink, then save
        </span>
      </div>
      <p className="text-[11px] text-slate-500">
        Link or unlink any rent unit for portal access. Listing owner name/phone do not need to
        match. Unlink removes a mistaken assignment.
      </p>
      <input
        className="input"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search unit, project, listing owner…"
      />

      {isLoading ? (
        <div className="p-4 text-center text-xs text-slate-400 border border-slate-200 rounded-lg">
          Loading units…
        </div>
      ) : (
        <div className="space-y-3">
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <p className="text-xs font-semibold text-slate-700">
                Linked ({selected.size})
              </p>
              {selected.size > 0 && (
                <button
                  type="button"
                  onClick={unlinkAll}
                  className="text-[11px] font-medium text-red-600 hover:text-red-700"
                >
                  Unlink all
                </button>
              )}
            </div>
            <div className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100 bg-white">
              {linkedUnits.length === 0 && orphanLinkedIds.length === 0 ? (
                <div className="p-3 text-center text-xs text-slate-400">
                  No units linked yet
                </div>
              ) : (
                <>
                  {linkedUnits.map((u) => {
                    const id = String(u.id);
                    return (
                      <div
                        key={id}
                        className="flex items-center gap-3 px-3 py-2.5 bg-emerald-50/40"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block text-sm font-medium text-slate-800 truncate">
                            {unitLabel(u)}
                          </span>
                          <span className="block text-[11px] text-slate-500 truncate">
                            {unitMeta(u)}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => unlinkUnit(id)}
                          className="shrink-0 text-xs font-medium text-red-600 hover:text-red-700 px-2 py-1 rounded hover:bg-red-50"
                        >
                          Unlink
                        </button>
                      </div>
                    );
                  })}
                  {orphanLinkedIds.map((id) => (
                    <div key={id} className="flex items-center gap-3 px-3 py-2.5 bg-emerald-50/40">
                      <span className="min-w-0 flex-1 text-sm font-medium text-slate-800">
                        Unit #{id}
                      </span>
                      <button
                        type="button"
                        onClick={() => unlinkUnit(id)}
                        className="shrink-0 text-xs font-medium text-red-600 hover:text-red-700 px-2 py-1 rounded hover:bg-red-50"
                      >
                        Unlink
                      </button>
                    </div>
                  ))}
                </>
              )}
            </div>
          </div>

          <div>
            <p className="text-xs font-semibold text-slate-700 mb-1.5">
              Available to link ({availableUnits.length}
              {q ? ' match' : ''})
            </p>
            <div className="max-h-44 overflow-y-auto rounded-lg border border-slate-200 divide-y divide-slate-100 bg-white">
              {availableUnits.length === 0 ? (
                <div className="p-3 text-center text-xs text-slate-400">
                  {q ? 'No matching unlinked units' : 'No unlinked units available'}
                </div>
              ) : (
                availableUnits.map((u) => {
                  const id = String(u.id);
                  return (
                    <div key={id} className="flex items-center gap-3 px-3 py-2.5 hover:bg-slate-50">
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium text-slate-800 truncate">
                          {unitLabel(u)}
                        </span>
                        <span className="block text-[11px] text-slate-500 truncate">
                          {unitMeta(u)}
                        </span>
                      </span>
                      <button
                        type="button"
                        onClick={() => linkUnit(id)}
                        className="shrink-0 text-xs font-medium text-emerald-700 hover:text-emerald-800 px-2 py-1 rounded hover:bg-emerald-50"
                      >
                        Link
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function isReservationAgentRole(role) {
  return ['reservations_web', 'reservations_manual', 'reservations'].includes(role);
}

function isUnitAcquisitionAgentRole(role) {
  return role === 'unit_acquisition_agent';
}

function isResaleAgentRole(role) {
  return role === 'resale';
}

function isFinanceAgentRole(role) {
  return role === 'finance';
}

function isWebDeveloperRole(role) {
  return role === 'web_developer';
}

function usesCommissionPct(role) {
  return isReservationAgentRole(role) || isResaleAgentRole(role);
}

function StaffForm({
  form,
  setForm,
  isEdit,
  roleOptions,
  lockPayAndLeave,
  applySalaryImmediately,
  managerOptions = [],
}) {
  const showCommission = usesCommissionPct(form.role);
  const lockHint = 'Only HR, an HR Manager, or a CEO can change salary and holiday balances.';
  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">
        {lockPayAndLeave
          ? lockHint
          : isEdit
            ? applySalaryImmediately
              ? 'Staff ID, salary, leave, and other fields can be updated anytime. Changes apply immediately.'
              : 'Salary edits require CEO approval before they apply.'
            : 'Creates login with the Staff ID you enter and a one-time temporary password (shown after save). User must change password on first login.'}
      </p>
      <div className="form-grid">
        <div>
          <label className="label">Full Name *</label>
          <input
            className="input"
            value={form.full_name}
            onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
            placeholder="John Smith"
          />
        </div>
        <div>
          <label className="label">Staff ID</label>
          {/* Staff IDs are generated from the role (e.g. RS-4827); CEOs have none. */}
          <div className="input flex items-center bg-gray-50 font-mono text-gray-700">
            {form.role === 'admin'
              ? 'No Staff ID for CEOs'
              : isEdit && form.staff_code
                ? form.staff_code
                : 'Generated when saved'}
          </div>
          <p className="mt-1 text-xs text-gray-500">
            {form.role === 'admin'
              ? 'CEOs do not have a Staff ID.'
              : 'Role prefix + a random 4-digit number, e.g. RS-4827. Changing the role keeps the number and changes the prefix. Use the 4 digits on the door fingerprint machine.'}
          </p>
        </div>
        <div>
          <label className="label">Email *</label>
          <input
            type="email"
            className="input"
            value={form.email}
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            placeholder="name@company.com"
          />
        </div>
        <div>
          <label className="label">Role *</label>
          <SearchableSelect
            value={form.role}
            onChange={(v) =>
              setForm((f) => {
                const next = {
                  ...f,
                  role: v,
                  sales_commission_pct: usesCommissionPct(v) ? f.sales_commission_pct : '',
                };
                if (!isEdit) next.pay_basis = WEEKLY_HOURS_ROLES.has(v) ? 'weekly_hours' : 'shift';
                if (v === 'web_developer' && f.manager_id) {
                  next.manager_ids = [
                    ...new Set([...(f.manager_ids || []), String(f.manager_id)]),
                  ];
                  next.manager_id = '';
                }
                if (v !== 'web_developer') {
                  next.manager_ids = [];
                }
                return next;
              })
            }
            placeholder="Select role…"
            options={roleOptions.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
          />
        </div>
        <div>
          <label className="label" htmlFor="staff-hire-date">
            Hiring date{form.role !== 'admin' ? ' *' : ''}
          </label>
          <input
            id="staff-hire-date"
            type="date"
            className="input"
            value={form.hire_date || ''}
            onChange={(e) => setForm((f) => ({ ...f, hire_date: e.target.value }))}
          />
          <p className="mt-1 text-xs text-gray-500">The day they joined, or will join, Soul.</p>
        </div>
        {form.role !== 'admin' && form.role !== 'owner' ? (
          isWebDeveloperRole(form.role) ? (
            <div className="sm:col-span-2">
              <label className="label">Line managers</label>
              <div className="max-h-52 overflow-y-auto rounded-xl border border-soul-line divide-y bg-white">
                {managerOptions.filter((u) => isLineManagerRole(u.role)).length === 0 ? (
                  <p className="px-3 py-3 text-sm text-soul-muted">No line managers available.</p>
                ) : (
                  managerOptions
                    .filter((u) => isLineManagerRole(u.role))
                    .map((u) => {
                      const selected = new Set((form.manager_ids || []).map(String));
                      const checked = selected.has(String(u.id));
                      return (
                        <label
                          key={u.id}
                          className="flex items-center gap-3 px-3 py-2.5 text-sm cursor-pointer hover:bg-soul-surface/70"
                        >
                          <input
                            type="checkbox"
                            className="rounded border-soul-line"
                            checked={checked}
                            onChange={() =>
                              setForm((f) => {
                                const ids = new Set((f.manager_ids || []).map(String));
                                if (ids.has(String(u.id))) ids.delete(String(u.id));
                                else ids.add(String(u.id));
                                return { ...f, manager_ids: [...ids], manager_id: '' };
                              })
                            }
                          />
                          <span className="text-soul-blue">{u.full_name}</span>
                          <span className="text-[11px] text-soul-muted">
                            {ROLE_LABELS[u.role] || u.role}
                          </span>
                        </label>
                      );
                    })
                )}
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                Web developers can have more than one manager. Each selected manager can assign tasks.
                Only the primary manager (first selected) approves holidays, excuses, loans and WFH (one approval).
              </p>
            </div>
          ) : (
          <div>
            <label className="label">
              {isReservationAgentRole(form.role)
                ? 'Reservations manager'
                : isUnitAcquisitionAgentRole(form.role)
                  ? 'Unit Acquisition Manager'
                  : isResaleAgentRole(form.role)
                    ? 'Resale Manager'
                    : isFinanceAgentRole(form.role)
                      ? 'Financial Manager'
                      : 'Line manager'}
            </label>
            <SearchableSelect
              value={form.manager_id ? String(form.manager_id) : ''}
              onChange={(v) => setForm((f) => ({ ...f, manager_id: v }))}
              placeholder={
                isReservationAgentRole(form.role)
                  ? 'Reservations manager'
                  : isUnitAcquisitionAgentRole(form.role)
                    ? 'Unit Acquisition Manager'
                    : isResaleAgentRole(form.role)
                      ? 'Resale Manager'
                      : isFinanceAgentRole(form.role)
                        ? 'Financial Manager'
                        : 'Department default'
              }
              options={[
                {
                  value: '',
                  label: isReservationAgentRole(form.role)
                    ? 'Department default (Reservations Manager)'
                    : isUnitAcquisitionAgentRole(form.role)
                      ? 'Department default (Unit Acquisition Manager)'
                      : isResaleAgentRole(form.role)
                        ? 'Department default (Resale Manager)'
                        : isFinanceAgentRole(form.role)
                          ? 'Department default (Financial Manager)'
                          : 'Department default',
                },
                ...managerOptions.map((u) => ({
                  value: String(u.id),
                  label: `${u.full_name} (${ROLE_LABELS[u.role] || u.role})`,
                })),
              ]}
            />
            <p className="mt-1 text-[11px] text-slate-400">
              {isReservationAgentRole(form.role)
                ? 'This manager sees the agent\'s reservations and approves holidays, excuses, loans and WFH (one approval).'
                : isUnitAcquisitionAgentRole(form.role)
                  ? 'This manager sees the agent\'s daily audit and approves holidays, excuses, loans and WFH (one approval).'
                  : isResaleAgentRole(form.role)
                    ? 'This manager tracks units added and signed sales for this agent on the Performance page.'
                    : isFinanceAgentRole(form.role)
                      ? 'This manager tracks finance desk activity for this agent on the Audit page.'
                      : 'Approves holidays, excuses, loans and WFH (one approval).'}
            </p>
          </div>
          )
        ) : null}
        {form.role === 'admin' ? (
          <div className="sm:col-span-2 rounded-xl border border-soul-line bg-slate-50 px-3 py-2 text-sm text-soul-muted">
            CEOs aren’t on payroll or attendance, so there’s no salary, leave balance or days off to set.
          </div>
        ) : (
        <>
        <div>
          <label className="label">Base Salary (EGP) *</label>
          <input
            type="number"
            min="0"
            step="1"
            className="input"
            value={form.base_salary}
            disabled={lockPayAndLeave}
            onChange={(e) => setForm((f) => ({ ...f, base_salary: e.target.value }))}
            placeholder="8000"
          />
          {lockPayAndLeave ? (
            <p className="mt-1 text-[11px] text-amber-700">
              Ask HR, an HR Manager, or a CEO to update this salary.
            </p>
          ) : null}
        </div>
        <div>
          <label className="label">Casual days</label>
          <input
            type="number"
            min="0"
            step="1"
            className="input"
            value={form.leave_casual_days}
            disabled={lockPayAndLeave}
            onChange={(e) => setForm((f) => ({ ...f, leave_casual_days: e.target.value }))}
          />
          <p className="mt-1 text-[11px] text-slate-400">Paid casual balance. No deduction when approved.</p>
        </div>
        <div>
          <label className="label">Annual days</label>
          <input
            type="number"
            min="0"
            step="1"
            className="input"
            value={form.leave_annual_days}
            disabled={lockPayAndLeave}
            onChange={(e) => setForm((f) => ({ ...f, leave_annual_days: e.target.value }))}
          />
          <p className="mt-1 text-[11px] text-slate-400">Paid annual balance. No deduction when approved.</p>
        </div>
        <div className="sm:col-span-2 rounded-xl border border-soul-line bg-slate-50 px-3 py-2 text-sm text-soul-muted">
          Unpaid leave is unlimited for all staff. Each approved day deducts 1× daily rate (salary ÷ 30).
        </div>
        <div className="sm:col-span-2">
          <label className="label">Days off *</label>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {WEEKDAY_OPTIONS.map((day) => {
              const selected = Array.isArray(form.days_off) && form.days_off.includes(day.value);
              return (
                <button
                  key={day.value}
                  type="button"
                  onClick={() =>
                    setForm((f) => {
                      const current = Array.isArray(f.days_off) ? f.days_off : [];
                      const days_off = selected
                        ? current.filter((value) => value !== day.value)
                        : [...current, day.value];
                      return { ...f, days_off };
                    })
                  }
                  className={`rounded-xl border px-3 py-2 text-sm font-medium transition-colors ${
                    selected
                      ? 'border-violet-600 bg-violet-600 text-white'
                      : 'border-soul-line bg-white text-soul-blue hover:border-violet-300'
                  }`}
                >
                  {day.label}
                </button>
              );
            })}
          </div>
          <p className="mt-1 text-[11px] text-slate-400">
            Choose at least one weekly day off. Those days show in purple on attendance and are skipped by the Excel import.
          </p>
        </div>
        <div>
          <label className="label">Shift start *</label>
          <select
            className="input"
            value={form.shift_start || '11:00'}
            disabled={lockPayAndLeave}
            onChange={(e) => setForm((f) => ({ ...f, shift_start: e.target.value }))}
          >
            {SHIFT_TIME_OPTIONS.map((t) => (
              <option key={t} value={t}>{t}</option>
            ))}
          </select>
          <p className="mt-1 text-[11px] text-slate-400">Lateness counts from this time.</p>
        </div>
        <div>
          <label className="label">Shift end *</label>
          <select
            className="input"
            value={form.shift_end || '19:00'}
            disabled={lockPayAndLeave}
            onChange={(e) => setForm((f) => ({ ...f, shift_end: e.target.value }))}
          >
            {SHIFT_TIME_OPTIONS.map((t) => (
              <option key={t} value={t} disabled={minutesOfTime(t) <= minutesOfTime(form.shift_start || '11:00')}>
                {t}
              </option>
            ))}
          </select>
          <p className="mt-1 text-[11px] text-slate-400">Leaving before this is leaving early; a forgotten clock-out closes here.</p>
        </div>
        <div className="sm:col-span-2">
          <label className="label">Paid by *</label>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {PAY_BASIS_OPTIONS.map((o) => {
              const selected = (form.pay_basis || 'shift') === o.value;
              return (
                <button
                  key={o.value}
                  type="button"
                  disabled={lockPayAndLeave}
                  onClick={() => setForm((f) => ({ ...f, pay_basis: o.value }))}
                  className={`rounded-xl border px-3 py-2 text-left text-sm transition-colors disabled:opacity-60 ${
                    selected
                      ? 'border-violet-600 bg-violet-600 text-white'
                      : 'border-soul-line bg-white text-soul-blue hover:border-violet-300'
                  }`}
                >
                  <span className="block font-medium">{o.label}</span>
                  <span className={`block text-[11px] ${selected ? 'text-white/80' : 'text-soul-muted'}`}>{o.hint}</span>
                </button>
              );
            })}
          </div>
        </div>
        {form.pay_basis === 'weekly_hours' ? (
          <div>
            <label className="label">Hours per week *</label>
            <input
              type="number"
              min="1"
              max="84"
              step="0.5"
              className="input"
              value={form.weekly_hours}
              disabled={lockPayAndLeave}
              onChange={(e) => setForm((f) => ({ ...f, weekly_hours: e.target.value }))}
              placeholder="16"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              Counted from phone clock-ins, Saturday to Friday. Approved leave and work-from-home days lower the target by one day&apos;s share.
            </p>
          </div>
        ) : null}
        </>
        )}
        {form.role === 'operations_supervisor' && (
          <div className="sm:col-span-2">
            <label className="label">Petty cash access *</label>
            <div className="grid grid-cols-3 gap-2">
              {PETTY_CASH_SCOPES.map((s) => (
                <button
                  key={s.value}
                  type="button"
                  onClick={() => setForm((f) => ({ ...f, petty_cash_location: s.value }))}
                  className={`rounded-xl border px-3 py-2 text-sm font-medium transition-colors ${
                    form.petty_cash_location === s.value
                      ? 'border-soul-blue bg-soul-blue text-white'
                      : 'border-soul-line bg-white text-soul-blue hover:border-soul-blue/40'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-slate-400">
              Which petty cash drawer this operations manager can see and add entries to.
            </p>
          </div>
        )}
        {showCommission && (
          <div>
            <label className="label">Commission % *</label>
            <input
              type="number"
              min="0"
              max="100"
              step="0.01"
              className="input"
              value={form.sales_commission_pct}
              onChange={(e) => setForm((f) => ({ ...f, sales_commission_pct: e.target.value }))}
              placeholder="e.g. 1.5"
            />
            <p className="mt-1 text-[11px] text-slate-400">
              {isResaleAgentRole(form.role)
                ? 'Of expected sale value on signed owner requests'
                : 'Of company commission on reservations assigned to this agent'}
            </p>
          </div>
        )}
        {isEdit && (
          <div>
            <label className="label">Status</label>
            <SearchableSelect
              value={String(form.is_active)}
              onChange={(v) => setForm((f) => ({ ...f, is_active: parseInt(v, 10) }))}
              options={[
                { value: '1', label: 'Active' },
                { value: '0', label: 'Inactive' },
              ]}
            />
          </div>
        )}
      </div>
      {Array.isArray(form.kpis) ? <StaffKpiAmounts form={form} setForm={setForm} /> : null}
    </div>
  );
}

function blankKpi() {
  const today = new Date().toISOString().slice(0, 10);
  return {
    metric: 'reservations',
    measure: 'count',
    target_value: '',
    starts_on: today,
    deadline: '',
  };
}

function StaffKpiAmounts({ form, setForm }) {
  const rows = Array.isArray(form.kpis) ? form.kpis : [];
  function update(index, patch) {
    setForm((current) => {
      const kpis = current.kpis.slice();
      kpis[index] = { ...kpis[index], ...patch };
      return { ...current, kpis };
    });
  }
  return (
    <div className="space-y-3 rounded-xl border border-soul-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-semibold text-soul-blue">KPI amounts</p>
          <p className="text-xs text-soul-muted mt-1">The target for this person. The daily checklist is added on the KPI page.</p>
        </div>
        <button type="button" className="btn-secondary" onClick={() => setForm((current) => ({ ...current, kpis: [...(current.kpis || []), blankKpi()] }))}>
          Add amount
        </button>
      </div>
      {!rows.length ? <p className="text-sm text-soul-muted">No KPI amount yet.</p> : null}
      {rows.map((kpi, index) => (
        <div key={kpi.id || `new-${index}`} className="grid gap-3 sm:grid-cols-2 border-t border-soul-line pt-3">
          <div>
            <label className="label">Type</label>
            <select
              className="input"
              disabled={kpi.shared}
              value={kpi.metric}
              onChange={(event) => update(index, {
                metric: event.target.value,
                measure: event.target.value === 'reviews' ? 'average' : event.target.value === 'reservations' ? 'count' : 'count',
                target_value: event.target.value === 'reviews' ? '4.5' : kpi.target_value,
              })}
            >
              <option value="reservations">Reservations</option>
              <option value="unit_acquisitions">Unit acquisitions</option>
              <option value="reviews">Check-in reviews</option>
              <option value="check_ins">Check-ins handled</option>
              <option value="owner_leads">Owner leads added</option>
              <option value="units_inspected">Unit inspections approved</option>
            </select>
          </div>
          {kpi.metric === 'reservations' ? (
            <div>
              <label className="label">Measure</label>
              <select className="input" disabled={kpi.shared} value={kpi.measure} onChange={(event) => update(index, { measure: event.target.value })}>
                <option value="count">Number of reservations</option>
                <option value="value">Total value</option>
              </select>
            </div>
          ) : null}
          <div>
            <label className="label">
              {kpi.metric === 'reviews' ? 'Target average' : kpi.measure === 'value' ? 'Target value (EGP)' : kpi.metric === 'unit_acquisitions' ? 'Units to add' : kpi.metric === 'owner_leads' ? 'Owner leads to add' : kpi.metric === 'units_inspected' ? 'Inspections approved' : kpi.metric === 'check_ins' ? 'Check-ins to hand over' : 'Number of reservations'}
            </label>
            <input
              className="input"
              type="number"
              min={kpi.metric === 'reviews' ? '1' : '1'}
              max={kpi.metric === 'reviews' ? '5' : undefined}
              step={kpi.metric === 'reviews' || kpi.measure === 'value' ? '0.1' : '1'}
              disabled={kpi.shared}
              value={kpi.target_value}
              onChange={(event) => update(index, { target_value: event.target.value })}
            />
          </div>
          <div>
            <label className="label">Starts</label>
            <input className="input" type="date" disabled={kpi.shared} value={kpi.starts_on || ''} onChange={(event) => update(index, { starts_on: event.target.value })} />
          </div>
          <div>
            <label className="label">Deadline</label>
            <input className="input" type="date" disabled={kpi.shared} value={kpi.deadline || ''} onChange={(event) => update(index, { deadline: event.target.value })} />
          </div>
          <div className="flex items-end">
            {kpi.shared ? (
              <p className="text-xs text-soul-muted">This amount is shared with other people and stays as it is.</p>
            ) : (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setForm((current) => ({ ...current, kpis: current.kpis.filter((_, rowIndex) => rowIndex !== index) }))}
              >
                Remove
              </button>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function OwnerForm({ form, setForm, isEdit, ownerId, showUnits }) {
  return (
    <div className="space-y-4">
      <p className="text-xs text-slate-500">
        {isEdit
          ? 'Update owner profile details. Phone/login cannot be changed here.'
          : 'Creates an owner portal login. Phone is the username. A one-time temporary password is shown after save — owner must change it on first login.'}
      </p>
      <div className="form-grid">
        <div>
          <label className="label">Full Name *</label>
          <input
            className="input"
            value={form.full_name}
            onChange={(e) => setForm((f) => ({ ...f, full_name: e.target.value }))}
            placeholder="Owner name"
          />
        </div>
        <div>
          <label className="label">Phone {isEdit ? '' : '*'}</label>
          <input
            className="input"
            value={form.phone}
            onChange={(e) => setForm((f) => ({ ...f, phone: e.target.value }))}
            placeholder="01xxxxxxxxx"
            disabled={isEdit}
          />
          {isEdit ? (
            <p className="mt-1 text-[11px] text-slate-400">Login username (read-only)</p>
          ) : (
            <p className="mt-1 text-[11px] text-slate-400">Used as the owner portal username</p>
          )}
        </div>
        <div>
          <label className="label">Email</label>
          <input
            type="email"
            className="input"
            value={form.email}
            onChange={(e) => setForm((f) => ({ ...f, email: e.target.value }))}
            placeholder="Optional — auto-generated if blank"
          />
        </div>
        {isEdit && (
          <div>
            <label className="label">Status</label>
            <SearchableSelect
              value={String(form.is_active)}
              onChange={(v) => setForm((f) => ({ ...f, is_active: parseInt(v, 10) }))}
              options={[
                { value: '1', label: 'Active' },
                { value: '0', label: 'Inactive' },
              ]}
            />
          </div>
        )}
      </div>
      {showUnits ? (
        <OwnerUnitPicker
          selectedIds={form.unit_ids || []}
          onChange={(unit_ids) => setForm((f) => ({ ...f, unit_ids }))}
          ownerId={ownerId}
          enabled
        />
      ) : null}
    </div>
  );
}

function ownerEmailDisplay(email) {
  if (!email || String(email).includes('@soul.owners.local')) return '—';
  return email;
}

function OwnerDetailsView({ owner, units, loading }) {
  if (!owner) return null;
  const linked = Array.isArray(units) ? units : [];

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-soul-line bg-slate-50 px-4 py-4">
        <div className="flex items-start gap-3">
          <div
            className="w-11 h-11 rounded-full flex items-center justify-center text-white text-sm font-bold flex-shrink-0"
            style={avatarStyle('owner')}
          >
            {owner.full_name?.charAt(0)?.toUpperCase() || 'O'}
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-semibold text-soul-blue">{owner.full_name}</div>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              {owner.is_active ? (
                <span className="flex items-center gap-1 text-green-600 text-xs">
                  <CheckCircle className="w-3.5 h-3.5" /> Active
                </span>
              ) : (
                <span className="flex items-center gap-1 text-red-500 text-xs">
                  <XCircle className="w-3.5 h-3.5" /> Inactive
                </span>
              )}
              {owner.is_first_login ? (
                <span className="text-[10px] text-amber-600 font-medium">Must change password</span>
              ) : null}
            </div>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
          <div>
            <div className="text-[11px] uppercase tracking-wide text-gray-400">Phone</div>
            <div className="font-mono font-semibold">{owner.username || '—'}</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-gray-400">Email</div>
            <div>{ownerEmailDisplay(owner.email)}</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-gray-400">Created</div>
            <div>{formatDate(owner.created_at)}</div>
          </div>
          <div>
            <div className="text-[11px] uppercase tracking-wide text-gray-400">Linked units</div>
            <div className="tabular-nums font-semibold">{linked.length}</div>
          </div>
        </div>
      </div>

      <div>
        <div className="text-sm font-medium text-soul-blue mb-2">Linked units</div>
        {loading ? (
          <LoadingSpinner />
        ) : linked.length === 0 ? (
          <p className="text-sm text-gray-500 py-6 text-center">No units linked to this owner.</p>
        ) : (
          <div className="table-wrapper rounded-xl border border-soul-line">
            <table className="table text-xs">
              <thead>
                <tr>
                  <th>Unit</th>
                  <th>Project</th>
                  <th>Area</th>
                  <th>Type</th>
                </tr>
              </thead>
              <tbody>
                {linked.map((u) => (
                  <tr key={u.id}>
                    <td className="font-medium">
                      {u.unit_number || u.name || u.title || '—'}
                      {u.title && u.unit_number && u.title !== u.unit_number ? (
                        <div className="text-[10px] text-gray-400 font-normal">{u.title}</div>
                      ) : null}
                    </td>
                    <td>{u.project || u.compound || u.project_label || '—'}</td>
                    <td>{u.area || '—'}</td>
                    <td>{u.listing_type === 'long_term' ? 'Long term' : 'Short term'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

export default function Users() {
  const qc = useQueryClient();
  const { isAdmin, isHr, isHrSupervisor, isUnitAcquisition, role, user } = usePermissions();
  const staffRoleOptions = creatableRoles(role).filter((r) => r !== 'owner');
  const canCreateOwners = isAdmin || isUnitAcquisition;
  const canLinkUnits = isAdmin || isUnitAcquisition;
  const canSeeStaffTab = isAdmin || isHr;
  const canSeeOwnersTab = isAdmin || isUnitAcquisition;

  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get('tab') || (canSeeStaffTab ? 'staff' : 'owners');
  const activeTab = rawTab === 'owners' ? 'owners' : 'staff';
  const isOwnersTab = activeTab === 'owners';

  function setTab(id) {
    setSearchParams({ tab: id }, { replace: true });
  }

  useEffect(() => {
    if (!canSeeStaffTab && activeTab !== 'owners') setTab('owners');
    if (!canSeeOwnersTab && activeTab !== 'staff') setTab('staff');
  }, [canSeeStaffTab, canSeeOwnersTab, activeTab]);

  const [search, setSearch] = useState('');
  const [filterRole, setFilterRole] = useState('');
  const [modal, setModal] = useState(null);
  const [staffForm, setStaffForm] = useState(EMPTY_STAFF_FORM);
  const formRoleOptions =
    modal === 'edit-staff' && staffForm.role && !staffRoleOptions.includes(staffForm.role)
      ? [staffForm.role, ...staffRoleOptions]
      : staffRoleOptions;
  const [ownerForm, setOwnerForm] = useState(EMPTY_OWNER_FORM);
  const [editId, setEditId] = useState(null);
  const [deleteId, setDeleteId] = useState(null);
  const [createdInfo, setCreatedInfo] = useState(null);
  const [viewOwnerId, setViewOwnerId] = useState(null);

  const { data: users = [], isLoading } = useQuery({
    queryKey: ['users'],
    queryFn: () => api.get('/users').then((r) => r.data),
  });

  const { data: ownerStats = [] } = useQuery({
    queryKey: ['users-owners'],
    queryFn: () => api.get('/users/owners').then((r) => r.data),
    enabled: isOwnersTab,
  });

  const { data: viewOwnerUnits = [], isLoading: viewUnitsLoading } = useQuery({
    queryKey: ['owner-units', viewOwnerId],
    queryFn: () => api.get(`/users/owners/${viewOwnerId}/units`).then((r) => r.data),
    enabled: Boolean(viewOwnerId),
  });

  const ownerStatById = Object.fromEntries(
    (Array.isArray(ownerStats) ? ownerStats : []).map((o) => [String(o.id), o])
  );
  const unitCountById = Object.fromEntries(
    Object.entries(ownerStatById).map(([id, o]) => [id, o.unit_count])
  );
  const unitNumbersById = Object.fromEntries(
    Object.entries(ownerStatById).map(([id, o]) => [id, o.unit_numbers || ''])
  );
  const unitsById = Object.fromEntries(
    Object.entries(ownerStatById).map(([id, o]) => [id, parseOwnerUnits(o)])
  );
  const viewOwner = users.find((u) => Number(u.id) === Number(viewOwnerId)) || null;

  const scopedUsers = users.filter((u) =>
    isOwnersTab ? u.role === 'owner' : u.role !== 'owner'
  );

  const filtered = scopedUsers.filter(
    (u) =>
      (!search ||
        u.full_name?.toLowerCase().includes(search.toLowerCase()) ||
        u.email?.toLowerCase().includes(search.toLowerCase()) ||
        u.staff_code?.toLowerCase().includes(search.toLowerCase()) ||
        u.username?.toLowerCase().includes(search.toLowerCase()) ||
        (unitsById[String(u.id)] || [])
          .map((unit) => ownerUnitLabel(unit))
          .join(' ')
          .toLowerCase()
          .includes(search.toLowerCase())) &&
      (!filterRole || u.role === filterRole)
  );

  const { sorted, sortKey, sortDir, handleSort } = useSortableTable(
    filtered,
    'full_name',
    'asc'
  );

  const exportOwnersExcel = () => {
    const rows = sorted.map((u) => ({
      Name: u.full_name || '',
      Phone: u.username || '',
      Email: u.email?.includes('@soul.owners.local') ? '' : u.email || '',
      'Units count': unitCountById[u.id] != null ? unitCountById[u.id] : 0,
      Units: unitNumbersById[u.id] || '',
      Status: u.is_active ? 'Active' : 'Inactive',
      Created: u.created_at ? String(u.created_at).split('T')[0] : '',
    }));
    if (!rows.length) {
      toast.error('No owners to export');
      return;
    }
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Owners');
    XLSX.writeFile(wb, `owners_${new Date().toISOString().split('T')[0]}.xlsx`);
    toast.success(`Exported ${rows.length} owner${rows.length === 1 ? '' : 's'}`);
  };

  const saveStaffMutation = useMutation({
    mutationFn: async (d) => {
      const { kpis, page_access, page_access_initial, ...profile } = d;
      const res = editId ? await api.put(`/users/${editId}`, profile) : await api.post('/users', profile);
      const userId = editId || res.data?.id;
      const accessChanged = JSON.stringify(page_access ?? null) !== (page_access_initial ?? 'null');
      if (userId && isAdmin && accessChanged && !FIXED_ACCESS_ROLES.has(profile.role)) {
        await api.put(`/users/${userId}/page-access`, { page_access });
      }
      if (userId && Array.isArray(kpis)) {
        await api.put(`/users/${userId}/kpis`, {
          kpis: kpis.map((kpi) => ({
            id: kpi.id,
            metric: kpi.metric,
            measure: kpi.metric === 'reviews' ? 'average' : kpi.metric === 'reservations' ? kpi.measure : 'count',
            target_value: Number(kpi.target_value),
            starts_on: kpi.starts_on,
            deadline: kpi.deadline,
          })),
        });
      }
      return res;
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['users'] });
      qc.invalidateQueries({ queryKey: ['kpi'] });
      if (!editId && res?.data) {
        setCreatedInfo(res.data);
        setModal('created');
        toast.success('Staff account created');
      } else {
        toast.success(editId ? 'User updated' : 'User created');
        setModal(null);
      }
    },
    onError: (e) => toast.error(e.response?.data?.error || 'Error saving'),
  });

  const saveOwnerMutation = useMutation({
    mutationFn: async (d) => {
      const { unit_ids, ...profile } = d;
      if (editId) {
        const res = await api.put(`/users/${editId}`, profile);
        if (Array.isArray(unit_ids)) {
          await api.put(`/users/owners/${editId}/units`, { unit_ids });
        }
        return res;
      }
      return api.post('/users', { ...profile, unit_ids });
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['users'] });
      qc.invalidateQueries({ queryKey: ['users-owners'] });
      qc.invalidateQueries({ queryKey: ['owner-linkable-units'] });
      qc.invalidateQueries({ queryKey: ['owner-units'] });
      if (!editId && res?.data) {
        setCreatedInfo(res.data);
        setModal('created');
        if (res.data.unitLinkError) {
          toast.error(`Owner created, but units not linked: ${res.data.unitLinkError}`);
        } else {
          toast.success(
            res.data.unit_count
              ? `Owner created with ${res.data.unit_count} unit(s)`
              : 'Owner account created'
          );
        }
      } else {
        toast.success(editId ? 'Owner updated' : 'Owner created');
        setModal(null);
      }
    },
    onError: (e) => toast.error(e.response?.data?.error || 'Error saving'),
  });

  const linkUnitsMutation = useMutation({
    mutationFn: ({ ownerId, unit_ids }) =>
      api.put(`/users/owners/${ownerId}/units`, { unit_ids }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users-owners'] });
      qc.invalidateQueries({ queryKey: ['owner-linkable-units'] });
      qc.invalidateQueries({ queryKey: ['owner-units'] });
      toast.success('Unit links updated');
      setModal(null);
      setEditId(null);
      setOwnerForm({ ...EMPTY_OWNER_FORM });
    },
    onError: (e) => toast.error(e.response?.data?.error || 'Error updating unit links'),
  });

  const deleteMutation = useMutation({
    mutationFn: (id) => api.delete(`/users/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] });
      qc.invalidateQueries({ queryKey: ['users-owners'] });
      toast.success(isOwnersTab ? 'Owner deleted' : 'User deleted');
      setDeleteId(null);
    },
    onError: (e) => toast.error(e.response?.data?.error || 'Error'),
  });

  const resetPwMutation = useMutation({
    mutationFn: (id) => api.put(`/users/${id}/reset-password`, {}),
    onSuccess: (res) => {
      const temp = res.data?.temporaryPassword;
      toast.success(temp ? `Password reset to ${temp}` : 'Password reset — share the temporary password shown once');
    },
    onError: (e) => toast.error(e.response?.data?.error || 'Error'),
  });

  const approveSalaryMutation = useMutation({
    mutationFn: (id) => api.post(`/users/${id}/approve-salary`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] });
      toast.success('Salary change approved');
    },
    onError: (e) => toast.error(e.response?.data?.error || 'Error'),
  });

  const rejectSalaryMutation = useMutation({
    mutationFn: (id) => api.post(`/users/${id}/reject-salary`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['users'] });
      toast.success('Salary change rejected');
    },
    onError: (e) => toast.error(e.response?.data?.error || 'Error'),
  });

  const openAdd = () => {
    setEditId(null);
    if (isOwnersTab) {
      setOwnerForm({ ...EMPTY_OWNER_FORM });
      setModal('add-owner');
    } else {
      setStaffForm({ ...EMPTY_STAFF_FORM, role: staffRoleOptions[0] || 'reservations' });
      setModal('add-staff');
    }
  };

  const openEdit = async (u) => {
    setEditId(u.id);
    if (u.role === 'owner') {
      let unit_ids = [];
      try {
        const { data } = await api.get(`/users/owners/${u.id}/units`);
        unit_ids = (Array.isArray(data) ? data : []).map((x) => String(x.id));
      } catch {
        toast.error('Could not load linked units — try again');
        return;
      }
      setOwnerForm({
        full_name: u.full_name || '',
        phone: u.username || '',
        email: u.email?.includes('@soul.owners.local') ? '' : u.email || '',
        is_active: u.is_active,
        unit_ids,
      });
      setModal('edit-owner');
    } else {
      setStaffForm({
        full_name: u.full_name || '',
        email: u.email || '',
        role: u.role,
        base_salary: u.base_salary ?? '',
        is_active: u.is_active,
        sales_commission_pct:
          u.sales_commission_pct != null && u.sales_commission_pct !== ''
            ? String(u.sales_commission_pct)
            : '',
        leave_casual_days: String(u.leave_casual_days ?? 0),
        leave_annual_days: String(u.leave_annual_days ?? 0),
        leave_unpaid_days: String(u.leave_unpaid_days ?? 0),
        days_off: Array.isArray(u.days_off) ? u.days_off : [],
        hire_date: u.hire_date ? String(u.hire_date).slice(0, 10) : '',
        shift_start: u.shift_start || '11:00',
        shift_end: u.shift_end || '19:00',
        pay_basis: u.pay_basis || 'shift',
        weekly_hours: u.weekly_hours != null ? String(u.weekly_hours) : '',
        staff_code: u.staff_code || '',
        manager_id: u.manager_id ? String(u.manager_id) : '',
        manager_ids: (Array.isArray(u.manager_ids) && u.manager_ids.length
          ? u.manager_ids
          : u.manager_id
            ? [u.manager_id]
            : []
        ).map(String),
        petty_cash_location: u.petty_cash_location || '',
        kpis: [],
        page_access: u.page_access || null,
        page_access_initial: JSON.stringify(u.page_access || null),
      });
      try {
        const { data } = await api.get(`/users/${u.id}/kpis`);
        setStaffForm((current) => ({ ...current, kpis: Array.isArray(data) ? data : [] }));
      } catch {
        setStaffForm((current) => ({ ...current, kpis: null }));
        toast.error('Could not load this person\'s KPI amounts');
      }
      setModal('edit-staff');
    }
  };

  const openLinkUnits = async (u) => {
    setEditId(u.id);
    let unit_ids = [];
    try {
      const { data } = await api.get(`/users/owners/${u.id}/units`);
      unit_ids = (Array.isArray(data) ? data : []).map((x) => String(x.id));
    } catch {
      toast.error('Could not load linked units — try again');
      return;
    }
    setOwnerForm({
      full_name: u.full_name || '',
      phone: u.username || '',
      email: '',
      is_active: u.is_active,
      unit_ids,
    });
    setModal('link-units');
  };

  const handleSaveStaff = () => {
    const ceo = staffForm.role === 'admin';
    if (!staffForm.full_name?.trim() || !staffForm.email?.trim() || (!ceo && staffForm.base_salary === '')) {
      toast.error(ceo ? 'Name and email are required' : 'Name, email, and base salary are required');
      return;
    }
    if (!ceo && !staffForm.hire_date && modal !== 'edit-staff') {
      toast.error('Hiring date is required');
      return;
    }
    if (!ceo && (!Array.isArray(staffForm.days_off) || staffForm.days_off.length < 1)) {
      toast.error('Choose at least one day off');
      return;
    }
    if (staffForm.role === 'operations_supervisor' && !staffForm.petty_cash_location) {
      toast.error('Choose which petty cash this operations manager can see');
      return;
    }
    if (!ceo && minutesOfTime(staffForm.shift_end) <= minutesOfTime(staffForm.shift_start)) {
      toast.error('The shift must end after it starts');
      return;
    }
    if (!ceo && staffForm.pay_basis === 'weekly_hours') {
      const hours = Number(staffForm.weekly_hours);
      if (!(hours > 0) || hours > 84) {
        toast.error('Enter the hours per week (more than 0, up to 84)');
        return;
      }
    }
    for (const kpi of staffForm.kpis || []) {
      if (kpi.shared) continue;
      if (!kpi.starts_on || !kpi.deadline || kpi.target_value === '' || kpi.target_value == null) {
        toast.error('Each KPI needs an amount, a start, and a deadline');
        return;
      }
    }
    if (usesCommissionPct(staffForm.role)) {
      if (staffForm.sales_commission_pct === '' || staffForm.sales_commission_pct == null) {
        toast.error('Commission % is required for this role');
        return;
      }
      const pct = Number(staffForm.sales_commission_pct);
      if (Number.isNaN(pct) || pct < 0 || pct > 100) {
        toast.error('Commission % must be between 0 and 100');
        return;
      }
    }
    saveStaffMutation.mutate({
      ...staffForm,
      base_salary: ceo ? 0 : Number(staffForm.base_salary),
      leave_casual_days: Number(staffForm.leave_casual_days) || 0,
      leave_annual_days: Number(staffForm.leave_annual_days) || 0,
      days_off: Array.isArray(staffForm.days_off) ? staffForm.days_off : [],
      weekly_hours: staffForm.pay_basis === 'weekly_hours' ? Number(staffForm.weekly_hours) : null,
      staff_code: String(staffForm.staff_code || '').trim(),
      manager_id: isWebDeveloperRole(staffForm.role)
        ? null
        : staffForm.manager_id
          ? Number(staffForm.manager_id)
          : null,
      manager_ids: isWebDeveloperRole(staffForm.role)
        ? (staffForm.manager_ids || []).map(Number).filter(Boolean)
        : undefined,
      sales_commission_pct: usesCommissionPct(staffForm.role)
        ? Number(staffForm.sales_commission_pct)
        : Number(staffForm.sales_commission_pct) || 0,
      petty_cash_location:
        staffForm.role === 'operations_supervisor' ? staffForm.petty_cash_location : undefined,
      ...(Array.isArray(staffForm.kpis) ? { kpis: staffForm.kpis } : {}),
    });
  };

  const handleSaveOwner = () => {
    if (!ownerForm.full_name?.trim()) {
      toast.error('Name is required');
      return;
    }
    if (!editId && !ownerForm.phone?.trim()) {
      toast.error('Phone is required for new owners');
      return;
    }
    if (editId) {
      saveOwnerMutation.mutate({
        full_name: ownerForm.full_name.trim(),
        email: ownerForm.email?.trim() || undefined,
        is_active: ownerForm.is_active,
        role: 'owner',
        base_salary: 0,
        ...(canLinkUnits ? { unit_ids: ownerForm.unit_ids || [] } : {}),
      });
    } else {
      saveOwnerMutation.mutate({
        full_name: ownerForm.full_name.trim(),
        phone: ownerForm.phone.trim(),
        username: ownerForm.phone.trim(),
        email: ownerForm.email?.trim() || '',
        role: 'owner',
        base_salary: 0,
        unit_ids: canLinkUnits ? ownerForm.unit_ids || [] : [],
      });
    }
  };

  const handleSaveLinkUnits = () => {
    if (!editId) return;
    linkUnitsMutation.mutate({
      ownerId: editId,
      unit_ids: ownerForm.unit_ids || [],
    });
  };

  const filterRoleOptions = isAdmin ? ADMIN_STAFF_FILTER_ROLES : HR_STAFF_FILTER_ROLES;

  const showAddButton = isOwnersTab ? canCreateOwners : staffRoleOptions.length > 0;
  const saving =
    saveStaffMutation.isPending ||
    saveOwnerMutation.isPending ||
    linkUnitsMutation.isPending;

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div className="page-header mb-0">
          <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-soul-muted">
            {isUnitAcquisition && !isAdmin ? 'Unit acquisition' : 'HR'}
          </p>
          <h1 className="page-title mt-1">
            {isUnitAcquisition && !isAdmin ? 'Owners' : 'User Management'}
          </h1>
          <p className="page-subtitle">
            {isOwnersTab
              ? 'Owner portal accounts and unit linking'
              : isAdmin
                ? 'Admin & HR staff accounts'
                : 'Create staff accounts'}
            {' · '}
            {filtered.length} {isOwnersTab ? 'owner' : 'user'}
            {filtered.length !== 1 ? 's' : ''}
          </p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {isOwnersTab && filtered.length > 0 && (
            <button type="button" onClick={exportOwnersExcel} className="btn-secondary">
              <Download className="w-4 h-4" /> Export Excel
            </button>
          )}
          {showAddButton && (
            <button onClick={openAdd} className="btn-primary">
              <Plus className="w-4 h-4" /> {isOwnersTab ? 'Add Owner' : 'Add User'}
            </button>
          )}
        </div>
      </div>

      {canSeeStaffTab && canSeeOwnersTab ? (
      <div className="flex flex-wrap gap-1 p-1 bg-gray-100 rounded-xl w-fit">
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          const count = users.filter((u) =>
            tab.id === 'owners' ? u.role === 'owner' : u.role !== 'owner'
          ).length;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setTab(tab.id)}
              className={`flex items-center gap-2 px-4 py-2.5 rounded-lg text-sm font-medium transition-colors ${
                active
                  ? 'bg-white text-soul-blue shadow-sm'
                  : 'text-gray-600 hover:text-gray-900 hover:bg-white/60'
              }`}
            >
              <Icon className="w-4 h-4" />
              <span>{tab.label}</span>
              <span
                className={`text-[11px] tabular-nums px-1.5 py-0.5 rounded-md ${
                  active ? 'bg-soul-blue/10 text-soul-blue' : 'bg-gray-200/80 text-gray-500'
                }`}
              >
                {count}
              </span>
            </button>
          );
        })}
      </div>
      ) : null}

      <SearchFilter
        value={search}
        onChange={setSearch}
        placeholder={
          isOwnersTab
            ? 'Search name, phone, email, unit...'
            : 'Search name, email, staff ID...'
        }
      >
        {!isOwnersTab && (
          <SearchableSelect
            className="w-52"
            value={filterRole}
            onChange={setFilterRole}
            placeholder="All Roles"
            options={[
              { value: '', label: 'All Roles' },
              ...filterRoleOptions.map((r) => ({ value: r, label: ROLE_LABELS[r] })),
            ]}
          />
        )}
      </SearchFilter>

      {isLoading ? (
        <LoadingSpinner />
      ) : filtered.length === 0 ? (
        <EmptyState
          icon={isOwnersTab ? UserCircle : UsersIcon}
          title={isOwnersTab ? 'No owners found' : 'No users found'}
          action={
            showAddButton ? (
              <button onClick={openAdd} className="btn-primary">
                <Plus className="w-4 h-4" /> {isOwnersTab ? 'Add Owner' : 'Add User'}
              </button>
            ) : null
          }
        />
      ) : isOwnersTab ? (
        <div className="card p-0">
          <div className="table-wrapper">
            <table className="table text-sm">
              <thead>
                <tr>
                  <SortTh col="full_name" sortKey={sortKey} sortDir={sortDir} onSort={handleSort}>
                    Owner
                  </SortTh>
                  <SortTh col="username" sortKey={sortKey} sortDir={sortDir} onSort={handleSort}>
                    Phone
                  </SortTh>
                  <SortTh col="email" sortKey={sortKey} sortDir={sortDir} onSort={handleSort}>
                    Email
                  </SortTh>
                  <th>Units</th>
                  <SortTh col="is_active" sortKey={sortKey} sortDir={sortDir} onSort={handleSort}>
                    Status
                  </SortTh>
                  <SortTh col="created_at" sortKey={sortKey} sortDir={sortDir} onSort={handleSort}>
                    Created
                  </SortTh>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div className="flex items-center gap-3">
                        <div
                          className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold flex-shrink-0"
                          style={avatarStyle('owner')}
                        >
                          {u.full_name?.charAt(0)?.toUpperCase()}
                        </div>
                        <div>
                          <div className="font-medium">{u.full_name}</div>
                          {(unitsById[String(u.id)] || []).length ? (
                            <div className="mt-1 flex max-w-sm flex-wrap gap-1">
                              {(unitsById[String(u.id)] || []).map((unit) => (
                                <span
                                  key={unit.id || ownerUnitLabel(unit)}
                                  className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] font-medium text-soul-blue"
                                >
                                  {ownerUnitLabel(unit)}
                                </span>
                              ))}
                            </div>
                          ) : (
                            <div className="mt-0.5 text-[11px] text-slate-400">No linked units</div>
                          )}
                          {u.is_first_login ? (
                            <div className="text-[10px] text-amber-600 font-medium">
                              Must change password
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="font-mono text-xs font-semibold">{u.username || '—'}</td>
                    <td className="text-xs text-gray-500">
                      {u.email?.includes('@soul.owners.local') ? '—' : u.email || '—'}
                    </td>
                    <td className="tabular-nums">
                      {unitCountById[u.id] != null ? unitCountById[u.id] : '—'}
                    </td>
                    <td>
                      {u.is_active ? (
                        <span className="flex items-center gap-1 text-green-600 text-xs">
                          <CheckCircle className="w-3.5 h-3.5" /> Active
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-red-500 text-xs">
                          <XCircle className="w-3.5 h-3.5" /> Inactive
                        </span>
                      )}
                    </td>
                    <td className="text-xs text-gray-400">{formatDate(u.created_at)}</td>
                    <td>
                      <div className="flex gap-1">
                        <button
                          onClick={() => setViewOwnerId(u.id)}
                          className="p-1.5 rounded text-gray-400 hover:text-soul-blue hover:bg-primary-50"
                          title="View"
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => openEdit(u)}
                          className="p-1.5 rounded text-gray-400 hover:text-primary-600 hover:bg-primary-50"
                          title="Edit"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        {canLinkUnits && (
                          <button
                            onClick={() => openLinkUnits(u)}
                            className="p-1.5 rounded text-gray-400 hover:text-emerald-600 hover:bg-emerald-50"
                            title="Link units"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                        <button
                          onClick={() => resetPwMutation.mutate(u.id)}
                          className="p-1.5 rounded text-gray-400 hover:text-yellow-600 hover:bg-yellow-50"
                          title="Reset to temporary password"
                        >
                          <Key className="w-3.5 h-3.5" />
                        </button>
                        {isAdmin && (
                          <button
                            onClick={() => setDeleteId(u.id)}
                            className="p-1.5 rounded text-gray-400 hover:text-red-600 hover:bg-red-50"
                            title="Delete"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="card p-0">
          <div className="table-wrapper">
            <table className="table text-sm">
              <thead>
                <tr>
                  <SortTh col="full_name" sortKey={sortKey} sortDir={sortDir} onSort={handleSort}>
                    User
                  </SortTh>
                  <SortTh col="staff_code" sortKey={sortKey} sortDir={sortDir} onSort={handleSort}>
                    Staff ID
                  </SortTh>
                  <SortTh col="role" sortKey={sortKey} sortDir={sortDir} onSort={handleSort}>
                    Role
                  </SortTh>
                  <SortTh col="base_salary" sortKey={sortKey} sortDir={sortDir} onSort={handleSort}>
                    Base Salary
                  </SortTh>
                  <SortTh
                    col="sales_commission_pct"
                    sortKey={sortKey}
                    sortDir={sortDir}
                    onSort={handleSort}
                  >
                    Commission %
                  </SortTh>
                  <SortTh col="is_active" sortKey={sortKey} sortDir={sortDir} onSort={handleSort}>
                    Status
                  </SortTh>
                  <SortTh col="created_at" sortKey={sortKey} sortDir={sortDir} onSort={handleSort}>
                    Created
                  </SortTh>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {sorted.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <div className="flex items-center gap-3">
                        <div
                          className="w-8 h-8 rounded-full flex items-center justify-center text-white text-xs font-bold flex-shrink-0"
                          style={avatarStyle(u.role)}
                        >
                          {u.full_name?.charAt(0)?.toUpperCase()}
                        </div>
                        <div>
                          <div className="font-medium">{u.full_name}</div>
                          {u.email && <div className="text-xs text-gray-400">{u.email}</div>}
                          {u.is_first_login ? (
                            <div className="text-[10px] text-amber-600 font-medium">
                              Must change password
                            </div>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="font-mono text-xs font-semibold">{u.staff_code || '—'}</td>
                    <td>
                      <span className={`badge ${ROLE_COLORS[u.role] || 'badge-gray'}`}>
                        {ROLE_LABELS[u.role] || u.role}
                      </span>
                    </td>
                    <td>
                      {u.role === 'admin' ? (
                        <div className="text-[11px] text-soul-muted">Not on payroll</div>
                      ) : (
                        <>
                          <div>{currency(u.base_salary || 0)}</div>
                          <div className="mt-0.5 text-[11px] text-soul-muted">
                            Casual {u.leave_casual_days ?? 0} · Annual {u.leave_annual_days ?? 0} · Unpaid Unlimited
                            {' · '}Days off {formatDaysOff(u.days_off)}
                            {' · '}{formatShiftAndPay(u)}
                            {u.hire_date ? <>{' · '}Hired {formatHireDate(u.hire_date)}</> : null}
                          </div>
                        </>
                      )}
                      {u.salary_change_status === 'pending' && (
                        <div className="mt-1 text-[11px] text-amber-700">
                          Pending: {currency(u.pending_base_salary)}
                          {isAdmin && (
                            <div className="flex gap-1 mt-1">
                              <button
                                type="button"
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-emerald-100 text-emerald-800"
                                onClick={() => approveSalaryMutation.mutate(u.id)}
                              >
                                <Check className="w-3 h-3" /> Approve
                              </button>
                              <button
                                type="button"
                                className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-rose-100 text-rose-800"
                                onClick={() => rejectSalaryMutation.mutate(u.id)}
                              >
                                <X className="w-3 h-3" /> Reject
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                    </td>
                    <td className="tabular-nums">
                      {usesCommissionPct(u.role)
                        ? `${Number(u.sales_commission_pct || 0)}%`
                        : '—'}
                    </td>
                    <td>
                      {u.is_active ? (
                        <span className="flex items-center gap-1 text-green-600 text-xs">
                          <CheckCircle className="w-3.5 h-3.5" /> Active
                        </span>
                      ) : (
                        <span className="flex items-center gap-1 text-red-500 text-xs">
                          <XCircle className="w-3.5 h-3.5" /> Inactive
                        </span>
                      )}
                    </td>
                    <td className="text-xs text-gray-400">{formatDate(u.created_at)}</td>
                    <td>
                      <div className="flex gap-1">
                        <button
                          onClick={() => openEdit(u)}
                          className="p-1.5 rounded text-gray-400 hover:text-primary-600 hover:bg-primary-50"
                          title="Edit"
                        >
                          <Edit2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => resetPwMutation.mutate(u.id)}
                          className="p-1.5 rounded text-gray-400 hover:text-yellow-600 hover:bg-yellow-50"
                          title="Reset to temporary password"
                        >
                          <Key className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setDeleteId(u.id)}
                          className="p-1.5 rounded text-gray-400 hover:text-red-600 hover:bg-red-50"
                          title="Delete"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <Modal
        open={!!viewOwnerId}
        onClose={() => setViewOwnerId(null)}
        title={viewOwner?.full_name ? viewOwner.full_name : 'Owner details'}
        size="lg"
        footer={
          <>
            <button type="button" className="btn-secondary" onClick={() => setViewOwnerId(null)}>
              Close
            </button>
            {viewOwner && (
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  const owner = viewOwner;
                  setViewOwnerId(null);
                  openEdit(owner);
                }}
              >
                Edit
              </button>
            )}
            {viewOwner && canLinkUnits && (
              <button
                type="button"
                className="btn-primary"
                onClick={() => {
                  const owner = viewOwner;
                  setViewOwnerId(null);
                  openLinkUnits(owner);
                }}
              >
                Link units
              </button>
            )}
          </>
        }
      >
        <OwnerDetailsView owner={viewOwner} units={viewOwnerUnits} loading={viewUnitsLoading} />
      </Modal>

      <Modal
        open={modal === 'add-staff' || modal === 'edit-staff'}
        onClose={() => setModal(null)}
        title={modal === 'edit-staff' ? 'Edit User' : 'New Staff User'}
        size="lg"
        footer={
          <>
            <button onClick={() => setModal(null)} className="btn-secondary">
              Cancel
            </button>
            <button onClick={handleSaveStaff} disabled={saving} className="btn-primary">
              {saving ? 'Saving...' : modal === 'edit-staff' ? 'Save Changes' : 'Create User'}
            </button>
          </>
        }
      >
        <StaffForm
          form={staffForm}
          setForm={setStaffForm}
          isEdit={modal === 'edit-staff'}
          roleOptions={formRoleOptions}
          lockPayAndLeave={
            modal === 'edit-staff' && !canEditStaffCompensation(user, editId)
          }
          applySalaryImmediately={isAdmin || isHr || isHrSupervisor}
          managerOptions={users.filter((u) => {
            if (editId && String(u.id) === String(editId)) return false;
            if (isLineManagerRole(u.role)) return true;
            if (isWebDeveloperRole(staffForm.role)) {
              return (staffForm.manager_ids || []).some((id) => String(id) === String(u.id));
            }
            return staffForm.manager_id && String(u.id) === String(staffForm.manager_id);
          })}
        />
        {isAdmin ? (
          <div className="mt-5">
            <PageAccessEditor
              role={staffForm.role}
              value={staffForm.page_access}
              onChange={(page_access) => setStaffForm((f) => ({ ...f, page_access }))}
            />
          </div>
        ) : null}
      </Modal>

      <Modal
        open={modal === 'add-owner' || modal === 'edit-owner'}
        onClose={() => setModal(null)}
        title={modal === 'edit-owner' ? 'Edit Owner' : 'New Owner'}
        size="lg"
        footer={
          <>
            <button onClick={() => setModal(null)} className="btn-secondary">
              Cancel
            </button>
            <button onClick={handleSaveOwner} disabled={saving} className="btn-primary">
              {saving ? 'Saving...' : modal === 'edit-owner' ? 'Save Changes' : 'Create Owner'}
            </button>
          </>
        }
      >
        <OwnerForm
          form={ownerForm}
          setForm={setOwnerForm}
          isEdit={modal === 'edit-owner'}
          ownerId={modal === 'edit-owner' ? editId : null}
          showUnits={canLinkUnits}
        />
      </Modal>

      <Modal
        open={modal === 'link-units'}
        onClose={() => setModal(null)}
        title={`Link units — ${ownerForm.full_name || 'Owner'}`}
        size="lg"
        footer={
          <>
            <button onClick={() => setModal(null)} className="btn-secondary">
              Cancel
            </button>
            <button onClick={handleSaveLinkUnits} disabled={saving} className="btn-primary">
              {saving ? 'Saving...' : 'Save links'}
            </button>
          </>
        }
      >
        <OwnerUnitPicker
          selectedIds={ownerForm.unit_ids || []}
          onChange={(unit_ids) => setOwnerForm((f) => ({ ...f, unit_ids }))}
          ownerId={editId}
          enabled={modal === 'link-units'}
        />
      </Modal>

      <Modal
        open={modal === 'created'}
        onClose={() => {
          setModal(null);
          setCreatedInfo(null);
        }}
        title={createdInfo?.role === 'owner' ? 'Owner account created' : 'Staff account created'}
        size="sm"
        footer={
          <>
            {createdInfo?.role === 'owner' && canLinkUnits && (
              <button
                onClick={() => {
                  const id = createdInfo.id;
                  const name = createdInfo.full_name;
                  setCreatedInfo(null);
                  openLinkUnits({
                    id,
                    full_name: name,
                    username: createdInfo.username,
                    is_active: createdInfo.is_active ?? 1,
                  });
                }}
                className="btn-secondary"
              >
                Link units
              </button>
            )}
            <button
              onClick={() => {
                setModal(null);
                setCreatedInfo(null);
              }}
              className="btn-primary"
            >
              Done
            </button>
          </>
        }
      >
        {createdInfo && (
          <div className="space-y-2 text-sm">
            <p>
              <span className="text-slate-500">Name:</span> {createdInfo.full_name}
            </p>
            {createdInfo.role === 'owner' ? (
              <p>
                <span className="text-slate-500">Phone / username:</span>{' '}
                <span className="font-mono font-semibold">{createdInfo.username}</span>
              </p>
            ) : (
              <p>
                <span className="text-slate-500">Staff ID:</span>{' '}
                <span className="font-mono font-semibold">
                  {createdInfo.staff_code || createdInfo.staffId}
                </span>
              </p>
            )}
            <p>
              <span className="text-slate-500">Email:</span> {createdInfo.email}
            </p>
            <p>
              <span className="text-slate-500">Temporary password:</span>{' '}
              <span className="font-mono font-semibold">
                {createdInfo.temporaryPassword || '— (check create response)'}
              </span>
            </p>
            {createdInfo.role === 'owner' && (
              <p className="text-xs text-slate-500">
                Units linked: {createdInfo.unit_count ?? 0}
                {createdInfo.unitLinkError
                  ? ` — ${createdInfo.unitLinkError}`
                  : createdInfo.unit_count
                    ? ''
                    : ' — use Link units to assign portal access'}
              </p>
            )}
            <p className="text-xs text-amber-700 mt-2">
              Share these credentials securely. The user must change the password on first login.
            </p>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={!!deleteId}
        onClose={() => setDeleteId(null)}
        onConfirm={() => deleteMutation.mutate(deleteId)}
        loading={deleteMutation.isPending}
        title={isOwnersTab ? 'Delete Owner' : 'Delete User'}
        message="This permanently deletes the account from the system. This cannot be undone."
        confirmText="Delete"
        danger
      />
    </div>
  );
}
