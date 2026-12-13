import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { weekdayLabels } from '../../utils/weekdays';
import { useLocale } from '../../context/LocaleContext';


const startOfDay = (date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const isSameDay = (a, b) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
const isBeforeDay = (a, b) => startOfDay(a).getTime() < startOfDay(b).getTime();
const isAfterDay = (a, b) => startOfDay(a).getTime() > startOfDay(b).getTime();
const addMonths = (date, offset) => new Date(date.getFullYear(), date.getMonth() + offset, 1);

const formatMonthLabel = (date, localeTag = 'en-US') =>
  date.toLocaleDateString(localeTag, { month: 'long', year: 'numeric' });

const toIsoLocal = (date) => {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
};

export const formatStayDate = (value, empty, localeTag = 'en-US') => {
  const fallback = empty ?? 'Add date';
  if (!value) return fallback;
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return fallback;
  return date.toLocaleDateString(localeTag, {
    weekday: 'short',
    month: 'short',
    day: 'numeric',
  });
};

const buildCalendarDays = (monthDate) => {
  const firstDayOfMonth = new Date(monthDate.getFullYear(), monthDate.getMonth(), 1);
  const startDate = new Date(firstDayOfMonth);
  startDate.setDate(firstDayOfMonth.getDate() - firstDayOfMonth.getDay());
  return Array.from({ length: 42 }, (_, index) => {
    const nextDate = new Date(startDate);
    nextDate.setDate(startDate.getDate() + index);
    return nextDate;
  });
};


export default function DateRangePicker({
  checkin = '',
  checkout = '',
  onChange,
  defaultOpen = false,
  variant = 'default',
  onOpenChange,
}) {
  const { t, localeTag } = useLocale();
  const rootRef = useRef(null);
  const popoverRef = useRef(null);
  const [open, setOpen] = useState(defaultOpen);
  const [activeField, setActiveField] = useState('arrive');
  const [popoverStyle, setPopoverStyle] = useState(null);
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const seed = checkin || checkout;
    return seed ? new Date(`${seed}T00:00:00`) : new Date();
  });
  const isBar = variant === 'bar';
  const isHero = variant === 'hero';
  const heroCopy = isHero || isBar;

  useLayoutEffect(() => {
    if (!open) {
      setPopoverStyle(null);
      return undefined;
    }
    function place() {
      const el = rootRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const width = Math.min(340, Math.max(rect.width, 280));
      let left = rect.left;
      if (left + width > window.innerWidth - 12) {
        left = Math.max(12, window.innerWidth - width - 12);
      }
      const height = popoverRef.current?.offsetHeight || 380;
      let top = rect.bottom + 12;
      if (top + height > window.innerHeight - 12) {
        const above = rect.top - 12 - height;
        top = above >= 12 ? above : Math.max(12, window.innerHeight - height - 12);
      }
      setPopoverStyle({
        position: 'fixed',
        top,
        left,
        width,
        zIndex: 400,
      });
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open, calendarMonth, checkin, checkout, activeField]);

  useEffect(() => {
    if (!open) return undefined;
    const onOutside = (event) => {
      const inRoot = rootRef.current?.contains(event.target);
      const inPopover = popoverRef.current?.contains(event.target);
      if (!inRoot && !inPopover) {
        setOpen(false);
        onOpenChange?.(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, [open, onOpenChange]);

  const calendarDays = useMemo(() => buildCalendarDays(calendarMonth), [calendarMonth]);

  function setPickerOpen(next, field) {
    setOpen(next);
    onOpenChange?.(next);
    if (field) setActiveField(field);
  }

  function openPicker(field) {
    const selectedValue = field === 'arrive' ? checkin : checkout || checkin;
    const selectedDate = selectedValue ? new Date(`${selectedValue}T00:00:00`) : new Date();
    setActiveField(field);
    setPickerOpen(true, field);
    setCalendarMonth(new Date(selectedDate.getFullYear(), selectedDate.getMonth(), 1));
  }

  function handleSelect(date) {
    const today = startOfDay(new Date());
    if (isBeforeDay(date, today)) return;

    const value = toIsoLocal(date);

    if (activeField === 'arrive') {
      const departDate = checkout ? new Date(`${checkout}T00:00:00`) : null;
      const nextCheckout = departDate && isAfterDay(departDate, date) ? checkout : '';
      onChange?.({ checkin: value, checkout: nextCheckout });
      setActiveField('depart');
      setCalendarMonth(new Date(date.getFullYear(), date.getMonth(), 1));
      return;
    }

    if (!checkin) {
      onChange?.({ checkin: value, checkout: '' });
      setActiveField('depart');
      setCalendarMonth(new Date(date.getFullYear(), date.getMonth(), 1));
      return;
    }

    const arriveDate = new Date(`${checkin}T00:00:00`);
    if (isSameDay(date, arriveDate) || isBeforeDay(date, arriveDate)) {
      onChange?.({ checkin: value, checkout: '' });
      setActiveField('depart');
      setCalendarMonth(new Date(date.getFullYear(), date.getMonth(), 1));
      return;
    }

    onChange?.({ checkin, checkout: value });
    setPickerOpen(false);
  }

  function clearDates(e) {
    e.stopPropagation();
    onChange?.({ checkin: '', checkout: '' });
    setActiveField('arrive');
  }

  const today = startOfDay(new Date());
  const arriveDate = checkin ? new Date(`${checkin}T00:00:00`) : null;
  const departDate = checkout ? new Date(`${checkout}T00:00:00`) : null;

  const shellCls = isBar
    ? 'grid h-full grid-cols-2 gap-1'
    : isHero
      ? 'grid grid-cols-2 overflow-hidden rounded-2xl border border-white/25 bg-white/10'
      : 'grid grid-cols-2 overflow-hidden rounded-2xl border border-soul-line bg-white';
  const labelCls = isBar
    ? 'g-index block text-white/85'
    : isHero
      ? 'block text-[11px] font-bold uppercase tracking-wider text-white/70'
      : 'block text-[11px] font-bold uppercase tracking-wider text-soul-muted';
  const valueCls = (filled) =>
    isBar
      ? `mt-1 block truncate text-[15px] font-medium ${filled ? 'text-white' : 'text-white/80'}`
      : isHero
        ? `mt-0.5 block truncate text-sm font-medium ${filled ? 'text-white' : 'text-white/55'}`
        : `mt-0.5 block truncate text-sm font-medium ${filled ? 'text-soul-blue' : 'text-soul-muted'}`;
  const halfActive = (field) =>
    isBar
      ? open && activeField === field
        ? 'bg-white/15'
        : 'hover:bg-white/10'
      : isHero
        ? open && activeField === field
          ? 'bg-white/20'
          : 'hover:bg-white/15'
        : open && activeField === field
          ? 'bg-soul-blue-50/70'
          : 'hover:bg-soul-blue-50/40';
  const halfCls = isBar
    ? 'h-full rounded-2xl px-5 py-3 lg:rounded-full'
    : `${isHero ? 'px-5 py-4' : 'px-3.5 py-2.5'}`;
  const popoverCls = isHero
    ? 'rounded-2xl border border-white/25 bg-white/95 p-4 shadow-2xl backdrop-blur-xl sm:p-6'
    : 'rounded-[24px] border border-soul-line bg-white p-5 shadow-[0_30px_80px_-30px_rgba(12,36,64,0.45)]';

  const calendarPanel = open && popoverStyle ? (
    <div ref={popoverRef} className={popoverCls} style={popoverStyle}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="inline-flex rounded-full border border-soul-line bg-soul-ivory/50 p-0.5">
          <button
            type="button"
            onClick={() => setActiveField('arrive')}
            className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
              activeField === 'arrive'
                ? 'bg-soul-blue text-white'
                : 'text-soul-muted hover:text-soul-blue'
            }`}
          >
            {heroCopy ? t('home.arrive') : t('common.from')}
          </button>
          <button
            type="button"
            onClick={() => setActiveField('depart')}
            className={`rounded-full px-3 py-1 text-[11px] font-semibold transition ${
              activeField === 'depart'
                ? 'bg-soul-blue text-white'
                : 'text-soul-muted hover:text-soul-blue'
            }`}
          >
            {heroCopy ? t('home.depart') : t('common.to')}
          </button>
        </div>
        {(checkin || checkout) && (
          <button
            type="button"
            onClick={clearDates}
            className="text-[11px] font-semibold text-soul-muted hover:text-soul-blue"
          >
            {t('common.clear')}
          </button>
        )}
      </div>

      <div className="mb-3 flex items-center justify-between text-soul-blue">
        <button
          type="button"
          onClick={() => setCalendarMonth((c) => addMonths(c, -1))}
          className="grid h-9 w-9 place-items-center rounded-full transition-colors hover:bg-soul-blue-50"
          aria-label={t('common.previousMonth')}
        >
          <ChevronLeft size={18} aria-hidden="true" className="rtl:rotate-180" />
        </button>
        <span className="text-sm font-semibold uppercase tracking-[0.18em]">
          {formatMonthLabel(calendarMonth, localeTag)}
        </span>
        <button
          type="button"
          onClick={() => setCalendarMonth((c) => addMonths(c, 1))}
          className="grid h-9 w-9 place-items-center rounded-full transition-colors hover:bg-soul-blue-50"
          aria-label={t('common.nextMonth')}
        >
          <ChevronRight size={18} aria-hidden="true" className="rtl:rotate-180" />
        </button>
      </div>

      <div className="grid grid-cols-7 gap-1 text-center font-medium">
        {weekdayLabels(localeTag, 0, 'short').map((weekday, i) => (
          <span
            key={i}
            className="text-[11px] font-semibold tracking-[0.14em] text-soul-muted"
          >
            {weekday}
          </span>
        ))}

        {calendarDays.map((day) => {
          const inCurrentMonth = day.getMonth() === calendarMonth.getMonth();
          const isDisabled = isBeforeDay(day, today);
          const isSelectedStart = arriveDate && isSameDay(day, arriveDate);
          const isSelectedEnd = departDate && isSameDay(day, departDate);
          const isInRange =
            arriveDate &&
            departDate &&
            isAfterDay(day, arriveDate) &&
            isBeforeDay(day, departDate);

          return (
            <button
              key={day.toISOString()}
              type="button"
              disabled={isDisabled}
              onClick={() => handleSelect(day)}
              className={[
                'mx-auto flex h-8 w-8 items-center justify-center rounded-full text-[13px] transition-colors',
                isDisabled
                  ? 'cursor-not-allowed text-soul-muted/35'
                  : 'cursor-pointer text-soul-blue hover:bg-soul-blue-50',
                !inCurrentMonth ? 'opacity-35' : '',
                isInRange ? 'bg-soul-blue-50 text-soul-blue' : '',
                isSelectedStart || isSelectedEnd
                  ? 'bg-soul-blue font-bold text-white hover:bg-soul-blue'
                  : '',
              ].join(' ')}
            >
              {day.getDate()}
            </button>
          );
        })}
      </div>
    </div>
  ) : null;

  return (
    <div ref={rootRef} className={`relative z-10 ${isBar ? 'h-full' : ''}`}>
      <div className={shellCls}>
        <button
          type="button"
          onClick={() => openPicker('arrive')}
          className={`${isBar ? '' : `border-e ${isHero ? 'border-white/20' : 'border-soul-line'}`} ${halfCls} text-start transition ${halfActive('arrive')}`}
        >
          <span className={labelCls}>{heroCopy ? t('home.arrive') : t('common.from')}</span>
          <span className={valueCls(!!checkin)}>
            {formatStayDate(checkin, heroCopy ? t('common.selectDate') : t('common.addDate'), localeTag)}
          </span>
        </button>
        <button
          type="button"
          onClick={() => openPicker('depart')}
          className={`${halfCls} text-start transition ${halfActive('depart')}`}
        >
          <span className={labelCls}>{heroCopy ? t('home.depart') : t('common.to')}</span>
          <span className={valueCls(!!checkout)}>
            {formatStayDate(checkout, heroCopy ? t('common.selectDate') : t('common.addDate'), localeTag)}
          </span>
        </button>
      </div>

      {calendarPanel && typeof document !== 'undefined'
        ? createPortal(calendarPanel, document.body)
        : null}
    </div>
  );
}

export function DateRangeFieldLabel() {
  const { t } = useLocale();
  return (
    <span className="g-index mb-2 flex items-center gap-1.5 text-soul-muted">
      <CalendarDays size={13} strokeWidth={1.8} />
      {t('common.dates')}
    </span>
  );
}
