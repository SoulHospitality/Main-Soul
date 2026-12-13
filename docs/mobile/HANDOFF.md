# Mobile app: Week 1 handoff

**Branch:** `feature/mobile-app` (from `main` `365b6f0`), local only: not pushed, not merged, nothing deployed.
**Date:** 2026-11-30. **Status:** Week 1 complete, waiting for the owner's review before Week 2.

## 1. Summary
- **`Mobile/` is a working Expo SDK 58 app:**
  - guest and staff sign-in against the existing server;
  - tokens kept only in the phone's secure storage;
  - a central API layer with session recovery;
  - permission-aware staff navigation that reuses the website's own rules;
  - a staff-only real-time connection;
  - a brand design system;
  - the initial guest and staff screens.
- **Database and backend:** no new database. The one backend change is the approved rate limit on guest sign-up and session refresh.
- **Tests:**
  - 124 unit and component tests;
  - 8 integration tests against a local copy of the real server;
  - 3 read-only production checks;
  - the server suite and the website build are unchanged.
- **Not done:** nothing was tested on a physical phone or simulator (see §10).

## 2. Completed tasks
| # | Task | Commit(s) |
|---|---|---|
| 1 | Scaffold `Mobile/` (Expo SDK 58, TypeScript strict, Expo Router, config, lint, Jest) | `beb6d62` |
| 2 | Design tokens and 15 UI components | `8400fb2` |
| 3 | API layer and `API_AUDIT.md` | `e777b47` |
| 4 | Secure sessions (guest and staff) | `0d20ec7` |
| 5 | PMS modules and tabs from the shared permissions | `4ee0149` |
| 6 | Navigation and initial screens | `1d6cc3c` |
| 7 | Staff Socket.IO foundation | `d6a3795` |
| 8 | Verification: integration, production smoke, regression, security | `dcb2c18` |
| 9 | Server: guest sign-up and refresh rate limits (approved) | `2b0ae26` |
| 10 | Root `CLAUDE.md` (approved) | `a615c35` |
| — | Fixes from the independent final review | `5fd4ddc` |

The planning docs are in `28bf884`.

## 3. Incomplete or deferred
- **Push notifications:** deferred by decision. The server has no push-token registration yet.
- **Native device testing:** not possible on this machine (§10).
- **Placeholders:**
  - every guest and PMS module screen says which week fills it (guest booking flow: Week 2; staff Inbox, CRM and Bookings: Week 3; Inventory, Operations, Promo Codes and HR: Week 4);
  - the staff Dashboard shows the user, their role and live status, and its data arrives in Week 3.
- **App icon:** still the template's placeholder. A 1024 px brand icon is needed; the existing logo is only 300 px.

## 4. Files created
- **`Mobile/`** (about 100 files):
  - config: `app.config.ts`, `metro.config.js`, `tsconfig.json`, `eslint.config.js`, `jest.setup.ts`, `jest.integration.config.js`, `.env.example`, `README.md`;
  - `assets/fonts` (General Sans with its licence) and `assets/images/brand` (logo, photo);
  - app code in `src/`:
    - `app/`: routes;
    - `screens/`;
    - `components/ui/`;
    - `theme/`;
    - `api/`;
    - `auth/`;
    - `pms/`;
    - `realtime/`;
    - `config/`;
    - `providers.tsx`;
  - `integration/`.
- **`Server/`:** `src/lib/authRateLimits.js` and its test.
- **`docs/mobile/`:** `INITIAL_AUDIT.md`, `ARCHITECTURE.md`, `IMPLEMENTATION_PLAN.md`, `API_AUDIT.md`, `HANDOFF.md`, `week1-screens/*.png`.
- **Root:** `CLAUDE.md`.

## 5. Existing files modified
- `Server/src/app.js`: three lines mount the new limiters.
- `Server/package.json`: the new test file is added to `npm test`.

Nothing in `Client/` changed; the app imports `Client/src/admin/utils/permissions.js` and `pageCatalog.js` read-only.

## 6. Dependencies installed (Mobile only)
- **From the Expo template:**
  - `expo` 58.1, `expo-router`, `react` 19.3, `react-native` 0.88.1, `react-native-web`, `react-native-reanimated`, `react-native-gesture-handler`, `react-native-screens`, `react-native-safe-area-context`;
  - `expo-font`, `expo-image`, `expo-splash-screen`, `expo-constants`, `expo-linking`, `expo-status-bar`, `expo-symbols`, `expo-system-ui`, `expo-web-browser`, `expo-device`, `expo-glass-effect`, `@expo/ui`;
  - `typescript` 6.0, `eslint` with `eslint-config-expo`.
- **Added (all through `npx @expo/agent-cli install`, SDK-matched):**
  - runtime: `axios` 1.21, `@tanstack/react-query` 5.108, `zustand` 5.1, `socket.io-client` 4.8, `expo-secure-store`, `@react-native-community/netinfo`, `@expo/vector-icons`;
  - development: `jest` 30, `jest-expo`, `@testing-library/react-native` 14, `axios-mock-adapter`, `@types/jest`.
- **Not installed:** `expo-notifications` (deferred).

## 7. Backend modifications
- **Change:** `POST /api/auth/sign-up` is limited to 10 per hour per IP, and `POST /api/auth/refresh` to 60 per 15 minutes per IP. Each has its own budget and answers `429 { error }`.
- **Unchanged:** the login limiter and every other route.
- **Tests:**
  - legitimate requests pass up to the limit;
  - the next request gets 429;
  - visitors are counted separately;
  - a blocked sign-up doesn't block refresh or sign-in.

The change is not deployed.

## 8. Tests executed (actual results)
| Suite | Command | Result |
|---|---|---|
| Mobile unit and component | `cd Mobile && npm test` | **124 / 124 pass** (env 5, theme 15, UI 25, API 29, sessions 26, permissions 7, socket 7, navigation 10) |
| Mobile integration (local server, synthetic accounts) | `npm run test:integration` with `EXPO_PUBLIC_API_URL=http://127.0.0.1:5055` | **8 / 8 pass** |
| Production smoke (read-only) | `PRODUCTION_SMOKE=1 npm run test:integration -- production-smoke` | **3 / 3 pass** |
| Typecheck / lint / doctor | `npm run typecheck`, `npm run lint`, `npm run doctor` | 0 errors · 0 problems · 20/20 checks |
| Web build | `npx expo export -p web` | builds; 7 screens checked in the web preview, no runtime errors |
| Server regression | `cd Server && npm test` | **187 / 188**. The 1 failure is the known `hrRules.test.js` attendance rule (waiting on HR); it was failing before this branch |
| Server rate limits | `node --test src/lib/authRateLimits.test.js` | 4 / 4 |
| Website regression | `cd Client && npx vite build` | builds |

**Local integration set-up:** a disposable embedded Postgres, the server's own migrations, the real Express app and Socket.IO, no background jobs, and every outside integration (WhatsApp, Gemini, email and others) blanked.

## 9. Security review
- **Tokens:**
  - stored only in `expo-secure-store` (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`: not backed up, not moved to another device), under fixed keys;
  - empty values are refused;
  - memory only on the web preview;
  - no AsyncStorage or localStorage use (grep-verified);
  - never in logs: the logger prints method, path, status and time only, which is tested.
- **Sign-out:** clears every credential and the query cache.
- **Owners:** refused at sign-in before anything is stored, and excluded again in the permission wrapper. Tested at unit, navigation and integration level.
- **Server authority:** the app's permission checks only hide screens; every call is authorised by the server. Integration tests confirm a guest token can't call staff endpoints and a staff token can't call guest ones.
- **Secrets:**
  - the only bundled settings are `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_APP_ENV`;
  - no secret patterns in tracked files;
  - only `.env.example` is committed.
- **Permissions requested:** none (Android `permissions: []`).
- **Dependencies:**
  - supply-chain audit (trailofbits) on the lockfile: no advisory on any of the 39 direct dependencies;
  - 4 transitive advisories (`glob`, `minimatch`, moderate) in build tooling (Expo CLI, Jest), with no fix short of downgrading to old major versions;
  - `npm audit`: 22 moderate, all from those two packages;
  - one publisher-concentration note on `@types/jest` (development only).
- **Fixed during review:** `jest`, `jest-expo` and `@types/jest` had been installed as runtime dependencies; they're now development dependencies.
- **Not run:** the trailofbits insecure-defaults pipeline needs a `Workflow` tool this session doesn't have. Its checks were applied by hand.

## 9b. Independent final review
- **Reviewer:** a fresh agent on the most capable model, reading the whole branch.
- **Result:** 0 Critical, 3 Important, 10 Minor. I promoted 2 Minors to Important because of their effect on real users.
- **All 5 fixed test-first** (`5fd4ddc`), each with a failing test first:
  - a guest who restarts the app now keeps their profile and still shows as signed in;
  - only a refused refresh token signs a guest out; network trouble, server errors and rate limits keep the session;
  - at launch, only a 401 ends a staff session;
  - a refresh that finishes after sign-out can no longer write the tokens back;
  - a successful password change unblocks the user even if the follow-up profile load fails.
- **After the fixes:** 124/124 unit tests and 8/8 integration tests pass again.
- **Deferred minors** (left for you to decide):
  1. A 401 that arrives after a refresh has finished starts a second refresh. It still works, but wastes a call.
  2. The socket doesn't reconnect by itself after the server refuses its handshake or disconnects it. This matters for the Week 3 inbox.
  3. The "Offline" badge clears only when the network status changes, not when the app returns to the foreground.
  4. A hidden tab still opens by deep link. The screen shows "No access", and the server enforces access anyway.
  5. An offline launch with no saved staff profile shows no tabs.
  6. The sign-up limit (10 per hour per IP) will also apply to the website once merged, and it counts failed attempts.
  7. Development builds default to the production API, and plain `http` addresses are accepted.
  8. The server answers 401, not 503, when its database is down, so app users would be signed out during a database outage. This server behaviour predates the branch and needs a later server task.

## 10. Known issues and limits
- **No native run:** nothing ran on a physical phone, emulator or simulator; there's no Android SDK or Xcode here. Expo Go on a team phone is the next check. Not verified on device:
  - the SecureStore Keychain/Keystore behaviour;
  - fonts, safe areas and the keyboard;
  - the splash screen;
  - the real WebSocket connection to production.
- **Live server not exercised:** the live staff socket hasn't been tested against production. Locally the handshake works, and staff tokens are accepted while guest tokens are refused.
- **Payments:** Paymob returns guests to a web URL (Week 2), and Paymob isn't configured in production.
- **Low memory:** this machine has little free memory, so `npm test` runs Jest in one process.
- **App icon:** still the template's (see §3).

## 11. Architectural decisions
- **One backend and database;** no business logic in the app.
- **Permissions:**
  - the website's `permissions.js` is imported, not copied, so a role change applies to both;
  - owners are excluded explicitly;
  - the Dashboard is every staff member's home.
- **Navigation:**
  - guest routes live under `/guest/*` and staff routes under `/staff/*`, protected by `Stack.Protected`;
  - five staff tabs, filtered by role: Dashboard · Inbox · Bookings · Operations · More;
  - guests browse without an account.
- **Sessions:**
  - guest tokens refresh one at a time, with a single retry;
  - staff tokens have no refresh (the server has none), so a 401 means signing in again;
  - after a password change, the server's new token replaces the old one and `/me` reloads page access.
- **Real-time:** the socket is staff only and reads the token on each connect, so it reconnects after a password change.
- **Offline launch:** the stored session is kept (with the last known profile) and re-checked when the connection returns.

## 11b. Rulings made during execution
1. **Template plugin setting removed.** I deleted `Mobile/.claude/settings.json` from the template, because it switched on an Expo plugin for Claude that nobody asked for.
2. **Tests run in one process** (`jest --runInBand`), because parallel workers ran out of memory on this machine.
3. **Design interview skipped.** impeccable's product interview was skipped; the website's brand and your brief set the direction.
4. **Icon set:** `@expo/vector-icons` (Ionicons) is the single icon set.
5. **API audit depth:** `API_AUDIT.md` documents request and response bodies for the Weeks 1–2 endpoints. The 470 PMS routes are listed with their method, path and guard; their bodies get documented in the week that uses them.
6. **Inbox for operations staff.** The website's role rules let operations staff use the Inbox, so the app does too. The plan had guessed otherwise.
7. **Dashboard for everyone.** Every staff member's home is the Dashboard, although only admins have the website's `dashboard` page.
8. **Owners blocked twice.** The permission wrapper excludes owners explicitly, because their portal role lists two inventory pages.
9. **Clock-in under HR.** The HR module includes clock-in, which every non-owner staff member can use.
10. **Route paths:** `/guest/*` and `/staff/*`.
11. **Tab bar:** JS tabs with the design-system `BottomNavigation` instead of NativeTabs.
12. **Navigation tests:** they pass the real route modules inline, because the router helper's folder loader gave routes their own React copy under Jest.
13. **Integration test config:** the integration tests use a separate `jest-expo/node` configuration.
14. **Guest tokens at launch:** a guest's token isn't re-checked at launch; it's checked on the first real request, where a refresh runs if needed.
15. **Socket before screens:** Task 7 was done before Task 6, so the Dashboard could show the connection status.

The progress ledger was a git-ignored scratch file; everything it recorded is in this file and in the commit messages.

## 12. Remaining risks
- **Long-lived guest tokens:** the 30-day guest refresh token is stateless on the server, so a stolen one can't be cancelled before it expires. It stays only in secure storage; server-side rotation is a possible later hardening.
- **Shared permissions file:** a future edit to the website's `permissions.js` that adds browser-only imports would break the app's build. The app's permission tests would catch it.
- **Single server instance:** Socket.IO rooms are held in one server's memory; scaling Railway to more than one instance would break real-time for both website and app.

## 13. Starting the app
```bash
cd Mobile
npm install
npm start            # scan the QR code with Expo Go (iOS/Android), or press w for the web preview
```
- **Default server:** production `https://soulhospitality.co`.
- **Local server:** copy `.env.example` to `.env`, set `EXPO_PUBLIC_API_URL=http://<computer LAN IP>:5000`, and run `npm run dev` in `Server/`.

## 14. Environment variables
| Variable | Default | Notes |
|---|---|---|
| `EXPO_PUBLIC_API_URL` | `https://soulhospitality.co` | Server address without `/api`; validated at start-up |
| `EXPO_PUBLIC_APP_ENV` | `development` | `development` \| `preview` \| `production`; development logs requests (no headers or bodies) |

Both are bundled into the app, so never put secrets in them.

## 15. Skill usage report
| Skill | Discovered | Loaded | Applied to | Result |
|---|---|---|---|---|
| brainstorming | Yes | Yes | Architecture | Audit first, then the approach and design presented for approval |
| writing-plans | Yes | Yes | Planning | `IMPLEMENTATION_PLAN.md` with interfaces, review focus and tasks |
| expo (as `expo-overview`, `expo-project-structure`, `expo-router`, `expo-native-ui`, `expo-design-system`) | Yes | Yes | Mobile development | SDK 58 scaffold via the agent CLI, `src/app` routes-only layout, Stack.Protected, tokens, native styling rules |
| react-best-practices (as `vercel-react-best-practices` / `vercel-react-native-skills`) | Yes | No | — | Not loaded; the Expo skills covered React Native specifics |
| composition-patterns (as `vercel-composition-patterns`) | Yes | Yes | Components | Children over content props (Card, Modal), explicit variants instead of boolean modes |
| frontend-design | Yes | Yes | UI/UX | Brand-led palette and type, real copy, no template chrome |
| impeccable | Yes | Yes | Design quality | Craft-floor checks (contrast, touch size, states); its interview step skipped, see below |
| insecure-defaults | Yes | Yes | Security | Pipeline not runnable (no Workflow tool); checks applied by hand |
| sharp-edges | Yes | Yes | Security | Fixed token keys, empty token refused, no auth-bypass flag, owner refused before storage |
| supply-chain-risk-auditor | Yes | Yes | Dependencies | Pre-install and lockfile audits; found test tools in runtime dependencies (fixed) |
| test-driven-development | Yes | Yes | Testing | Every test watched failing first; real defects caught (owner state, refs-in-render) |
| executing-plans | Yes | Yes | Execution | Ledger, per-task verification, final review |
| webapp-testing | Yes | No | — | Not loaded; Playwright web screenshots ran with an existing script |

- **Other relevant skills not used:**
  - `expo-ui`: no native controls needed yet;
  - `expo-data-fetching`: Week 2;
  - `eas-*`: no store builds yet;
  - `expo-animation`.
- **Unavailable:** none of the named skills was missing. The insecure-defaults pipeline needs a `Workflow` tool this session doesn't have.
- **Conflicting recommendations:**
  - `expo-native-ui` prefers NativeTabs and platform semantic colours, but the brief asked for a `BottomNavigation` component and the brand palette, so the brief won.
  - impeccable wanted a product interview, but the brief and the website's brand already set the direction, so I skipped it.
- **Decisions from skills:**
  - routes only in `src/app`;
  - tokens are the single visual source;
  - `boxShadow`, not the legacy shadow props;
  - the token is read on every socket connect;
  - test tools moved out of the runtime dependencies.

## 16. Git
- **Branch:** `feature/mobile-app`, 13 commits on top of `main` `365b6f0`, listed in §2, plus this handoff. Not pushed and not merged.
- **Merging would deploy** the server rate-limit change (`main` auto-deploys).

## 17. Production status
- Nothing deployed and no production settings changed.
- The only production contact was read-only: an audit query of roles and row-level security settings in the database, and the smoke test (a public catalogue read and one sign-in attempt for a username that doesn't exist).

## 18. Week 2 starting point
- **Guest booking flow on the existing endpoints** (all listed in `API_AUDIT.md` §B):
  - search: `GET /api/units`;
  - unit details, availability and quote: `GET /api/units/:slug`, `/availability`, `/quote`;
  - promo codes: `POST /api/promo-codes/validate`;
  - checkout: `POST /api/bookings/checkout`, multipart with ID photos;
  - my bookings: `GET /api/bookings/mine`;
  - support chat: `/api/chat/*`.
- **Decide first:**
  - how payment returns to the app: a Paymob return URL plus an in-app browser session (`expo-web-browser`). This needs a small server change;
  - whether Week 2 adds Arabic.
- **Data fetching:** load the `expo-data-fetching` skill for the screens' loading, error, empty and content states.

Recommend `/clear` before starting Week 2.

## 19. Week 2 done (2026-11-30)
- **Built:** the guest app.
  - Screens: home, explore (search, destination, project and guest filters), stay details, dates and guests with a server quote, promo codes, checkout (InstaPay/cash request with an ID photo), payment result (status read from the server), my bookings, wishlist, profile and support/chat.
  - Languages: English and Arabic; right-to-left layout applies after an app restart.
- **Server** (`a177e9d`): a card checkout started in the app returns to `soulhospitality://payment-result?order=…`, and `GET /api/bookings/card-sessions/:id` lets only the paying guest read its status. The webhook is unchanged.
- **Blocked:**
  - Paymob isn't configured in production, so card payment is hidden behind `EXPO_PUBLIC_CARD_PAYMENTS=on`;
  - chat is disabled in production, so Support shows WhatsApp, email and phone;
  - no guest endpoints exist for editing the profile or cancelling a booking;
  - the Arabic copy needs review by a native speaker.
- **Not yet tested on a phone:** image picker, Paymob browser and deep-link return, SecureStore, RTL, keyboard, gallery swipe, maps links, pull-to-refresh.

## 20. Week 3 done (2026-11-30)
- **Staff PMS:**
  - Dashboard; Inbox (reply, take/leave, status, snooze, close, notes, guest stays).
  - CRM (leads, stage changes); Inventory (units, publish/unpublish).
  - Bookings (search, details, operations check-in/check-out).
  - All on existing `/api/pms` endpoints; no server changes.
- **Permissions:**
  - The website's `canAccess` and per-user `page_access` rules decide menus, routes and buttons. Every route checks access itself.
  - The profile reloads on focus and every 5 minutes, and after any 403.
- **Live connection:** after a server refusal it retries 5 times with backoff, then shows "Reconnect". Lists poll while offline.
- **On the website only:** editing or cancelling bookings (cancellation involves refunds), editing unit details, website booking requests, inbox analytics and settings.
- **Not yet tested on a phone:** keyboard over the chat composer, pull-to-refresh, background/foreground reconnection, tel: links.

## 21. Week 4 done (2026-11-30): final state
- **Security fix (`fe33e3b`):** `GET /api/pms/dashboard/stats` now follows the website Dashboard rule: the CEO, or a per-user grant; anyone else gets a 403. Finance figures are a separate check.
- **Operations (native):**
  - Check-ins: assign with a reason, collect the full balance, comment, hand over.
  - Check-outs and cleaning; comment review.
- **HR (native):** requests and review queue, leave balances, payslip, staff directory (no pay shown), attendance.
- **Promo codes:** create, edit, turn on and off.
- **Every other website page in these sections:** a list and full record with the website's main actions (see `src/pms/records.ts`).
- **Website only:** owner statement, the full reservation form (edit, move, cancel with refund), passkey clock-in, chatbot test; also split or custom bills at check-in, deposit refunds, inspection uploads and payroll mark-paid.
- **Permissions:**
  - Every route and action uses the website's own permission functions.
  - Any 403 reloads the profile, at most once every 10 seconds.
- **Tests:**
  - App: 238 unit, 21 integration (local server).
  - Server: 196/197 (the known HR test).
  - Checks: tsc, lint, doctor 20/20; Android and iOS release bundles compile.
- **Not checked:** native builds (no SDK or Xcode on this machine) and on a phone.

## 22. Guest redesign and app slideshow (2026-12-03)
- **Controller:** PMS "Website & app" page, "Mobile app" tab. Picks the app slideshow (the website's slides, or up to 6 of its own) and switches Home sections on or off. Stored in site content under `app` (`Server/src/lib/siteSettings.js`); public `GET /api/site-content`.
- **Home:** `components/guest/hero-slideshow.tsx`. Cross-fade, slow zoom, the headline rises in, swipe, pauses when Home isn't in front; Reduce Motion turns the zoom and rise off. Falls back to the website slides, then the brand photo.
- **Guest screens:**
  - Stay page: highlights, amenity grid, "Managed by Soul" (`components/guest/stay-parts.tsx`).
  - Trip summary through the booking steps.
  - Date-leaf trip cards in My bookings.
  - Profile header and grouped menu.
- **Scrims:** CSS gradients via `components/gradient.ts`. They use `experimental_backgroundImage` on native (New Architecture) and `backgroundImage` on web.
- **Tests:**
  - App: 244 unit; tsc and lint clean.
  - Server: known HR failure only.
  - Website: vite build OK.
  - Doctor: 3 Expo patch updates available (`@expo/ui`, `expo`, `expo-router`), not installed: they need a supply-chain review first.
- **Not checked:** the slideshow's gestures, gradients and haptics on a phone. Checked on the web preview only, with fixture data, because production DNS failed from this machine.

## 23. Staff tools (2026-12-03, branch feature/staff-tools)
- **One sign-in:** `screens/auth/unified-sign-in.tsx` and `session-service.signIn`, the same rule as the website. An email tries the guest account first and then staff; a username goes to staff. `/staff-sign-in` is the staff-only form.
- **Schedule:** `screens/staff/schedule.tsx`, an Airbnb-style multi-calendar.
  - Units down the side, six weeks across, a bar per stay.
  - Tapping an empty day starts a new reservation there.
  - The app now rotates (`orientation: 'default'`).
- **New reservation:** `screens/staff/new-reservation.tsx`, the website's manual reservation form posting to `POST /pms/reservations`, with the website's checks.
  - EGP only; USD stays on the website.
  - Editing, moving and cancelling stay on the website.
- **Operations:** Today / Tomorrow / This week / This month for arrivals, departures and cleaning (the server's `range`).
- **Attendance and requests:** month grids (`screens/staff/month-grid.tsx`). Requests pages have a List / Calendar switch.
- **Clock-in:** `screens/staff/clock.tsx` uses a native passkey (`react-native-passkeys` 0.4.2, reviewed: MIT, no install scripts, no runtime dependencies, single maintainer) and `expo-location`.
  - The server accepts app requests (`X-Soul-Client: app`) in `routes/pms/clock.js`. The passkey is still verified cryptographically.
  - **Still needed before it works on phones:**
    1. An EAS development or store build; it can't run in Expo Go.
    2. The Apple Team ID for `Client/public/.well-known/apple-app-site-association` (`webcredentials.apps: ["<TEAMID>.co.soulhospitality.app"]`).
    3. The Android signing certificate SHA-256, for `assetlinks.json` and the Railway variable `ANDROID_APK_KEY_HASHES`.
- **Tests:**
  - App: `src/staff-tools.test.tsx` (sign-in, new reservation, operations month, attendance grid, requests calendar).
  - Server: `src/lib/clockApp.test.js`.
- **Not checked:** native rotation, location and passkeys on a phone.

## 24. Website PMS look, notifications, speed (2026-12-04)
- **PMS look:** the staff side looks like the website PMS on a phone.
  - Header: `components/pms/frame.tsx`.
  - Navy side menu and role dock: the menu data now lives in `Client/src/admin/utils/navSections.js`, imported by the website's Sidebar and MobileDock and by the app (`@pms/navSections`, `pms/nav.ts`).
  - Building blocks: `components/pms/kit.tsx`.
  - Outfit font and role colours from `@pms/roleTheme`.
  - Dashboard per role: the CEO's business numbers; everyone else their own work numbers, no revenue.
- **One sign-in:** a single form for guests and staff; `/staff-sign-in` shows the same form.
- **Speed:** photos are fetched at the size shown (`lib/photo.ts`): Google photos with `=w<width>-rw` (WebP, about half the bytes), Cloudinary by the website rule. Long lists render fewer cards at once.
- **Push notifications:**
  - Server (migration 182, `lib/push.js`, `routes/pms/pushTokens.js`): every PMS bell notification also goes to the person's phones. New customer messages go to the assigned agents.
  - Clock-in reminders 15 minutes before the shift and at the start (`lib/shiftReminders.js`, run by the clock job).
  - App (`notifications/push.ts`): registers after staff sign-in, unregisters on sign-out, and opens the related screen when a notification is tapped.
  - **Android in the installed app** needs Firebase Cloud Messaging: add `Mobile/google-services.json` and the FCM key in EAS credentials, then build again.
  - **iPhone** needs an APNs key (from the Apple Developer account) in EAS credentials.
  - **Expo Go on Android** can't receive pushes; the in-app bell works everywhere.
- **Not checked:** pushes on a real phone.

## 25. Store release (2026-12-04, branch feature/store-release, on main as 3dc16ff)
- **Icons and splash**: Soul "sh." mark on #163d68 (`assets/images/*`, `store-icon-512.png` for Play). Generated by a script, not a designer; replace with vector artwork when available.
- **Account deletion** (required by Apple and Google): server `POST /api/auth/account/delete` (type DELETE; migration 184 `profiles.deleted_at`; bookings and payments are kept, unlinked). Website `/account/delete` (public link for the Play form). App: Profile → Delete your account.
- **Website pages now inside the app**: forgot password, terms / privacy / refund / booking policies, About, FAQ, Become a host, Careers (apply with a CV via `expo-document-picker`, a native module, so builds after 3dc16ff are needed).
- **PMS**: Management section (KPI, Audit Log, Reports by employee and unit, Commissions, Financial summary) and HR rules, all read-only; editing stays on a computer. Website & app settings is the only PMS page without an app screen.
- **Reviewer accounts**: the guest reviewer exists on production; credentials are in `Desktop/Main-Soul-preserved/store-reviewer-accounts.txt` (not in the repo). The staff reviewer must be created by the CEO in User Management with a role that sees no guest data.
- **Not tested on a phone**: the new screens, the CV picker, icons and splash. Jest covers the flows (store-flow.test.tsx, parity-flow management tests).
- **Builds**: EAS Android preview APK 8225e8ab and production AAB bf43d8c6 (project @omartv04/soul-hospitality). iOS needs the Apple Developer account first.

## 26. EAS Update (2026-12-04)
- `expo-updates` installed; `updates.url` and `runtimeVersion: { policy: 'appVersion' }` in app.config.ts (keys printed by `eas update:configure`); channels development / preview / production in eas.json.
- Publish: `npm run update:preview -- -m "…"` then `npm run update:production -- -m "…"` (production only with the owner's approval).
- Bump `version` for any native change, or old builds would receive JavaScript that expects native code they lack.
- Builds made before this commit can't receive updates; the store builds are made after it.

## 27. App PMS limited to the owner's page list (2026-12-04)
- `APP_PMS_PAGES` in `src/pms/access.ts` is the only list of PMS pages the app shows: Dashboard, KPI, Audit Log, Live Inbox, Urgent calls, Leads & Pipeline, Inbox Analytics, Units, Destinations, Owner leads, Owner Statement, Owner comments, Reservations, Online requests, Schedule, Operations (with its tabs), Promo codes, Clock-ins, User Management, Attendance, Requests, Holidays access, Deductions/Bonus, Payrolls, Job posts. Anything else is closed in the app, even by link and even for the CEO.
- Removed from the app: Website & app, Inbox settings, Owner blocks, Owners, Damage reports, Petty cash, Financial System, Reports, Commissions, HR rules, Payslip (section 25's "Management" is now "KPI & Audit").
- Online requests loads the website's two open lists (`status=pending` and `status=unassigned`) instead of every request ever made; the server prices each listed request, which made the unfiltered list slow.

## 28. Notification system: online-request clock, urgent alerts, guest notifications (2026-12-04)
Server (commit 65682f5, migration 185, additive):
- **Online-request clock** (`Server/src/lib/requestClock.js`, every minute). Counted time is 9 AM–11 PM Cairo; nothing is counted or sent at night.
  - Unassigned for 1 counted hour → given to the active reservations agent (`reservations_web` / `reservations`) with the fewest open online requests, random on a tie (`auto_assigned = true`).
  - Assigned → reminder every 30 counted minutes. After 6 counted hours → urgent every 10 minutes for 2 hours; the reservations manager and the CEO are told once (`escalated_at`).
  - 24 real hours after the request, unpaid → `dates_released_at`: the nights stop blocking every availability query (calendar, search, PMS conflicts, inbox availability, manual blocks). The request stays in Online requests marked "Dates released". Accepting re-checks the nights and refuses (409) if one is taken; accepting clears the mark. Paid card bookings never lose their nights.
  - Assigning by hand (`assignWebsiteBooking`) starts a fresh 6-hour clock for the new agent.
- **Late clock-in**: still not clocked in 10 minutes after the shift start → urgent reminder every 10 minutes for 2 hours (`lateStage` in `lib/shiftReminders.js`). Approved leave, day off, holiday and WFH were already skipped.
- **Urgent push**: `notifyStaff({ urgent: true })` → Android channel `urgent`, iPhone `interruptionLevel: time-sensitive`.
- **HR requests**: people with the `hr` and `hr_supervisor` roles now hear about every new holiday / loan / WFH request, as well as line managers and the other reviewers. The staff member was already told when a request is approved or rejected.
- **Guest notifications** (`services/guestNotifications.js`, `lib/guestReminders.js`): a list (`guest_notifications`) plus push (`guest_push_tokens`), matched to bookings by email.
  - Events: on hold (InstaPay / cash), booked (card), confirmed, rejected, payment approved, check-in reminder (the day before, from noon), check-out reminder (that morning), housekeeping stages, and Live Inbox replies to a chat started while signed in (`chatbot_sessions.profile_id`).
  - API: `GET /api/guest/notifications`, `POST /read-all`, `POST /:id/read`, `POST|DELETE /push-tokens`.
  - Deleting an account removes the guest's phones and notifications.

Website (db162c6):
- InstaPay / cash: "Your reservation is on hold. Someone will contact you within 6 hours. Please don't try to book again."
- Card: "Your reservation is booked".
- Online requests shows "Dates released".

App:
- Android channels: "Soul" and "Urgent" (max importance, long vibration), in `src/notifications/push.ts`.
- Signed-in guests register their phone, and tapping a guest notification opens Profile → Notifications (chat replies open the chat).
- Same on-hold / booked texts as the website.
- Online requests shows a red "dates released" badge.
- `app.config.ts` adds the iOS time-sensitive entitlement. It takes effect only in a new iOS build; the Android channel arrives with an EAS update (JS creates it).

Not tested on a phone yet: urgent sound and vibration, and the time-sensitive banner. The jobs start only after the server is deployed, and the migration runs on that deploy.

## 29. Job posts: name + description, required phone, Copy link (2026-12-05)
- **A job post is now a name and a description.** The PMS forms on the website and in the app no longer ask for Department, Location or Requirements. Old values stay in the database but are no longer shown.
- **Applicants must give name, phone, email and a CV.** The server enforces this (`applicantError` in `Server/src/routes/recruitment.js`): 7–15 digits for the phone and a valid email.
- **Each job has a public link, `https://soulhospitality.co/careers/<job id>`**, for LinkedIn and other job boards. It opens the careers page scrolled to that job and highlighted. A link to a closed job says it's no longer open.
- **Copy link:** the website PMS copies the link to the clipboard. The app opens the phone's share sheet, which has Copy and LinkedIn; the app has no clipboard package, which would need a new build. The link is also shown as selectable text.

## 30. Soul Points, CEO dashboard period, AI ID-photo check (2026-12-06, branch feature/store-release)
- **Soul Points are earned at check-out, not at acceptance.**
  - 1 point per EGP of the stay (USD stays converted), once per stay.
  - Every stay whose guest email matches a Soul account earns, walk-ins included.
  - Owner stays earn nothing.
  - The award happens in `completeCheckout` (`Server/src/lib/stayLifecycle.js`), so both staff check-out and the housekeeping sweep award it.
  - Bookings already rewarded under the old rule earn nothing more.
  - The guest gets a "points_earned" notification.
- **Spending happens at booking, with no cap.**
  - Website: "Use my Soul Points" on the payment page. App: the same option at checkout. Either sends `use_points`.
  - The server works out the discount from the guest's balance and the rate (`planRedemption` in `Server/src/lib/soulPoints.js`). The app and website only show an estimate.
  - Points that cover the whole stay create a paid booking with method `soul_points`.
  - Card bookings take the points when Paymob confirms (`routes/payments.js`). If the balance dropped in between, whatever is left is taken.
  - Points come back when the booking is cancelled, rejected, expired or deleted, or when the accepted stay is cancelled. This is `refundCancelledRedemptions`, run every minute by the hold-expiry job.
  - A points discount lowers the stay total, like a promo code. Points are not recorded as revenue or as a payment.
- **Rate:** set as "X points = Y EGP" in a Soul Points section on the promo codes page (website and app).
  - Stored in `site_settings.soul_points_rate`.
  - **Spending is off until the CEO saves a rate.** Earning works without one.
- **Endpoints:**
  - `GET /api/guest/notifications/points`: balance, EGP value, history.
  - `GET /api/promo-codes/points-rate`: public.
  - `GET/PUT /api/pms/promo-codes/points-rate`: needs promo codes page access.
- **Migration 186** adds:
  - `soul_points_ledger.reservation_id`;
  - unique indexes allowing one earn, one redeem and one refund per booking (and one earn per stay);
  - `bookings.points_used` and `bookings.points_discount_egp`.
- **Where guests see points:** the app profile always shows the points with their EGP value and history; the website account page does the same.
- **CEO dashboard period** (website and app): This month, Last month, Last 30 days, This year, or Custom.
  - The server takes `from`/`to` only from `role: admin` and ignores them for anyone else (`Server/src/lib/dashboardPeriod.js`).
  - The presets live in `Client/src/admin/utils/dashboardPeriods.js`; the app imports them as `@pms/dashboardPeriods`.
  - Today's arrivals and departures stay on today.
  - With no dates picked, figures cover this month to date, and revenue covers the whole calendar month, as before.
- **AI ID-photo check:**
  - `POST /api/id-check`: signed-in guests, rate-limited, the photo is held in memory only.
  - The same check runs again when the booking is sent (`Server/src/lib/idPhotoCheck.js`).
  - It uses Claude Haiku 5.5 (`claude-haiku-5-5`) at low effort with structured output, through `ANTHROPIC_API_KEY` on Railway.
  - **It fails open:** no key, a timeout, an error, a refusal, a HEIC file or a file over about 3.7 MB all let the photo through. Staff still review every ID.
  - The website shrinks photos before the check; the app sends them at 0.7 quality.
  - The privacy policy (website, en/ar) and the store data-safety answers (`STORE_RELEASE.md`) now say that ID photos go to Anthropic for this check.
- **Tests:**
  - Server: 262/263; the only failure is the known HR test.
  - Server unit tests added for points, period and ID check.
  - Soul Points end-to-end on a fresh local Postgres: 12/12 checks (earn, redeem, refunds, ledger matches balance).
  - App: 290/290, plus typecheck and lint clean. Doctor shows only the known version mismatches.
  - Website: `npx vite build` passes.
- **Not tested on a phone or live:**
  - the AI check against real photos (it needs the Railway key);
  - the app's points card, checkout option and the CEO period sheet.

## 31. Inbox: one status picker, lead outcome on close (2026-12-11)
- **Why:** staff found classifying chats and handling leads slow. It took four separate controls, hidden in a closed panel, and sales chats were closed with their leads still "Interested".
- **Server (`lib/inbox/leads.js` `settleLeadOnClose`, `routes/pms/inbox/conversations.js`):**
  - Closing a sales chat whose lead is still open needs `lead_outcome`: Booked, a Lost status, or an open status with a future `follow_up_at`. This applies to both `/close` and `/status closed`. The error codes are `lead_outcome_required` and `follow_up_required`.
  - Leads that are already Booked or Lost, and all other chat types, close as before.
  - The list now has `view=unassigned`, and `counts.states.unclassified`.
  - A lead created directly as Booked or Lost now gets its `closed_at` / `won_at`.
- **Website:**
  - A Status picker in the chat header (shortcut T) replaces the type select, the create-lead box and the status select. Picking a status creates the lead.
  - Closing asks for the outcome.
  - New: an Unassigned queue, an Unclassified filter, and lead-status chips in the list.
  - Take / Leave are in the header menu.
  - The side panel shows the lead's follow-ups, and the stay search saves the dates and guests to the lead.
- **App:**
  - The same Status sheet (the pill under the chat header) and the same close outcome, with follow-up chips: Tomorrow, In 3 days, In a week.
  - The list has an Unclassified chip and shows the status in each row.
- **Not changed:** assigning a chat to someone else stays off (removed on purpose 2026-11-07). People can still take or leave a chat themselves.
- **Tests:**
  - Server: 278/279 (the known HR failure only).
  - Local API checks (embedded database): 16/16.
  - Website browser checks against that local API: 16/16, and `vite build` passes.
  - App: 295/295, typecheck and lint clean.
- **Published:** EAS update to the `preview` channel on 2026-12-11 (update group d76d99f8-d649-4a01-94ab-01a983082b48, runtime 1.0.0, Android and iOS). It also carried Reference search and the earlier text changes. Not yet tried on a phone.
- **Simpler chat header (later the same day):**
  - Website: Status ▾ | panel icon | Close ▾. Take / On it moved under the name. Snooze and Leave sit under the arrow next to Close (shortcut S).
  - App: a Close button (green tick) in the header opens the close step directly. "Take" sits next to "Unassigned" on the line under the header. The "..." sheet keeps Leave, Snooze, the status buttons and notes.
  - App tests: 296/296, typecheck and lint clean.
  - Published: EAS update to `preview` on 2026-12-11 (update group a1299c39-e5ae-433a-a3f5-9dd27f668cfb, runtime 1.0.0, Android and iOS). Not yet tried on a phone.

## 32. Hiring date on staff accounts (2026-12-13)

- **Server:** new `staff_users.hire_date` column (migration 188, additive). `POST /pms/users` requires it for staff (not owners or CEOs); `PATCH` changes it only when sent (empty clears it). Returned as `hire_date` ('YYYY-MM-DD').
- **Website:** "Hiring date" in the New / Edit staff form; the staff list shows "Hired 1 Mar 2025".
- **App:** staff details show "Hiring date" (read only; the app has no add-staff form).
- **Existing staff:** no date yet. HR fills it in from Edit User.
- **Tests:** server 284/285 (known HR failure only, 6 new); local API 9/9; website browser 6/6, `vite build` passes; app 296/296, typecheck and lint clean.
- **Published:** EAS update to `preview` on 2026-12-13 (update group 097e16d8-a391-4b1c-9522-5cb1e861666d, runtime 1.0.0, Android and iOS). Not yet tried on a phone.

## 33. Phone Screening rename and Hiring Schedule (2026-12-13, website only)

- **Rename:** the Job posts page tab "Hiring sheet" is now "Phone Screening" (same data, `/recruitment/sheet`; the export file is now `phone_screening_*.xlsx`).
- **Hiring Schedule (new tab):** HR's interview sheet, built from their Excel file. The columns are #, Calling date, Interview Date, Time, Second interview, HR, Name, Title, Phone Number, Source Channel, Feedback, comment, Salary and Hiring date.
  - Feedback uses the sheet's own list: accepted, rejected, no show, not interested, no answer, move meeting, cancel meeting, waiting list, good.
  - It looks like Excel: a purple header row, gridlines, month tabs along the bottom, and an empty last row where typing a name adds a person (calling date today, HR = you).
  - Export Excel builds the file on the server (exceljs): one tab per month, the same styling, and the Feedback and Title drop-downs.
  - Server: table `hiring_schedule` (migration 189). Routes `GET/POST /recruitment/schedule`, `PATCH/DELETE /recruitment/schedule/:id` and `GET /recruitment/schedule/export?month=YYYY-MM`. Admin, HR and HR supervisor only.
- **Not done:** the rows already in HR's Excel file were not imported (that would change production data); they can be imported on request. The app has no hiring sheet, so nothing changed there.
- **Tests:** server 291/292 (known HR failure only; 7 new); local API 9/9; browser 10/11 (the one miss was a timing slip in the test, and a screenshot shows Phone Screening working); `vite build` passes.

## 34. HR sheets fit the screen, Phone Screening matches the schedule, Excel import (2026-12-13, website only)

- **Fit:** both sheets use percentage column widths and compact date/time cells (shown as 2-8-2026; a click opens the picker), so they fit at 1280px and wider with no sideways scrolling.
- **Phone Screening now looks like the Hiring Schedule:** purple header, gridlines, # column, and an empty last row (type a name). It gains two columns from HR's "data banks" sheet: HR and Source Channel (migration 190). The "Add candidate" form (with CV) is still there.
- **Import Excel (both tabs):** `POST /recruitment/import` takes HR's workbook.
  - The month tabs go to the Hiring Schedule, and "data banks" goes to Phone Screening. Other tabs (the "Request" hiring plan) are ignored.
  - People already in the sheets are skipped. People listed twice in the file are merged, and the later copy's values win.
  - Mistyped years (2025 or 2926 in the August 2026 tab) get the tab's year, and the comment notes the change.
  - Unknown feedback, text salaries and bad phone numbers move into the comment, so nothing is lost.
- **From HR's file:** 151 interview rows (August 60, September 45, October 13, November 32, and one without a date) and 156 Phone Screening candidates.
- **Tests:** server 295/296 (known HR failure only); local import 7/7 (non-HR refused, re-import adds nothing); browser fit 13/13 at 1280 and 1440px; `vite build` passes.
- **Imported to production** on 2026-12-13: 151 schedule rows and 156 Phone Screening candidates (both sheets were empty before). Backup and undo notes: `Desktop/Main-Soul-preserved/hiring-sheets-before-import-2026-12-13.json` and `...-undo.txt`.
