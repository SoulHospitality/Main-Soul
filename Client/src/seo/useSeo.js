import { useEffect } from 'react';
import { BRAND, withDefaults } from './seo';

function setMeta(attr, key, content) {
  let el = document.head.querySelector(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    el.setAttribute('data-seo', '');
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonical(href) {
  let el = document.head.querySelector('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.setAttribute('rel', 'canonical');
    el.setAttribute('data-seo', '');
    document.head.appendChild(el);
  }
  el.setAttribute('href', href);
}

function setJsonLd(data) {
  document.head.querySelectorAll('script[type="application/ld+json"][data-seo]').forEach((el) => el.remove());
  if (!data) return;
  const el = document.createElement('script');
  el.type = 'application/ld+json';
  el.setAttribute('data-seo', '');
  el.textContent = JSON.stringify(data);
  document.head.appendChild(el);
}

/**
 * Sets the page title, description, canonical address, share (Open Graph / Twitter) tags and
 * structured data. Pass null while the page's data is loading to leave the tags as they are.
 */
export default function useSeo(seo, locale = 'en') {
  const key = seo ? JSON.stringify(seo) : '';
  useEffect(() => {
    if (!seo) return;
    const s = withDefaults(seo, locale);
    document.title = s.title || BRAND;
    setMeta('name', 'description', s.description);
    setCanonical(s.url);
    setMeta('property', 'og:type', s.type);
    setMeta('property', 'og:title', s.title);
    setMeta('property', 'og:description', s.description);
    setMeta('property', 'og:image', s.image);
    setMeta('property', 'og:url', s.url);
    setMeta('property', 'og:locale', s.locale);
    setMeta('name', 'twitter:card', 'summary_large_image');
    setMeta('name', 'twitter:title', s.title);
    setMeta('name', 'twitter:description', s.description);
    setMeta('name', 'twitter:image', s.image);
    setJsonLd(s.jsonLd);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, locale]);
}
