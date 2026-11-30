# Mobile app: architecture (Week 1, Phase 2)

Status: **proposal, awaiting approval.** Based on `INITIAL_AUDIT.md`.

## 1. Principles

- One backend, one database. The app is another client of the existing Express API at `https://soulhospitality.co/api`. It never connects to Supabase or Postgres and holds no server secrets.
- No business logic in the app: prices, availability, permissions to act, and booking and payment rules all stay on the server. The app only decides what to *show*, using the same rules file as the web PMS (§5).
- Week 1 needs **no backend change**. One small optional hardening is listed in §9.

## 2. Project

| Decision | Choice | Why |
|---|---|---|
| Location | `Mobile/`, its own `package.json`, npm (like `Client/` and `Server/`) | The repo has no workspaces; adding them would change how Railway/Vercel install. Root scripts stay as they are. |
| Framework | Expo **SDK 58** (latest stable, released 29 Sep 2026; 58.1.0 on 26 Nov), React Native 0.8x as pinned by the SDK, TypeScript `strict` | The brief's stack; SDK 58 is two months old with patch releases. |
| Created with | `npx @expo/agent-cli new Mobile` (default template), packages added with `expo install` so versions match the SDK | expo-overview rules |
| Routing | Expo Router, routes under `src/app/` only (expo-project-structure) | |
| Identifiers | iOS bundle id and Android package **`co.soulhospitality.app`** (proposed; permanent once published, needs your confirmation) | |
| Builds | Expo Go and a web preview for Week 1. EAS build/signing is out of scope until you want store builds. | |

## 3. Folder structure

```
Mobile/
├── app.config.ts            # name, slug, scheme "soulhospitality", identifiers, EXPO_PUBLIC_* config
├── metro.config.js          # watchFolders → ../Client/src/admin/utils (shared permissions, §5)
├── tsconfig.json            # strict; "@/*" → src/*, "@pms/*" → ../Client/src/admin/utils/*
├── .env.example             # EXPO_PUBLIC_API_URL, EXPO_PUBLIC_APP_ENV (no secrets possible: EXPO_PUBLIC_* ships in the app)
├── assets/                  # icon, splash, fonts (General Sans)
└── src/
    ├── app/                         # routes only
    │   ├── _layout.tsx              # providers, session restore, Stack.Protected guards
    │   ├── index.tsx                # welcome: "Book a stay" / "Staff sign-in"
    │   ├── (auth)/                  # guest-sign-in, guest-sign-up, staff-sign-in, change-password
    │   ├── (guest)/(tabs)/          # index (home), explore, bookings, support, profile
    │   └── (staff)/
    │       ├── (tabs)/              # index (dashboard), inbox, bookings, operations, more
    │       └── module/[key].tsx     # placeholder screen for every module reached from "More"
    ├── screens/                     # screen bodies rendered by routes
    ├── components/ui/               # design-system components (§7)
    ├── theme/                       # tokens: colors, typography, spacing, radii, shadows, sizes
    ├── api/                         # client.ts (Axios), errors.ts, endpoints/{auth,staff,guest}.ts, query-client.ts
    ├── auth/                        # session store (Zustand), token storage (SecureStore), guards, hooks
    ├── realtime/                    # socket.ts (singleton), use-socket-event.ts
    ├── pms/                         # navigation model built from the shared permissions
    └── config/env.ts                # typed, validated EXPO_PUBLIC_* values
```

## 4. Navigation

- **Welcome** (`/`) chooses the mode. The mode is remembered, so the app reopens where the user was.
- **Guest**, five tabs: Home · Explore · Bookings · Support · Profile.
  - Home, Explore and Support work **without signing in**, the same as the website: people browse first and sign in to book.
  - Bookings and Profile show a sign-in prompt when signed out.
- **Staff:** signing in is required for every staff route, using `Stack.Protected` (Expo Router guard).
  - **Five tabs instead of six:** Dashboard · Inbox · Bookings · Operations · More.
  - Inventory moves into **More**, together with CRM (Leads & Pipeline, Inbox Analytics, Inbox Settings), Promo Codes and HR (all HR pages except HR Rules and Job Offers). Six tabs would leave labels under about 60 px on a 360 px phone.
  - **Tabs follow permissions:** a tab whose pages the user can't open is hidden (`href: null`). An operations agent sees Dashboard · Bookings · Operations · More.
- **Owners** (`role: 'owner'`) who sign in on the staff screen see "The owner portal isn't in the app yet", are signed out, and reach no PMS screen.
- `forcePasswordChange` / HTTP 423 → `change-password` before anything else.

## 5. Permissions (single source)

`Client/src/admin/utils/permissions.js` (`canAccess(user, page)`) and `pageCatalog.js` are plain ES modules. The app **imports these same files** through Metro `watchFolders` and a `@pms/*` path, with a small typed wrapper (`src/pms/access.ts`), so a role change made for the website automatically applies to the app.

- A test in `Mobile/` pins the expected modules for a few roles, so if the website file changes shape, the mobile tests fail rather than the app.
- This only controls what the app *shows*. Every API call is still authorised by the server.
- Alternative considered: a server endpoint returning the allowed pages. Rejected for Week 1 because it needs a backend change and a third copy of the rules.

## 6. Sessions, API, state

| Concern | Design |
|---|---|
| Token storage | `expo-secure-store` only. Keys: `soul.staff.token`, `soul.guest.access`, `soul.guest.refresh`, plus `soul.mode` (not secret). Tokens are never in AsyncStorage or persisted Zustand. On web preview, SecureStore isn't available: memory only, so a reload signs out (web is preview-only). |
| Session store | Zustand `useSession`: `{ status: 'restoring' \| 'signedOut' \| 'guest' \| 'staff', user, mode }`. Holds no tokens; tokens are read from storage by the API layer. |
| Restore | On launch: read the tokens, then `GET /api/staff/auth/me` or `GET /api/auth/me`. 401 → refresh (guest) or sign out (staff). The splash screen stays up while restoring. |
| Axios | One instance: base URL from `EXPO_PUBLIC_API_URL` + `/api`, 20 s timeout, `Authorization` header from the active mode's token, `AbortSignal` from TanStack Query. |
| 401 | **Guest:** one shared refresh (single-flight `POST /api/auth/refresh`), then retry once; if refresh fails, sign out. **Staff:** no refresh exists, so sign out with "Your session ended, please sign in again". |
| 423 | Send to change-password. |
| Errors | Normalised to `ApiError { status, message, requestId?, kind: 'network' \| 'timeout' \| 'auth' \| 'forbidden' \| 'validation' \| 'server' }` from the server's `{ error, request_id }`. |
| Logging | Development only: method, path, status, ms. Never headers, bodies or tokens. |
| Server state | TanStack Query: staleTime 30 s, retry 2 for network/5xx only (never 4xx), refetch on app focus (`focusManager` + AppState) and on reconnect (`onlineManager` + NetInfo). The cache is cleared on sign-out and on mode switch. |
| Client state | Zustand only for session and UI preferences. No server data in Zustand. |

## 7. Design system

- **Tokens** (`src/theme`) come from the website's brand:
  - colours: ink `#0c2440`, blue `#163d68`, blue-dark `#0f2c4d`, blue-50 `#edf1f7`, blue-100 `#d6e0ee`, muted `#52677e`, vista `#83a0e1`, ivory `#f3f3f1`, paper `#f8f8f7`, line `rgba(22,61,104,0.12)`, plus status colours;
  - type: General Sans (the website's loaded brand font, bundled with `expo-font`);
  - spacing on a 4-pt scale; radii, shadows, minimum touch size 44 pt.
- **Components** (`src/components/ui`): PrimaryButton, SecondaryButton, TextInput, SearchInput, AppHeader, BottomNavigation (custom tab bar), LoadingIndicator, ErrorState, EmptyState, ConfirmationDialog, StatusBadge, Card, Avatar, Modal, ScreenContainer (safe area + keyboard avoidance). Following expo-ui guidance, native `@expo/ui` controls are used where a native one exists.
- **Guest vs staff:**
  - Guest screens lead with imagery and calm spacing, with booking always one tap away.
  - Staff screens are denser: list cards, counts, and quick actions in thumb reach.
  - Both share the same tokens.
- Layout uses start/end, not left/right, so Arabic (RTL) can be added later. Arabic text itself is not in Week 1 scope.

## 8. Real-time

- `src/realtime/socket.ts`: one `socket.io-client` 4.8 connection (the server runs 4.8.4), opened **only for staff** after sign-in with `auth: { token }`, transport websocket.
- On sign-out or token change: disconnect and reconnect with the new token.
- `connect_error 'Unauthorized'` → re-check the session (`/me`) and sign out on 401.
- `useSocketEvent(event, handler)` registers on mount and removes on unmount, so no listener is ever attached twice.
- Typed events only from the verified list: `inbox:event`, `pms:notification`, `pms:requests`; emits `inbox:join`/`inbox:heartbeat`/`inbox:leave`.
- Week 1 wires the connection and a "live" indicator; Inbox screens come in Week 3.

## 9. Backend changes

- **Required for Week 1:** none.
- **Recommended (separate, small, your call):** add the existing strict auth limiter to `POST /api/auth/sign-up` and `POST /api/auth/refresh` in `Server/src/app.js`. The app does not depend on it.
- **Later weeks:** device push tokens plus Expo push sending (Week 2/3), and a Paymob return URL for the app (Week 2).

## 10. Testing

| Level | Tool | What |
|---|---|---|
| Unit / component | `jest-expo` + `@testing-library/react-native` | token storage, API client (401/refresh/423/network/timeout), error mapping, session store, guards, permission wrapper, components |
| Integration | jest against a **local** copy of the Server (local Postgres, migrations at boot, seeded test guest and staff) | real login, `/me`, refresh, role separation. Never against production with real accounts. |
| Production smoke (read-only) | jest | `GET /api/units` works from the app's client; a staff login with a wrong password returns 401 (one attempt, well under the limit) |
| Navigation | RNTL with `expo-router/testing-library` | guest/staff flows, protected routes, expiry redirect |
| Build | `tsc --noEmit`, `expo lint`, `npx expo-doctor`, `expo export -p web` | |
| Regression | `npm test` in Server, `vite build` in Client | prove nothing else changed |
| Security | `npm audit`, secret scan of `Mobile/`, review against insecure-defaults / sharp-edges | |

- **Not possible here:** native iOS/Android runs. There's no SDK, emulator or Xcode on this machine. The web preview is not proof of native behaviour, and the handoff will say so.
- **Manual check:** Expo Go on a team phone.

## 11. Dependencies (Week 1)

| Package | Purpose |
|---|---|
| `expo`, `expo-router`, `react-native`, `react`, `typescript` | template |
| `expo-secure-store`, `expo-font`, `expo-image`, `expo-splash-screen`, `expo-constants`, `react-native-safe-area-context`, `react-native-screens` | Expo SDK modules |
| `@react-native-community/netinfo` | online state for TanStack Query |
| `axios` ^1.7 (the website's version) | HTTP client |
| `@tanstack/react-query` ^5 | server state |
| `zustand` ^5 | client state |
| `socket.io-client` ^4.8 | real-time |
| dev: `jest-expo`, `@testing-library/react-native`, `axios-mock-adapter`, `eslint-config-expo` | tests and lint |

- **Deferred:** `expo-notifications`. It needs the push-token backend (later week); installing it now would add a permission prompt with nothing behind it.
- Every package is checked with supply-chain-risk-auditor before install.
