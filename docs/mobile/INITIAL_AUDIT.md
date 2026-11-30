# Mobile app: initial audit (Week 1, Phase 1)

Date: 2026-11-30 · Branch: `feature/mobile-app` (from `main` `365b6f0`) · Read-only audit; nothing changed in `Client/` or `Server/`.

## 1. Repository

| Item | Finding |
|---|---|
| Layout | `Client/` (React 19 + Vite SPA: guest website and web PMS under `/admin`), `Server/` (Express 4, CommonJS), `docs/`, root `package.json` with `--prefix` scripts. No npm/yarn workspaces. |
| Node | Root `engines: node >=20`. Local machine: Node 26.13, npm 11.20. |
| Deploy | Pushing `main` deploys the server to Railway and the client to Vercel. Production: `https://soulhospitality.co` (API under `/api`). |
| `CLAUDE.md` / `AGENTS.md` | None in the repo or the home folder. |
| Mobile code | None. No `Mobile/`, no `docs/mobile/`. |
| Git | `main` clean and in sync with `origin/main`; the only local branch is `main`. |

## 2. Authentication

There are **two separate login systems**, both issuing HS256 JWTs signed with the same `JWT_SECRET`, sent as `Authorization: Bearer <token>`.

### Staff (`Server/src/routes/staffAuth.js`, `middleware/auth.js`)
- `POST /api/staff/auth/login` `{ username | email | identity, password }` → `{ token, user, forcePasswordChange }`. The identity may be a username, email, staff code (any spelling) or an owner's phone.
- Token claims `{ kind: 'staff', sub, role, tv }`, lifetime `JWT_EXPIRES_IN` (`7d` in production). **No refresh token.**
- `authStaff` reloads the user on every request: it rejects inactive users and checks `tv` against `staff_users.auth_token_version`, so sessions are revocable server-side (password change, deactivation).
- `GET /api/staff/auth/me`, `PATCH /api/staff/auth/change-password`. `requirePasswordChanged` answers **423** `{ forcePasswordChange: true }` until a first-login password is changed.
- Rate limit: 30 attempts / 15 min on `/api/staff/auth/login`.
- The web PMS keeps the token in `localStorage` (`pms_token`).

### Guests (`Server/src/routes/auth.js`)
- `POST /api/auth/sign-up` `{ email, password, full_name, phone }`, `POST /api/auth/sign-in` `{ email, password }` → `{ user, accessToken, refreshToken }`.
- Production has no Supabase Auth settings, so guests use the **local path**: the `profiles` table with bcrypt hashes (87 accounts, all with a password).
- Access token `{ kind: 'guest', sub, email }`, 7 days. Refresh token `{ kind: 'guest_refresh' }`, 30 days, **stateless**: `POST /api/auth/refresh` `{ refreshToken }` returns a new pair. It isn't stored or revocable, and there's no reuse detection.
- `GET /api/auth/me`, `POST /api/auth/forgot-password`, `POST /api/auth/reset-password`. `send-otp`/`verify-otp` need Supabase, so they don't work in production.
- Rate limit: 30 / 15 min on `/api/auth/sign-in` and `/api/auth/login`. **`/api/auth/sign-up` and `/api/auth/refresh` have only the general limiter** (800 / 15 min on `/api`).
- `authStaff` rejects non-staff kinds; `authGuest` accepts only `kind: 'guest'` (or a Supabase session), so tokens can't cross over.

## 3. Roles and permissions

- **Server**, two layers: `requireRoles(...)` (role list; `admin` always passes; `staff_users.page_access` grants per-user exceptions via `lib/pageAccess.js#grantsRoute`) and `rbac.js#requirePerm` (role → permission list). Authorization is enforced server-side per route.
- **Client-only menu logic:** `Client/src/admin/utils/permissions.js` (876 lines, `ROLES` map + `canAccess(user, page)`) and `pageCatalog.js` decide which PMS pages a user sees. These are plain ES modules (only import: `./pageCatalog`). The server keeps its own copy of the page keys in `lib/pageAccess.js` ("keep in sync").
- **Live roles** (active users): owner 87, operations 5, admin 4, operations_supervisor 2, reservations 2 (1 custom page map), hr 2, and one each of finance_manager, finance, owners_relations, resale, resale_manager, unit_acquisition_agent, unit_acquisition_manager, web_developer, hr_supervisor, marketing_pr. The brief's "Supervisor/Administrator" correspond to `*_supervisor`/`*_manager` and `admin`.
- **Owners log in through the staff endpoint** (`role: 'owner'`) and get the owner portal, not the PMS.

## 4. API structure

- `Server/src/app.js` mounts public and guest routers under `/api/*` (`auth`, `units`, `bookings`, `payments`, `promo-codes`, `chat`, `wishlist`, `reviews`, `receipts`, `offers`, `inquiries`, `fx`…) and the PMS under `/api/pms` (`routes/pms/index.js` plus feature files: `hr.js`, `clock.js`, `opsCheckins.js`, `housekeepingOps.js`, `inbox/*`, `promoCodesAdmin.js`, `financialSystem.js`, …).
- Validation: `express-validator` in places, hand checks elsewhere. SQL is parameterised (`pg`).
- Errors: `middleware/errorHandler.js` → `{ error: string }`; production 5xx → generic text plus `request_id`. Postgres bad-input codes map to 400. Other codes in use: 401 (no/invalid/expired token), 403 (role), 409 (conflicts), 423 (password change required).
- CORS lets requests **without an Origin** (native apps) through; browser origins must be in `CORS_ORIGIN`.
- Guest endpoints the app will need (verified paths): `GET /api/units`, `/api/units/:idOrSlug`, `/:idOrSlug/availability`, `/:idOrSlug/pricing`, `/:idOrSlug/quote`, `/:idOrSlug/reviews`, `/api/units/compounds`; `POST /api/bookings/checkout` (guest, multipart with ID photos, returns a Paymob checkout URL); `GET /api/bookings/mine`, `/api/bookings/:id` (ownership checked by email); `POST /api/promo-codes/validate`; `/api/wishlist`; `/api/chat/sessions…` (public chat); `GET /api/offers`.
- The full per-endpoint catalogue is Phase 4 (`API_AUDIT.md`).

## 5. Database

- Supabase PostgreSQL accessed **only by the server** through `pg` (`config/db.js`), using the privileged connection. Migrations run at boot (`runMigrations`, `_schema_migrations`).
- **RLS is enabled on 90 public tables with no policies**: the anon/authenticated Supabase keys can read nothing. The mobile app therefore can't and mustn't use Supabase directly; everything goes through the Express API. No RLS change is needed.

## 6. Real-time (Socket.IO 4.8, `config/socket.js`)

- **Staff only.** The handshake token comes from `auth.token` (or a Bearer header or `?token=`). The server verifies the JWT, requires `kind` `staff`/`sales`, the user active, and a matching token version.
- On connect, the socket joins `sales-user:<id>`. Inbox pages opt in with `inbox:join` (ack `{ ok, viewers }`), `inbox:heartbeat { viewing }`, `inbox:leave`.
- Server → client events (verified): `inbox:event` `{ type, data }` with types `conversation, message, comment, lead, follow_up, settings, presence, viewers, users, notification, urgent_call, alarm`; `pms:notification` (also emitted as `sales:notification` and `NEW_NOTIFICATION`); `pms:requests`.
- Rooms live in one process's memory, which works because production runs a single instance.
- There is no guest socket. Guest-side "live" updates will need polling or push notifications (Week 2+).

## 7. Payments and files

- **Paymob:** `config/paymob.js`; checkout creates an order and returns an iframe/checkout URL. `POST /api/payments/paymob-webhook` is HMAC-verified. `GET /api/payments/paymob-callback` redirects to `${FRONTEND_URL}/checkout/payment/callback?status=…`, a **web URL**, so the app needs an in-app browser session that detects this URL (Week 2). Paymob variables are not set in production today, so card checkout isn't live.
- **Cloudinary:** uploads go through the server (multer → `attachCloudinaryUrls`). The client never holds Cloudinary secrets, and the mobile app sends multipart to the same endpoints.

## 8. Reusable pieces

- The whole API: auth, units, availability, quotes, bookings, promo validation, inbox, PMS modules. No new business logic is needed in the app.
- `permissions.js` + `pageCatalog.js`: the menu/access rules, shareable as-is.
- Brand assets in `Client/public/soul-brand/` (logo) and colours in the web theme.
- Error shape `{ error }`, so one interceptor fits all endpoints.

## 9. Risks

1. **Menu permissions exist only in client code.** Copying them into the app would drift. → Import the same files (see Architecture §5).
2. **Staff tokens have no refresh.** After 7 days, or any revocation, the app must send the user to log in again. Fine on mobile, but the session expiry has to be handled cleanly.
3. **Guest refresh tokens are long-lived and not revocable**, so they must be kept in SecureStore only. Server-side rotation is a possible later hardening; it's not in Week 1.
4. **`/api/auth/sign-up` and `/api/auth/refresh` lack the strict auth limiter.** This is an existing gap; the app shouldn't add retry storms. Tightening it is a small backend change, proposed rather than included.
5. **Payment return goes to a web URL** (Week 2 concern).
6. **Owners share the staff login.** The mobile PMS must not show them PMS screens; the server already limits their data.
7. **No local Android/iOS tooling** (no Android SDK, emulator or Xcode on this machine), so native behaviour can only be verified on a real phone (Expo Go / dev build) by the team. Web preview and unit tests can run here.
8. Socket rooms are in-memory, so scaling Railway to more than one instance would break real-time (existing limitation).

## 10. Missing capabilities (for later weeks)

- Push notifications: no device-token storage or Expo push sending on the server.
- Guest real-time updates (no guest socket).
- An app return URL for Paymob.
- A server endpoint listing a staff user's allowed pages (avoided by sharing `permissions.js`).
