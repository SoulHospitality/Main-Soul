import { useEffect } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import Header from '../components/layout/Header';
import Footer from '../components/layout/Footer';
import BookingRequestSuccess from '../components/booking/BookingRequestSuccess';
import { useLocale } from '../context/LocaleContext';
import api from '../api/http';
import { forgetPaymobOrder, takePaymobOrder, trackPurchase } from '../lib/metaPixel';

/**
 * Meta Purchase is sent only when the server confirms the card payment (set by Paymob's signed
 * webhook), never from the status in this page's address. The webhook can land a few seconds
 * after the guest returns, so the status is asked for a short while.
 */
function usePurchaseConversion() {
  useEffect(() => {
    const order = takePaymobOrder();
    if (!order) return undefined;
    let stopped = false;
    let timer;
    let tries = 0;
    async function check() {
      if (stopped) return;
      tries += 1;
      try {
        const { data } = await api.get(`/bookings/card-sessions/${encodeURIComponent(order)}`);
        if (stopped) return;
        if (data?.status === 'paid') {
          forgetPaymobOrder();
          if (data.amount_egp > 0) trackPurchase(data.amount_egp, order);
          return;
        }
        if (data?.status === 'failed') {
          forgetPaymobOrder();
          return;
        }
      } catch (err) {
        const code = err?.response?.status;
        if (code === 404 || code === 401) {
          forgetPaymobOrder();
          return;
        }
      }
      if (tries < 20) timer = setTimeout(check, 3000);
    }
    check();
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, []);
}

export default function PaymentCallbackPage() {
  const { t } = useLocale();
  const [params] = useSearchParams();
  const status = params.get('status') || 'success';
  const bookingId = params.get('booking_id');
  const ok = status === 'success';
  usePurchaseConversion();


  if (ok) {
    return (
      <div>
        <Header />
        <BookingRequestSuccess
          title={t('payment.callbackOkTitle')}
          description={t('payment.callbackOkBody', {
            booking: bookingId ? t('payment.callbackOkBooking', { id: bookingId }) : '',
          })}
          note={t('payment.callbackOkNote')}
          primaryLabel={t('payment.browseStays')}
          primaryTo="/search"
          secondaryLabel={t('payment.myAccount')}
          secondaryTo="/account"
          LinkComponent={Link}
        />
        <Footer />
      </div>
    );
  }

  return (
    <div>
      <Header />
      <main className="mx-auto max-w-lg px-5 py-20 text-center">
        <h1 className="font-display text-4xl text-soul-blue">{t('payment.callbackFailTitle')}</h1>
        <p className="mt-4 text-soul-muted">{t('payment.callbackFailBody')}</p>
        <div className="mt-8 flex flex-col sm:flex-row gap-3 justify-center">
          <Link to="/search" className="btn-pill bg-soul-blue text-white px-6 py-3 font-semibold">
            {t('payment.browseStays')}
          </Link>
        </div>
      </main>
      <Footer />
    </div>
  );
}
