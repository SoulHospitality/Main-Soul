const fs = require('fs');
const path = require('path');
const express = require('express');

// Serves the built website (Client/dist) from this server, so the site does not
// depend on a separate static host. Mount it after every /api route.
//
// Caching mirrors what Client/vercel.json did: hashed assets for a year, brand
// images for a week, and index.html never cached so a deploy shows at once.
//
// Security headers: helmet's Content-Security-Policy and Cross-Origin-Opener-Policy
// are removed for website pages only. The website was served without them before
// (Vercel), and it loads third-party fonts, images, maps and the payment page; a
// CSP needs its own audit before it is switched on. API responses keep helmet's
// full set of headers.

const WEEK = 'public, max-age=604800, stale-while-revalidate=86400';
const WEEK_DIRS = ['/soul-brand/', '/soul-v2/', '/compounds/'];

function cacheControlFor(urlPath) {
  if (urlPath.startsWith('/assets/')) return 'public, max-age=31536000, immutable';
  if (WEEK_DIRS.some((d) => urlPath.startsWith(d))) return WEEK;
  return null;
}

function isApiPath(urlPath) {
  return urlPath === '/api' || urlPath.startsWith('/api/') || urlPath.startsWith('/socket.io');
}

function resolveClientDist() {
  return process.env.CLIENT_DIST || path.join(__dirname, '..', '..', '..', 'Client', 'dist');
}

function mountClient(app, distDir = resolveClientDist()) {
  const indexFile = path.join(distDir, 'index.html');
  if (!fs.existsSync(indexFile)) return false;

  const relaxSiteHeaders = (_req, res, next) => {
    res.removeHeader('Content-Security-Policy');
    res.removeHeader('Cross-Origin-Opener-Policy');
    next();
  };

  const staticFiles = express.static(distDir, {
    index: false,
    setHeaders: (res, filePath) => {
      const rel = '/' + path.relative(distDir, filePath).split(path.sep).join('/');
      const cc = cacheControlFor(rel);
      if (cc) res.setHeader('Cache-Control', cc);
    },
  });

  app.use((req, res, next) => {
    if (isApiPath(req.path)) return next();
    return relaxSiteHeaders(req, res, () => staticFiles(req, res, next));
  });

  // Single-page app: any other GET that is not an API call gets index.html.
  app.use((req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || isApiPath(req.path)) return next();
    res.setHeader('Cache-Control', 'no-cache');
    return res.sendFile(indexFile);
  });

  return true;
}

module.exports = { mountClient, cacheControlFor, isApiPath };
