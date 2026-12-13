import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Mail, Minus, Plus, UserRound, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext';
import { useCurrency } from '../../context/CurrencyContext';
import { useLocale } from '../../context/LocaleContext';
import api, { validatePromoCode } from '../../api/http';
import ListingDatePicker, { isoToLocalDate, localDateToIso } from '../listing/ListingDatePicker';
import { getMinimumStayNights } from '../../utils/bookingRules';
import IdentityPhotoUpload from './IdentityPhotoUpload';

const STEPS = ['booking.stepStay', 'booking.stepDetails', 'booking.stepConfirm'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

function getGuestLoad(adults, children) {
  return Number(adults || 0) + Number(children || 0) * 0.5;
}

function rangeHitsBlocked(checkin, checkout, blockedDates = []) {
  if (!checkin || !checkout || !blockedDates.length) return false;
  const set = new Set(blockedDates);
  for (let t = new Date(`${checkin}T00:00:00`); localDateToIso(t) < checkout; t.setDate(t.getDate() + 1)) {
    if (set.has(localDateToIso(t))) return true;
  }
  return false;
}

function FieldError({ id, children }) {
  if (!children) return null;
  return (
    <p id={id} role="alert" className="text-xs font-semibold normal-case tracking-normal text-rose-700">
      {children}
    </p>
  );
}

function IncrementControl({ label, hint, value, onIncrement, onDecrement, min = 0, t }) {
  return (
    <div className="flex items-center justify-between rounded-2xl border border-soul-line bg-white px-4 py-3">
      <div>
        <p className="text-sm font-semibold text-soul-blue">{label}</p>
        {hint && <p className="text-xs text-soul-muted">{hint}</p>}
      </div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onDecrement}
          disabled={value <= min}
          className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-soul-line text-soul-muted hover:border-soul-blue hover:text-soul-blue disabled:opacity-40"
          aria-label={t('booking.decreaseAria', { label })}
        >
          <Minus className="h-3.5 w-3.5" strokeWidth={2.2} />
        </button>
        <span className="min-w-8 text-center font-num text-sm font-semibold" aria-live="polite">{value}</span>
        <button
          type="button"
          onClick={onIncrement}
          className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-soul-line text-soul-muted hover:border-soul-blue hover:text-soul-blue"
          aria-label={t('booking.increaseAria', { label })}
        >
          <Plus className="h-3.5 w-3.5" strokeWidth={2.2} />
        </button>
      </div>
    </div>
  );
}

const labelClass = 'grid gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-soul-muted';
const inputBox = (invalid) =>
  `rounded-2xl border bg-white px-4 py-3 text-sm normal-case tracking-normal text-soul-ink outline-none ${
    invalid ? 'border-rose-400 focus-within:border-rose-500 focus:border-rose-500' : 'border-soul-line focus-within:border-soul-blue focus:border-soul-blue'
  }`;

export default function BookingDrawer({
  open,
  onClose,
  onStayChange,
  unit,
  blockedDates = [],
  checkoutDates = [],
  dailyPrices = {},
  initialCheckin = '',
  initialCheckout = '',
  initialGuests = { adults: 1, children: 0, infants: 0 },
  initialQuote = null,
}) {
  const navigate = useNavigate();
  const { user } = useAuth();
  const { t } = useLocale();
  const { formatPrice } = useCurrency();
  const money = (n) => formatPrice(n, { perNight: false }) || '—';
  const panelRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const [step, setStep] = useState(0);
  const [errors, setErrors] = useState({});
  const [acknowledged, setAcknowledged] = useState(false);
  const [promoCodeInput, setPromoCodeInput] = useState('');
  const [promoNote, setPromoNote] = useState({ text: '', ok: false });
  const [promo, setPromo] = useState({ code: '', percentage: 0, discountAmount: 0, isValid: false, loading: false });
  const [quote, setQuote] = useState(initialQuote);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [formState, setFormState] = useState({
    checkInDate: initialCheckin || '',
    checkOutDate: initialCheckout || '',
    adults: initialGuests.adults || 1,
    children: initialGuests.children || 0,
    infants: initialGuests.infants || 0,
    fullName: '',
    identityDocuments: [],
    phone: '',
    secondaryPhone: '',
    email: '',
    notes: '',
  });

  const minNights = getMinimumStayNights(unit);
  const capacity = Number(unit?.guests || unit?.capacity) || 8;
  const guestLoad = useMemo(
    () => getGuestLoad(formState.adults, formState.children),
    [formState.adults, formState.children]
  );
  const overCapacity = guestLoad > capacity;

  // Start from the page's dates and guests each time the form opens (not on every parent render, which would
  // undo what the guest changes inside the form).
  useEffect(() => {
    if (!open) return;
    setFormState((cur) => ({
      ...cur,
      checkInDate: initialCheckin || cur.checkInDate,
      checkOutDate: initialCheckout || cur.checkOutDate,
      adults: initialGuests.adults || cur.adults,
      children: initialGuests.children || cur.children,
      infants: initialGuests.infants || cur.infants,
    }));
    if (initialQuote) setQuote(initialQuote);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    onStayChange?.({
      checkin: formState.checkInDate,
      checkout: formState.checkOutDate,
      adults: formState.adults,
      children: formState.children,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [formState.checkInDate, formState.checkOutDate, formState.adults, formState.children]);

  useEffect(() => {
    if (!user) return;
    setFormState((cur) => ({
      ...cur,
      fullName: cur.fullName || user.full_name || user.user_metadata?.full_name || '',
      phone: cur.phone || user.phone || '',
      email: cur.email || user.email || '',
    }));
  }, [user]);

  useEffect(() => {
    if (!open) {
      setStep(0);
      setErrors({});
      setAcknowledged(false);
      setPromoNote({ text: '', ok: false });
      setPromoCodeInput('');
      setPromo({ code: '', percentage: 0, discountAmount: 0, isValid: false, loading: false });
    }
  }, [open]);

  // A real dialog: focus moves in, Tab stays inside, Escape closes, the page behind does not scroll,
  // and focus returns to the button that opened it.
  useEffect(() => {
    if (!open) return undefined;
    const opener = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    panelRef.current?.focus();
    function onKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseRef.current?.();
        return;
      }
      if (event.key !== 'Tab' || !panelRef.current) return;
      const items = [...panelRef.current.querySelectorAll(FOCUSABLE)].filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panelRef.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = previousOverflow;
      if (opener && typeof opener.focus === 'function') opener.focus();
    };
  }, [open]);

  useEffect(() => {
    if (!open || !unit?.slug || !formState.checkInDate || !formState.checkOutDate) {
      return undefined;
    }
    let cancelled = false;
    setQuoteLoading(true);
    const guests = Number(formState.adults || 0) + Number(formState.children || 0);
    api
      .get(`/units/${unit.slug}/quote`, {
        params: {
          checkin: formState.checkInDate,
          checkout: formState.checkOutDate,
          adults: formState.adults,
          teens: formState.children,
          guests,
        },
      })
      .then((r) => {
        if (!cancelled) setQuote(r.data);
      })
      .catch(() => {
        if (!cancelled) setQuote(null);
      })
      .finally(() => {
        if (!cancelled) setQuoteLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, unit?.slug, formState.checkInDate, formState.checkOutDate, formState.adults, formState.children]);

  const nights = quote?.nights || 0;
  const belowMinimumStay = nights > 0 && nights < minNights;
  const isOverlapping = useMemo(
    () => rangeHitsBlocked(formState.checkInDate, formState.checkOutDate, blockedDates),
    [formState.checkInDate, formState.checkOutDate, blockedDates]
  );

  const subtotal = Number(quote?.subtotal || 0);
  const cleaning = Number(quote?.cleaning_fee_egp || 0);
  const access = Number(quote?.access_fee_egp || 0);
  const service = Number(quote?.service_fee_egp || 0);
  const gross = Number(quote?.total_egp || 0);
  const nightlyRate = nights > 0 && subtotal > 0 ? Math.round(subtotal / nights) : Number(unit?.price_fallback || 0);

  const promoDiscount = promo.isValid
    ? promo.percentage > 0
      ? Math.round(gross * (promo.percentage / 100))
      : Number(promo.discountAmount || 0)
    : 0;
  const finalTotal = Math.max(0, gross - promoDiscount);

  if (!open) return null;

  function handleChange(field, value) {
    setFormState((cur) => ({ ...cur, [field]: value }));
    if (errors[field]) setErrors((cur) => ({ ...cur, [field]: '' }));
  }

  async function handlePromoValidation() {
    const code = String(promoCodeInput || '').trim();
    if (!code) {
      setPromo({ code: '', percentage: 0, discountAmount: 0, isValid: false, loading: false });
      setPromoNote({ text: '', ok: false });
      return;
    }
    setPromo((p) => ({ ...p, loading: true }));
    setPromoNote({ text: '', ok: false });
    try {
      const result = await validatePromoCode({
        code,
        amount: gross,
        email: formState.email,
        phone: formState.phone,
        unitSlug: unit?.slug,
        unitId: unit?.id,
      });
      setPromo({
        code: result.code,
        percentage: result.percentage,
        discountAmount: result.discountAmount,
        isValid: true,
        loading: false,
      });
      setPromoNote({ text: t('booking.promoAppliedMsg', { code: result.code }), ok: true });
    } catch (err) {
      setPromo({ code: '', percentage: 0, discountAmount: 0, isValid: false, loading: false });
      setPromoNote({ text: err.message || t('booking.invalidPromo'), ok: false });
    }
  }

  /** Problems that stop the guest leaving a step, keyed by the field they belong to. */
  function stepErrors(index) {
    const found = {};
    if (index === 0) {
      if (!formState.checkInDate || !formState.checkOutDate) found.dates = t('booking.needDates');
      else if (isOverlapping) found.dates = t('booking.overlap');
      else if (belowMinimumStay) found.dates = t('booking.minStay', { count: minNights });
      else if (quote && !quote.available) found.dates = quote.reason || t('booking.notAvailable');
    }
    if (index === 1) {
      if (!String(formState.fullName || '').trim()) found.fullName = t('booking.needName');
      if (!String(formState.phone || '').trim()) found.phone = t('booking.needPhone');
      const email = String(formState.email || '').trim();
      if (!email) found.email = t('booking.needEmail');
      else if (!EMAIL_RE.test(email)) found.email = t('booking.needValidEmail');
    }
    if (index === 2) {
      if (!formState.identityDocuments?.length) found.identityDocuments = t('booking.needId');
      if (!acknowledged) found.acknowledged = t('booking.needAck');
    }
    return found;
  }

  function showErrors(found) {
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      window.requestAnimationFrame(() => {
        const el = document.getElementById(`booking-field-${first}`);
        el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        el?.focus?.({ preventScroll: true });
      });
    }
  }

  function goNext() {
    const found = stepErrors(step);
    if (Object.keys(found).length) {
      showErrors(found);
      return;
    }
    setErrors({});
    setStep((s) => Math.min(STEPS.length - 1, s + 1));
    panelRef.current?.querySelector('[data-booking-body]')?.scrollTo({ top: 0 });
  }

  function handleSubmit(event) {
    event?.preventDefault?.();
    if (step < STEPS.length - 1) {
      goNext();
      return;
    }
    for (let i = 0; i < STEPS.length; i += 1) {
      const found = stepErrors(i);
      if (Object.keys(found).length) {
        setStep(i);
        showErrors(found);
        return;
      }
    }
    if (!quote?.available) {
      setStep(0);
      showErrors({ dates: quote?.reason || t('booking.notAvailable') });
      return;
    }

    const checkoutState = {
      unit,
      formState,
      quote,
      nights,
      nightlyRate,
      subtotalAmount: subtotal,
      cleaningFee: cleaning,
      accessFee: access,
      serviceFee: service,
      feeLines: quote?.lines || [],
      grossAmount: gross,
      discountPercentage: promo.percentage,
      discountAmount: promoDiscount,
      finalTotalAmount: finalTotal,
      promoCode: promo.isValid ? promo.code : '',
      totalAmount: finalTotal,
    };

    onClose?.();
    navigate('/checkout/payment', { state: checkoutState });
  }

  const priceRows = (
    <div className="grid gap-3 rounded-3xl border border-soul-line bg-soul-blue-50/40 p-4">
      <div className="flex items-center justify-between text-sm text-soul-muted">
        <span>{t('booking.nightlyRate')}</span>
        <span className="font-num font-semibold text-soul-blue">{money(nightlyRate)}</span>
      </div>
      <div className="flex items-center justify-between text-sm text-soul-muted">
        <span>{t('booking.subtotalNights', { count: nights || '—' })}</span>
        <span className="font-num font-semibold text-soul-blue">
          {quote?.offer?.discount_egp ? (
            <span className="me-1.5 text-xs font-normal text-soul-muted line-through">{money(quote.subtotal_before_offer)}</span>
          ) : null}
          {money(subtotal)}
        </span>
      </div>
      {quote?.offer?.discount_egp ? (
        <div className="flex items-center justify-between rounded-lg bg-emerald-50 px-2 py-1 text-sm text-emerald-800">
          <span>{quote.offer.name} · {quote.offer.discount_percent}%</span>
          <span className="font-num font-semibold">−{money(quote.offer.discount_egp)}</span>
        </div>
      ) : null}
      {cleaning > 0 && (
        <div className="flex items-center justify-between text-sm text-soul-muted">
          <span>{t('booking.cleaning')}</span>
          <span className="font-num font-semibold text-soul-blue">{money(cleaning)}</span>
        </div>
      )}
      {access > 0 && (
        <div className="flex items-center justify-between text-sm text-soul-muted">
          <span>{t('booking.accessBeach')}</span>
          <span className="font-num font-semibold text-soul-blue">{money(access)}</span>
        </div>
      )}
      {service > 0 && (
        <div className="flex items-center justify-between text-sm text-soul-muted">
          <span>{t('booking.serviceTax')}</span>
          <span className="font-num font-semibold text-soul-blue">{money(service)}</span>
        </div>
      )}
      {promo.isValid && (
        <div className="flex items-center justify-between text-sm text-emerald-700">
          <span>{t('booking.promoDiscount')}</span>
          <span className="font-num font-semibold">− {money(promoDiscount)}</span>
        </div>
      )}
    </div>
  );

  const isLast = step === STEPS.length - 1;

  return (
    <div className="fixed inset-0 z-[240] flex justify-end bg-slate-950/55 backdrop-blur-[2px]">
      <button type="button" tabIndex={-1} className="absolute inset-0 cursor-default" aria-label={t('common.close')} onClick={onClose} />

      <aside
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="booking-dialog-title"
        tabIndex={-1}
        className="relative flex h-full w-full max-w-none flex-col bg-white shadow-2xl outline-none lg:ms-auto lg:max-w-[50.4rem] lg:border-s lg:border-soul-line"
      >
        <div className="border-b border-soul-line px-6 pb-4 pt-5">
          <div className="flex items-start justify-between gap-4">
            <h2 id="booking-dialog-title" className="font-display text-2xl font-semibold text-soul-blue">
              {t('booking.bookTitle', { title: unit?.title || t('booking.thisResidence') })}
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-10 w-10 flex-none items-center justify-center rounded-full border border-soul-line text-soul-muted hover:border-soul-blue hover:text-soul-blue"
              aria-label={t('common.close')}
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <ol className="mt-4 grid grid-cols-3 gap-2" aria-label={t('booking.stepOf', { n: step + 1 })}>
            {STEPS.map((key, i) => (
              <li key={key} aria-current={i === step ? 'step' : undefined} className="min-w-0">
                <span className={`block h-1 rounded-full ${i <= step ? 'bg-soul-blue' : 'bg-soul-blue-100'}`} />
                <span className={`mt-2 block truncate text-xs ${i === step ? 'font-semibold text-soul-blue' : 'text-soul-muted'}`}>
                  {t(key)}
                </span>
              </li>
            ))}
          </ol>
        </div>

        <div data-booking-body className="flex-1 overflow-y-auto px-6 py-5">
          <form id="booking-drawer-form" onSubmit={handleSubmit} noValidate className="space-y-5">
            {step === 0 && (
              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-3 md:col-span-2">
                  <p className="text-xs font-semibold uppercase tracking-[0.18em] text-soul-muted">{t('booking.checkInOut')}</p>
                  <div id="booking-field-dates" tabIndex={-1} className="outline-none" aria-describedby={errors.dates ? 'booking-error-dates' : undefined}>
                    <ListingDatePicker
                      inline
                      value={{
                        start: isoToLocalDate(formState.checkInDate),
                        end: isoToLocalDate(formState.checkOutDate),
                      }}
                      onChange={({ start, end }) => {
                        setFormState((cur) => ({
                          ...cur,
                          checkInDate: start ? localDateToIso(start) : '',
                          checkOutDate: end ? localDateToIso(end) : '',
                        }));
                        setErrors((cur) => ({ ...cur, dates: '' }));
                      }}
                      blockedDates={blockedDates}
                      checkoutDates={checkoutDates}
                      dailyPrices={dailyPrices}
                      minNights={minNights}
                    />
                  </div>
                  <FieldError id="booking-error-dates">{errors.dates}</FieldError>
                  {!errors.dates && isOverlapping && (
                    <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                      {t('booking.overlapWarning')}
                    </p>
                  )}
                  {!errors.dates && belowMinimumStay && (
                    <p className="rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-semibold text-rose-700">
                      {t('booking.minStay', { count: minNights })}
                    </p>
                  )}
                </div>

                <IncrementControl
                  t={t}
                  label={t('booking.adults')}
                  hint={t('booking.adultsHint')}
                  value={formState.adults}
                  min={1}
                  onDecrement={() => handleChange('adults', Math.max(1, Number(formState.adults || 1) - 1))}
                  onIncrement={() => handleChange('adults', Number(formState.adults || 1) + 1)}
                />
                <IncrementControl
                  t={t}
                  label={t('booking.children')}
                  hint={t('booking.childrenHint')}
                  value={formState.children}
                  min={0}
                  onDecrement={() => handleChange('children', Math.max(0, Number(formState.children || 0) - 1))}
                  onIncrement={() => handleChange('children', Number(formState.children || 0) + 1)}
                />

                <div
                  className={`rounded-2xl border px-4 py-3 text-sm md:col-span-2 ${
                    overCapacity ? 'border-amber-200 bg-amber-50 text-amber-900' : 'border-soul-line bg-[#faf9f7] text-soul-muted'
                  }`}
                >
                  <div className="flex items-center justify-between gap-3">
                    <span className="font-medium text-soul-blue">{t('booking.guestLoad')}</span>
                    <span className="font-num font-semibold text-soul-blue">
                      {guestLoad} / {capacity}
                    </span>
                  </div>
                  <p className="mt-2 text-xs leading-5">{t('booking.guestLoadHint', { capacity })}</p>
                  {overCapacity && <p className="mt-2 text-xs font-semibold">{t('booking.overCapacity')}</p>}
                </div>

                <div className="md:col-span-2">{priceRows}</div>
              </div>
            )}

            {step === 1 && (
              <div className="grid gap-4 md:grid-cols-2">
                <label className={`${labelClass} md:col-span-2`}>
                  {t('booking.fullLegalName')}
                  <div className={`flex items-center gap-3 ${inputBox(errors.fullName)}`}>
                    <UserRound className="h-4 w-4 text-soul-muted" aria-hidden="true" />
                    <input
                      id="booking-field-fullName"
                      value={formState.fullName}
                      onChange={(e) => handleChange('fullName', e.target.value)}
                      className="w-full bg-transparent outline-none"
                      placeholder={t('booking.fullLegalNamePh')}
                      autoComplete="name"
                      aria-invalid={Boolean(errors.fullName)}
                      aria-describedby={errors.fullName ? 'booking-error-fullName' : undefined}
                    />
                  </div>
                  <FieldError id="booking-error-fullName">{errors.fullName}</FieldError>
                </label>

                <label className={labelClass}>
                  {t('booking.phone')}
                  <input
                    id="booking-field-phone"
                    type="tel"
                    value={formState.phone}
                    onChange={(e) => handleChange('phone', e.target.value)}
                    className={inputBox(errors.phone)}
                    placeholder={t('booking.phonePh')}
                    autoComplete="tel"
                    aria-invalid={Boolean(errors.phone)}
                    aria-describedby={errors.phone ? 'booking-error-phone' : undefined}
                  />
                  <FieldError id="booking-error-phone">{errors.phone}</FieldError>
                </label>
                <label className={labelClass}>
                  {t('booking.secondaryPhone')}
                  <input
                    type="tel"
                    value={formState.secondaryPhone}
                    onChange={(e) => handleChange('secondaryPhone', e.target.value)}
                    className={inputBox(false)}
                    placeholder={t('common.optional')}
                  />
                </label>

                <label className={`${labelClass} md:col-span-2`}>
                  {t('booking.email')}
                  <div className={`flex items-center gap-3 ${inputBox(errors.email)}`}>
                    <Mail className="h-4 w-4 text-soul-muted" aria-hidden="true" />
                    <input
                      id="booking-field-email"
                      type="email"
                      value={formState.email}
                      onChange={(e) => handleChange('email', e.target.value)}
                      className="w-full bg-transparent outline-none"
                      placeholder={t('booking.emailPh')}
                      autoComplete="email"
                      aria-invalid={Boolean(errors.email)}
                      aria-describedby={errors.email ? 'booking-error-email' : undefined}
                    />
                  </div>
                  <FieldError id="booking-error-email">{errors.email}</FieldError>
                </label>

                <label className={`${labelClass} md:col-span-2`}>
                  {t('booking.notes')}
                  <textarea
                    value={formState.notes}
                    onChange={(e) => handleChange('notes', e.target.value)}
                    rows={3}
                    className={inputBox(false)}
                    placeholder={t('booking.notesPh')}
                  />
                </label>

                <div className={`${labelClass} md:col-span-2`}>
                  <label htmlFor="booking-promo">{t('booking.promo')}</label>
                  <div className="flex gap-3">
                    <input
                      id="booking-promo"
                      value={promoCodeInput}
                      onChange={(e) => setPromoCodeInput(e.target.value)}
                      className={`w-full ${inputBox(false)}`}
                      placeholder={t('booking.promoPh')}
                    />
                    <button
                      type="button"
                      onClick={handlePromoValidation}
                      disabled={promo.loading || !gross}
                      className="inline-flex items-center justify-center rounded-2xl bg-soul-blue px-4 py-3 text-xs font-semibold uppercase tracking-widest text-white hover:bg-soul-blue-dark disabled:opacity-70"
                    >
                      {promo.loading ? t('booking.checking') : t('booking.verify')}
                    </button>
                  </div>
                  {promoNote.text ? (
                    <p className={`text-xs font-semibold normal-case tracking-normal ${promoNote.ok ? 'text-emerald-700' : 'text-rose-700'}`} role="status">
                      {promoNote.text}
                    </p>
                  ) : null}
                </div>
              </div>
            )}

            {step === 2 && (
              <div className="grid gap-5">
                <div>
                  <p className="mb-2 text-xs font-semibold uppercase tracking-[0.18em] text-soul-muted">{t('booking.idPhotos')}</p>
                  <div id="booking-field-identityDocuments" tabIndex={-1} className="outline-none">
                    <IdentityPhotoUpload
                      files={formState.identityDocuments}
                      onChange={(next) => handleChange('identityDocuments', next)}
                    />
                  </div>
                  <div className="mt-2">
                    <FieldError id="booking-error-identityDocuments">{errors.identityDocuments}</FieldError>
                  </div>
                </div>

                {priceRows}

                <div>
                  <label
                    className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-4 text-sm text-soul-blue ${
                      errors.acknowledged ? 'border-rose-400 bg-rose-50/50' : 'border-soul-line bg-white'
                    }`}
                  >
                    <input
                      id="booking-field-acknowledged"
                      type="checkbox"
                      checked={acknowledged}
                      onChange={(e) => {
                        setAcknowledged(e.target.checked);
                        if (e.target.checked) setErrors((cur) => ({ ...cur, acknowledged: '' }));
                      }}
                      className="mt-0.5 h-4 w-4 flex-none accent-soul-blue"
                      aria-describedby="booking-regulations-text"
                    />
                    <span className="space-y-1.5">
                      <span className="block font-semibold">{t('booking.ackRegulations')}</span>
                      <span id="booking-regulations-text" className="block leading-relaxed text-soul-muted">
                        {t('listing.whoCanBookText')}
                      </span>
                    </span>
                  </label>
                  <div className="mt-2">
                    <FieldError id="booking-error-acknowledged">{errors.acknowledged}</FieldError>
                  </div>
                </div>
              </div>
            )}
          </form>
        </div>

        <div className="border-t border-soul-line bg-white px-6 py-4">
          <div className="flex items-baseline justify-between gap-3 text-sm text-soul-muted">
            <span>{t('booking.estimatedTotal')}</span>
            <span className="font-num text-lg font-bold text-soul-blue" aria-live="polite">
              {quoteLoading ? '…' : money(finalTotal)}
            </span>
          </div>
          {quote && !quote.available ? (
            <p className="mt-1 text-xs text-rose-700">{quote.reason || t('booking.unavailable')}</p>
          ) : null}

          <div className="mt-3 flex gap-3">
            {step > 0 ? (
              <button
                type="button"
                onClick={() => {
                  setErrors({});
                  setStep((s) => Math.max(0, s - 1));
                }}
                className="inline-flex items-center justify-center rounded-full border border-soul-line px-6 py-4 text-xs font-semibold uppercase tracking-widest text-soul-blue hover:border-soul-blue"
              >
                {t('booking.back')}
              </button>
            ) : null}
            <button
              type="submit"
              form="booking-drawer-form"
              disabled={quoteLoading}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-full bg-soul-blue px-5 py-4 text-xs font-semibold uppercase tracking-widest text-white hover:bg-soul-blue-dark disabled:cursor-not-allowed disabled:opacity-70"
            >
              {isLast ? t('booking.proceedPayment') : t('booking.continue')}
            </button>
          </div>
          {isLast ? (
            <p className="mt-3 text-center text-xs text-soul-muted">
              {t('booking.noChargeYet')}{' '}
              <Link to="/cancellation-policy" target="_blank" rel="noopener noreferrer" className="g-link font-semibold text-soul-blue">
                {t('booking.cancellationPolicy')}
              </Link>
            </p>
          ) : null}
        </div>
      </aside>
    </div>
  );
}
