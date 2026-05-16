# Safe Date MVP (Phase 1)

Safe Date is a consent-first safety app for dating sessions. This MVP includes:

- Mobile app: start/end date session, movement/battery triggers, manual proof-of-life response.
- API server: receives location/health updates, decides trigger events, sends alert payloads.
- Contact portal: secure web page for trusted contacts to view current/last-known location and status.

## MVP Scope

- Date session lifecycle:
  - User taps `Start Date`.
  - Contacts receive a secure link token for the portal.
  - App sends periodic location + battery updates.
- Trigger rules:
  - Stationary for configured minutes => alert contacts with coordinates.
  - Moved >= configured meters after stationary state => "moving again" alert.
  - Battery <= configured threshold => low-battery alert + optional sign-of-life request.
- Contact portal:
  - Shows user session status, latest coordinates, last update time, and event history.

## Tech Stack (Scaffold)

- Mobile: React Native + Expo (TypeScript scaffold files)
- API: Express + TypeScript
- Portal: React + Vite (TypeScript)
- Shared contracts: common TypeScript package

## Folder Layout

- `apps/mobile` - Mobile client scaffold
- `apps/api` - API server scaffold
- `apps/portal` - Contact web portal scaffold
- `packages/shared` - Shared types and safety event models

## How to Run (when Node toolchain is installed)

1. Install Node 20+ and pnpm:
   - `corepack enable`
   - `corepack prepare pnpm@10.4.1 --activate`
2. From this directory:
   - `pnpm install`
3. Start all apps:
   - `pnpm dev`

Expected local URLs:

- API: `http://localhost:4000`
- Portal: `http://localhost:5174`
- Mobile: Expo dev server (printed in terminal; open in Expo Go/emulator)

## Demo Script

1. Start a date session in mobile app.
2. Simulate location updates from same point for > stationary threshold.
3. Check API logs for `STATIONARY_TRIGGER`.
4. Open contact portal token URL to confirm latest state.
5. Simulate movement beyond configured meters.
6. Check `MOVED_AFTER_STOP` event in portal history.
7. Simulate low battery update to trigger `LOW_BATTERY`.

## Important Safety Notes

- This MVP models flow and eventing; production needs hardened auth, anti-abuse limits, encrypted at-rest storage, and legal/privacy review.
- Biometric identity checks should use OS-native biometric APIs and only store success/failure status, never raw biometric data.
