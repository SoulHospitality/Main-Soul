# Soul Hospitality mobile app

Expo (SDK 58) app for guests and staff. It is another client of the existing server in `../Server`, with no database access and no business logic of its own. Architecture: `../docs/mobile/ARCHITECTURE.md`.

## Run

```bash
cd Mobile
npm install
cp .env.example .env        # optional; defaults to https://soulhospitality.co
npm start                   # scan the QR code with Expo Go, or press w for the web preview
```

To use a local server from a phone, set `EXPO_PUBLIC_API_URL=http://<computer LAN IP>:5000` in `.env` and start `../Server`.

## Check

```bash
npm test            # unit and component tests
npm run typecheck   # tsc --noEmit
npm run lint        # expo lint
npm run doctor      # expo-doctor
```

## Rules

- Install packages with `npx @expo/agent-cli install <pkg>` (SDK-matched versions), never plain `npm install <pkg>`.
- `EXPO_PUBLIC_*` values ship inside the app: never put secrets in `.env`.
- Tokens live only in `expo-secure-store`.
- PMS menu permissions come from `../Client/src/admin/utils/permissions.js` (imported as `@pms/*`); don't copy them.
