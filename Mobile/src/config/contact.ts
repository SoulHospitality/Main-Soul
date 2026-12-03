/** Soul Hospitality's public contact details, as published on the website (Client/src/theme/brand.js). */
export const CONTACT = {
  phone: '+201500009344',
  phoneDisplay: '0150 000 9344',
  email: 'info@soulhospitality.co',
  whatsappUrl: 'https://wa.me/201500009344',
} as const;

/** The website's WhatsApp links (Client/src/theme/brand.js whatsappHref / listingWhatsAppMessage), same text. */
export const SITE_ORIGIN = 'https://soulhospitality.co';
export function whatsappHref(text?: string): string {
  const message = text === undefined ? 'Hi Soul — I have a question' : text;
  return message ? `${CONTACT.whatsappUrl}?text=${encodeURIComponent(message)}` : CONTACT.whatsappUrl;
}
export function listingWhatsAppMessage(slug: string): string {
  return `${SITE_ORIGIN}/listings/${slug}\nعندي استفسار بخصوص الوحده دي`;
}
