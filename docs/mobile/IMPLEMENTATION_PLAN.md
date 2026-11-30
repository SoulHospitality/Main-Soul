# Mobile app Week 1 implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans (or subagent-driven-development) to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** An Expo app in `Mobile/` that signs guests and staff in against the existing API, keeps sessions safely, shows the guest and staff navigation shells with a reusable design system, and has a tested API layer and a staff Socket.IO connection.

**Architecture:** see `docs/mobile/ARCHITECTURE.md`. The app is a thin client of the existing Express API. Menu permissions are shared with the web PMS by importing `Client/src/admin/utils/permissions.js`.

**Tech stack:** Expo SDK 58, TypeScript strict, Expo Router, Axios, TanStack Query 5, Zustand 5, expo-secure-store, socket.io-client 4.8, jest-expo + React Native Testing Library.

**Spec:** the Week 1 brief (in the conversation) + `docs/mobile/INITIAL_AUDIT.md` + `docs/mobile/ARCHITECTURE.md`.

## Global constraints

- Branch `feature/mobile-app`. No push, merge, deploy or production setting change without explicit approval.
- No changes in `Client/` or `Server/` in Week 1. The app only *imports* `Client/src/admin/utils/{permissions,pageCatalog}.js`.
- No secrets in `Mobile/`. Only `EXPO_PUBLIC_API_URL` and `EXPO_PUBLIC_APP_ENV`.
- Tokens only in expo-secure-store. Never AsyncStorage, never persisted Zustand, never in logs.
- Every package is installed with `npx --yes @expo/agent-cli@latest install` (SDK-matched) after a supply-chain check.
- No tests against production with real accounts. Production checks are read-only (`GET /api/units`, one wrong-password login).
- Placeholder screens say plainly "Coming in Week N"; no made-up data.

## Review focus

1. **Several requests get 401 at once on an expired guest token.** Exactly one refresh call is made, and all of them retry with the new token (Task 4 test `refreshes once for concurrent 401s`).
2. **App opened offline with a saved session.** It must not sign out; show the cached mode and an offline banner, and re-check `/me` when back online (Task 4 test `keeps session when /me fails with network error`).
3. **Staff token revoked server-side** (password changed on the web). The next call gets 401, the user is signed out with "Your session ended", and the socket is closed (Task 4 + Task 7 tests).
4. **An owner signs in on the staff screen.** They're signed out and never see a PMS route (Task 6 test `owner cannot enter staff tabs`).
5. **First-login staff** (`forcePasswordChange` / 423). They land on change-password and can't reach the tabs until it succeeds (Task 6 test `423 routes to change-password`).

---

### Task 1: Scaffold `Mobile/`

**Files:** create `Mobile/` from the default template; `Mobile/app.config.ts`, `Mobile/.env.example`, `Mobile/src/config/env.ts`, `Mobile/metro.config.js`, `Mobile/tsconfig.json`, `Mobile/eslint.config.js`, `Mobile/jest.config.js`, `Mobile/README.md`.

**Produces:** `env.apiUrl: string` (no trailing slash; default `https://soulhospitality.co`), `env.appEnv: 'development' | 'preview' | 'production'`.

- [ ] Create with `npx --yes @expo/agent-cli@latest new Mobile`. Confirm `expo` is `~58` and TypeScript is `strict: true`.
- [ ] `app.config.ts`: name "Soul Hospitality", slug `soul-hospitality`, scheme `soulhospitality`, `ios.bundleIdentifier` and `android.package` = the confirmed id, `userInterfaceStyle: 'light'`, Android permissions `[]` (none requested).
- [ ] `metro.config.js`: `watchFolders` includes `path.resolve(__dirname, '../Client/src/admin/utils')`. `tsconfig.json` paths: `@/*` → `src/*`, `@pms/*` → `../Client/src/admin/utils/*`, with `allowJs` for those files.
- [ ] Test `env.test.ts`: an invalid `EXPO_PUBLIC_API_URL` throws at start with a clear message; a trailing slash is removed.
- [ ] Scripts: `start`, `web`, `test`, `typecheck` (`tsc --noEmit`), `lint` (`expo lint`), `doctor` (`npx expo-doctor`).
- [ ] Verify: `npm run typecheck`, `npm run lint`, `npm test`, `npx expo-doctor`, and `npx expo export -p web` all pass. Commit.

### Task 2: Design tokens and UI components

**Files:** `src/theme/{colors,typography,spacing,radii,shadows,sizes,index}.ts`; `src/components/ui/*.tsx` (the 15 components in ARCHITECTURE §7); `assets/fonts/GeneralSans-*.otf`; tests next to the components.

**Produces:** `theme` object; components with typed props. Examples: `PrimaryButton({ title, onPress, loading?, disabled?, icon? })`, `StatusBadge({ tone: 'success' | 'warning' | 'danger' | 'info' | 'neutral', label })`, `ScreenContainer({ children, scroll?, keyboard? })`, `ErrorState({ error: ApiError, onRetry? })`.

- [ ] Load the frontend-design, impeccable, vercel-composition-patterns, expo-design-system and expo-ui skills. Write the tokens from ARCHITECTURE §7 (no hard-coded colours outside `theme/`).
- [ ] Tests:
  - PrimaryButton: disabled and loading block `onPress` and expose `accessibilityState`;
  - TextInput: shows the error text and sets `accessibilityHint`;
  - ConfirmationDialog: calls `onConfirm` once;
  - every pressable is at least 44 pt.
- [ ] Implement, run `npm test` and `typecheck`, then commit.

### Task 3: API layer

**Files:** `src/api/{client,errors,query-client}.ts`, `src/api/endpoints/{auth,staff,guest}.ts`, tests.

**Consumes:** `env.apiUrl`. Token reads come through the `tokenSource` interface (Task 4).

**Produces:**
- `api: AxiosInstance`, `toApiError(e: unknown): ApiError`, `queryClient: QueryClient`;
- endpoint functions:
  - `staffLogin(identity, password): Promise<{ token, user, forcePasswordChange }>`, `staffMe()`, `staffChangePassword(current, next)`;
  - `guestSignIn(email, password)`, `guestSignUp({ email, password, full_name, phone })`, `guestRefresh(refreshToken)`, `guestMe()`, `listUnits(params)` (read-only smoke).

Paths and shapes are taken from `INITIAL_AUDIT.md` §2 and §4.

- [ ] Write `API_AUDIT.md` first (Phase 4): every endpoint the app will use in Weeks 1–4, with method, auth, role, request/response, errors and a classification. Verified from the route files only.
- [ ] Tests (axios-mock-adapter):
  - base URL is `${apiUrl}/api`;
  - timeout gives `kind: 'timeout'`, no response gives `kind: 'network'`;
  - `{ error, request_id }` maps to `message` and `requestId`;
  - 4xx are not retried and 5xx are retried twice by the query client;
  - logs never contain `Authorization`.
- [ ] Implement, run the tests, commit.

### Task 4: Secure sessions

**Files:** `src/auth/{token-storage,session-store,session-service,use-session}.ts`, the interceptors in `src/api/client.ts`, tests.

**Produces:**
- `tokenStorage` (`get/set/clear` per key, SecureStore; memory on web);
- `useSession` (Zustand) with `status`, `user`, `mode`;
- `signInStaff`, `signInGuest`, `signUpGuest`, `signOut(reason?)`, `restoreSession()`.

- [ ] Load insecure-defaults and sharp-edges.
- [ ] Tests:
  - tokens are written only through SecureStore;
  - sign-out clears all three keys and the query cache;
  - restore with a valid staff token → `status: 'staff'`;
  - staff 401 → `signedOut` with reason `expired`;
  - guest 401 → one refresh, then retry;
  - **`refreshes once for concurrent 401s`**;
  - failed refresh → sign-out;
  - **`keeps session when /me fails with network error`**;
  - 423 sets `mustChangePassword`.
- [ ] Implement, run, commit.

### Task 5: Shared PMS permissions and module map

**Files:** `src/pms/{access,modules}.ts`, tests.

**Consumes:** `canAccess(user, page)` from `@pms/permissions`.

**Produces:**
- `MOBILE_MODULES`: Dashboard, Inbox, CRM, Inventory, Bookings, Operations, Promo Codes, and HR without `hr_rules`/`job_offers`, each mapped to page keys from `pageCatalog.js`;
- `visibleModules(user): Module[]`;
- `staffTabs(user): TabKey[]`.

- [ ] Tests:
  - `admin` sees all modules;
  - `operations` sees Dashboard, Bookings and Operations but not Inbox or Promo Codes;
  - `owner` sees none;
  - HR never includes HR Rules or Job Offers;
  - a user with a custom `page_access` follows it.
- [ ] Implement, run, commit.

### Task 6: Routes and initial screens

**Files:** `src/app/**` (per ARCHITECTURE §3–4), `src/screens/**`, navigation tests.

**Consumes:** Tasks 2, 4, 5.

- [ ] Load expo-router and expo-native-ui.
- [ ] Screens:
  - Welcome;
  - guest sign-in and sign-up, with server messages shown (password policy, "Email already registered");
  - staff sign-in;
  - change-password;
  - guest tabs (Home skeleton, Explore placeholder, Bookings and Profile with a sign-in prompt, Support placeholder);
  - staff tabs (Dashboard layout with the user's name and role and "Live" socket status; Inbox, Bookings and Operations placeholders);
  - More, listing `visibleModules`;
  - `module/[key]` placeholder.
- [ ] Navigation tests (expo-router testing library):
  - guest tabs reachable signed-out except Bookings and Profile content;
  - staff routes redirect to staff sign-in when signed out;
  - **`owner cannot enter staff tabs`**;
  - **`423 routes to change-password`**;
  - session expiry returns to sign-in with the message;
  - the tab set follows `staffTabs`.
- [ ] Implement, run, check the web preview visually (Playwright screenshots, web only), commit.

### Task 7: Staff Socket.IO foundation

**Files:** `src/realtime/{socket,events,use-socket-event}.ts`, tests.

**Produces:** `connectStaffSocket(token)`, `disconnectSocket()`, `useSocketEvent<E extends keyof ServerEvents>(event, handler)`, `useSocketStatus(): 'connecting' | 'live' | 'offline'`. `ServerEvents` covers only the verified events (INITIAL_AUDIT §6).

- [ ] Tests (mocked socket.io-client):
  - connects only in staff mode with `auth.token`;
  - sign-out disconnects;
  - mounting the same hook twice gives two listeners and unmounting removes them (no leak, no duplicate);
  - `connect_error` "Unauthorized" triggers a session check and sign-out on 401.
- [ ] Implement, run, commit.

### Task 8: Verification

- [ ] **Local integration:**
  - start `Server/` against a disposable local Postgres (`embedded-postgres`, the same approach as `docs/finance/rehearsal/local/harness.js#bootReal`; migrations at boot) with a seeded test guest and test staff;
  - run the integration suite: real sign-in, `/me`, guest refresh, wrong password, role separation, socket handshake.
- [ ] **Production smoke (read-only):** `GET /api/units` through the app client; one wrong-password staff login → 401.
- [ ] **Regression:** `npm test` in `Server/` (same result as before: 183/184, the known HR test) and `npx vite build` in `Client/`.
- [ ] **Security:**
  - `npm audit` in `Mobile/`;
  - grep `Mobile/` for secrets, tokens and URLs other than the API;
  - check that no token reaches logs or AsyncStorage;
  - supply-chain-risk-auditor report on the installed set.
- [ ] Write `docs/mobile/HANDOFF.md`: the 18 sections from the brief, the skill usage report, and the honest test table (what ran and what couldn't).

## Order and dependencies

```
1 → 2 ┐
1 → 3 → 4 → 6 → 8
    5 ┘  ↑
    4 → 7┘
```

Tasks 2, 3 and 5 can run in parallel after Task 1; each owns its own folder.

## Proposed `CLAUDE.md` (root, only if you approve)

A short file with:
- the production-safety rules (no push/merge/deploy/env change without approval; back up before data changes; stage files individually);
- how to run each app;
- the "one backend, no business logic in the app" rule;
- the testing protocol.
