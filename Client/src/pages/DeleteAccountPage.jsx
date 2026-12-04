import { useState } from 'react';
import { Link } from 'react-router-dom';
import StaticPage from './StaticPages';
import { useAuth } from '../context/AuthContext';
import { useLocale } from '../context/LocaleContext';
import api from '../api/http';
import { brand } from '../theme/brand';

/**
 * /account/delete: a guest deletes their account (also the public link the app stores require). Signed out, it
 * explains what happens and how to sign in or ask by email. The server removes the sign-in and personal details
 * and keeps bookings and payments for the accounts (Server/src/lib/guestAccountDeletion.js).
 */
export default function DeleteAccountPage() {
  const { t, tList } = useLocale();
  const { user, signOut } = useAuth();
  const [confirm, setConfirm] = useState('');
  const [state, setState] = useState('idle');
  const [error, setError] = useState('');
  const word = t('deleteAccount.confirmWord');
  const ready = confirm.trim().toUpperCase() === word;

  const submit = async (e) => {
    e.preventDefault();
    if (!ready || state === 'busy') return;
    setState('busy');
    setError('');
    try {
      await api.post('/auth/account/delete', { confirm: confirm.trim() });
      signOut();
      setState('done');
    } catch (err) {
      setError(err.response?.data?.error || t('deleteAccount.failed'));
      setState('idle');
    }
  };

  return (
    <StaticPage title={t('deleteAccount.title')} eyebrow={t('deleteAccount.eyebrow')}>
      <p>{t('deleteAccount.intro')}</p>
      <section className="mt-8">
        <h2 className="g-display text-[clamp(22px,2.2vw,28px)] text-soul-blue">{t('deleteAccount.removedTitle')}</h2>
        <ul className="mt-3 list-disc space-y-1 ps-5">
          {tList('deleteAccount.removed').map((line) => <li key={line}>{line}</li>)}
        </ul>
      </section>
      <section className="mt-8">
        <h2 className="g-display text-[clamp(22px,2.2vw,28px)] text-soul-blue">{t('deleteAccount.keptTitle')}</h2>
        <ul className="mt-3 list-disc space-y-1 ps-5">
          {tList('deleteAccount.kept').map((line) => <li key={line}>{line}</li>)}
        </ul>
      </section>
      <p className="mt-6 font-medium">{t('deleteAccount.upcoming')}</p>

      <div className="mt-10 rounded-2xl border border-soul-line bg-white p-6">
        {state === 'done' ? (
          <p role="status" className="font-semibold text-soul-blue">{t('deleteAccount.done')}</p>
        ) : user ? (
          <form onSubmit={submit} className="space-y-4">
            <p className="text-sm text-soul-muted">{user.email}</p>
            <label className="block text-sm font-medium" htmlFor="delete-confirm">
              {t('deleteAccount.confirmLabel')}
            </label>
            <input
              id="delete-confirm"
              className="input max-w-xs"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="off"
              autoCapitalize="characters"
            />
            {error ? <p role="alert" className="text-sm text-red-600">{error}</p> : null}
            <button
              type="submit"
              disabled={!ready || state === 'busy'}
              className="rounded-full bg-red-600 px-6 py-3 text-sm font-semibold text-white disabled:opacity-40"
            >
              {state === 'busy' ? t('deleteAccount.deleting') : t('deleteAccount.button')}
            </button>
          </form>
        ) : (
          <div className="space-y-3">
            <p>{t('deleteAccount.signInFirst')}</p>
            <Link to="/sign-in" className="inline-block rounded-full bg-soul-blue px-6 py-3 text-sm font-semibold text-white">
              {t('deleteAccount.signIn')}
            </Link>
          </div>
        )}
        <p className="mt-6 text-sm text-soul-muted">{t('deleteAccount.noAccess', { email: brand.email })}</p>
      </div>
    </StaticPage>
  );
}
