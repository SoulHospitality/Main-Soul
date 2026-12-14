const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const express = require('express');
const helmet = require('helmet');
const { mountClient, cacheControlFor, isApiPath } = require('./serveClient');

function makeDist() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'soul-dist-'));
  fs.writeFileSync(path.join(dir, 'index.html'), '<html>site</html>');
  fs.mkdirSync(path.join(dir, 'assets'));
  fs.writeFileSync(path.join(dir, 'assets', 'app-abc.js'), 'console.log(1)');
  fs.mkdirSync(path.join(dir, 'soul-brand'));
  fs.writeFileSync(path.join(dir, 'soul-brand', 'logo.svg'), '<svg/>');
  return dir;
}

async function withServer(app, fn) {
  const server = app.listen(0);
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    await fn(base);
  } finally {
    server.close();
  }
}

function buildApp(dist) {
  const app = express();
  app.use(helmet());
  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  const mounted = mountClient(app, dist);
  app.use((_req, res) => res.status(404).json({ error: 'Not found' }));
  return { app, mounted };
}

test('cache rules match the old Vercel headers', () => {
  assert.match(cacheControlFor('/assets/x.js'), /immutable/);
  assert.match(cacheControlFor('/soul-v2/a.webp'), /max-age=604800/);
  assert.match(cacheControlFor('/compounds/a.webp'), /max-age=604800/);
  assert.strictEqual(cacheControlFor('/favicon.ico'), null);
  assert.ok(isApiPath('/api/units'));
  assert.ok(isApiPath('/socket.io/'));
  assert.ok(!isApiPath('/apartments'));
});

test('does nothing when the website has not been built', () => {
  const { mounted } = buildApp(path.join(os.tmpdir(), 'no-such-dist-' + Date.now()));
  assert.strictEqual(mounted, false);
});

test('serves the site, deep links and assets; API stays JSON', async () => {
  const dist = makeDist();
  const { app, mounted } = buildApp(dist);
  assert.strictEqual(mounted, true);
  await withServer(app, async (base) => {
    const home = await fetch(base + '/');
    assert.strictEqual(home.status, 200);
    assert.strictEqual(await home.text(), '<html>site</html>');
    assert.strictEqual(home.headers.get('cache-control'), 'no-cache');
    assert.strictEqual(home.headers.get('content-security-policy'), null);

    const deep = await fetch(base + '/apartments/some-unit');
    assert.strictEqual(deep.status, 200);
    assert.strictEqual(await deep.text(), '<html>site</html>');

    const asset = await fetch(base + '/assets/app-abc.js');
    assert.strictEqual(asset.status, 200);
    assert.match(asset.headers.get('cache-control'), /immutable/);

    const brand = await fetch(base + '/soul-brand/logo.svg');
    assert.match(brand.headers.get('cache-control'), /max-age=604800/);

    const api = await fetch(base + '/api/health');
    assert.deepStrictEqual(await api.json(), { ok: true });
    assert.ok(api.headers.get('content-security-policy'), 'API keeps helmet CSP');

    const missingApi = await fetch(base + '/api/nope');
    assert.strictEqual(missingApi.status, 404);
    assert.deepStrictEqual(await missingApi.json(), { error: 'Not found' });

    const post = await fetch(base + '/apartments', { method: 'POST' });
    assert.strictEqual(post.status, 404);
  });
});
