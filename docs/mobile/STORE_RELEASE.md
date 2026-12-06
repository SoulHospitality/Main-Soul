# Soul Hospitality app: store release sheet

Everything the Google Play Console and App Store Connect ask for, ready to paste.

## Identity
| Field | Value |
|---|---|
| App name | Soul Hospitality |
| Package / Bundle ID | `co.soulhospitality.app` |
| Version | 1.0.0 (build numbers are set by EAS automatically) |
| Category | Travel & Local (Play) / Travel (App Store) |
| Contact email | info@soulhospitality.co |
| Phone | 0150 000 9344 |
| Website | https://soulhospitality.co |
| Privacy policy | https://soulhospitality.co/privacy |
| Terms | https://soulhospitality.co/terms |
| Account deletion | https://soulhospitality.co/account/delete (in the app: Profile → Delete your account) |
| Store icon (Play, 512×512) | `Mobile/assets/images/store-icon-512.png` |

## Listing text

**Short description (Play, max 80 characters)**
- EN: `Book serviced holiday homes on the North Coast, Red Sea and Ain Sokhna.`
- AR: `احجز بيوت العطلات المخدومة في الساحل الشمالي والبحر الأحمر والعين السخنة.`

**Subtitle (App Store, max 30 characters)**
- EN: `Serviced homes by the sea`
- AR: `بيوت مخدومة على البحر`

**Full description (EN)**
> Soul Hospitality manages serviced holiday homes in Egypt's best coastal destinations: the North Coast, the Red Sea and Ain Sokhna.
>
> • Browse homes with real photos, prices and availability
> • Book and pay securely, then follow your booking in the app
> • Ask for housekeeping during your stay
> • Chat with our team any time
> • Save the homes you love
>
> Every home is prepared and looked after by the Soul team, from check-in to check-out.
>
> Soul team members sign in with their staff account to run reservations, operations and HR on the go.

**Full description (AR)**
> تدير سول هوسبيتاليتي بيوت عطلات مخدومة في أجمل الوجهات الساحلية في مصر: الساحل الشمالي والبحر الأحمر والعين السخنة.
>
> • تصفح البيوت بصور حقيقية وأسعار ومواعيد متاحة
> • احجز وادفع بأمان وتابع حجزك من التطبيق
> • اطلب خدمة التنظيف أثناء إقامتك
> • تحدث مع فريقنا في أي وقت
> • احفظ البيوت التي تعجبك
>
> كل بيت يجهزه ويعتني به فريق سول من تسجيل الوصول حتى المغادرة.
>
> يسجل أعضاء فريق سول الدخول بحساب الموظف لإدارة الحجوزات والتشغيل والموارد البشرية من أي مكان.

## Screenshots needed
Take them on a phone from the installed preview build (guest side; don't show real guest data):
1. Home  2. Explore / search results  3. A home's page  4. Booking dates and price  5. My bookings  6. Chat.
- Play: at least 2 phone screenshots (1080×1920 or similar), plus a 1024×500 feature graphic.
- App Store: 6.9" iPhone screenshots (1320×2868); the iPad isn't needed (tablet support is off).

## Review notes (paste into "App access" / "Sign-in information")
- Guest reviewer account: email and password are in `Desktop/Main-Soul-preserved/store-reviewer-accounts.txt` (never commit them).
- Text: "Browsing needs no account. Sign in from Profile → Sign in with the account above to see bookings, wishlist and account deletion. The staff (PMS) area is for Soul employees; a limited staff demo account is provided below." Add the staff demo account once the CEO creates it (User Management, a role with no guest data).
- Payments go through Paymob in a secure web page; no card data passes through the app.

## Google Play: Data safety answers
Data is encrypted in transit (HTTPS). Users can ask for deletion (link above). No data is sold or shared for advertising. No ads, no tracking, no analytics SDKs.

**Shared with a service provider (since 2026-12-06):** ID photos go to Anthropic (Claude Haiku 5.5) for an automated check that they show an ID or passport. In Play's form, "Photos" is collected **and shared** (purpose: App functionality / Fraud prevention, security and compliance); data is processed for the service only and not used for training. The privacy policy says this.

| Data | Collected | Why | Optional? |
|---|---|---|---|
| Name, email, phone | Yes | Account, bookings, contacting the guest | Required for booking |
| ID document photos | Yes (Photos), shared with Anthropic for the AI ID check | Required by Egyptian law for check-in; the AI check that the photo is an ID | Required for booking |
| Precise location | Yes, staff only | Clock-in at the office | Staff only |
| Purchase history | Yes | Bookings, receipts and Soul Points | Required for booking |
| Messages (chat) | Yes | Customer support | Optional |
| Files (CV) | Yes | Job applications | Optional |
| Device IDs (push token) | Yes (staff and signed-in guests) | Notifications | Optional |
| Payment card details | No (Paymob handles them) | – | – |

## App Store: privacy "nutrition label"
Data linked to the user, not used for tracking: Contact info (name, email, phone), User content (photos: ID documents, also sent to Anthropic for the automated ID check; customer support messages; other: CV), Purchases, Location (precise, staff only), Identifiers (user ID). "Data used to track you": none. Export compliance is answered in the build (`usesNonExemptEncryption: false`).

## Content rating
Questionnaire answers: no violence, no sexual content, no gambling, no drugs, users can't share content with each other (chat is with the company only), location is shared with the company only (staff). Expected rating: Everyone / 4+.

## Steps
1. **Google Play** ($25 once): create the developer account (organisation, needs the D-U-N-S number) → create app "Soul Hospitality" → fill the sections above → upload the AAB from the production build to **Internal testing** → after testing, promote to Production. New personal accounts need 12 testers for 14 days first; an organisation account doesn't.
2. **Android push**: create a Firebase project, add the Android app `co.soulhospitality.app`, download `google-services.json`, add it on expo.dev → project → Environment variables as a **file** variable named `GOOGLE_SERVICES_JSON` (production and preview), and upload the FCM V1 service-account key in expo.dev → Credentials → Android. Never commit the file (it's git-ignored). Then rebuild. Until then staff notifications work only in the in-app bell on Android.
3. **App Store** ($99 a year): enrol as an organisation (D-U-N-S) → then `npx eas-cli build -p ios --profile production` (EAS creates the certificates) → `npx eas-cli submit -p ios` → TestFlight → fill the listing → submit for review.
4. **App updates without the stores (EAS Update)**: changes to screens, text, styles and images reach installed apps. From `Mobile/`:
   - Test first: `npm run update:preview -- -m "what changed"` (reaches the preview APK).
   - Then: `npm run update:production -- -m "what changed"` (reaches store installs).
   - Phones download it in the background and show it the next time the app is opened from closed (up to two cold starts).
   - Native changes (a new package with native code, permissions, icon, splash, app.config changes) still need a new store build, **and `version` in app.config.ts must go up** (1.0.0 → 1.0.1): an update only reaches builds with the same version.
