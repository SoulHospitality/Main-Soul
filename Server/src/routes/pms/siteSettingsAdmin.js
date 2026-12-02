const express = require('express');
const { query } = require('../../config/db');
const { requireRoles } = require('../../middleware/auth');
const { upload, attachCloudinaryUrls, setCloudinaryFolder, signDirectUpload, FOLDER_SITE } = require('../../config/cloudinary');
const {
  UNIT_ORDER_KEY,
  SITE_CONTENT_KEY,
  HERO_MAX_SLIDES,
  APP_MAX_SLIDES,
  APP_SECTIONS,
  setSetting,
  getUnitOrder,
  getSiteContent,
  mergeContent,
} = require('../../lib/siteSettings');

const router = express.Router();

const WEBSITE_ROLES = ['admin', 'web_developer', 'marketing_pr'];

const cleanText = (v, max = 600) => String(v ?? '').trim().slice(0, max);
const cleanUrl = (v) => {
  const s = cleanText(v, 1000);
  return /^(https?:\/\/|\/)/i.test(s) ? s : '';
};

const PORTFOLIO_SECTIONS = ['standard', 'destinations', 'partners', 'owners'];
const PORTFOLIO_HEADINGS = ['hero', 'standard', 'destinations', 'partners', 'owners'];
const LOGO_SIZES = ['s', 'm', 'l', 'xl'];

/** Portfolio page: headings per section, cards, logos and owner points. Unknown keys are dropped. */
function sanitizePortfolio(raw) {
  const src = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
  const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);
  const heading = (h) => ({
    eyebrow: cleanText(h.eyebrow, 60),
    title: cleanText(h.title, 80),
    title_light: cleanText(h.title_light, 80),
    intro: cleanText(h.intro, 400),
  });
  const out = {
    sections: Object.fromEntries(PORTFOLIO_SECTIONS.map((k) => [k, obj(src.sections)[k] !== false])),
  };
  for (const key of PORTFOLIO_HEADINGS) out[key] = heading(obj(src[key]));
  out.standard.pillars = list(obj(src.standard).pillars, 6)
    .map((p) => ({ title: cleanText(p?.title, 60), body: cleanText(p?.body, 300) }))
    .filter((p) => p.title || p.body);
  out.destinations.cards = list(obj(src.destinations).cards, 12)
    .map((c) => ({
      name: cleanText(c?.name, 60),
      location: cleanText(c?.location, 60),
      image: cleanUrl(c?.image),
      match: cleanText(c?.match, 160),
    }))
    .filter((c) => c.name && c.image);
  out.partners.logos = list(obj(src.partners).logos, 20)
    .map((l) => ({ name: cleanText(l?.name, 60), logo: cleanUrl(l?.logo), size: LOGO_SIZES.includes(l?.size) ? l.size : 'm' }))
    .filter((l) => l.logo);
  const owners = obj(src.owners);
  Object.assign(out.owners, {
    image: cleanUrl(owners.image),
    quote: cleanText(owners.quote, 160),
    button: cleanText(owners.button, 40),
    points: list(owners.points, 6)
      .map((p) => ({ title: cleanText(p?.title, 60), body: cleanText(p?.body, 300) }))
      .filter((p) => p.title || p.body),
  });
  const footer = obj(src.footer);
  out.footer = { tagline: cleanText(footer.tagline, 80), tagline_light: cleanText(footer.tagline_light, 80) };
  return out;
}

/** One slideshow slide (website hero or app hero): a photo, how long it shows, and its bilingual text. */
function sanitizeSlide(s) {
  return {
    src: cleanUrl(s?.src),
    seconds: Math.min(60, Math.max(2, Math.round(Number(s?.seconds) || 7))),
    title_light_en: cleanText(s?.title_light_en, 80),
    title_light_ar: cleanText(s?.title_light_ar, 80),
    title_em_en: cleanText(s?.title_em_en, 80),
    title_em_ar: cleanText(s?.title_em_ar, 80),
    subtitle_en: cleanText(s?.subtitle_en ?? s?.caption_en, 400),
    subtitle_ar: cleanText(s?.subtitle_ar ?? s?.caption_ar, 400),
  };
}

function sanitizeContent(body) {
  const merged = mergeContent(body);
  return {
    hero: {
      mode: merged.hero.mode,
      video_url: cleanUrl(merged.hero.video_url),
      slides: merged.hero.slides
        .map(sanitizeSlide)
        .filter((s) => s.src)
        .slice(0, HERO_MAX_SLIDES),
      title_light_en: cleanText(merged.hero.title_light_en, 80),
      title_light_ar: cleanText(merged.hero.title_light_ar, 80),
      title_em_en: cleanText(merged.hero.title_em_en, 80),
      title_em_ar: cleanText(merged.hero.title_em_ar, 80),
      subtitle_en: cleanText(merged.hero.subtitle_en, 400),
      subtitle_ar: cleanText(merged.hero.subtitle_ar, 400),
    },
    sections: Object.fromEntries(Object.entries(merged.sections).map(([k, v]) => [k, v !== false])),
    partners: merged.partners
      .map((p) => ({ label: cleanText(p?.label, 80), src: cleanUrl(p?.src) }))
      .filter((p) => p.src)
      .slice(0, 30),
    interlude: {
      image: cleanUrl(merged.interlude.image),
      lead_en: cleanText(merged.interlude.lead_en, 80),
      lead_ar: cleanText(merged.interlude.lead_ar, 80),
      em_en: cleanText(merged.interlude.em_en, 80),
      em_ar: cleanText(merged.interlude.em_ar, 80),
    },
    host: {
      image: cleanUrl(merged.host.image),
      title_en: cleanText(merged.host.title_en, 120),
      title_ar: cleanText(merged.host.title_ar, 120),
    },
    portfolio: sanitizePortfolio(merged.portfolio),
    app: {
      hero: {
        source: merged.app.hero.source,
        slides: merged.app.hero.slides.map(sanitizeSlide).filter((s) => s.src).slice(0, APP_MAX_SLIDES),
      },
      sections: Object.fromEntries(APP_SECTIONS.map((k) => [k, merged.app.sections[k] !== false])),
    },
  };
}

router.get('/site-settings/content', requireRoles(...WEBSITE_ROLES), async (_req, res, next) => {
  try {
    res.json(await getSiteContent());
  } catch (e) {
    next(e);
  }
});

router.put('/site-settings/content', requireRoles(...WEBSITE_ROLES), async (req, res, next) => {
  try {
    const content = sanitizeContent(req.body || {});
    await setSetting(SITE_CONTENT_KEY, content, req.user.id);
    res.json(content);
  } catch (e) {
    next(e);
  }
});

router.post(
  '/site-settings/upload',
  requireRoles(...WEBSITE_ROLES),
  setCloudinaryFolder(FOLDER_SITE),
  upload.single('image'),
  attachCloudinaryUrls,
  async (req, res) => {
    const url = req.file?.secure_url || req.file?.path || null;
    if (!url) return res.status(400).json({ error: 'Upload an image' });
    res.json({ url });
  }
);

/** Signed params for uploading the hero video straight from the browser to Cloudinary. */
router.post('/site-settings/video-upload', requireRoles(...WEBSITE_ROLES), (_req, res) => {
  if (!process.env.CLOUDINARY_API_SECRET || !process.env.CLOUDINARY_CLOUD_NAME) {
    return res.status(503).json({ error: 'Video uploads are not configured' });
  }
  res.json(signDirectUpload({ folder: FOLDER_SITE, publicId: `hero-${Date.now()}` }));
});

router.get('/site-settings/unit-order', requireRoles(...WEBSITE_ROLES), async (_req, res, next) => {
  try {
    const order = await getUnitOrder();
    const { rows } = await query(
      `SELECT id, title, unit_number, compound, area, cover_url, display_order
       FROM units
       WHERE status = 'published' AND COALESCE(listing_type, 'rent') = 'rent'
       ORDER BY area, display_order NULLS LAST, title`
    );
    const areas = [...new Set(rows.map((r) => r.area).filter(Boolean))];
    const rank = (d) => {
      const idx = order.destinations.findIndex((x) => x.toLowerCase() === String(d).toLowerCase());
      return idx === -1 ? Number.MAX_SAFE_INTEGER : idx;
    };
    const destinations = areas.sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
    res.json({
      mode: order.mode,
      destinations: destinations.map((name) => ({ name, units: rows.filter((r) => r.area === name) })),
    });
  } catch (e) {
    next(e);
  }
});

router.put('/site-settings/unit-order', requireRoles(...WEBSITE_ROLES), async (req, res, next) => {
  try {
    const destinations = (Array.isArray(req.body?.destinations) ? req.body.destinations : [])
      .map((d) => ({
        name: cleanText(d?.name, 120),
        unit_ids: (Array.isArray(d?.unit_ids) ? d.unit_ids : []).map(String).filter((id) => /^[0-9a-f-]{36}$/i.test(id)),
      }))
      .filter((d) => d.name);
    await setSetting(UNIT_ORDER_KEY, { mode: 'custom', destinations: destinations.map((d) => d.name) }, req.user.id);
    for (const d of destinations) {
      if (!d.unit_ids.length) continue;
      await query(
        `UPDATE units u SET display_order = o.pos
         FROM unnest($1::uuid[]) WITH ORDINALITY AS o(id, pos)
         WHERE u.id = o.id`,
        [d.unit_ids]
      );
    }
    res.json({ ok: true, mode: 'custom' });
  } catch (e) {
    next(e);
  }
});

router.post('/site-settings/unit-order/reset-random', requireRoles(...WEBSITE_ROLES), async (req, res, next) => {
  try {
    await query(`UPDATE units SET display_order = NULL WHERE display_order IS NOT NULL`);
    await setSetting(UNIT_ORDER_KEY, { mode: 'random', destinations: [] }, req.user.id);
    res.json({ ok: true, mode: 'random' });
  } catch (e) {
    next(e);
  }
});

module.exports = router;
module.exports.sanitizeContent = sanitizeContent;
