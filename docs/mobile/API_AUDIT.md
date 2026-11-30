# Mobile app: API audit (Week 1, Phase 4)

Date: 2026-11-30. Source: the route files in `Server/src/routes` on `feature/mobile-app`, read directly. No paths or shapes are guessed. Base URL: `https://soulhospitality.co` (`EXPO_PUBLIC_API_URL`) + the paths below.

**Classification:** **R** reusable as-is · **R~** reusable with a minor change · **N** needs a new endpoint · **?** needs investigation in the week that uses it.

**Errors everywhere:** `{ error: string }`. Production 5xx returns a generic message plus `request_id`. Postgres bad-input codes → 400. 401 = no, invalid or expired token; 403 = role or page not allowed; 423 = staff must change password first; 429 = rate limited.

## A. Authentication (Week 1)

| Method | Path | Auth | Request | Response | Errors | Class |
|---|---|---|---|---|---|---|
| POST | `/api/staff/auth/login` | none, 30 / 15 min / IP | `{ identity \| username \| email, password }` (identity may be username, email, staff code, owner phone) | `{ token, user, forcePasswordChange }` | 400 missing, 401 `Invalid credentials`, 429 | R |
| GET | `/api/staff/auth/me` | staff | — | `{ user }` | 401 `Invalid token` / `Session expired. Please sign in again.` | R |
| PATCH | `/api/staff/auth/change-password` | staff | `{ currentPassword, newPassword }` | `{ ok, user, token }`. **Bumps `auth_token_version`: the old token stops working, so the app must store the new `token`.** | 400 policy / `Current password incorrect` | R |
| POST | `/api/auth/sign-up` | none, **10 / h / IP (Task 9)** | `{ email, password, full_name?, phone? }` | 201 `{ user, accessToken, refreshToken }` | 400 policy / `Email already registered`, 429 | R |
| POST | `/api/auth/sign-in` | none, 30 / 15 min / IP | `{ email, password }` | `{ user, accessToken, refreshToken }` | 401 `Invalid credentials`, 429 | R |
| POST | `/api/auth/refresh` | none, **60 / 15 min / IP (Task 9)** | `{ refreshToken }` | `{ accessToken, refreshToken }` (new pair) | 400 missing, 401 `Invalid refresh token`, 429 | R |
| GET | `/api/auth/me` | guest | — | `{ user: { id, email }, profile: { id, email, full_name, phone, soul_points, created_at } \| null }` | 401 | R |
| POST | `/api/auth/forgot-password`, `/api/auth/reset-password` | none | email / token + password | (Week 2) | — | ? |
| POST | `/api/auth/send-otp`, `/verify-otp` | none | — | need Supabase Auth, which is **not configured in production** | — | not usable |

**Staff `user` fields:**
- `id`, `username`, `email`, `full_name`, `role`, `is_active`, `staff_code`, `is_first_login`, `page_access`, `petty_cash_location`, `sales_commission_pct`;
- salary fields, which the app does not display in Week 1.

The `user` returned by change-password omits `page_access`, so the app re-reads `/me` after a password change.

**Tokens:**
- Staff access token: 7 days, no refresh.
- Guest access token: 7 days.
- Guest refresh token: 30 days, stateless, kept in SecureStore only.

## B. Guest endpoints (Week 2 foundation; verified now)

| Method | Path | Auth | Purpose / request | Response | Class |
|---|---|---|---|---|---|
| GET | `/api/units` | none | Search: `compound, area, destination, project, beds, guests, featured, q, type(s), checkin, checkout, page, limit…` | list + paging | R |
| GET | `/api/units/compounds` | none | destinations for filters | `{ items }` | R |
| GET | `/api/units/:idOrSlug` | none | unit detail | unit | R |
| GET | `/api/units/:idOrSlug/availability` | none | `from?, to?` | `{ wp_post_id, from, to, blocked: [{ date, source }], checkout_dates }` (dates fixed on `main` `071acc9`) | R |
| GET | `/api/units/:idOrSlug/pricing` | none | nightly prices | `{ wp_post_id, prices, rows }` | R |
| GET | `/api/units/:idOrSlug/quote` | none | `checkin, checkout, adults, teens` | `{ unit_id, slug, ...quote }`; 403 for long-term or online-disabled units | R |
| GET | `/api/units/:idOrSlug/reviews` | none | reviews | object | R |
| POST | `/api/promo-codes/validate` | optional guest | `{ code, amount, email?, phone?, unit_id?, unit_slug? }` | `{ valid, … }` / 400 `{ valid:false, error }` | R |
| POST | `/api/bookings/checkout` | guest | multipart: booking fields + `id_photos[]` (≤10, to Cloudinary on the server) | `{ mode: 'paymob', checkoutUrl, … }` or 201 `{ mode: 'hold', booking, message }` | R~: Paymob returns to `${FRONTEND_URL}/checkout/payment/callback`, a web URL; the app needs a return URL (Week 2) |
| GET | `/api/bookings/mine` | guest | the guest's bookings | `{ items }` | R |
| GET | `/api/bookings/:id` | guest (owner by email) or staff | one booking | booking | R |
| POST | `/api/bookings/:id/housekeeping-request` | guest | ask for cleaning | — | R |
| GET/POST/DELETE | `/api/wishlist`, `/api/wishlist/:listingWpId` | guest | saved units | — | R |
| GET | `/api/offers` | none | current offers | — | R |
| POST | `/api/chat/sessions`, GET `/api/chat/sessions/:token`, POST `…/messages`, POST `…/files` | session token (rate-limited) | website chat ("Support") | — | R |
| GET | `/api/receipts/:token` | link token | receipt | — | R |
| — | push token registration | — | — | — | **N** (later week; push is deferred) |

## C. Real-time (Socket.IO, staff only)

| Direction | Event | Payload | Notes |
|---|---|---|---|
| connect | handshake `auth.token` | staff JWT | Rejected unless `kind` is staff/sales, the user is active, and the token version matches |
| server → app | `pms:notification` (also `sales:notification`, `NEW_NOTIFICATION`) | notification | room `sales-user:<id>` |
| server → app | `pms:requests` | `{ … }` (HR/requests changed) | badge refresh |
| app → server | `inbox:join` (ack `{ ok, viewers? }`), `inbox:heartbeat { viewing }`, `inbox:leave` | — | only inbox users (`inbox_users`) get `ok: true` |
| server → app | `inbox:event` `{ type, data }` | type ∈ conversation, message, comment, lead, follow_up, settings, presence, viewers, users, notification, urgent_call, alarm | Week 3 |

There's no guest socket. Guest-side live updates need polling or push (later).

## D. PMS endpoints (Weeks 3–4)

- Every `/api/pms/*` route sits behind `authStaff` → `requirePasswordChanged` (423) → `pageAccessGuard` (per-user page map), then the per-route role check shown below.
- The table was generated from the route files: 470 routes. "Guard in code" is the literal guard expression; constant lists (for example `USER_ACCOUNT_ROLES`) are defined at the top of each file.
- **Classification:** every route is **R** for reading what it already returns. Request and response bodies are documented when the week that builds the screen needs them (**?** until then), so shapes aren't copied speculatively.
- **Owners:** routes guarded with `'owner'` (`/api/pms/owner-units/mine`, owner portal) belong to the owner portal. The mobile PMS never shows them.

### Dashboard & shared (29)

| Method | Path | Guard in code | Source |
|---|---|---|---|
| GET | `C:/Program Files/Git/api/pms/audit-log` | roles: ...AUDIT_ROLES | pms/auditLog |
| GET | `C:/Program Files/Git/api/pms/audit-log/export` | roles: ...AUDIT_ROLES | pms/auditLog |
| PUT | `C:/Program Files/Git/api/pms/notifications/read-all` | — | pms/compat |
| PUT | `C:/Program Files/Git/api/pms/notifications/:id/read` | — | pms/compat |
| PUT | `C:/Program Files/Git/api/pms/tasks/:id` | — | pms/compat |
| GET | `C:/Program Files/Git/api/pms/exchange-rate/usd` | — | pms/index |
| GET | `C:/Program Files/Git/api/pms/dashboard/stats` | — | pms/index |
| GET | `C:/Program Files/Git/api/pms/tasks` | — | pms/index |
| POST | `C:/Program Files/Git/api/pms/tasks` | — | pms/index |
| GET | `C:/Program Files/Git/api/pms/notifications` | — | pms/index |
| GET | `C:/Program Files/Git/api/pms/kpi` | — | pms/kpi |
| POST | `C:/Program Files/Git/api/pms/kpi` | — | pms/kpi |
| PATCH | `C:/Program Files/Git/api/pms/kpi/:id` | — | pms/kpi |
| POST | `C:/Program Files/Git/api/pms/kpi/:id/repeat` | — | pms/kpi |
| DELETE | `C:/Program Files/Git/api/pms/kpi/:id` | — | pms/kpi |
| POST | `C:/Program Files/Git/api/pms/kpi/:id/checklists` | — | pms/kpi |
| PATCH | `C:/Program Files/Git/api/pms/kpi/:id/checklists/:checklistId` | — | pms/kpi |
| DELETE | `C:/Program Files/Git/api/pms/kpi/:id/checklists/:checklistId` | — | pms/kpi |
| POST | `C:/Program Files/Git/api/pms/kpi/checklists/:id/ticks` | — | pms/kpi |
| GET | `C:/Program Files/Git/api/pms/users/:id/kpis` | — | pms/kpi |
| PUT | `C:/Program Files/Git/api/pms/users/:id/kpis` | — | pms/kpi |
| GET | `C:/Program Files/Git/api/pms/owner/dashboard` | roles: owner, admin | pms/ownerPortal |
| GET | `C:/Program Files/Git/api/pms/reports/revenue` | roles: admin | pms/reportsAnalytics |
| GET | `C:/Program Files/Git/api/pms/reports/by-employee` | roles: admin | pms/reportsAnalytics |
| GET | `C:/Program Files/Git/api/pms/reports/monthly-leaderboard` | roles: admin | pms/reportsAnalytics |
| GET | `C:/Program Files/Git/api/pms/reports/by-unit` | roles: admin | pms/reportsAnalytics |
| GET | `C:/Program Files/Git/api/pms/reports/daily-reservations` | roles: admin | pms/reportsAnalytics |
| GET | `C:/Program Files/Git/api/pms/reports/export/reservations/excel` | roles: admin | pms/reportsAnalytics |
| GET | `C:/Program Files/Git/api/pms/inbox/audit` | perm: audit.view | pms/inbox/admin |

### Inbox & CRM (73)

| Method | Path | Guard in code | Source |
|---|---|---|---|
| POST | `C:/Program Files/Git/api/pms/inbox/me/presence` | — | pms/inbox/account |
| GET | `C:/Program Files/Git/api/pms/inbox/team` | perm: users.manage | pms/inbox/admin |
| PATCH | `C:/Program Files/Git/api/pms/inbox/team/:id` | perm: users.manage | pms/inbox/admin |
| GET | `C:/Program Files/Git/api/pms/inbox/settings` | perm: settings.manage | pms/inbox/admin |
| GET | `C:/Program Files/Git/api/pms/inbox/blocklist` | perm: settings.manage | pms/inbox/admin |
| POST | `C:/Program Files/Git/api/pms/inbox/blocklist` | perm: settings.manage | pms/inbox/admin |
| DELETE | `C:/Program Files/Git/api/pms/inbox/blocklist/:id` | perm: settings.manage | pms/inbox/admin |
| GET | `C:/Program Files/Git/api/pms/inbox/guest-care` | perm: settings.manage | pms/inbox/admin |
| PUT | `C:/Program Files/Git/api/pms/inbox/settings` | perm: settings.manage | pms/inbox/admin |
| GET | `C:/Program Files/Git/api/pms/inbox/channels` | perm: channels.manage | pms/inbox/admin |
| POST | `C:/Program Files/Git/api/pms/inbox/channels` | perm: channels.manage | pms/inbox/admin |
| PATCH | `C:/Program Files/Git/api/pms/inbox/channels/:id` | perm: channels.manage | pms/inbox/admin |
| DELETE | `C:/Program Files/Git/api/pms/inbox/channels/:id` | perm: channels.manage | pms/inbox/admin |
| POST | `C:/Program Files/Git/api/pms/inbox/channels/lookup-instagram` | perm: channels.manage | pms/inbox/admin |
| POST | `C:/Program Files/Git/api/pms/inbox/channels/:id/connect-instagram` | perm: channels.manage | pms/inbox/admin |
| POST | `C:/Program Files/Git/api/pms/inbox/channels/:id/test` | perm: channels.manage | pms/inbox/admin |
| POST | `C:/Program Files/Git/api/pms/inbox/channels/:id/subscribe` | perm: channels.manage | pms/inbox/admin |
| GET | `C:/Program Files/Git/api/pms/inbox/stages` | perm: settings.manage | pms/inbox/admin |
| PUT | `C:/Program Files/Git/api/pms/inbox/stages` | perm: settings.manage | pms/inbox/admin |
| PUT | `C:/Program Files/Git/api/pms/inbox/lost-reasons` | perm: settings.manage | pms/inbox/admin |
| GET | `C:/Program Files/Git/api/pms/inbox/quick-replies` | — | pms/inbox/admin |
| POST | `C:/Program Files/Git/api/pms/inbox/quick-replies` | — | pms/inbox/admin |
| PATCH | `C:/Program Files/Git/api/pms/inbox/quick-replies/:id` | — | pms/inbox/admin |
| DELETE | `C:/Program Files/Git/api/pms/inbox/quick-replies/:id` | — | pms/inbox/admin |
| GET | `C:/Program Files/Git/api/pms/inbox/templates` | perm: templates.manage | pms/inbox/admin |
| POST | `C:/Program Files/Git/api/pms/inbox/templates` | perm: templates.manage | pms/inbox/admin |
| PATCH | `C:/Program Files/Git/api/pms/inbox/templates/:id` | perm: templates.manage | pms/inbox/admin |
| GET | `C:/Program Files/Git/api/pms/inbox/webhook-log` | perm: channels.manage | pms/inbox/admin |
| GET | `C:/Program Files/Git/api/pms/inbox/analytics` | — | pms/inbox/analytics |
| GET | `C:/Program Files/Git/api/pms/inbox/comments` | — | pms/inbox/comments |
| POST | `C:/Program Files/Git/api/pms/inbox/comments/:id/reply` | — | pms/inbox/comments |
| POST | `C:/Program Files/Git/api/pms/inbox/comments/:id/private` | — | pms/inbox/comments |
| POST | `C:/Program Files/Git/api/pms/inbox/comments/:id/assign` | — | pms/inbox/comments |
| POST | `C:/Program Files/Git/api/pms/inbox/comments/:id/handled` | — | pms/inbox/comments |
| POST | `C:/Program Files/Git/api/pms/inbox/comments/:id/lead` | — | pms/inbox/comments |
| GET | `C:/Program Files/Git/api/pms/inbox/conversations` | — | pms/inbox/conversations |
| GET | `C:/Program Files/Git/api/pms/inbox/conversations/:id` | — | pms/inbox/conversations |
| GET | `C:/Program Files/Git/api/pms/inbox/conversations/:id/guest` | — | pms/inbox/conversations |
| POST | `C:/Program Files/Git/api/pms/inbox/conversations/:id/messages` | — | pms/inbox/conversations |
| POST | `C:/Program Files/Git/api/pms/inbox/conversations/:id/attachments` | — | pms/inbox/conversations |
| GET | `C:/Program Files/Git/api/pms/inbox/media/wa/:messageId/:index` | — | pms/inbox/conversations |
| POST | `C:/Program Files/Git/api/pms/inbox/conversations/:id/notes` | — | pms/inbox/conversations |
| POST | `C:/Program Files/Git/api/pms/inbox/conversations/:id/assign` | — | pms/inbox/conversations |
| POST | `C:/Program Files/Git/api/pms/inbox/conversations/:id/status` | — | pms/inbox/conversations |
| POST | `C:/Program Files/Git/api/pms/inbox/conversations/:id/alarm` | — | pms/inbox/conversations |
| GET | `C:/Program Files/Git/api/pms/inbox/alarms` | — | pms/inbox/conversations |
| POST | `C:/Program Files/Git/api/pms/inbox/conversations/:id/close` | — | pms/inbox/conversations |
| POST | `C:/Program Files/Git/api/pms/inbox/conversations/:id/type` | — | pms/inbox/conversations |
| POST | `C:/Program Files/Git/api/pms/inbox/conversations/:id/read` | — | pms/inbox/conversations |
| POST | `C:/Program Files/Git/api/pms/inbox/conversations/:id/leads` | — | pms/inbox/conversations |
| POST | `C:/Program Files/Git/api/pms/inbox/conversations/:id/current-lead` | — | pms/inbox/conversations |
| PATCH | `C:/Program Files/Git/api/pms/inbox/customers/:id` | — | pms/inbox/conversations |
| POST | `C:/Program Files/Git/api/pms/inbox/conversations/:id/ai/suggest` | — | pms/inbox/conversations |
| POST | `C:/Program Files/Git/api/pms/inbox/conversations/:id/ai/summary` | — | pms/inbox/conversations |
| GET | `C:/Program Files/Git/api/pms/inbox/conversations/:id/bot` | — | pms/inbox/conversations |
| POST | `C:/Program Files/Git/api/pms/inbox/conversations/:id/bot` | — | pms/inbox/conversations |
| POST | `C:/Program Files/Git/api/pms/inbox/conversations/:id/block` | — | pms/inbox/conversations |
| POST | `C:/Program Files/Git/api/pms/inbox/conversations/:id/ai/classify` | — | pms/inbox/conversations |
| GET | `C:/Program Files/Git/api/pms/inbox/leads` | — | pms/inbox/leads |
| PATCH | `C:/Program Files/Git/api/pms/inbox/leads/:id` | — | pms/inbox/leads |
| POST | `C:/Program Files/Git/api/pms/inbox/leads/:id/stage` | — | pms/inbox/leads |
| POST | `C:/Program Files/Git/api/pms/inbox/leads/:id/reservation` | — | pms/inbox/leads |
| POST | `C:/Program Files/Git/api/pms/inbox/leads/:id/owner` | — | pms/inbox/leads |
| GET | `C:/Program Files/Git/api/pms/inbox/availability/places` | — | pms/inbox/leads |
| GET | `C:/Program Files/Git/api/pms/inbox/availability` | — | pms/inbox/leads |
| GET | `C:/Program Files/Git/api/pms/inbox/follow-ups` | — | pms/inbox/leads |
| POST | `C:/Program Files/Git/api/pms/inbox/follow-ups` | — | pms/inbox/leads |
| POST | `C:/Program Files/Git/api/pms/inbox/follow-ups/:id/done` | — | pms/inbox/leads |
| POST | `C:/Program Files/Git/api/pms/inbox/sim/inbound` | — | pms/inbox/simulator |
| POST | `C:/Program Files/Git/api/pms/inbox/sim/comment` | — | pms/inbox/simulator |
| GET | `C:/Program Files/Git/api/pms/inbox/urgent-calls` | — | pms/inbox/urgentCalls |
| POST | `C:/Program Files/Git/api/pms/inbox/urgent-calls` | — | pms/inbox/urgentCalls |
| PATCH | `C:/Program Files/Git/api/pms/inbox/urgent-calls/:id` | — | pms/inbox/urgentCalls |

### Bookings (32)

| Method | Path | Guard in code | Source |
|---|---|---|---|
| GET | `C:/Program Files/Git/api/pms/payments/all` | roles: admin | pms/compat |
| GET | `C:/Program Files/Git/api/pms/website-bookings` | roles: reservations, reservations_web | pms/compat |
| POST | `C:/Program Files/Git/api/pms/website-bookings/:id/accept` | — | pms/compat |
| POST | `C:/Program Files/Git/api/pms/website-bookings/:id/reject` | roles: reservations_web, reservations, admin | pms/compat |
| POST | `C:/Program Files/Git/api/pms/website-bookings/:id/collected-amount` | — | pms/compat |
| POST | `C:/Program Files/Git/api/pms/website-bookings/:id/assign` | — | pms/compat |
| GET | `C:/Program Files/Git/api/pms/reservations/blocked-dates` | — | pms/compat |
| PUT | `C:/Program Files/Git/api/pms/reservations/:id` | — | pms/compat |
| GET | `C:/Program Files/Git/api/pms/reservations` | — | pms/index |
| POST | `C:/Program Files/Git/api/pms/reservations` | — | pms/index |
| PATCH | `C:/Program Files/Git/api/pms/reservations/:id` | — | pms/index |
| POST | `C:/Program Files/Git/api/pms/reservations/:id/id-documents` | — | pms/index |
| DELETE | `C:/Program Files/Git/api/pms/reservations/:id/id-documents` | — | pms/index |
| POST | `C:/Program Files/Git/api/pms/reservations/:id/transfer/preview` | — | pms/index |
| POST | `C:/Program Files/Git/api/pms/reservations/:id/transfer` | — | pms/index |
| DELETE | `C:/Program Files/Git/api/pms/reservations/:id` | — | pms/index |
| POST | `C:/Program Files/Git/api/pms/reservations/:id/cancel-request` | — | pms/index |
| POST | `C:/Program Files/Git/api/pms/reservations/:id/reject-cancel` | roles: admin | pms/index |
| GET | `C:/Program Files/Git/api/pms/reservations/schedule` | — | pms/index |
| PATCH | `C:/Program Files/Git/api/pms/reservations/:id/or-checklist` | — | pms/index |
| GET | `C:/Program Files/Git/api/pms/reservations/:id` | — | pms/index |
| GET | `C:/Program Files/Git/api/pms/payments` | roles: admin | pms/index |
| POST | `C:/Program Files/Git/api/pms/payments` | — | pms/index |
| POST | `C:/Program Files/Git/api/pms/payments/:id/approve` | roles: admin, finance, finance_manager | pms/index |
| PUT | `C:/Program Files/Git/api/pms/payments/:id/approve` | roles: admin, finance, finance_manager | pms/index |
| GET | `C:/Program Files/Git/api/pms/inquiries` | roles: admin, reservations | pms/index |
| POST | `C:/Program Files/Git/api/pms/ops/reservations/:reservationId/comments` | roles: ...OPS_ROLES | pms/opsCheckins |
| GET | `C:/Program Files/Git/api/pms/ops/reservations/:reservationId/history` | roles: ...OPS_ROLES | pms/opsCheckins |
| GET | `C:/Program Files/Git/api/pms/owner/reservations` | roles: owner, admin | pms/ownerPortal |
| GET | `C:/Program Files/Git/api/pms/reservations/:id/receipt.pdf` | roles: ...STAFF_EDITOR_ROLES | pms/reservationReceipt |
| GET | `C:/Program Files/Git/api/pms/reservations/:id/receipt/share` | roles: ...STAFF_EDITOR_ROLES | pms/reservationReceipt |
| POST | `C:/Program Files/Git/api/pms/reservations/:id/receipt/email` | roles: ...STAFF_EDITOR_ROLES | pms/reservationReceipt |

### Inventory (48)

| Method | Path | Guard in code | Source |
|---|---|---|---|
| GET | `C:/Program Files/Git/api/pms/users/owners` | roles: ...OWNER_ACCOUNT_ROLES, operations_supervisor | pms/compat |
| GET | `C:/Program Files/Git/api/pms/users/owners/linkable-units` | roles: ...OWNER_LINK_ROLES | pms/compat |
| GET | `C:/Program Files/Git/api/pms/users/owners/:id/units` | roles: ...UNIT_ACQUISITION_ROLES, operations_supervisor | pms/compat |
| PUT | `C:/Program Files/Git/api/pms/users/owners/:id/units` | roles: ...OWNER_LINK_ROLES | pms/compat |
| GET | `C:/Program Files/Git/api/pms/daily-prices` | — | pms/compat |
| POST | `C:/Program Files/Git/api/pms/daily-prices/batch` | roles: admin | pms/compat |
| GET | `C:/Program Files/Git/api/pms/owner-units/my-units` | roles: admin | pms/compat |
| GET | `C:/Program Files/Git/api/pms/units/status-counts` | — | pms/index |
| GET | `C:/Program Files/Git/api/pms/units` | — | pms/index |
| GET | `C:/Program Files/Git/api/pms/units/projects` | — | pms/index |
| POST | `C:/Program Files/Git/api/pms/units` | roles: ...UNIT_EDITOR_ROLES | pms/index |
| PATCH | `C:/Program Files/Git/api/pms/units/:id` | roles: ...UNIT_EDITOR_ROLES | pms/index |
| PUT | `C:/Program Files/Git/api/pms/units/:id` | roles: ...UNIT_EDITOR_ROLES | pms/index |
| PATCH | `C:/Program Files/Git/api/pms/units/:id/unpublish` | roles: ...UNIT_EDITOR_ROLES | pms/index |
| PATCH | `C:/Program Files/Git/api/pms/units/:id/publish` | roles: ...UNIT_EDITOR_ROLES | pms/index |
| DELETE | `C:/Program Files/Git/api/pms/units/:id` | roles: admin, ...UNIT_ACQUISITION_ROLES | pms/index |
| POST | `C:/Program Files/Git/api/pms/units/:id/photos` | — | pms/index |
| GET | `C:/Program Files/Git/api/pms/daily-prices/:unitId` | — | pms/index |
| PUT | `C:/Program Files/Git/api/pms/daily-prices/:unitId` | roles: admin | pms/index |
| GET | `C:/Program Files/Git/api/pms/owner-units/mine` | roles: admin, owner | pms/index |
| POST | `C:/Program Files/Git/api/pms/owner-units` | roles: admin | pms/index |
| GET | `C:/Program Files/Git/api/pms/owner-comments` | roles: ...COMMENT_STAFF_ROLES | pms/ownerComments |
| GET | `C:/Program Files/Git/api/pms/owner-comments/:id` | roles: ...COMMENT_STAFF_ROLES | pms/ownerComments |
| POST | `C:/Program Files/Git/api/pms/owner-comments/:id/reply` | roles: ...COMMENT_STAFF_ROLES | pms/ownerComments |
| POST | `C:/Program Files/Git/api/pms/owner-comments/:id/status` | roles: ...COMMENT_STAFF_ROLES | pms/ownerComments |
| GET | `C:/Program Files/Git/api/pms/owner/comments` | — | pms/ownerComments |
| GET | `C:/Program Files/Git/api/pms/owner/comments/:id` | — | pms/ownerComments |
| POST | `C:/Program Files/Git/api/pms/owner/comments` | — | pms/ownerComments |
| POST | `C:/Program Files/Git/api/pms/owner/comments/:id/reply` | — | pms/ownerComments |
| GET | `C:/Program Files/Git/api/pms/reports/owner-statement` | roles: owner, ...STAFF_EDITOR_ROLES | pms/ownerPortal |
| GET | `C:/Program Files/Git/api/pms/owner/units` | roles: owner, admin, owners_relations | pms/ownerPortal |
| GET | `C:/Program Files/Git/api/pms/owner/wallet` | roles: owner, admin | pms/ownerPortal |
| PUT | `C:/Program Files/Git/api/pms/owner/payout-details` | roles: owner, admin | pms/ownerPortal |
| GET | `C:/Program Files/Git/api/pms/owner/payout-requests` | roles: owner, admin | pms/ownerPortal |
| POST | `C:/Program Files/Git/api/pms/owner/payout-requests` | roles: owner, admin | pms/ownerPortal |
| POST | `C:/Program Files/Git/api/pms/owner/payout-requests/:id/cancel` | roles: owner, admin | pms/ownerPortal |
| POST | `C:/Program Files/Git/api/pms/owner/blocks/preview` | roles: owner, admin, owners_relations | pms/ownerPortal |
| POST | `C:/Program Files/Git/api/pms/owner/blocks` | roles: owner, admin, owners_relations | pms/ownerPortal |
| DELETE | `C:/Program Files/Git/api/pms/owner/blocks` | roles: owner, admin, owners_relations | pms/ownerPortal |
| GET | `C:/Program Files/Git/api/pms/owner/blocks` | roles: owner, admin, owners_relations | pms/ownerPortal |
| GET | `C:/Program Files/Git/api/pms/owner/settlements` | roles: owner, admin | pms/ownerPortal |
| POST | `C:/Program Files/Git/api/pms/owner/settlements/generate` | roles: admin | pms/ownerPortal |
| PATCH | `C:/Program Files/Git/api/pms/owner/settlements/:id` | roles: admin | pms/ownerPortal |
| POST | `C:/Program Files/Git/api/pms/owner/payout-requests/:id/review` | roles: admin, finance, finance_manager | pms/ownerPortal |
| GET | `C:/Program Files/Git/api/pms/owner/payout-requests/all` | roles: admin | pms/ownerPortal |
| GET | `C:/Program Files/Git/api/pms/reports/export/owner-statement/pdf` | roles: owner, ...STAFF_EDITOR_ROLES | pms/ownerPortal |
| GET | `C:/Program Files/Git/api/pms/owner/inspections` | roles: owner | pms/unitInspections |
| POST | `C:/Program Files/Git/api/pms/owner/inspections/mark-seen` | roles: owner | pms/unitInspections |

### Operations (61)

| Method | Path | Guard in code | Source |
|---|---|---|---|
| GET | `C:/Program Files/Git/api/pms/petty-cash/settings` | roles: ...PETTY_CASH_ROLES | pms/compat |
| PUT | `C:/Program Files/Git/api/pms/petty-cash/settings` | roles: admin | pms/compat |
| GET | `C:/Program Files/Git/api/pms/housekeeping` | — | pms/compat |
| GET | `C:/Program Files/Git/api/pms/housekeeping-tasks` | — | pms/housekeepingOps |
| POST | `C:/Program Files/Git/api/pms/housekeeping-tasks` | roles: admin, reservations, reservations_web | pms/housekeepingOps |
| PATCH | `C:/Program Files/Git/api/pms/housekeeping-tasks/:id` | — | pms/housekeepingOps |
| POST | `C:/Program Files/Git/api/pms/housekeeping-tasks/:id/submit` | — | pms/housekeepingOps |
| POST | `C:/Program Files/Git/api/pms/housekeeping-tasks/:id/inspect` | roles: admin, reservations, reservations_web | pms/housekeepingOps |
| GET | `C:/Program Files/Git/api/pms/housekeeping-service-orders` | roles: admin, reservations, reservations_web | pms/housekeepingOps |
| POST | `C:/Program Files/Git/api/pms/housekeeping-service-orders` | roles: admin, reservations, reservations_web | pms/housekeepingOps |
| PATCH | `C:/Program Files/Git/api/pms/housekeeping-service-orders/:id` | roles: admin, reservations, reservations_web | pms/housekeepingOps |
| GET | `C:/Program Files/Git/api/pms/petty-cash` | roles: ...PETTY_CASH_ROLES | pms/index |
| POST | `C:/Program Files/Git/api/pms/petty-cash` | — | pms/index |
| PATCH | `C:/Program Files/Git/api/pms/petty-cash/:id` | roles: ...PETTY_CASH_ROLES | pms/index |
| POST | `C:/Program Files/Git/api/pms/petty-cash/:id/move` | roles: admin | pms/index |
| POST | `C:/Program Files/Git/api/pms/petty-cash/:id/pay` | roles: admin | pms/index |
| GET | `C:/Program Files/Git/api/pms/ops/agents` | roles: ...OPS_SUPER_ROLES | pms/opsCheckins |
| GET | `C:/Program Files/Git/api/pms/housekeeping/agents` | roles: ...HK_SUPER_ROLES | pms/opsCheckins |
| GET | `C:/Program Files/Git/api/pms/ops/checkins-today` | roles: ...OPS_ROLES | pms/opsCheckins |
| GET | `C:/Program Files/Git/api/pms/ops/checkins-history` | roles: ...OPS_ROLES | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/ops/checkins-today/:reservationId/assign` | — | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/ops/checkins-today/:reservationId/custom-bill` | — | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/ops/checkins-today/:reservationId/custom-bill/review` | — | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/ops/checkins-today/:reservationId/collect` | — | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/ops/checkins-today/:reservationId/comment` | — | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/ops/checkins-today/:reservationId/handover` | — | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/ops/checkins-today/:reservationId/cancel` | — | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/ops/checkins-today/:reservationId/change-dates` | — | pms/opsCheckins |
| GET | `C:/Program Files/Git/api/pms/ops/checkin-comments` | roles: ...OPS_SUPER_ROLES | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/ops/checkin-comments/:reservationId/reviewed` | — | pms/opsCheckins |
| GET | `C:/Program Files/Git/api/pms/housekeeping/today-cleans` | roles: ...HK_READ_ROLES | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/housekeeping/cleans` | roles: ...HK_SUPER_ROLES | pms/opsCheckins |
| PATCH | `C:/Program Files/Git/api/pms/housekeeping/cleans/:taskId/date` | roles: ...HK_SUPER_ROLES | pms/opsCheckins |
| DELETE | `C:/Program Files/Git/api/pms/housekeeping/cleans/:taskId` | roles: ...HK_SUPER_ROLES | pms/opsCheckins |
| GET | `C:/Program Files/Git/api/pms/housekeeping/cleans-history` | roles: ...HK_READ_ROLES | pms/opsCheckins |
| GET | `C:/Program Files/Git/api/pms/housekeeping/unit-cleans-summary` | roles: ...HK_READ_ROLES | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/housekeeping/today-cleans/:taskId/assign` | — | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/housekeeping/today-cleans/:taskId/start` | — | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/housekeeping/today-cleans/:taskId/cleaned` | — | pms/opsCheckins |
| GET | `C:/Program Files/Git/api/pms/ops/checkouts-today` | roles: ...OPS_ROLES | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/ops/checkouts-today/:reservationId/complete` | roles: ...OPS_ROLES | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/ops/checkouts-today/:reservationId/assign` | — | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/ops/checkouts-today/:reservationId/insurance` | — | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/ops/checkouts-today/:reservationId/refund-insurance` | — | pms/opsCheckins |
| GET | `C:/Program Files/Git/api/pms/ops/insurance-damages` | — | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/ops/insurance-damages/:reservationId/share` | — | pms/opsCheckins |
| GET | `C:/Program Files/Git/api/pms/ops/unit-board` | roles: ...OPS_ROLES | pms/opsCheckins |
| POST | `C:/Program Files/Git/api/pms/ops/attendance` | — | pms/opsTeam |
| GET | `C:/Program Files/Git/api/pms/ops/attendance` | roles: ...OPS_ROLES | pms/opsTeam |
| GET | `C:/Program Files/Git/api/pms/ops/performance` | roles: ...OPS_ROLES | pms/opsTeam |
| GET | `C:/Program Files/Git/api/pms/ops/performance/:staffId/history` | roles: ...OPS_ROLES | pms/opsTeam |
| GET | `C:/Program Files/Git/api/pms/petty-cash/accounts` | roles: admin, finance, finance_manager, operations_supervisor | pms/pettyCashAccounts |
| POST | `C:/Program Files/Git/api/pms/petty-cash/accounts` | roles: admin, finance_manager | pms/pettyCashAccounts |
| GET | `C:/Program Files/Git/api/pms/ops/inspections` | roles: ...INSPECTION_ROLES | pms/unitInspections |
| GET | `C:/Program Files/Git/api/pms/ops/inspections/unit/:unitId` | roles: ...INSPECTION_ROLES | pms/unitInspections |
| POST | `C:/Program Files/Git/api/pms/ops/inspections/unit/:unitId/assign` | — | pms/unitInspections |
| PUT | `C:/Program Files/Git/api/pms/ops/inspections/:id/checklist` | roles: OPS_AGENT | pms/unitInspections |
| POST | `C:/Program Files/Git/api/pms/ops/inspections/:id/approve-checklist` | — | pms/unitInspections |
| POST | `C:/Program Files/Git/api/pms/ops/inspections/:id/video-upload` | roles: ...INSPECTION_ROLES | pms/unitInspections |
| POST | `C:/Program Files/Git/api/pms/ops/inspections/:id/video` | roles: ...INSPECTION_ROLES | pms/unitInspections |
| POST | `C:/Program Files/Git/api/pms/ops/inspections/:id/complete` | roles: ...INSPECTION_ROLES | pms/unitInspections |

### Promo codes (5)

| Method | Path | Guard in code | Source |
|---|---|---|---|
| GET | `C:/Program Files/Git/api/pms/promo-codes` | roles: admin | pms/promoCodesAdmin |
| GET | `C:/Program Files/Git/api/pms/promo-codes/:id` | roles: admin | pms/promoCodesAdmin |
| POST | `C:/Program Files/Git/api/pms/promo-codes` | roles: admin | pms/promoCodesAdmin |
| PUT | `C:/Program Files/Git/api/pms/promo-codes/:id` | roles: admin | pms/promoCodesAdmin |
| DELETE | `C:/Program Files/Git/api/pms/promo-codes/:id` | roles: admin | pms/promoCodesAdmin |

### HR (56)

| Method | Path | Guard in code | Source |
|---|---|---|---|
| GET | `C:/Program Files/Git/api/pms/clock/status` | — | pms/clock |
| POST | `C:/Program Files/Git/api/pms/clock/passkey/options` | — | pms/clock |
| POST | `C:/Program Files/Git/api/pms/clock/passkey/register` | — | pms/clock |
| POST | `C:/Program Files/Git/api/pms/clock/options` | — | pms/clock |
| POST | `C:/Program Files/Git/api/pms/clock/punch` | — | pms/clock |
| POST | `C:/Program Files/Git/api/pms/clock/left-area` | — | pms/clock |
| POST | `C:/Program Files/Git/api/pms/clock/report` | — | pms/clock |
| GET | `C:/Program Files/Git/api/pms/clock/team` | roles: ...HR_CLOCK_ROLES | pms/clock |
| GET | `C:/Program Files/Git/api/pms/clock/history` | roles: ...HR_CLOCK_ROLES | pms/clock |
| DELETE | `C:/Program Files/Git/api/pms/clock/devices/:staffId` | roles: ...HR_CLOCK_ROLES | pms/clock |
| PUT | `C:/Program Files/Git/api/pms/clock/site` | roles: ...HR_CLOCK_ROLES | pms/clock |
| GET | `C:/Program Files/Git/api/pms/users/sales` | — | pms/compat |
| POST | `C:/Program Files/Git/api/pms/hr/deductions` | roles: admin, hr, hr_supervisor | pms/compat |
| GET | `C:/Program Files/Git/api/pms/hr/payroll` | roles: ...HR_ROLES | pms/hr |
| POST | `C:/Program Files/Git/api/pms/hr/payroll/mark-paid` | roles: ...HR_ROLES | pms/hr |
| GET | `C:/Program Files/Git/api/pms/hr/my-leave` | — | pms/hr |
| GET | `C:/Program Files/Git/api/pms/hr/payslip` | — | pms/hr |
| GET | `C:/Program Files/Git/api/pms/hr/salary-bonuses` | roles: ...HR_ROLES | pms/hr |
| POST | `C:/Program Files/Git/api/pms/hr/salary-bonuses` | roles: ...HR_ROLES | pms/hr |
| DELETE | `C:/Program Files/Git/api/pms/hr/salary-bonuses/:id` | roles: ...HR_ROLES | pms/hr |
| GET | `C:/Program Files/Git/api/pms/hr/salary-deductions` | roles: ...HR_ROLES | pms/hr |
| POST | `C:/Program Files/Git/api/pms/hr/salary-deductions` | roles: ...HR_ROLES | pms/hr |
| PUT | `C:/Program Files/Git/api/pms/hr/salary-deductions/:id` | roles: admin, hr, hr_supervisor | pms/hr |
| DELETE | `C:/Program Files/Git/api/pms/hr/salary-deductions/:id` | roles: ...HR_ROLES | pms/hr |
| GET | `C:/Program Files/Git/api/pms/hr/requests-history` | — | pms/hr |
| GET | `C:/Program Files/Git/api/pms/hr/requests/counts` | — | pms/hr |
| POST | `C:/Program Files/Git/api/pms/hr/requests/seen` | — | pms/hr |
| GET | `C:/Program Files/Git/api/pms/hr/my-schedule` | — | pms/hr |
| GET | `C:/Program Files/Git/api/pms/hr/leave-requests` | — | pms/hr |
| POST | `C:/Program Files/Git/api/pms/hr/leave-requests` | — | pms/hr |
| POST | `C:/Program Files/Git/api/pms/hr/leave-requests/:id/review` | — | pms/hr |
| PATCH | `C:/Program Files/Git/api/pms/hr/leave-requests/:id/type` | roles: ...HR_ROLES | pms/hr |
| GET | `C:/Program Files/Git/api/pms/hr/loans` | — | pms/hr |
| POST | `C:/Program Files/Git/api/pms/hr/loans` | — | pms/hr |
| POST | `C:/Program Files/Git/api/pms/hr/loans/:id/review` | — | pms/hr |
| GET | `C:/Program Files/Git/api/pms/hr/wfh` | — | pms/hr |
| POST | `C:/Program Files/Git/api/pms/hr/wfh` | — | pms/hr |
| POST | `C:/Program Files/Git/api/pms/hr/wfh/:id/review` | — | pms/hr |
| GET | `C:/Program Files/Git/api/pms/hr/holiday-access` | roles: ...HR_ROLES | pms/hr |
| PATCH | `C:/Program Files/Git/api/pms/hr/holiday-access/:id/balances` | roles: ...HR_ROLES | pms/hr |
| POST | `C:/Program Files/Git/api/pms/hr/holiday-access/balances/bulk` | roles: ...HR_ROLES | pms/hr |
| PATCH | `C:/Program Files/Git/api/pms/hr/holiday-access/:id` | roles: ...HR_ROLES | pms/hr |
| GET | `C:/Program Files/Git/api/pms/hr/attendance` | roles: ...HR_ROLES | pms/hr |
| PUT | `C:/Program Files/Git/api/pms/hr/attendance` | roles: ...HR_ROLES | pms/hr |
| POST | `C:/Program Files/Git/api/pms/hr/attendance/import` | — | pms/hr |
| GET | `C:/Program Files/Git/api/pms/users` | roles: ...USER_ACCOUNT_ROLES | pms/index |
| POST | `C:/Program Files/Git/api/pms/users` | roles: ...USER_ACCOUNT_ROLES | pms/index |
| PATCH | `C:/Program Files/Git/api/pms/users/:id` | roles: ...USER_ACCOUNT_ROLES | pms/index |
| PUT | `C:/Program Files/Git/api/pms/users/:id` | roles: ...USER_ACCOUNT_ROLES | pms/index |
| PUT | `C:/Program Files/Git/api/pms/users/:id/page-access` | roles: admin | pms/index |
| POST | `C:/Program Files/Git/api/pms/users/:id/approve-salary` | roles: admin | pms/index |
| POST | `C:/Program Files/Git/api/pms/users/:id/reject-salary` | roles: admin | pms/index |
| PUT | `C:/Program Files/Git/api/pms/users/:id/reset-password` | roles: ...USER_ACCOUNT_ROLES | pms/index |
| DELETE | `C:/Program Files/Git/api/pms/users/:id` | roles: ...HR_ROUTE_ROLES | pms/index |
| GET | `C:/Program Files/Git/api/pms/hr/employees` | roles: ...HR_ROUTE_ROLES | pms/index |
| POST | `C:/Program Files/Git/api/pms/hr/employees` | roles: ...HR_ROUTE_ROLES | pms/index |

### Not in the mobile scope (finance, website settings, HR rules, job offers, AI tools) (166)

| Method | Path | Guard in code | Source |
|---|---|---|---|
| GET | `C:/Program Files/Git/api/pms/chatbot/status` | roles: ...TEST_ROLES | pms/chatbot |
| GET | `C:/Program Files/Git/api/pms/chatbot/sessions` | roles: ...TEST_ROLES | pms/chatbot |
| POST | `C:/Program Files/Git/api/pms/chatbot/sessions` | roles: ...TEST_ROLES | pms/chatbot |
| GET | `C:/Program Files/Git/api/pms/chatbot/sessions/:id` | roles: ...TEST_ROLES | pms/chatbot |
| POST | `C:/Program Files/Git/api/pms/chatbot/sessions/:id/messages` | roles: ...TEST_ROLES | pms/chatbot |
| DELETE | `C:/Program Files/Git/api/pms/chatbot/sessions/:id` | roles: ...TEST_ROLES | pms/chatbot |
| GET | `C:/Program Files/Git/api/pms/id-documents/view` | roles: admin, reservations, reservations_web, reservations_manual, reservations_manager, finance, finance_manager, owners_relations, operations, operations_supervisor | pms/compat |
| GET | `C:/Program Files/Git/api/pms/commissions/breakdown` | — | pms/compat |
| GET | `C:/Program Files/Git/api/pms/commissions/resale-breakdown` | — | pms/compat |
| GET | `C:/Program Files/Git/api/pms/finance/summary` | roles: admin | pms/compat |
| GET | `C:/Program Files/Git/api/pms/calendar-blocks` | — | pms/compat |
| PUT | `C:/Program Files/Git/api/pms/blocked-dates/:unitId` | roles: admin | pms/compat |
| GET | `C:/Program Files/Git/api/pms/treasury` | roles: admin | pms/compat |
| GET | `C:/Program Files/Git/api/pms/utilities` | roles: finance, finance_manager, owners_relations | pms/compat |
| PUT | `C:/Program Files/Git/api/pms/auth/change-password` | — | pms/compat |
| GET | `C:/Program Files/Git/api/pms/financial-system/ledger-controls` | FINANCE | pms/financeLedger |
| GET | `C:/Program Files/Git/api/pms/financial-system/vat-policy` | FINANCE | pms/financeLedger |
| POST | `C:/Program Files/Git/api/pms/financial-system/ledger/approve` | MANAGE | pms/financeLedger |
| POST | `C:/Program Files/Git/api/pms/financial-system/ledger/record` | MANAGE | pms/financeLedger |
| POST | `C:/Program Files/Git/api/pms/financial-system/ledger/switch` | MANAGE | pms/financeLedger |
| POST | `C:/Program Files/Git/api/pms/financial-system/ledger/sync` | MANAGE | pms/financeLedger |
| POST | `C:/Program Files/Git/api/pms/financial-system/ledger-reconcile` | FINANCE | pms/financeLedger |
| GET | `C:/Program Files/Git/api/pms/financial-system/commission-review` | FINANCE | pms/financeLedger |
| GET | `C:/Program Files/Git/api/pms/financial-system/today` | roles: ...FINANCE | pms/financeWorkspace |
| GET | `C:/Program Files/Git/api/pms/financial-system/report-builder` | roles: ...FINANCE | pms/financeWorkspace |
| GET | `C:/Program Files/Git/api/pms/financial-system/health` | roles: ...FINANCE | pms/financeWorkspace |
| GET | `C:/Program Files/Git/api/pms/financial-system/search` | roles: ...FINANCE | pms/financeWorkspace |
| GET | `C:/Program Files/Git/api/pms/financial-system/reservations/:id/money` | roles: ...FINANCE | pms/financeWorkspace |
| GET | `C:/Program Files/Git/api/pms/financial-system/history` | roles: ...FINANCE | pms/financeWorkspace |
| GET | `C:/Program Files/Git/api/pms/financial-system/overview` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/booking-splits` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/owner-statements` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/payouts/:id/settle` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/owners/:ownerId/settle` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/ledger` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/tax` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/export` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/units` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/manual-entries` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/manual-entries` | roles: admin, finance, finance_manager | pms/financialSystem |
| PATCH | `C:/Program Files/Git/api/pms/financial-system/manual-entries/:id` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/portal` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/accounts/:code` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/transactions/:id` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/recurring` | roles: admin, finance, finance_manager | pms/financialSystem |
| DELETE | `C:/Program Files/Git/api/pms/financial-system/manual-entries/:id` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/custom-accounts` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/custom-accounts` | roles: admin, finance, finance_manager | pms/financialSystem |
| DELETE | `C:/Program Files/Git/api/pms/financial-system/custom-accounts/:code` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/reports` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/aging` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/aging/:reservationId/collect` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/owner-trust` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/holdbacks` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/holdbacks/:id/release` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/gateway` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/settings` | roles: admin, finance, finance_manager | pms/financialSystem |
| PUT | `C:/Program Files/Git/api/pms/financial-system/settings/:key` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/periods` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/periods/:yearMonth/close` | roles: admin, finance, finance_manager | pms/financialSystem |
| DELETE | `C:/Program Files/Git/api/pms/financial-system/periods/:yearMonth/close` | roles: admin | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/bank-rec` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/bank-rec/toggle` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/bank-rec/snapshot` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/insurance-refunds` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/checkin-audit` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/checkin-audit/:id` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/payment-calendar` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/payment-calendar` | roles: admin, finance, finance_manager | pms/financialSystem |
| PATCH | `C:/Program Files/Git/api/pms/financial-system/payment-calendar/:id` | roles: admin, finance, finance_manager | pms/financialSystem |
| DELETE | `C:/Program Files/Git/api/pms/financial-system/payment-calendar/:id` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/cash-review` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/cash-review/:id` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/expense-forecast` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/developers` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/developers` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/uploads` | — | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/cancel-requests` | roles: admin, finance, finance_manager, reservations_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/cancel-requests/:id/approve-step` | roles: admin, reservations_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/cancel-requests/:id/approve` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/fixed-charges` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/insurance-refunds/:id/settle` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/vendors` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/vendors` | roles: admin, finance, finance_manager | pms/financialSystem |
| PUT | `C:/Program Files/Git/api/pms/financial-system/vendors/:id` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/vendor-invoices` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/vendor-invoices` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/vendor-invoices/:id/approve` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/vendor-invoices/:id/reject` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/vendor-invoices/:id/pay` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/vendor-aging` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/payment-runs` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/payment-runs` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/payment-runs/:id/confirm` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/ar-actions` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/ar-actions` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/ar-provisions` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/ar-provisions` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/ar-provisions/:month` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/ar-write-offs` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/ar-write-offs` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/ar-write-offs/:id/approve` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/ar-write-offs/:id/reject` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/ar-dashboard` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/close-checklist/:month` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/close-checklist/:month/:itemId` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/close-checklist-templates` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/close-checklist-templates` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/segment-pnl` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/cash-forecast` | roles: admin, finance, finance_manager | pms/financialSystem |
| POST | `C:/Program Files/Git/api/pms/financial-system/cash-forecast` | roles: admin, finance, finance_manager | pms/financialSystem |
| DELETE | `C:/Program Files/Git/api/pms/financial-system/cash-forecast/:id` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/financial-system/tax-filing-pack/:month` | roles: admin, finance, finance_manager | pms/financialSystem |
| GET | `C:/Program Files/Git/api/pms/hr/deduction-rules` | roles: ...HR_RULE_ROLES | pms/hrRulesAdmin |
| PUT | `C:/Program Files/Git/api/pms/hr/deduction-rules/:id` | roles: ...HR_RULE_ROLES | pms/hrRulesAdmin |
| POST | `C:/Program Files/Git/api/pms/hr/deduction-rules` | roles: ...HR_RULE_ROLES | pms/hrRulesAdmin |
| DELETE | `C:/Program Files/Git/api/pms/hr/deduction-rules/:id` | roles: ...HR_RULE_ROLES | pms/hrRulesAdmin |
| GET | `C:/Program Files/Git/api/pms/hr/payroll-rules` | roles: ...HR_RULE_ROLES | pms/hrRulesAdmin |
| POST | `C:/Program Files/Git/api/pms/hr/payroll-rules` | roles: ...HR_RULE_ROLES | pms/hrRulesAdmin |
| PUT | `C:/Program Files/Git/api/pms/hr/payroll-rules/:id` | roles: ...HR_RULE_ROLES | pms/hrRulesAdmin |
| DELETE | `C:/Program Files/Git/api/pms/hr/payroll-rules/:id` | roles: ...HR_RULE_ROLES | pms/hrRulesAdmin |
| POST | `C:/Program Files/Git/api/pms/hr/payroll-rules/preview` | roles: ...HR_RULE_ROLES | pms/hrRulesAdmin |
| POST | `C:/Program Files/Git/api/pms/hr/payroll-rules/apply` | roles: ...HR_RULE_ROLES | pms/hrRulesAdmin |
| GET | `C:/Program Files/Git/api/pms/expenses` | roles: finance, finance_manager | pms/index |
| POST | `C:/Program Files/Git/api/pms/expenses` | roles: admin | pms/index |
| PUT | `C:/Program Files/Git/api/pms/expenses/:id` | roles: admin | pms/index |
| DELETE | `C:/Program Files/Git/api/pms/expenses/:id` | roles: admin | pms/index |
| GET | `C:/Program Files/Git/api/pms/commissions` | roles: admin | pms/index |
| GET | `C:/Program Files/Git/api/pms/cashflow` | roles: admin | pms/index |
| POST | `C:/Program Files/Git/api/pms/treasury` | roles: admin | pms/index |
| GET | `C:/Program Files/Git/api/pms/guest-bookings` | roles: admin, reservations | pms/index |
| POST | `C:/Program Files/Git/api/pms/pricing/sync` | — | pms/index |
| GET | `C:/Program Files/Git/api/pms/offers` | roles: ...ROLES | pms/offersAdmin |
| POST | `C:/Program Files/Git/api/pms/offers` | roles: ...ROLES | pms/offersAdmin |
| PUT | `C:/Program Files/Git/api/pms/offers/:id` | roles: ...ROLES | pms/offersAdmin |
| DELETE | `C:/Program Files/Git/api/pms/offers/:id` | roles: ...ROLES | pms/offersAdmin |
| GET | `C:/Program Files/Git/api/pms/petty-cash/treasury-sources` | roles: admin, finance_manager | pms/pettyCashAccounts |
| GET | `C:/Program Files/Git/api/pms/acquisition-leads` | roles: ...ACQUISITION_LEAD_ROLES | pms/roadmapScaffold |
| POST | `C:/Program Files/Git/api/pms/acquisition-leads` | roles: ...ACQUISITION_LEAD_ROLES | pms/roadmapScaffold |
| PATCH | `C:/Program Files/Git/api/pms/acquisition-leads/:id` | roles: ...ACQUISITION_LEAD_ROLES | pms/roadmapScaffold |
| DELETE | `C:/Program Files/Git/api/pms/acquisition-leads/:id` | roles: ...ACQUISITION_LEAD_ROLES | pms/roadmapScaffold |
| POST | `C:/Program Files/Git/api/pms/acquisition-leads/:id/create-unit` | — | pms/roadmapScaffold |
| GET | `C:/Program Files/Git/api/pms/acquisition-leads/:id/negotiations` | — | pms/roadmapScaffold |
| POST | `C:/Program Files/Git/api/pms/acquisition-leads/:id/negotiations` | — | pms/roadmapScaffold |
| GET | `C:/Program Files/Git/api/pms/acquisition-leads/:id/contracts` | — | pms/roadmapScaffold |
| POST | `C:/Program Files/Git/api/pms/acquisition-leads/:id/contracts` | — | pms/roadmapScaffold |
| GET | `C:/Program Files/Git/api/pms/pricing-recommendations` | roles: admin | pms/roadmapScaffold |
| POST | `C:/Program Files/Git/api/pms/pricing-recommendations` | roles: admin | pms/roadmapScaffold |
| POST | `C:/Program Files/Git/api/pms/pricing-recommendations/generate` | — | pms/roadmapScaffold |
| PATCH | `C:/Program Files/Git/api/pms/pricing-recommendations/:id` | — | pms/roadmapScaffold |
| PATCH | `C:/Program Files/Git/api/pms/units/:unitId/comparable` | roles: admin | pms/roadmapScaffold |
| GET | `C:/Program Files/Git/api/pms/maintenance-tickets` | roles: operations, operations_supervisor | pms/roadmapScaffold |
| POST | `C:/Program Files/Git/api/pms/maintenance-tickets` | roles: operations, operations_supervisor | pms/roadmapScaffold |
| PATCH | `C:/Program Files/Git/api/pms/maintenance-tickets/:id` | roles: operations, operations_supervisor | pms/roadmapScaffold |
| GET | `C:/Program Files/Git/api/pms/price-change-log` | roles: admin | pms/roadmapScaffold |
| GET | `C:/Program Files/Git/api/pms/site-popup` | roles: admin, web_developer, marketing_pr | pms/sitePopupAdmin |
| PUT | `C:/Program Files/Git/api/pms/site-popup` | — | pms/sitePopupAdmin |
| DELETE | `C:/Program Files/Git/api/pms/site-popup` | roles: admin, web_developer, marketing_pr | pms/sitePopupAdmin |
| GET | `C:/Program Files/Git/api/pms/site-settings/content` | roles: ...WEBSITE_ROLES | pms/siteSettingsAdmin |
| PUT | `C:/Program Files/Git/api/pms/site-settings/content` | roles: ...WEBSITE_ROLES | pms/siteSettingsAdmin |
| POST | `C:/Program Files/Git/api/pms/site-settings/upload` | — | pms/siteSettingsAdmin |
| POST | `C:/Program Files/Git/api/pms/site-settings/video-upload` | roles: ...WEBSITE_ROLES | pms/siteSettingsAdmin |
| GET | `C:/Program Files/Git/api/pms/site-settings/unit-order` | roles: ...WEBSITE_ROLES | pms/siteSettingsAdmin |
| PUT | `C:/Program Files/Git/api/pms/site-settings/unit-order` | roles: ...WEBSITE_ROLES | pms/siteSettingsAdmin |
| POST | `C:/Program Files/Git/api/pms/site-settings/unit-order/reset-random` | roles: ...WEBSITE_ROLES | pms/siteSettingsAdmin |
| POST | `C:/Program Files/Git/api/pms/soully/chat` | — | pms/soully |
