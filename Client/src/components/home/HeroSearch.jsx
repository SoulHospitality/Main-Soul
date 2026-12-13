import { forwardRef, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { ArrowUpRight, Minus, Plus, Search } from 'lucide-react';
import { useProjectCatalog } from '../../hooks/useProjectCatalog';
import DateRangePicker from '../ui/DateRangePicker';
import { useLocale } from '../../context/LocaleContext';

const isAfterDay = (a, b) => {
  const sa = new Date(a.getFullYear(), a.getMonth(), a.getDate()).getTime();
  const sb = new Date(b.getFullYear(), b.getMonth(), b.getDate()).getTime();
  return sa > sb;
};

const POPOVER =
  'absolute inset-x-0 top-full z-[130] mt-3 rounded-[22px] border border-soul-line bg-white p-2 shadow-[0_30px_80px_-30px_rgba(12,36,64,0.45)] lg:bottom-full lg:top-auto lg:mb-4 lg:mt-0';

const HeroSearch = forwardRef(function HeroSearch(_props, forwardedRef) {
  const navigate = useNavigate();
  const { t } = useLocale();
  const { destinations: catalogDestinations, projectsByDestination } = useProjectCatalog();
  const capsuleRef = useRef(null);

  const destinations = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const name of catalogDestinations || []) {
      const key = String(name || '').toLowerCase();
      if (!key || seen.has(key)) continue;
      seen.add(key);
      list.push({ name, projectCount: (projectsByDestination?.[name] || []).length });
    }
    return list;
  }, [catalogDestinations, projectsByDestination]);

  const [criteria, setCriteria] = useState({
    destination: '',
    checkin: '',
    checkout: '',
    guests: 1,
  });
  const [projectOpen, setProjectOpen] = useState(false);
  const [guestOpen, setGuestOpen] = useState(false);

  useEffect(() => {
    const onOutside = (event) => {
      if (capsuleRef.current && !capsuleRef.current.contains(event.target)) {
        setProjectOpen(false);
        setGuestOpen(false);
      }
    };
    document.addEventListener('mousedown', onOutside);
    return () => document.removeEventListener('mousedown', onOutside);
  }, []);

  const hasValidRange =
    criteria.checkin &&
    criteria.checkout &&
    isAfterDay(new Date(`${criteria.checkout}T00:00:00`), new Date(`${criteria.checkin}T00:00:00`));

  function handleSubmit(event) {
    event.preventDefault();
    const params = new URLSearchParams();
    if (criteria.destination) params.set('destination', criteria.destination);
    if (criteria.checkin) params.set('checkin', criteria.checkin);
    if (criteria.checkout) params.set('checkout', criteria.checkout);
    if (criteria.guests > 0) params.set('guests', String(criteria.guests));
    navigate(`/search?${params.toString()}`);
  }

  const segment =
    'flex h-full w-full cursor-pointer flex-col justify-center rounded-2xl px-5 py-3 text-start transition-colors lg:rounded-full';

  return (
    <form
      ref={(node) => {
        capsuleRef.current = node;
        if (typeof forwardedRef === 'function') forwardedRef(node);
        else if (forwardedRef) forwardedRef.current = node;
      }}
      onSubmit={handleSubmit}
      className="relative z-[60] grid w-full gap-1 rounded-[28px] border border-white/15 bg-white/[0.07] p-2 text-white backdrop-blur-md lg:grid-cols-[1.15fr_1.7fr_0.95fr_auto] lg:items-stretch lg:rounded-full"
    >
      <div className="relative lg:after:absolute lg:after:end-0 lg:after:top-1/2 lg:after:h-8 lg:after:w-px lg:after:-translate-y-1/2 lg:after:bg-white/20">
        <button
          type="button"
          onClick={() => {
            setProjectOpen((o) => !o);
            setGuestOpen(false);
          }}
          aria-expanded={projectOpen}
          className={`${segment} ${projectOpen ? 'bg-white/15' : 'hover:bg-white/10'}`}
        >
          <span className="g-index text-white/85">{t('home.project')}</span>
          <span className={`mt-1 truncate text-[15px] font-medium ${criteria.destination ? 'text-white' : 'text-white/80'}`}>
            {criteria.destination || t('home.whichProject')}
          </span>
        </button>

        {projectOpen ? (
          <div className={`${POPOVER} max-h-72 overflow-y-auto lg:w-[340px] lg:end-auto`}>
            <button
              type="button"
              onClick={() => {
                setCriteria((c) => ({ ...c, destination: '' }));
                setProjectOpen(false);
              }}
              className="group flex w-full items-center justify-between rounded-2xl px-4 py-3 text-start text-sm text-soul-blue hover:bg-soul-blue-50/70"
            >
              <span className="font-medium">{t('home.anyProject')}</span>
              <ArrowUpRight size={15} className="text-soul-muted/50 transition group-hover:text-soul-blue rtl:-scale-x-100" />
            </button>
            {destinations.map((option, i) => (
              <button
                key={option.name}
                type="button"
                onClick={() => {
                  setCriteria((c) => ({ ...c, destination: option.name }));
                  setProjectOpen(false);
                }}
                className="group flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-start text-sm text-soul-blue hover:bg-soul-blue-50/70"
              >
                <span className="g-index w-6 shrink-0 text-soul-muted/60">{String(i + 1).padStart(2, '0')}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium">{option.name}</span>
                  {option.projectCount ? (
                    <span className="block truncate text-[11px] text-soul-muted">
                      {t('home.projectsCount', { count: option.projectCount })}
                    </span>
                  ) : null}
                </span>
                <ArrowUpRight size={15} className="shrink-0 text-soul-muted/40 transition group-hover:text-soul-blue rtl:-scale-x-100" />
              </button>
            ))}
            {destinations.length === 0 ? (
              <p className="px-4 py-3 text-sm text-soul-muted">{t('home.noProjects')}</p>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="relative lg:after:absolute lg:after:end-0 lg:after:top-1/2 lg:after:h-8 lg:after:w-px lg:after:-translate-y-1/2 lg:after:bg-white/20">
        <DateRangePicker
          variant="bar"
          checkin={criteria.checkin}
          checkout={criteria.checkout}
          onChange={({ checkin, checkout }) =>
            setCriteria((c) => ({ ...c, checkin: checkin || '', checkout: checkout || '' }))
          }
          onOpenChange={(open) => {
            if (open) {
              setProjectOpen(false);
              setGuestOpen(false);
            }
          }}
        />
      </div>

      <div className="relative">
        <button
          type="button"
          onClick={() => {
            setGuestOpen((o) => !o);
            setProjectOpen(false);
          }}
          aria-expanded={guestOpen}
          className={`${segment} ${guestOpen ? 'bg-white/15' : 'hover:bg-white/10'}`}
        >
          <span className="g-index text-white/85">{t('home.searchGuests')}</span>
          <span className="mt-1 truncate text-[15px] font-medium text-white">
            {criteria.guests === 1 ? t('common.guestsCountOne') : t('common.guestsCount', { count: criteria.guests })}
          </span>
        </button>

        {guestOpen ? (
          <div className={`${POPOVER} p-4 lg:w-[300px] lg:start-auto`}>
            <div className="flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setCriteria((c) => ({ ...c, guests: Math.max(1, c.guests - 1) }))}
                disabled={criteria.guests <= 1}
                className="grid h-11 w-11 place-items-center rounded-full border border-soul-line text-soul-blue transition-colors hover:border-soul-blue hover:bg-soul-blue hover:text-white disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-soul-blue"
                aria-label={t('home.decreaseGuests')}
              >
                <Minus size={16} />
              </button>
              <span className="text-center">
                <span className="g-display block text-4xl">{criteria.guests}</span>
                <span className="g-index text-soul-muted">{t('home.searchGuests')}</span>
              </span>
              <button
                type="button"
                onClick={() => setCriteria((c) => ({ ...c, guests: c.guests + 1 }))}
                className="grid h-11 w-11 place-items-center rounded-full border border-soul-line text-soul-blue transition-colors hover:border-soul-blue hover:bg-soul-blue hover:text-white"
                aria-label={t('home.increaseGuests')}
              >
                <Plus size={16} />
              </button>
            </div>
          </div>
        ) : null}
      </div>

      <button
        type="submit"
        disabled={criteria.checkin && criteria.checkout ? !hasValidRange : false}
        className="group mt-1 inline-flex h-14 items-center justify-center gap-3 rounded-2xl bg-white px-7 text-[13px] font-semibold tracking-[0.04em] text-soul-blue transition-all duration-500 ease-soul hover:bg-soul-paper disabled:cursor-not-allowed disabled:opacity-60 lg:mt-0 lg:h-full lg:rounded-full"
      >
        <span className="grid h-8 w-8 place-items-center rounded-full bg-soul-blue text-white transition-transform duration-500 ease-soul group-hover:rotate-90">
          <Search size={15} strokeWidth={2.4} />
        </span>
        <span>{t('home.searchStays')}</span>
      </button>
    </form>
  );
});

export default HeroSearch;
