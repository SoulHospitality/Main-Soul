import { useEffect, useMemo, useState } from 'react';
import Header from '../components/layout/Header';
import Footer from '../components/layout/Footer';
import api from '../api/http';
import { useProjectCatalog } from '../hooks/useProjectCatalog';
import { AREAS } from '../data/compounds';
import { UNIT_TYPES } from '../admin/utils/formatters';
import { useLocale } from '../context/LocaleContext';
import { ArrowDot, PageHero, Reveal } from '../components/ui/Editorial';
import useSeo from '../seo/useSeo';
import { PAGE_SEO } from '../seo/seo';

const FURNISHING_OPTIONS = [
  { value: 'Fully Furnished', key: 'fullyFurnished' },
  { value: 'Semi Furnished', key: 'semiFurnished' },
  { value: 'Unfurnished', key: 'unfurnished' },
  { value: 'Negotiable', key: 'negotiable' },
];

const CONTACT_TIMES = [
  { value: 'Morning (9am–12pm)', key: 'morning' },
  { value: 'Afternoon (12pm–5pm)', key: 'afternoon' },
  { value: 'Evening (5pm–9pm)', key: 'evening' },
  { value: 'Anytime', key: 'anytime' },
];

const COUNTRY_CODES = [
  { code: '+20', label: 'Egypt (+20)' },
  { code: '+966', label: 'Saudi Arabia (+966)' },
  { code: '+971', label: 'UAE (+971)' },
  { code: '+974', label: 'Qatar (+974)' },
  { code: '+965', label: 'Kuwait (+965)' },
  { code: '+973', label: 'Bahrain (+973)' },
  { code: '+968', label: 'Oman (+968)' },
  { code: '+962', label: 'Jordan (+962)' },
  { code: '+961', label: 'Lebanon (+961)' },
  { code: '+212', label: 'Morocco (+212)' },
  { code: '+1', label: 'USA / Canada (+1)' },
  { code: '+44', label: 'UK (+44)' },
  { code: '+33', label: 'France (+33)' },
  { code: '+49', label: 'Germany (+49)' },
];

const EMPTY = {
  fullName: '',
  email: '',
  countryCode: '+20',
  phone: '',
  destination: '',
  project: '',
  furnishingStatus: '',
  propertyType: '',
  preferredContactTime: '',
};

const fieldBase =
  'w-full rounded-2xl border bg-soul-paper px-4 py-3.5 font-sans text-[15px] normal-case tracking-normal text-soul-blue outline-none transition placeholder:text-soul-muted focus:border-soul-blue focus:bg-white disabled:opacity-60';
const fieldClass = `${fieldBase} border-soul-line`;
const fieldClassMissing = `${fieldBase} border-rose-400`;

const REQUIRED_FIELDS = [
  ['fullName', 'owners.fullName'],
  ['email', 'owners.email'],
  ['phone', 'owners.phone'],
  ['destination', 'owners.destination'],
  ['project', 'owners.project'],
  ['propertyType', 'owners.propertyType'],
  ['furnishingStatus', 'owners.furnishing'],
  ['preferredContactTime', 'owners.contactTime'],
];

const STEPS = [
  ['owners.step0Title', 'owners.step0Body'],
  ['owners.step1Title', 'owners.step1Body'],
  ['owners.step2Title', 'owners.step2Body'],
];

export default function BecomeAHostPage() {
  useSeo(PAGE_SEO.owners);
  const { t } = useLocale();
  const { destinations, projectsByDestination } = useProjectCatalog();
  const destinationOptions = destinations?.length ? destinations : AREAS;

  const [form, setForm] = useState(EMPTY);
  const [submitting, setSubmitting] = useState(false);
  const [status, setStatus] = useState(null);
  const [showMissing, setShowMissing] = useState(false);
  const [homes, setHomes] = useState(null);

  useEffect(() => {
    let cancelled = false;
    api
      .get('/units', { params: { status: 'published', listing_type: 'rent', limit: 1 } })
      .then((r) => {
        if (!cancelled) setHomes(Number(r.data?.total) || null);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, []);

  const projectCount = useMemo(() => {
    const all = Object.values(projectsByDestination || {}).flat();
    return new Set(all.map((p) => String(p).toLowerCase())).size;
  }, [projectsByDestination]);
  const stats = [
    homes ? { value: homes, label: t('home.statHomes') } : null,
    projectCount ? { value: projectCount, label: t('home.statProjects') } : null,
    destinations?.length ? { value: destinations.length, label: t('home.statDestinations') } : null,
  ].filter(Boolean);

  const projectOptions = useMemo(() => {
    if (!form.destination || form.destination === 'Other') return [];
    return projectsByDestination?.[form.destination] || [];
  }, [form.destination, projectsByDestination]);

  const setField = (key) => (e) => {
    const value = e.target.value;
    setForm((f) => {
      if (key === 'destination') {
        return { ...f, destination: value, project: '' };
      }
      return { ...f, [key]: value };
    });
    setStatus(null);
  };

  const missing = REQUIRED_FIELDS.filter(([key]) => !String(form[key] || '').trim());
  const field = (key) => (showMissing && !String(form[key] || '').trim() ? fieldClassMissing : fieldClass);

  async function handleSubmit(e) {
    e.preventDefault();
    if (submitting) return;
    if (missing.length) {
      setShowMissing(true);
      setStatus({
        type: 'error',
        message: t('owners.missingFields', { fields: missing.map(([, label]) => t(label)).join(', ') }),
      });
      return;
    }
    setSubmitting(true);
    setStatus(null);
    try {
      await api.post('/host-requests', {
        full_name: form.fullName.trim(),
        email: form.email.trim(),
        country_code: form.countryCode,
        phone: form.phone.trim(),
        destination: form.destination,
        project: form.project,
        furnishing_status: form.furnishingStatus,
        property_type: form.propertyType,
        preferred_contact_time: form.preferredContactTime,
      });
      setForm({ ...EMPTY, countryCode: form.countryCode });
      setShowMissing(false);
      setStatus({
        type: 'success',
        message: t('owners.success'),
      });
    } catch (err) {
      setStatus({
        type: 'error',
        message: err.response?.data?.error || err.message || t('owners.error'),
      });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="bg-soul-paper">
      <Header overHero />
      <main>
        <PageHero
          image="/soul-brand/coast-hero-3.jpg"
          lead={t('owners.title')}
          body={t('owners.subtitle')}
        >
          <a href="#host-form" className="g-btn g-btn-light">
            {t('owners.formTitle')}
            <ArrowDot />
          </a>
        </PageHero>

        <section id="host-form" className="g-shell scroll-mt-28 py-20 md:py-28">
          <div className="grid gap-12 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20">
            <div className="lg:sticky lg:top-28 lg:self-start">
              <h2 className="g-display text-[clamp(40px,4.6vw,68px)] text-soul-blue">
                {t('owners.formTitle')}
              </h2>
              <p className="mt-5 max-w-md text-[15px] leading-[1.8] text-soul-muted">
                {t('owners.formBody')}
              </p>
              <h3 className="mt-12 text-[15px] font-semibold text-soul-blue">{t('owners.howTitle')}</h3>
              <ol className="mt-4 border-t border-soul-line">
                {STEPS.map(([title, body], i) => (
                  <Reveal
                    as="li"
                    key={title}
                    delay={i * 90}
                    className="grid grid-cols-[3rem_1fr] items-baseline gap-4 border-b border-soul-line py-5"
                  >
                    <span className="g-display font-num text-3xl text-soul-blue/45">{i + 1}</span>
                    <span>
                      <span className="block text-[15px] font-semibold text-soul-blue">{t(title)}</span>
                      <span className="mt-1 block text-[15px] leading-relaxed text-soul-muted">{t(body)}</span>
                    </span>
                  </Reveal>
                ))}
              </ol>
              {stats.length ? (
                <dl className="mt-10 grid grid-cols-3 gap-4">
                  {stats.map((st) => (
                    <div key={st.label}>
                      <dt className="text-sm text-soul-muted">{st.label}</dt>
                      <dd className="g-display font-num mt-1 text-[clamp(32px,3.4vw,44px)] text-soul-blue">{st.value}</dd>
                    </div>
                  ))}
                </dl>
              ) : null}
            </div>

            <form
              noValidate
              onSubmit={handleSubmit}
              className="rounded-[32px] border border-soul-line bg-white p-6 shadow-[0_40px_90px_-60px_rgba(15,44,77,0.55)] sm:p-10"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="grid gap-2 g-index text-soul-muted sm:col-span-2">
                  {t('owners.fullName')}
                  <input
                    type="text"
                    autoComplete="name"
                    value={form.fullName}
                    aria-invalid={showMissing && !String(form.fullName || '').trim()}
                    onChange={setField('fullName')}
                    className={field('fullName')}
                  />
                </label>

                <label className="grid gap-2 g-index text-soul-muted sm:col-span-2">
                  {t('owners.email')}
                  <input
                    type="email"
                    autoComplete="email"
                    value={form.email}
                    aria-invalid={showMissing && !String(form.email || '').trim()}
                    onChange={setField('email')}
                    className={field('email')}
                  />
                </label>

                <div className="sm:col-span-2">
                  <p className="mb-2 g-index text-soul-muted">
                    {t('owners.phone')}
                  </p>
                  <div className="flex flex-col gap-3 sm:flex-row">
                    <label className="sr-only" htmlFor="host-country-code">
                      {t('owners.countryCode')}
                    </label>
                    <select
                      id="host-country-code"
                      value={form.countryCode}
                      onChange={setField('countryCode')}
                      className={`${fieldClass} sm:max-w-[11.5rem]`}
                    >
                      {COUNTRY_CODES.map((c) => (
                        <option key={c.code} value={c.code}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                    <input
                      type="tel"
                      inputMode="tel"
                      autoComplete="tel-national"
                      placeholder={t('owners.phonePh')}
                      value={form.phone}
                    aria-invalid={showMissing && !String(form.phone || '').trim()}
                      onChange={setField('phone')}
                      className={field('phone')}
                    />
                  </div>
                </div>

                <label className="grid gap-2 g-index text-soul-muted">
                  {t('owners.destination')}
                  <select
                    value={form.destination}
                    aria-invalid={showMissing && !String(form.destination || '').trim()}
                    onChange={setField('destination')}
                    className={field('destination')}
                  >
                    <option value="">{t('owners.selectDestination')}</option>
                    {destinationOptions.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                    {!destinationOptions.includes('Other') && (
                      <option value="Other">{t('owners.other')}</option>
                    )}
                  </select>
                </label>

                <label className="grid gap-2 g-index text-soul-muted">
                  {t('owners.project')}
                  <select
                    value={form.project}
                    aria-invalid={showMissing && !String(form.project || '').trim()}
                    onChange={setField('project')}
                    className={field('project')}
                    disabled={!form.destination}
                  >
                    <option value="">
                      {form.destination ? t('owners.selectProject') : t('owners.pickDestinationFirst')}
                    </option>
                    {projectOptions.map((p) => (
                      <option key={p} value={p}>
                        {p}
                      </option>
                    ))}
                    <option value="Other">{t('owners.other')}</option>
                  </select>
                </label>

                <label className="grid gap-2 g-index text-soul-muted">
                  {t('owners.propertyType')}
                  <select
                    value={form.propertyType}
                    aria-invalid={showMissing && !String(form.propertyType || '').trim()}
                    onChange={setField('propertyType')}
                    className={field('propertyType')}
                  >
                    <option value="">{t('owners.selectType')}</option>
                    {UNIT_TYPES.map((type) => (
                      <option key={type} value={type}>
                        {type}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="grid gap-2 g-index text-soul-muted">
                  {t('owners.furnishing')}
                  <select
                    value={form.furnishingStatus}
                    aria-invalid={showMissing && !String(form.furnishingStatus || '').trim()}
                    onChange={setField('furnishingStatus')}
                    className={field('furnishingStatus')}
                  >
                    <option value="">{t('owners.selectStatus')}</option>
                    {FURNISHING_OPTIONS.map((o) => (
                      <option key={o.value} value={o.value}>
                        {t(`owners.${o.key}`)}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="grid gap-2 g-index text-soul-muted sm:col-span-2">
                  {t('owners.contactTime')}
                  <select
                    value={form.preferredContactTime}
                    aria-invalid={showMissing && !String(form.preferredContactTime || '').trim()}
                    onChange={setField('preferredContactTime')}
                    className={field('preferredContactTime')}
                  >
                    <option value="">{t('owners.selectTime')}</option>
                    {CONTACT_TIMES.map((c) => (
                      <option key={c.value} value={c.value}>
                        {t(`owners.${c.key}`)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>

              {status && (
                <p
                  className={`mt-6 rounded-2xl px-4 py-3 text-sm ${
                    status.type === 'success'
                      ? 'border border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border border-rose-200 bg-rose-50 text-rose-800'
                  }`}
                  role="status"
                >
                  {status.message}
                </p>
              )}

              <button
                type="submit"
                disabled={submitting}
                className="g-btn g-btn-primary mt-8 w-full !justify-between !py-4 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {submitting ? t('owners.sending') : t('owners.submit')}
                <ArrowDot />
              </button>
            </form>
          </div>
        </section>
      </main>
      <Footer />
    </div>
  );
}
