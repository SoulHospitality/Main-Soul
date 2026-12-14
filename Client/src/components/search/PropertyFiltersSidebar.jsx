import { useEffect, useMemo, useRef, useState } from 'react';
import { BedDouble, Building2, MapPin, Search, Sparkles, Users, Wallet, X } from 'lucide-react';
import { HOME_FEATURES } from '../../utils/homeFeatures';
import { resolveLocationFilter, useProjectCatalog } from '../../hooks/useProjectCatalog';
import DateRangePicker, { DateRangeFieldLabel } from '../ui/DateRangePicker';
import { useLocale } from '../../context/LocaleContext';

function parseIso(iso) {
  return iso || '';
}

export const RENTAL_TYPES = [
  'Apartment',
  'Studio',
  'Chalet',
  'Villa',
  'Penthouse',
  'Duplex',
];

const RENTAL_TYPE_KEYS = {
  Apartment: 'search.typeApartment',
  Studio: 'search.typeStudio',
  Chalet: 'search.typeChalet',
  Villa: 'search.typeVilla',
  Penthouse: 'search.typePenthouse',
  Duplex: 'search.typeDuplex',
};

const inputCls =
  'w-full rounded-2xl border border-soul-line bg-white px-4 py-3 text-sm text-soul-blue outline-none placeholder:text-soul-muted transition focus:border-soul-blue focus:ring-4 focus:ring-soul-blue/5 disabled:cursor-not-allowed disabled:opacity-55';


export default function PropertyFiltersSidebar({
  values,
  onApply,
  onClear,
  variant = 'sidebar',
  onClose,
}) {
  const { t } = useLocale();
  const { destinations, projectsByDestination } = useProjectCatalog();
  const [destination, setDestination] = useState('');
  const [checkin, setCheckin] = useState('');
  const [checkout, setCheckout] = useState('');
  const [guests, setGuests] = useState(1);
  const [beds, setBeds] = useState(0);
  const [rentalTypes, setRentalTypes] = useState([]);
  const [priceMin, setPriceMin] = useState(0);
  const [priceMax, setPriceMax] = useState(0);
  const [features, setFeatures] = useState([]);
  const priceTimer = useRef(null);
  const skipLive = useRef(true);

  useEffect(() => {
    skipLive.current = true;
    const where = values.where || '';
    const resolved = resolveLocationFilter(where, { destinations, projectsByDestination });
    setDestination(values.destination || resolved.destination || '');
    setCheckin(parseIso(values.checkin));
    setCheckout(parseIso(values.checkout));
    setGuests(Math.max(1, Number(values.guests) || 1));
    setBeds(values.beds ? Number(values.beds) : 0);
    setRentalTypes(Array.isArray(values.types) ? values.types : []);
    setPriceMin(values.priceMin ? Number(values.priceMin) : 0);
    setPriceMax(values.priceMax ? Number(values.priceMax) : 0);
    setFeatures(Array.isArray(values.features) ? values.features : []);
    const timer = window.setTimeout(() => {
      skipLive.current = false;
    }, 0);
    return () => window.clearTimeout(timer);
  }, [
    values.where,
    values.destination,
    values.checkin,
    values.checkout,
    values.guests,
    values.beds,
    
    Array.isArray(values.types) ? values.types.join(',') : '',
    values.priceMin,
    values.priceMax,
    Array.isArray(values.features) ? values.features.join(',') : '',
    destinations,
    projectsByDestination,
  ]);

  useEffect(() => () => {
    if (priceTimer.current) window.clearTimeout(priceTimer.current);
  }, []);

  function payloadFrom(next = {}) {
    const d = next.destination !== undefined ? next.destination : destination;
    const p = next.project !== undefined ? next.project : (values.compound || values.project || '');
    const cin = next.checkin !== undefined ? next.checkin : checkin;
    const cout = next.checkout !== undefined ? next.checkout : checkout;
    const g = next.guests !== undefined ? next.guests : guests;
    const b = next.beds !== undefined ? next.beds : beds;
    const types = next.types !== undefined ? next.types : rentalTypes;
    const min = next.priceMin !== undefined ? next.priceMin : priceMin;
    const max = next.priceMax !== undefined ? next.priceMax : priceMax;
    const feats = next.features !== undefined ? next.features : features;
    const where = p || d;
    const resolved = resolveLocationFilter(where, { destinations, projectsByDestination });
    const base = {
      where,
      destination: d || resolved.destination,
      compound: d ? p : '',
      beds: b || undefined,
      types: types.length ? types : [],
      priceMin: min || undefined,
      priceMax: max || undefined,
      features: feats,
    };
    return {
      ...base,
      checkin: cin || undefined,
      checkout: cout || undefined,
      guests: g,
    };
  }

  function liveApply(next = {}) {
    if (skipLive.current) return;
    onApply?.(payloadFrom(next));
  }

  function setDestinationLive(value) {
    setDestination(value);
    
    liveApply({ destination: value, project: '' });
  }

  function setDatesLive({ checkin: nextIn, checkout: nextOut }) {
    setCheckin(nextIn || '');
    setCheckout(nextOut || '');
    liveApply({ checkin: nextIn || '', checkout: nextOut || '' });
  }

  function setGuestsLive(value) {
    setGuests(value);
    liveApply({ guests: value });
  }

  function setBedsLive(value) {
    setBeds(value);
    liveApply({ beds: value });
  }

  function toggleRentalType(type) {
    const next = rentalTypes.includes(type)
      ? rentalTypes.filter((t2) => t2 !== type)
      : [...rentalTypes, type];
    setRentalTypes(next);
    liveApply({ types: next });
  }

  function toggleFeature(key) {
    const next = features.includes(key) ? features.filter((k) => k !== key) : [...features, key];
    setFeatures(next);
    liveApply({ features: next });
  }

  function setPriceRangeLive(nextMin, nextMax) {
    setPriceMin(nextMin);
    setPriceMax(nextMax);
    if (priceTimer.current) window.clearTimeout(priceTimer.current);
    priceTimer.current = window.setTimeout(() => {
      liveApply({ priceMin: nextMin, priceMax: nextMax });
    }, 350);
  }

  function clearAll() {
    if (priceTimer.current) window.clearTimeout(priceTimer.current);
    setDestination('');
    setCheckin('');
    setCheckout('');
    setGuests(1);
    setBeds(0);
    setRentalTypes([]);
    setPriceMin(0);
    setPriceMax(0);
    setFeatures([]);
    onClear?.();
    onClose?.();
  }

  const fields = (
    <>
      <Field label={t('search.destination')} icon={MapPin}>
        <select
          className={inputCls}
          value={destination}
          onChange={(e) => setDestinationLive(e.target.value)}
        >
          <option value="">{t('search.anywhere')}</option>
          {destinations.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
      </Field>

      <div>
        <DateRangeFieldLabel />
        <DateRangePicker
          checkin={checkin}
          checkout={checkout}
          onChange={setDatesLive}
        />
      </div>

      <>
          <Field label={t('home.searchGuests')} icon={Users}>
            <div className="flex items-center justify-between gap-3 rounded-2xl border border-soul-line bg-white px-3 py-2.5">
              <button
                type="button"
                className="grid h-9 w-9 place-items-center rounded-full border border-soul-line text-soul-blue transition-colors hover:border-soul-blue disabled:opacity-40"
                disabled={guests <= 1}
                onClick={() => setGuestsLive(Math.max(1, guests - 1))}
              >
                −
              </button>
              <span className="g-display text-2xl text-soul-blue">{guests}</span>
              <button
                type="button"
                className="grid h-9 w-9 place-items-center rounded-full border border-soul-line text-soul-blue transition-colors hover:border-soul-blue disabled:opacity-40"
                disabled={guests >= 16}
                onClick={() => setGuestsLive(Math.min(16, guests + 1))}
              >
                +
              </button>
            </div>
          </Field>
      </>

      <Field label={t('search.bedrooms')} icon={BedDouble}>
        <div className="flex flex-wrap gap-1.5">
          {[0, 1, 2, 3, 4, 5, 6].map((n) => (
            <button
              key={n}
              type="button"
              onClick={() => setBedsLive(n)}
              className={`rounded-full border px-3.5 py-2 text-xs font-semibold transition duration-300 ${
                beds === n
                  ? 'border-soul-blue bg-soul-blue text-white'
                  : 'border-soul-line bg-white text-soul-blue hover:border-soul-blue'
              }`}
            >
              {n === 0 ? t('search.any') : n === 6 ? '6+' : t('search.bedsPlus', { n })}
            </button>
          ))}
        </div>
      </Field>

      <Field label={t('search.rentalType')} icon={Building2}>
        <div className="space-y-2.5 rounded-2xl border border-soul-line bg-white px-4 py-3.5">
          {RENTAL_TYPES.map((type) => {
            const checked = rentalTypes.includes(type);
            return (
              <label
                key={type}
                className="flex cursor-pointer items-center gap-3 text-sm font-medium text-soul-blue"
              >
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleRentalType(type)}
                  className="h-4 w-4 rounded border-soul-line text-soul-blue accent-soul-blue focus:ring-soul-blue/30"
                />
                <span>{t(RENTAL_TYPE_KEYS[type])}</span>
              </label>
            );
          })}
        </div>
      </Field>

      <Field label={t('search.features')} icon={Sparkles}>
        <div className="grid grid-cols-1 gap-2.5 rounded-2xl border border-soul-line bg-white px-4 py-3.5">
          {HOME_FEATURES.map((f) => (
            <label key={f.key} className="flex cursor-pointer items-center gap-3 text-sm font-medium text-soul-blue">
              <input
                type="checkbox"
                checked={features.includes(f.key)}
                onChange={() => toggleFeature(f.key)}
                className="h-4 w-4 rounded border-soul-line text-soul-blue accent-soul-blue focus:ring-soul-blue/30"
              />
              <span>{t(f.labelKey)}</span>
            </label>
          ))}
        </div>
      </Field>

      <Field label={t('search.priceRangeNight')} icon={Wallet}>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
          <input
            type="number"
            min={0}
            step={500}
            className={inputCls}
            value={priceMin || ''}
            placeholder={t('search.min')}
            aria-label={t('search.min')}
            onChange={(e) => setPriceRangeLive(Number(e.target.value) || 0, priceMax)}
          />
          <span className="text-xs font-semibold text-soul-muted">{t('common.to')}</span>
          <input
            type="number"
            min={0}
            step={500}
            className={inputCls}
            value={priceMax || ''}
            placeholder={t('search.max')}
            aria-label={t('search.max')}
            onChange={(e) => setPriceRangeLive(priceMin, Number(e.target.value) || 0)}
          />
        </div>
        {(priceMin > 0 || priceMax > 0) && (
          <p className="mt-1.5 text-[11px] text-soul-muted">
            {priceMin > 0 && priceMax > 0
              ? t('search.priceRangeBoth', { min: priceMin.toLocaleString(), max: priceMax.toLocaleString() })
              : priceMin > 0
                ? t('search.fromEgp', { amount: priceMin.toLocaleString() })
                : t('search.upToEgp', { amount: priceMax.toLocaleString() })}
          </p>
        )}
      </Field>
    </>
  );

  if (variant === 'sheet') {
    return (
      <div className="g-menu-in fixed inset-0 z-[210] flex flex-col bg-soul-paper lg:hidden">
        <div className="flex items-center gap-3 border-b border-soul-line bg-white px-4 py-3">
          <button
            type="button"
            onClick={onClose}
            aria-label={t('search.closeFilters')}
            className="grid h-9 w-9 place-items-center rounded-full hover:bg-soul-blue-50"
          >
            <X size={20} className="text-soul-blue" />
          </button>
          <div className="min-w-0 flex-1">
            <div className="g-display text-2xl text-soul-blue">{t('search.filters')}</div>
            <div className="truncate text-xs text-soul-muted">{t('search.filtersLive')}</div>
          </div>
          <button type="button" onClick={clearAll} className="text-sm font-semibold text-soul-muted">
            {t('common.clear')}
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-4 pb-28">
          <div className="space-y-5 rounded-[24px] border border-soul-line bg-white p-5">{fields}</div>
        </div>

        <div className="border-t border-soul-line bg-white p-4 pb-[max(1rem,env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={onClose}
            className="g-btn g-btn-primary w-full !py-4"
          >
            {t('common.done')}
          </button>
        </div>
      </div>
    );
  }

  return (
    <aside className="relative z-40 hidden lg:block">
      <div className="g-noscrollbar sticky top-[104px] z-40 max-h-[calc(100vh-120px)] overflow-y-auto overscroll-contain rounded-[28px] border border-soul-line bg-white p-6">
        <div className="mb-6 border-b border-soul-line pb-5">
          <div className="flex items-center gap-2 text-soul-muted">
            <span className="g-dot" />
            <p className="g-index">{t('search.filters')}</p>
          </div>
          <h2 className="g-display mt-3 text-3xl text-soul-blue">{t('search.findStay')}</h2>
          <p className="mt-1.5 text-xs text-soul-muted">{t('search.resultsUpdate')}</p>
        </div>
        <div className="flex flex-col gap-5">
          {fields}
          <button
            type="button"
            onClick={clearAll}
            className="g-btn g-btn-ghost mt-1 w-full"
          >
            {t('search.clearFilters')}
          </button>
        </div>
      </div>
    </aside>
  );
}

function Field({ label, icon: Icon, children }) {
  return (
    <label className="block">
      <span className="g-index mb-2 flex items-center gap-1.5 text-soul-muted">
        {Icon ? <Icon size={13} strokeWidth={1.8} /> : null}
        {label}
      </span>
      {children}
    </label>
  );
}

export function MobileSearchPill({ values, onOpen, filterCount = 0 }) {
  const { t, localeTag } = useLocale();
  const place = values.where || t('search.anywhere');
  const guests = Number(values.guests) || 1;
  const dateStr = useMemo(() => {
    if (!values.checkin || !values.checkout) {
      return t('search.anyDates');
    }
    try {
      const da = new Date(`${values.checkin}T00:00:00`);
      const db = new Date(`${values.checkout}T00:00:00`);
      const fmt = (d) => d.toLocaleDateString(localeTag, { month: 'short', day: 'numeric' });
      const nights = Math.max(1, Math.round((+db - +da) / 86400000));
      return t('listing.rangeSummary', { start: fmt(da), end: fmt(db), nights });
    } catch {
      return t('search.anyDates');
    }
  }, [values.checkin, values.checkout, localeTag, t]);

  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-center gap-3 rounded-full border border-soul-line bg-white px-3 py-2.5 text-start shadow-[0_10px_30px_-18px_rgba(15,44,77,0.4)]"
    >
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-soul-blue text-white">
        <Search size={16} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="truncate text-[14px] font-bold text-soul-blue">
          {`${place} · ${t('home.guestsLower', { count: guests })}`}
        </div>
        <div className="truncate text-[12px] text-soul-muted">{dateStr}</div>
      </div>
      {filterCount > 0 && (
        <span className="rounded-full bg-soul-blue px-2 py-0.5 text-[11px] font-bold text-white">
          {filterCount}
        </span>
      )}
    </button>
  );
}

export function FloatingFilterSort({ filterCount, sort, sortLabels, onOpenFilters, onSort }) {
  const { t } = useLocale();
  const [sortOpen, setSortOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    const onClick = (e) => {
      if (ref.current && !ref.current.contains(e.target)) setSortOpen(false);
    };
    document.addEventListener('mousedown', onClick);
    return () => document.removeEventListener('mousedown', onClick);
  }, []);

  return (
    <div ref={ref} className="fixed bottom-5 left-1/2 z-[120] -translate-x-1/2 lg:hidden">
      {sortOpen && (
        <div className="absolute bottom-[calc(100%+10px)] left-1/2 min-w-[210px] -translate-x-1/2 rounded-[14px] border border-soul-line bg-white p-1.5 shadow-[0_18px_50px_rgba(22,61,104,0.18)]">
          {Object.entries(sortLabels).map(([key, labelKey]) => (
            <button
              key={key}
              type="button"
              onClick={() => {
                onSort(key);
                setSortOpen(false);
              }}
              className={`block w-full rounded-[10px] px-3.5 py-2.5 text-start text-sm font-medium ${
                sort === key ? 'bg-soul-blue-50 font-semibold text-soul-blue' : 'hover:bg-soul-blue-50/60'
              }`}
            >
              {t(labelKey)}
            </button>
          ))}
        </div>
      )}
      <div className="flex items-center overflow-hidden rounded-full border border-white/10 bg-soul-ink/90 text-sm font-semibold text-white shadow-[0_20px_50px_-12px_rgba(12,36,64,0.6)] backdrop-blur-xl">
        <button type="button" onClick={onOpenFilters} className="inline-flex items-center gap-2 px-5 py-3.5">
          {t('search.filters')}{filterCount > 0 ? ` · ${filterCount}` : ''}
        </button>
        <span className="h-5 w-px bg-white/35" />
        <button type="button" onClick={() => setSortOpen((o) => !o)} className="inline-flex items-center gap-2 px-5 py-3.5">
          {t('search.sort')}
        </button>
      </div>
    </div>
  );
}
