import { useEffect, useMemo, useState } from 'react';
import { Info } from 'lucide-react';
import api from '../../api/http';
import { getMinimumStayNights, isGaiaUnit } from '../../utils/bookingRules';
import { useCurrency } from '../../context/CurrencyContext';
import { useLocale } from '../../context/LocaleContext';
import { isFreeBeachProject, isHaciendaWestUnit, resolveBeachAccessRates } from '../../utils/beachAccess';
import { brand, whatsappHref, listingWhatsAppMessage } from '../../theme/brand';
import { getDisplayPriceEgp } from '../../utils/displayPrice';
import BookingDrawer from '../booking/BookingDrawer';
import { ArrowDot } from '../ui/Editorial';


export default function ListingBookingCard({
  unit,
  blockedDates = [],
  checkoutDates = [],
  dailyPrices = {},
  initialCheckin = '',
  initialCheckout = '',
  initialGuests,
}) {
  const { t } = useLocale();
  const { formatPrice } = useCurrency();
  const money = (n) => formatPrice(n, { perNight: false }) || '—';
  const [drawerOpen, setDrawerOpen] = useState(false);
  const inquiryOnly = Boolean(unit?.disable_automatic_reservations);
  // The stay the guest picked (from search, or in the booking form), so the card can show the full total.
  const [stay, setStay] = useState({
    checkin: initialCheckin || '',
    checkout: initialCheckout || '',
    adults: typeof initialGuests === 'number' && initialGuests > 0 ? initialGuests : initialGuests?.adults || 1,
    children: initialGuests?.children || 0,
  });
  const [quote, setQuote] = useState(null);

  useEffect(() => {
    if (inquiryOnly || !unit?.slug || !stay.checkin || !stay.checkout) {
      setQuote(null);
      return undefined;
    }
    let cancelled = false;
    api
      .get(`/units/${unit.slug}/quote`, {
        params: {
          checkin: stay.checkin,
          checkout: stay.checkout,
          adults: stay.adults,
          teens: stay.children,
          guests: Number(stay.adults || 0) + Number(stay.children || 0),
        },
      })
      .then((r) => {
        if (!cancelled) setQuote(r.data);
      })
      .catch(() => {
        if (!cancelled) setQuote(null);
      });
    return () => {
      cancelled = true;
    };
  }, [inquiryOnly, unit?.slug, stay.checkin, stay.checkout, stay.adults, stay.children]);

  const total = quote?.available && Number(quote.total_egp) > 0 ? Number(quote.total_egp) : null;

  const todayKey = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Africa/Cairo',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  }, []);

  const todayFromCalendar = Number(dailyPrices?.[todayKey] || 0);
  const pricePerNight =
    todayFromCalendar > 0 ? todayFromCalendar : getDisplayPriceEgp(unit);

  const minNights = getMinimumStayNights(unit);
  const beach = resolveBeachAccessRates(unit, minNights);

  const guestSeed =
    typeof initialGuests === 'number' && initialGuests > 0
      ? { adults: initialGuests, children: 0, infants: 0 }
      : initialGuests && typeof initialGuests === 'object'
        ? initialGuests
        : { adults: 1, children: 0, infants: 0 };

  const beachSummary = (() => {
    if (beach.mode === 'free' || isFreeBeachProject(unit)) {
      return t('listing.beachFree');
    }
    if (beach.mode === 'flat' || isHaciendaWestUnit(unit)) {
      return t('listing.beachFlatStay', { amount: money(beach.flat || beach.adult) });
    }
    if (beach.mode === 'gaia_tiers' || isGaiaUnit(unit)) {
      return t('listing.gaiaBeachSummary');
    }
    if (!(beach.adult > 0)) return null;
    const dayLabel = beach.days === 1 ? t('common.day') : t('common.days');
    if (beach.extra > 0 && beach.extra !== beach.adult) {
      return t('listing.beachBaseExtra', { adult: money(beach.adult), extra: money(beach.extra), days: beach.days, dayLabel });
    }
    return t('listing.beachPerGuest', { adult: money(beach.adult), days: beach.days, dayLabel });
  })();

  const listingUrl = useMemo(() => {
    const base = String(brand.domain || '').replace(/\/$/, '');
    if (unit?.slug) return `${base}/listings/${unit.slug}`;
    if (typeof window !== 'undefined') return window.location.href;
    return base;
  }, [unit?.slug]);

  const inquiryHref = whatsappHref(listingWhatsAppMessage(listingUrl));
  const inquiryLabel = t('listing.whatsappInquiry');

  const whatsAppButton = (className, iconClassName = '') => (
    <a
      href={inquiryHref}
      target="_blank"
      rel="noopener noreferrer"
      className={className}
    >
      <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className={iconClassName}>
        <path d="M20.52 3.48A11.94 11.94 0 0012.04 0C5.5 0 .18 5.32.18 11.86c0 2.09.55 4.13 1.6 5.93L0 24l6.36-1.66a11.86 11.86 0 005.68 1.45h.01c6.54 0 11.86-5.32 11.86-11.86 0-3.17-1.23-6.15-3.39-8.45zM12.05 21.79h-.01a9.86 9.86 0 01-5.03-1.38l-.36-.21-3.77.99 1.01-3.68-.24-.38a9.84 9.84 0 01-1.51-5.26c0-5.44 4.43-9.87 9.88-9.87 2.64 0 5.12 1.03 6.98 2.9a9.81 9.81 0 012.89 6.98c0 5.44-4.43 9.87-9.84 9.87zm5.41-7.39c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.34.22-.64.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.76-1.66-2.06-.17-.3-.02-.46.13-.61.13-.13.3-.34.45-.51.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.07-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.5l-.57-.01a1.1 1.1 0 00-.79.37c-.27.3-1.04 1.01-1.04 2.47s1.07 2.87 1.21 3.07c.15.2 2.1 3.21 5.08 4.5.71.31 1.26.49 1.7.63.71.23 1.36.2 1.87.12.57-.08 1.76-.72 2-1.42.25-.7.25-1.29.17-1.42-.07-.13-.27-.2-.57-.35z" />
      </svg>
      {inquiryLabel}
    </a>
  );

  return (
    <>
      <div className="flex flex-col gap-6 rounded-[28px] border border-soul-line bg-white p-7 shadow-[0_40px_90px_-50px_rgba(15,44,77,0.55)] md:sticky md:top-[104px]">
        <div className="space-y-3 border-b border-soul-line pb-6">
          <p className="flex items-center gap-2.5 text-soul-muted">
            <span className="g-dot" />
            <span className="g-index">{inquiryOnly ? t('listing.inquiryOnly') : t('listing.reservation')}</span>
          </p>
          <div className="flex items-baseline gap-2">
            <span className="font-num text-[34px] font-semibold leading-none text-soul-blue">
              {pricePerNight != null ? money(pricePerNight) : t('listing.ratesOnRequest')}
            </span>
            {pricePerNight != null ? <span className="text-sm text-soul-muted">{t('common.perNight')}</span> : null}
          </div>
          {!inquiryOnly && pricePerNight != null ? (
            total != null ? (
              <p className="flex items-baseline justify-between gap-3 text-sm text-soul-muted">
                <span>{t('listing.totalNights', { count: quote.nights })}</span>
                <span className="font-num text-base font-semibold text-soul-blue">{money(total)}</span>
              </p>
            ) : (
              <p className="text-sm text-soul-muted">{t('listing.pickDatesForTotal')}</p>
            )
          ) : null}
          <div className="space-y-1.5 pt-1 text-sm text-soul-muted">
            {beachSummary && <p>{t('listing.beachAccess', { summary: beachSummary })}</p>}
            {inquiryOnly ? <p>{t('listing.inquiryOnlyNote')}</p> : null}
          </div>
        </div>
        <div className="flex gap-3 rounded-2xl bg-soul-blue-50 p-4 text-sm">
          <Info className="mt-0.5 h-4 w-4 flex-none text-soul-blue" strokeWidth={2} aria-hidden="true" />
          <div className="space-y-1">
            <p className="font-semibold text-soul-blue">{t('listing.whoCanBook')}</p>
            <p className="leading-relaxed text-soul-muted">{t('listing.whoCanBookText')}</p>
            <a href="#regulations" className="g-link inline-block pt-1 font-semibold text-soul-blue">
              {t('listing.readRegulations')}
            </a>
          </div>
        </div>
        <div className="flex flex-col gap-3">
          {inquiryOnly ? (
            whatsAppButton(
              'g-btn w-full !py-4 bg-[#25d366] text-white hover:bg-[#1ebe5a]'
            )
          ) : (
            <>
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="g-btn g-btn-primary w-full !py-4"
              >
                {t('listing.reserve')}
                <ArrowDot />
              </button>
              {whatsAppButton('g-btn g-btn-ghost w-full !py-4', 'text-[#25d366]')}
            </>
          )}
        </div>
      </div>

      <div className="fixed inset-x-0 bottom-0 z-40 flex flex-col gap-2 border-t border-soul-line bg-white/90 px-4 py-3 shadow-[0_-12px_30px_-16px_rgba(15,28,46,.25)] backdrop-blur-xl md:hidden">
        {inquiryOnly ? (
          whatsAppButton(
            'inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#25d366] px-5 py-3 text-sm font-semibold text-white'
          )
        ) : (
          <>
            <div className="flex items-center gap-3">
              <div className="flex-1 min-w-0">
                <div className="font-bold text-[17px] leading-tight truncate text-soul-blue">
                  {pricePerNight != null ? money(pricePerNight) : t('listing.ratesOnRequest')}
                  {pricePerNight != null && (
                    <span className="text-[12px] font-medium text-soul-muted"> {t('common.perNight')}</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="whitespace-nowrap rounded-full bg-soul-blue px-5 py-3 text-xs font-semibold tracking-wide text-white hover:bg-soul-blue-dark"
              >
                {t('listing.reserve')}
              </button>
            </div>
            {whatsAppButton(
              'inline-flex w-full items-center justify-center gap-2 rounded-full border border-soul-line px-5 py-2.5 text-sm font-semibold text-soul-blue',
              'text-[#25d366]'
            )}
          </>
        )}
      </div>

      {!inquiryOnly ? (
        <BookingDrawer
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          unit={unit}
          blockedDates={blockedDates}
          checkoutDates={checkoutDates}
          dailyPrices={dailyPrices}
          initialCheckin={stay.checkin}
          initialCheckout={stay.checkout}
          onStayChange={setStay}
          initialGuests={{ adults: stay.adults || guestSeed.adults, children: stay.children, infants: guestSeed.infants || 0 }}
        />
      ) : null}
    </>
  );
}
