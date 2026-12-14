// Page titles, descriptions, share images and structured data for the guest website.
// Plain JavaScript with no browser APIs: the app (useSeo) and the build-time prerender
// (scripts/prerender-seo.mjs) both use it, so Google and link previews see the same text.

export const SITE = 'https://soulhospitality.co';
export const BRAND = 'Soul Hospitality';
export const DEFAULT_IMAGE = `${SITE}/soul-v2/hero.jpg`;
const LOGO = `${SITE}/soul-brand/soul-logo.png`;

const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

function clip(s, max = 158) {
  const text = clean(s);
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), max - 20)).replace(/[,;:.\s]+$/, '')}…`;
}

function absolute(url) {
  if (!url) return DEFAULT_IMAGE;
  if (/^https?:\/\//i.test(url)) return url;
  return `${SITE}${url.startsWith('/') ? '' : '/'}${url}`;
}

function viewWord(view) {
  const v = String(view || '').toLowerCase();
  if (v.includes('sea') && v.includes('pool')) return 'Sea & pool view';
  if (v.includes('sea') && v.includes('lagoon')) return 'Sea & lagoon view';
  if (v.includes('sea')) return 'Sea-view';
  if (v.includes('lagoon')) return 'Lagoon-view';
  if (v.includes('pool')) return 'Pool-view';
  if (v.includes('garden')) return 'Garden-view';
  return '';
}

function homeKind(unit) {
  const beds = Number(unit.beds) || 0;
  const type = clean(unit.property_type) || 'Home';
  return beds > 0 ? `${beds}BR ${type}` : type === 'Home' ? 'Studio' : type;
}

function placeOf(unit) {
  const compound = clean(unit.compound || unit.project);
  const area = clean(unit.area || unit.city);
  if (compound && area && compound.toLowerCase() !== area.toLowerCase()) return `${compound}, ${area}`;
  return compound || area;
}

const OG_LOCALE = { en: 'en_US', ar: 'ar_EG' };

/** SEO for one home, e.g. "3BR Lagoon-view Chalet in IL Monte Galala, Ain Sokhna · Soul Hospitality". */
export function listingSeo(unit) {
  if (!unit) return null;
  const view = viewWord(unit.view);
  const place = placeOf(unit);
  const head = [view, homeKind(unit)].filter(Boolean).join(' ');
  const title = `${head}${place ? ` in ${place}` : ''} · ${BRAND}`;
  const guests = Number(unit.guests) || 0;
  const amenities = (Array.isArray(unit.amenities) ? unit.amenities : [])
    .filter((a) => typeof a === 'string' && !/bed lines|hangers|shampoo|body soap/i.test(a))
    .slice(0, 3);
  const summary = clean(unit.short_description);
  const facts = [
    `${homeKind(unit).replace(/^(\d+)BR/, '$1-bedroom')}${place ? ` in ${place}` : ''}`,
    guests ? `sleeps ${guests}` : '',
    view ? view.replace('-view', ' view').toLowerCase() : '',
    amenities.join(', ').toLowerCase(),
  ].filter(Boolean).join(' · ');
  const description = clip(summary ? `${summary} ${facts}.` : `${facts}. Book online or on WhatsApp with ${BRAND}.`);
  const url = `${SITE}/listings/${encodeURIComponent(unit.slug)}`;
  const image = absolute(unit.cover_url || (Array.isArray(unit.photo_urls) ? unit.photo_urls[0] : ''));
  const rating = Number(unit.average_rating) || 0;
  const reviews = Number(unit.review_count) || 0;
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': /villa|house|town/i.test(unit.property_type || '') ? 'House' : 'Apartment',
    name: title.replace(` · ${BRAND}`, ''),
    description,
    url,
    image: (Array.isArray(unit.photo_urls) && unit.photo_urls.length ? unit.photo_urls.slice(0, 8) : [image]).map(absolute),
    ...(Number(unit.beds) ? { numberOfBedrooms: Number(unit.beds), numberOfRooms: Number(unit.beds) } : {}),
    ...(Number(unit.baths) ? { numberOfBathroomsTotal: Number(unit.baths) } : {}),
    ...(guests ? { occupancy: { '@type': 'QuantitativeValue', maxValue: guests } } : {}),
    ...(Number(unit.size_m2) ? { floorSize: { '@type': 'QuantitativeValue', value: Number(unit.size_m2), unitCode: 'MTK' } } : {}),
    address: { '@type': 'PostalAddress', addressLocality: clean(unit.area || unit.city) || undefined, addressCountry: 'EG' },
    ...(rating > 0 && reviews > 0
      ? { aggregateRating: { '@type': 'AggregateRating', ratingValue: rating.toFixed(1), reviewCount: reviews, bestRating: 5 } }
      : {}),
    provider: { '@type': 'Organization', name: BRAND, url: SITE },
  };
  return { title, description, image, url, type: 'website', jsonLd };
}

const ORGANIZATION = {
  '@context': 'https://schema.org',
  '@type': 'LodgingBusiness',
  name: BRAND,
  url: SITE,
  logo: LOGO,
  image: DEFAULT_IMAGE,
  address: { '@type': 'PostalAddress', addressCountry: 'EG' },
  areaServed: ['North Coast', 'Ain Sokhna', 'El Gouna', 'Sheikh Zayed', 'New Cairo'],
};

/** SEO for the fixed pages. */
export const PAGE_SEO = {
  home: {
    path: '/',
    title: `${BRAND} · Holiday homes on the North Coast, Red Sea and in Cairo`,
    description:
      'Book serviced holiday homes in Egypt: chalets and villas on the North Coast, Ain Sokhna and El Gouna, and apartments in Sheikh Zayed and New Cairo. Pay online or book on WhatsApp.',
    jsonLd: ORGANIZATION,
  },
  search: {
    path: '/search',
    title: `Holiday homes for rent in Egypt · ${BRAND}`,
    description:
      'Browse every Soul Hospitality home: filter by destination, dates, guests, bedrooms, sea view, pool and price, and see the nightly price before you book.',
  },
  about: {
    path: '/about',
    title: `About us · ${BRAND}`,
    description: 'Soul Hospitality runs serviced holiday homes across Egypt’s best compounds, from the North Coast to the Red Sea and Cairo.',
  },
  owners: {
    path: '/owners',
    title: `Rent out your home with us · ${BRAND}`,
    description: 'Own a home in a top compound? Soul Hospitality lists, prices, cleans and looks after it, and pays you every month.',
  },
  contact: {
    path: '/contact',
    title: `Contact us · ${BRAND}`,
    description: 'Talk to Soul Hospitality on WhatsApp, by phone or by email, or visit our office.',
  },
  faq: {
    path: '/faq',
    title: `Questions and answers · ${BRAND}`,
    description: 'Check-in, payment, cancellation, beach access and house rules: answers to the questions guests ask most.',
  },
  compounds: {
    path: '/compounds',
    title: `Our compounds and destinations · ${BRAND}`,
    description: 'The compounds where Soul Hospitality homes are: North Coast, Ain Sokhna, El Gouna and Cairo.',
  },
};

/** SEO for search results filtered to one destination. */
export function destinationSeo(destination) {
  const where = clean(destination);
  if (!where) return { ...PAGE_SEO.search, url: `${SITE}/search` };
  return {
    title: `Holiday homes for rent in ${where} · ${BRAND}`,
    description: `Chalets, villas and apartments for rent in ${where}, run by Soul Hospitality. See the nightly price, book online or on WhatsApp.`,
    url: `${SITE}/search?destination=${encodeURIComponent(where)}`,
  };
}

/** Fills in the defaults every page shares. */
export function withDefaults(seo, locale = 'en') {
  const s = seo || PAGE_SEO.home;
  return {
    title: s.title || PAGE_SEO.home.title,
    description: s.description || PAGE_SEO.home.description,
    image: absolute(s.image || DEFAULT_IMAGE),
    url: s.url || `${SITE}${s.path || '/'}`,
    type: s.type || 'website',
    locale: OG_LOCALE[locale] || OG_LOCALE.en,
    jsonLd: s.jsonLd || null,
  };
}

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** The <head> tags for a page, as HTML (used by the build-time prerender). */
export function headTags(seo) {
  const s = withDefaults(seo);
  const tags = [
    `<title>${esc(s.title)}</title>`,
    `<meta name="description" content="${esc(s.description)}" data-seo />`,
    `<link rel="canonical" href="${esc(s.url)}" data-seo />`,
    `<meta property="og:site_name" content="${BRAND}" data-seo />`,
    `<meta property="og:type" content="${s.type}" data-seo />`,
    `<meta property="og:title" content="${esc(s.title)}" data-seo />`,
    `<meta property="og:description" content="${esc(s.description)}" data-seo />`,
    `<meta property="og:image" content="${esc(s.image)}" data-seo />`,
    `<meta property="og:url" content="${esc(s.url)}" data-seo />`,
    `<meta property="og:locale" content="${s.locale}" data-seo />`,
    `<meta name="twitter:card" content="summary_large_image" data-seo />`,
    `<meta name="twitter:title" content="${esc(s.title)}" data-seo />`,
    `<meta name="twitter:description" content="${esc(s.description)}" data-seo />`,
    `<meta name="twitter:image" content="${esc(s.image)}" data-seo />`,
  ];
  if (s.jsonLd) {
    tags.push(`<script type="application/ld+json" data-seo>${JSON.stringify(s.jsonLd).replace(/</g, '\\u003c')}</script>`);
  }
  return tags.join('\n    ');
}
