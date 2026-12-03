const { query } = require('../config/db');

const CACHE_MS = 30_000;
const cache = new Map();

const UNIT_ORDER_KEY = 'unit_order';
const SITE_CONTENT_KEY = 'site_content';

const DEFAULT_UNIT_ORDER = { mode: 'random', destinations: [] };

const HOME_SECTIONS = ['compounds', 'marquee', 'featured', 'trust', 'interlude', 'host', 'manifesto', 'partners'];

const HERO_MAX_SLIDES = 4;

/** The mobile app's home screen, controlled from the same PMS page as the website. */
const APP_MAX_SLIDES = 6;
// The app's Home has the website's sections; these switches hide one in the app only.
const APP_SECTIONS = HOME_SECTIONS;
const DEFAULT_APP_CONTENT = {
  // 'website' = show the website's slideshow photos; 'custom' = the app's own slides below.
  hero: { source: 'website', slides: [] },
  sections: Object.fromEntries(APP_SECTIONS.map((s) => [s, true])),
};

const DEFAULT_SITE_CONTENT = {
  hero: {
    mode: 'video',
    video_url: '',
    slides: [],
    title_light_en: '',
    title_light_ar: '',
    title_em_en: '',
    title_em_ar: '',
    subtitle_en: '',
    subtitle_ar: '',
  },
  sections: Object.fromEntries(HOME_SECTIONS.map((s) => [s, true])),
  partners: [],
  interlude: { image: '', lead_en: '', lead_ar: '', em_en: '', em_ar: '' },
  host: { image: '', title_en: '', title_ar: '' },
  // Brand portfolio page (/portfolio). Empty text or lists keep the built-in copy.
  portfolio: {},
  app: DEFAULT_APP_CONTENT,
};

let tableChecked = false;
async function ensureSiteSettingsTable() {
  if (tableChecked) return;
  try {
    await query(`
      CREATE TABLE IF NOT EXISTS public.site_settings (
        key text PRIMARY KEY,
        value jsonb NOT NULL DEFAULT '{}'::jsonb,
        updated_at timestamptz NOT NULL DEFAULT now(),
        updated_by integer REFERENCES public.staff_users(id) ON DELETE SET NULL
      )
    `);
    tableChecked = true;
  } catch (err) {
    console.error('Failed to ensure site_settings table:', err?.message || err);
  }
}

async function getSetting(key, fallback) {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.value;
  let value = fallback;
  try {
    await ensureSiteSettingsTable();
    const { rows } = await query(`SELECT value FROM site_settings WHERE key = $1`, [key]);
    if (rows[0]) value = rows[0].value;
  } catch (err) {
    if (err.code !== '42P01') throw err;
  }
  cache.set(key, { value, at: Date.now() });
  return value;
}

async function setSetting(key, value, userId) {
  await ensureSiteSettingsTable();
  const validUserId = typeof userId === 'number' && Number.isInteger(userId) ? userId : null;
  try {
    await query(
      `INSERT INTO site_settings (key, value, updated_at, updated_by)
       VALUES ($1, $2::jsonb, now(), $3)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`,
      [key, JSON.stringify(value), validUserId]
    );
  } catch (err) {
    if (err.code === '23503' || err.code === '42P01') {
      try {
        await query(
          `INSERT INTO site_settings (key, value, updated_at, updated_by)
           VALUES ($1, $2::jsonb, now(), NULL)
           ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = NULL`,
          [key, JSON.stringify(value)]
        );
      } catch (innerErr) {
        console.error('setSetting fallback failed:', innerErr?.message || innerErr);
      }
    } else {
      throw err;
    }
  }
  cache.set(key, { value, at: Date.now() });
  return value;
}

async function getUnitOrder() {
  const raw = await getSetting(UNIT_ORDER_KEY, DEFAULT_UNIT_ORDER);
  return {
    mode: raw?.mode === 'custom' ? 'custom' : 'random',
    destinations: Array.isArray(raw?.destinations) ? raw.destinations.map(String).filter(Boolean) : [],
  };
}

function mergeContent(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    hero: {
      ...DEFAULT_SITE_CONTENT.hero,
      ...(src.hero || {}),
      mode: src.hero?.mode === 'slideshow' ? 'slideshow' : 'video',
      slides: Array.isArray(src.hero?.slides) ? src.hero.slides.slice(0, HERO_MAX_SLIDES) : [],
    },
    sections: { ...DEFAULT_SITE_CONTENT.sections, ...(src.sections || {}) },
    partners: Array.isArray(src.partners) ? src.partners : [],
    interlude: { ...DEFAULT_SITE_CONTENT.interlude, ...(src.interlude || {}) },
    host: { ...DEFAULT_SITE_CONTENT.host, ...(src.host || {}) },
    portfolio: src.portfolio && typeof src.portfolio === 'object' && !Array.isArray(src.portfolio) ? src.portfolio : {},
    app: mergeAppContent(src.app),
  };
}

function mergeAppContent(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    hero: {
      source: src.hero?.source === 'custom' ? 'custom' : 'website',
      slides: Array.isArray(src.hero?.slides) ? src.hero.slides.slice(0, APP_MAX_SLIDES) : [],
    },
    sections: Object.fromEntries(APP_SECTIONS.map((k) => [k, src.sections?.[k] !== false])),
  };
}

async function getSiteContent() {
  return mergeContent(await getSetting(SITE_CONTENT_KEY, DEFAULT_SITE_CONTENT));
}

module.exports = {
  UNIT_ORDER_KEY,
  SITE_CONTENT_KEY,
  HOME_SECTIONS,
  HERO_MAX_SLIDES,
  APP_MAX_SLIDES,
  APP_SECTIONS,
  mergeAppContent,
  getSetting,
  setSetting,
  getUnitOrder,
  getSiteContent,
  mergeContent,
};
