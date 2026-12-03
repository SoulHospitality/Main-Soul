const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { mergeContent } = require('./siteSettings');
const { sanitizeContent } = require('../routes/pms/siteSettingsAdmin');

describe('Site content: the mobile app part', () => {
  it('defaults to the website slideshow and every app section on', () => {
    const c = mergeContent({});
    assert.deepEqual(c.app, { hero: { source: 'website', slides: [] }, sections: { compounds: true, marquee: true, featured: true, trust: true, interlude: true, host: true, manifesto: true, partners: true } });
  });

  it('keeps the app’s own slides, cleans them and caps them at 6', () => {
    const slide = (n) => ({ src: `https://img.example/${n}.jpg`, seconds: 99, title_em_en: 'Red Sea', junk: 'x' });
    const out = sanitizeContent({ app: { hero: { source: 'custom', slides: [...Array(8)].map((_, i) => slide(i)).concat([{ src: 'javascript:alert(1)' }]) }, sections: { trust: false } } });
    assert.equal(out.app.hero.source, 'custom');
    assert.equal(out.app.hero.slides.length, 6);
    assert.equal(out.app.hero.slides[0].seconds, 60);
    assert.equal(out.app.hero.slides[0].junk, undefined);
    assert.equal(out.app.sections.trust, false);
    assert.equal(out.app.sections.featured, true);
  });

  it('drops unsafe slide links and unknown sources', () => {
    const out = sanitizeContent({ app: { hero: { source: 'other', slides: [{ src: 'javascript:alert(1)' }] } } });
    assert.equal(out.app.hero.source, 'website');
    assert.deepEqual(out.app.hero.slides, []);
  });

  it('leaves the website hero exactly as before', () => {
    const out = sanitizeContent({ hero: { mode: 'slideshow', slides: [{ src: '/a.jpg', seconds: 5 }] } });
    assert.equal(out.hero.mode, 'slideshow');
    assert.equal(out.hero.slides[0].src, '/a.jpg');
  });
});
