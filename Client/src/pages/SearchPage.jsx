import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ChevronDown } from 'lucide-react';
import Header from '../components/layout/Header';
import Footer from '../components/layout/Footer';
import ListingCard, { ListingCardSkeleton } from '../components/ListingCard';
import PropertyFiltersSidebar, {
  FloatingFilterSort,
  MobileSearchPill,
} from '../components/search/PropertyFiltersSidebar';
import { resolveLocationFilter, useProjectCatalog } from '../hooks/useProjectCatalog';
import api from '../api/http';
import { getDisplayPriceEgp } from '../utils/displayPrice';
import { useLocale } from '../context/LocaleContext';
import { Reveal } from '../components/ui/Editorial';
import { HOME_FEATURES, hasFeatures, parseFeatures } from '../utils/homeFeatures';
import useSeo from '../seo/useSeo';
import { destinationSeo } from '../seo/seo';

// Cards revealed per step; every match is fetched at once (the catalogue is small),
// so "Show more" needs no request and filters and sorting cover every home.
const PAGE_SIZE = 18;
const FETCH_ALL = 500;

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** One retry after a short pause on a server or network error (e.g. a deploy in progress). */
async function getWithRetry(url, config) {
  try {
    return await api.get(url, config);
  } catch (err) {
    const status = err?.response?.status;
    if (status && status < 500) throw err;
    await wait(1500);
    return api.get(url, config);
  }
}

const SORT_KEYS = {
  recommended: 'search.sortRecommended',
  'price-asc': 'search.sortPriceAsc',
  'price-desc': 'search.sortPriceDesc',
  'reviews-desc': 'search.sortReviewsDesc',
  'reviews-asc': 'search.sortReviewsAsc',
  newest: 'search.sortNewest',
};

function buildApiParams(sp, { limit, offset }) {
  const destination = sp.get('destination') || sp.get('area') || '';
  const compound = sp.get('compound') || sp.get('project') || '';
  const types = sp.get('types') || '';
  const checkin = sp.get('checkin') || '';
  const checkout = sp.get('checkout') || '';
  const sort = sp.get('sort') || '';

  return {
    q: sp.get('q') || undefined,
    destination: destination || undefined,
    compound: compound || undefined,
    beds: sp.get('beds') || undefined,
    guests: sp.get('guests') || undefined,
    types: types || undefined,
    checkin: checkin && checkout ? checkin : undefined,
    checkout: checkin && checkout ? checkout : undefined,
    sort: sort || undefined,
    limit,
    offset,
  };
}

export default function SearchPage() {
  const { t } = useLocale();
  const [params, setParams] = useSearchParams();
  useSeo(destinationSeo(params.get('destination') || params.get('area') || ''));
  const { destinations, projectsByDestination } = useProjectCatalog();
  const [items, setItems] = useState([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [sortOpen, setSortOpen] = useState(false);

  const sortLabels = useMemo(
    () =>
      Object.fromEntries(Object.entries(SORT_KEYS).map(([key, labelKey]) => [key, t(labelKey)])),
    [t]
  );
  const sort = SORT_KEYS[params.get('sort')] ? params.get('sort') : 'recommended';
  const nounPlural = t('search.homes');
  const nounSingular = t('search.home');

  const filterValues = useMemo(
    () => ({
      where:
        params.get('compound') ||
        params.get('project') ||
        params.get('destination') ||
        params.get('area') ||
        params.get('where') ||
        '',
      destination: params.get('destination') || params.get('area') || '',
      compound: params.get('compound') || params.get('project') || '',
      project: params.get('project') || params.get('compound') || '',
      checkin: params.get('checkin') || '',
      checkout: params.get('checkout') || '',
      guests: params.get('guests') || '1',
      beds: params.get('beds') || '',
      types: (params.get('types') || '')
        .split(',')
        .map((t2) => t2.trim())
        .filter(Boolean),
      priceMin: params.get('priceMin') || '',
      priceMax: params.get('priceMax') || '',
      features: parseFeatures(params.get('features')),
    }),
    [params]
  );

  const carryDates = useMemo(
    () => ({
      checkin: params.get('checkin') || undefined,
      checkout: params.get('checkout') || undefined,
      guests: params.get('guests') || undefined,
    }),
    [params]
  );

  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);

  useEffect(() => {
    if (!sheetOpen) return undefined;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [sheetOpen]);

  // Only the filters the server applies trigger a reload; features and price filter in the browser.
  const apiQuery = JSON.stringify(buildApiParams(params, { limit: FETCH_ALL, offset: 0 }));

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError(false);
    setVisibleCount(PAGE_SIZE);
    getWithRetry('/units', {
      params: JSON.parse(apiQuery),
    })
      .then((r) => {
        if (cancelled) return;
        setItems(r.data.items || []);
        setTotal(r.data.total || 0);
      })
      .catch(() => {
        if (!cancelled) {
          setItems([]);
          setTotal(0);
          setLoadError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [apiQuery, reloadKey]);

  const displayed = useMemo(() => {
    let list = [...items];
    const features = parseFeatures(params.get('features'));
    if (features.length) list = list.filter((u) => hasFeatures(u, features));
    const minPrice = Number(params.get('priceMin') || 0);
    const maxPrice = Number(params.get('priceMax') || 0);
    if (minPrice > 0 || maxPrice > 0) {
      list = list.filter((u) => {
        const price = getDisplayPriceEgp(u) || 0;
        if (minPrice > 0 && price < minPrice) return false;
        if (maxPrice > 0 && price > maxPrice) return false;
        return true;
      });
    }
    if (sort === 'price-asc') {
      list.sort(
        (a, b) =>
          (getDisplayPriceEgp(a) ?? Infinity) - (getDisplayPriceEgp(b) ?? Infinity)
      );
    } else if (sort === 'price-desc') {
      list.sort(
        (a, b) => (getDisplayPriceEgp(b) || 0) - (getDisplayPriceEgp(a) || 0)
      );
    } else if (sort === 'reviews-desc') {
      list.sort((a, b) => {
        const ratingDiff =
          (Number(b.average_rating) || 0) - (Number(a.average_rating) || 0);
        if (ratingDiff !== 0) return ratingDiff;
        return (Number(b.review_count) || 0) - (Number(a.review_count) || 0);
      });
    } else if (sort === 'reviews-asc') {
      list.sort((a, b) => {
        const ratingDiff =
          (Number(a.average_rating) || 0) - (Number(b.average_rating) || 0);
        if (ratingDiff !== 0) return ratingDiff;
        return (Number(a.review_count) || 0) - (Number(b.review_count) || 0);
      });
    } else if (sort === 'newest') {
      list.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
    }
    return list;
  }, [items, params, sort]);

  const chipDestination =
    params.get('destination') ||
    params.get('area') ||
    resolveLocationFilter(filterValues.where, { destinations, projectsByDestination }).destination ||
    '';
  const projectChips = chipDestination
    ? projectsByDestination[chipDestination] || []
    : [];

  const filterCount = [
    params.get('compound') || params.get('destination') || params.get('area') || params.get('where'),
    params.get('checkin'),
    params.get('guests') && Number(params.get('guests')) > 1 ? params.get('guests') : null,
    params.get('beds'),
    params.get('types'),
    params.get('priceMin') || params.get('priceMax'),
    params.get('features'),
  ].filter(Boolean).length;

  function applyFilters(next) {
    const sp = new URLSearchParams(params);
    ['compound', 'area', 'where', 'destination', 'project', 'checkin', 'checkout', 'guests', 'beds', 'types', 'priceMin', 'priceMax', 'q', 'features'].forEach(
      (k) => sp.delete(k)
    );

    const resolved = resolveLocationFilter(next.where || next.destination || next.compound, {
      destinations,
      projectsByDestination,
    });
    const destination = next.destination || resolved.destination;
    const compound = next.compound !== undefined ? next.compound : resolved.compound;
    if (destination) sp.set('destination', destination);
    if (compound) sp.set('compound', compound);
    if (resolved.q) sp.set('q', resolved.q);
    if (next.checkin) sp.set('checkin', next.checkin);
    if (next.checkout) sp.set('checkout', next.checkout);
    if (next.guests) sp.set('guests', String(next.guests));
    if (next.beds) sp.set('beds', String(next.beds));
    if (Array.isArray(next.types) && next.types.length) {
      sp.set('types', next.types.join(','));
    }
    let min = Number(next.priceMin) || 0;
    let max = Number(next.priceMax) || 0;
    if (min > 0 && max > 0 && min > max) {
      [min, max] = [max, min];
    }
    if (min > 0) sp.set('priceMin', String(min));
    if (max > 0) sp.set('priceMax', String(max));
    if (Array.isArray(next.features) && next.features.length) sp.set('features', next.features.join(','));
    sp.delete('page');
    setVisibleCount(PAGE_SIZE);
    setParams(sp, { replace: true });
  }

  function clearFilters() {
    const sp = new URLSearchParams();
    const sortKeep = params.get('sort');
    if (sortKeep) sp.set('sort', sortKeep);
    setParams(sp);
    setSheetOpen(false);
  }

  function setSort(key) {
    const sp = new URLSearchParams(params);
    if (key === 'recommended') sp.delete('sort');
    else sp.set('sort', key);
    setParams(sp);
  }

  function setCompoundChip(name) {
    const sp = new URLSearchParams(params);
    sp.delete('area');
    sp.delete('where');
    sp.delete('q');
    sp.set('destination', chipDestination);
    if (!name) {
      sp.delete('compound');
      sp.delete('project');
    } else {
      sp.set('compound', name);
    }
    setParams(sp);
  }

  function showMore() {
    setVisibleCount((n) => n + PAGE_SIZE);
  }

  function toggleFeature(key) {
    const sp = new URLSearchParams(params);
    const current = parseFeatures(sp.get('features'));
    const next = current.includes(key) ? current.filter((k) => k !== key) : [...current, key];
    if (next.length) sp.set('features', next.join(','));
    else sp.delete('features');
    setVisibleCount(PAGE_SIZE);
    setParams(sp, { replace: true });
  }

  const visible = displayed.slice(0, visibleCount);
  const hasMore = visibleCount < displayed.length;
  const activeFeatures = filterValues.features;
  const activeCompound = params.get('compound') || '';

  const pageTitle = filterValues.where
    ? t('search.staysIn', { where: filterValues.where })
    : t('search.allStays');

  return (
    <div className="min-h-screen bg-soul-paper">
      <Header />

      <section className="g-shell pb-6 pt-6 md:pb-10 md:pt-10">
        <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <h1 className="g-display soul-fade-up text-[clamp(44px,6.6vw,104px)] text-soul-blue" style={{ animationDelay: '0.08s' }}>
              {pageTitle}
            </h1>
            <p className="soul-fade-up mt-4 text-sm text-soul-muted" style={{ animationDelay: '0.16s' }}>
              {loading
                ? t('common.loading')
                : t('search.available', { count: displayed.length, noun: displayed.length === 1 ? nounSingular : nounPlural })}
            </p>
          </div>

          <div className="soul-fade-up flex flex-wrap items-center gap-3" style={{ animationDelay: '0.2s' }}>
            <div className="relative hidden sm:block">
              <button
                type="button"
                onClick={() => setSortOpen((o) => !o)}
                className="inline-flex h-[42px] items-center gap-2 rounded-full border border-soul-line bg-white px-4 text-[13px] font-semibold text-soul-blue transition-colors hover:border-soul-blue"
              >
                {t('search.sortPrefix', { label: t(SORT_KEYS[sort]) })}
                <ChevronDown size={14} aria-hidden="true" className={`text-soul-muted transition-transform ${sortOpen ? 'rotate-180' : ''}`} />
              </button>
              {sortOpen && (
                <div className="absolute end-0 top-full z-40 mt-2 min-w-[230px] rounded-[20px] border border-soul-line bg-white p-1.5 shadow-[0_30px_80px_-30px_rgba(15,44,77,0.45)]">
                  {Object.entries(SORT_KEYS).map(([key, labelKey]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => {
                        setSort(key);
                        setSortOpen(false);
                      }}
                      className={`block w-full rounded-2xl px-4 py-2.5 text-start text-sm font-medium ${
                        sort === key
                          ? 'bg-soul-blue-50 font-semibold text-soul-blue'
                          : 'text-soul-blue/80 hover:bg-soul-blue-50/60'
                      }`}
                    >
                      {t(labelKey)}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      </section>

      <div className="sticky top-[88px] z-30 border-y border-soul-line bg-soul-paper/90 px-4 py-3 backdrop-blur-md lg:hidden">
        <MobileSearchPill
          values={filterValues}
          filterCount={filterCount}
          onOpen={() => setSheetOpen(true)}
        />
      </div>

      <div className="g-shell grid gap-10 border-soul-line py-6 lg:grid-cols-[290px_minmax(0,1fr)] lg:items-start lg:border-t lg:py-10 xl:grid-cols-[310px_minmax(0,1fr)]">
        <PropertyFiltersSidebar
          values={filterValues}
          onApply={applyFilters}
          onClear={clearFilters}
        />

        <main className="min-w-0 pb-24 lg:pb-8">
          {projectChips.length > 0 && (
            <div className="g-noscrollbar mb-8 flex gap-2 overflow-x-auto whitespace-nowrap pb-1">
              <Chip active={!activeCompound} onClick={() => setCompoundChip('')}>
                {t('search.allDestination', { destination: chipDestination })}
              </Chip>
              {projectChips.map((name) => (
                <Chip
                  key={name}
                  active={activeCompound.toLowerCase() === name.toLowerCase()}
                  onClick={() => setCompoundChip(name)}
                >
                  {name}
                </Chip>
              ))}
            </div>
          )}

          <div className="g-noscrollbar mb-8 flex gap-2 overflow-x-auto whitespace-nowrap pb-1" role="group" aria-label={t('search.features')}>
            {HOME_FEATURES.slice(0, 6).map((f) => (
              <Chip key={f.key} active={activeFeatures.includes(f.key)} onClick={() => toggleFeature(f.key)}>
                {t(f.labelKey)}
              </Chip>
            ))}
          </div>

          {loading ? (
            <div className="grid grid-cols-1 gap-x-6 gap-y-12 sm:grid-cols-2 xl:grid-cols-3">
              {Array.from({ length: 6 }).map((_, i) => (
                <ListingCardSkeleton key={i} />
              ))}
            </div>
          ) : loadError ? (
            <div className="mx-auto max-w-lg py-20 text-center" role="alert">
              <p className="mb-8 leading-relaxed text-soul-muted">{t('search.loadError')}</p>
              <button type="button" className="g-btn g-btn-primary" onClick={() => setReloadKey((k) => k + 1)}>
                {t('search.tryAgain')}
              </button>
            </div>
          ) : displayed.length === 0 ? (
            <div className="mx-auto max-w-lg py-20 text-center">
              <h3 className="g-display text-[clamp(36px,4vw,56px)] text-soul-blue">
                {t('search.emptyHomes')}
              </h3>
              <p className="mb-8 mt-4 leading-relaxed text-soul-muted">
                {t('search.emptyHintRent')}
                {total > 0 ? ` ${t('search.liveOverall', { count: total, noun: nounPlural })}` : ''}
              </p>
              <Link to="/search" className="g-btn g-btn-primary">
                {t('search.resetFilters')}
              </Link>
            </div>
          ) : (
            <>
              <div className="grid grid-cols-1 gap-x-6 gap-y-12 sm:grid-cols-2 xl:grid-cols-3">
                {visible.map((u, i) => (
                  <Reveal key={u.id} delay={(i % 3) * 80}>
                    <ListingCard listing={u} carryDates={carryDates} />
                  </Reveal>
                ))}
              </div>

              <div className="mt-16 flex flex-col items-center gap-4">
                {hasMore && (
                  <button
                    type="button"
                    onClick={showMore}
                    className="g-btn g-btn-ghost"
                  >
                    {t('search.showMore')}
                  </button>
                )}
                <span className="g-index text-soul-muted">
                  {hasMore
                    ? t('search.showingOf', { shown: visible.length, total: displayed.length, noun: nounPlural })
                    : t('search.showingAll', { count: displayed.length, noun: nounPlural })}
                </span>
              </div>
            </>
          )}
        </main>
      </div>

      <FloatingFilterSort
        filterCount={filterCount}
        sort={sort}
        sortLabels={sortLabels}
        onOpenFilters={() => setSheetOpen(true)}
        onSort={setSort}
      />

      {sheetOpen && (
        <PropertyFiltersSidebar
          variant="sheet"
          values={filterValues}
          onApply={applyFilters}
          onClear={clearFilters}
          onClose={() => setSheetOpen(false)}
        />
      )}

      <Footer />
    </div>
  );
}

function Chip({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-block flex-none rounded-full border px-4 py-2 text-[13px] font-medium transition-colors duration-300 ${
        active
          ? 'border-soul-blue bg-soul-blue text-white'
          : 'border-soul-line bg-white text-soul-blue hover:border-soul-blue'
      }`}
    >
      {children}
    </button>
  );
}
