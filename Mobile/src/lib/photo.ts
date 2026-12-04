import { sharpImageUrl } from '@site/utils/imageUrl';

/**
 * A photo at the size it is shown, so phones download a fraction of the original:
 * - Google-hosted photos (lh3.googleusercontent.com, most unit photos): "=w<width>-rw", width cap in WebP
 *   (about half the bytes of the original at 720 px);
 * - Cloudinary photos: the website's rule (Client/src/utils/imageUrl.js), width cap, best format, good quality;
 * - anything else unchanged.
 */
export function photo(url: string | null | undefined, width: number): string {
  if (!url) return '';
  if (/^https:\/\/lh\d\.googleusercontent\.com\//.test(url)) {
    const base = url.replace(/=[a-z0-9-]+$/i, '');
    return `${base}=w${Math.round(width)}-rw`;
  }
  return sharpImageUrl(url, { width, quality: 'auto:good' }) as string;
}
