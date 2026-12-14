// After `vite build`: writes a copy of index.html for each guest page and each published home,
// with its own title, description, share image and structured data, plus sitemap.xml and
// robots.txt. Search engines and link previews (WhatsApp, Facebook) read these without running
// the app; the app then takes over as usual. Static files only, so Vercel serves them with no
// extra function or edge requests.
//
// It never fails the build: if the API cannot be reached, the homes are skipped and the rest is written.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PAGE_SEO, SITE, headTags, listingSeo } from '../src/seo/seo.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DIST = path.join(ROOT, 'dist');
const API = (process.env.SEO_API_BASE || `${SITE}/api`).replace(/\/+$/, '');
const TIMEOUT_MS = 15000;
const CONCURRENCY = 6;

const base = fs.readFileSync(path.join(DIST, 'index.html'), 'utf8');

/** index.html with this page's head tags in place of the defaults. */
function pageHtml(seo) {
  const stripped = base
    .replace(/\s*<meta[^>]*\sdata-seo[^>]*>/g, '')
    .replace(/\s*<link[^>]*\sdata-seo[^>]*>/g, '')
    .replace(/\s*<script type="application\/ld\+json" data-seo>[\s\S]*?<\/script>/g, '');
  return stripped.replace(/<title>[\s\S]*?<\/title>/, headTags(seo));
}

function writePage(urlPath, seo) {
  const dir = path.join(DIST, ...urlPath.split('/').filter(Boolean));
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'index.html'), pageHtml(seo));
}

async function getJson(url) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json' } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await fn(items[i], i);
      }
    })
  );
  return out;
}

async function loadHomes() {
  try {
    const list = await getJson(`${API}/units?limit=500`);
    const items = Array.isArray(list?.items) ? list.items.filter((u) => u?.slug) : [];
    return await mapLimit(items, CONCURRENCY, async (u) => {
      try {
        const detail = await getJson(`${API}/units/${encodeURIComponent(u.slug)}`);
        return { ...u, ...(detail?.unit || detail) };
      } catch {
        return u;
      }
    });
  } catch (err) {
    console.warn(`[seo] Homes skipped (could not reach ${API}): ${err.message}`);
    return [];
  }
}

const xmlEsc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

async function main() {
  const urls = [];
  for (const [key, seo] of Object.entries(PAGE_SEO)) {
    if (key !== 'home') writePage(seo.path, seo);
    urls.push({ loc: `${SITE}${seo.path}`, priority: key === 'home' ? '1.0' : key === 'search' ? '0.9' : '0.5' });
  }

  const homes = await loadHomes();
  for (const unit of homes) {
    const seo = listingSeo(unit);
    if (!seo) continue;
    writePage(`/listings/${unit.slug}`, seo);
    const lastmod = unit.updated_at ? new Date(unit.updated_at) : null;
    urls.push({
      loc: seo.url,
      priority: '0.8',
      ...(lastmod && !Number.isNaN(lastmod.getTime()) ? { lastmod: lastmod.toISOString().slice(0, 10) } : {}),
    });
  }

  const sitemap = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
    ...urls.map(
      (u) => `  <url><loc>${xmlEsc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}<priority>${u.priority}</priority></url>`
    ),
    '</urlset>',
    '',
  ].join('\n');
  fs.writeFileSync(path.join(DIST, 'sitemap.xml'), sitemap);

  fs.writeFileSync(
    path.join(DIST, 'robots.txt'),
    [
      'User-agent: *',
      'Allow: /',
      'Disallow: /admin',
      'Disallow: /account',
      'Disallow: /checkout',
      'Disallow: /receipt',
      'Disallow: /rate',
      'Disallow: /sales',
      '',
      `Sitemap: ${SITE}/sitemap.xml`,
      '',
    ].join('\n')
  );

  console.log(`[seo] Wrote ${Object.keys(PAGE_SEO).length - 1} pages, ${homes.length} homes, sitemap with ${urls.length} addresses.`);
}

main().catch((err) => {
  console.warn(`[seo] Prerender skipped: ${err.message}`);
});
