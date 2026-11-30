# Main-Soul: working rules

Soul Hospitality's production platform: `Client/` (website and web PMS, React + Vite), `Server/` (Express + Supabase Postgres), `Mobile/` (Expo app for guests and staff). Pushing `main` deploys the server (Railway) and the website (Vercel).

## Architecture
- **One backend, one database.** Client and Mobile are both clients of the Express API. Neither talks to Supabase or Postgres directly (RLS is on with no policies, by design).
- **No business logic in the app.** Prices, availability, bookings, payments and permissions to act stay on the server. Mobile decides only what to show.
- PMS page visibility comes from `Client/src/admin/utils/permissions.js`; Mobile imports it (`@pms/*`). Don't copy it.
- Reuse existing endpoints. Change the backend only when needed, minimally, in its own commit. Docs: `docs/mobile/` (audit, architecture, API audit, handoff).

## Security
- The server authorises every request; frontend checks are presentation only.
- No secrets in the repo or in `EXPO_PUBLIC_*` variables (they ship inside the app). Never read out or print `.env` files, tokens, or the database URL.
- Mobile tokens live only in `expo-secure-store`, never in AsyncStorage, persisted state or logs.
- Parameterised SQL; validate input; rate-limit auth routes; verify webhooks cryptographically.
- Don't weaken an existing control without a written reason. Review new dependencies (supply-chain audit) before installing.
- Property-owner accounts (`role: owner`) have no PMS access in the mobile app.

## Git and production safety
- Work on a feature branch. **No push, merge, deploy, production setting change or production data change without explicit approval** for that action.
- Back up production rows (to `Desktop/Main-Soul-preserved`) before changing them; no destructive database operations.
- Stage files by name (never `git add -A` / `.`); don't stash, reset or overwrite unrelated work.
- Commits end with the co-author line the session gives.

## Testing (never skipped)
- Test first where it fits; never claim a test passed without running it, and report failures by name.
- Server: `npm test` in `Server/` (one known failure: the HR attendance rule test in `hrRules.test.js`, waiting on HR).
- Mobile: `npm test` (runs in one process; this machine is short on memory), `npm run typecheck`, `npm run lint`, `npm run doctor`.
- Client: `npx vite build` in `Client/` must still pass.
- Web preview and Playwright check web behaviour only. Native behaviour needs a phone (Expo Go) or a dev build; say so when it wasn't tested.

## Skills and context
- Check the installed skills (`~/.claude/skills`, plugins) and load the ones that fit the task before starting; never claim a skill was used without loading it. Expo work starts at `expo-overview`; install Expo packages with `npx @expo/agent-cli install`.
- Plan before building anything non-trivial (audit → plan → approval → build → test → document).
- Keep reads targeted (grep, line ranges), batch independent checks, keep long outputs in files, and keep replies short. Update the relevant `HANDOFF.md` at the end of a phase.
