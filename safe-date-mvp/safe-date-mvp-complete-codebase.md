# Safe Date - Complete Codebase Export (MVP Phase 1)

This document contains all source code for the Safe Date MVP phase 1 scaffold.

Exported at: 2026-04-12 01:19:53 -0400

---

## File: README.md

```markdown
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
```

## File: apps/api/package.json

```json
{
  "name": "@safe-date/api",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "tsx watch src/server.ts",
    "build": "tsc -p tsconfig.json",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@safe-date/shared": "workspace:*",
    "cors": "^2.8.5",
    "express": "^4.21.2",
    "zod": "^3.23.8"
  },
  "devDependencies": {
    "@types/cors": "^2.8.17",
    "@types/express": "^4.17.21",
    "tsx": "^4.19.2",
    "typescript": "^5.6.3"
  }
}
```

## File: apps/api/src/server.ts

```typescript
import express from "express";
import cors from "cors";
import { z } from "zod";
import {
  evaluateSafetyTriggers,
  type SafetyEvent,
  type SessionState,
  type TriggerConfig
} from "@safe-date/shared";
import { getSession, getSessionByContactToken, saveSession } from "./store";

const app = express();
app.use(cors());
app.use(express.json());

const DEFAULT_TRIGGER_CONFIG: TriggerConfig = {
  stationaryMinutes: 20,
  movementMetersAfterStop: 100,
  lowBatteryPercent: 15,
  requestProofOfLifeOnLowBattery: true
};

const startSessionSchema = z.object({
  userId: z.string().min(1),
  contactNames: z.array(z.string()).min(1),
  config: z
    .object({
      stationaryMinutes: z.number().int().min(1).max(180),
      movementMetersAfterStop: z.number().int().min(10).max(2000),
      lowBatteryPercent: z.number().int().min(1).max(50),
      requestProofOfLifeOnLowBattery: z.boolean()
    })
    .partial()
    .optional()
});

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "safe-date-api" });
});

app.post("/sessions/start", (req, res) => {
  const parsed = startSessionSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const nowIso = new Date().toISOString();
  const sessionId = crypto.randomUUID();
  const triggerConfig: TriggerConfig = {
    ...DEFAULT_TRIGGER_CONFIG,
    ...(parsed.data.config ?? {})
  };
  const contactTokens = parsed.data.contactNames.map(() => crypto.randomUUID());

  const state: SessionState = {
    sessionId,
    userId: parsed.data.userId,
    isActive: true,
    startedAtIso: nowIso,
    proofOfLifeStatus: "IDLE",
    stationaryTriggered: false,
    movedAfterStopTriggered: false
  };

  const startedEvent: SafetyEvent = {
    id: crypto.randomUUID(),
    type: "DATE_STARTED",
    sessionId,
    createdAtIso: nowIso,
    message: "Date session started."
  };

  saveSession(sessionId, {
    state,
    events: [startedEvent],
    config: triggerConfig,
    contactTokens
  });

  // In production: send SMS/email with secure portal URL from backend provider.
  const portalLinks = contactTokens.map((token) => ({
    token,
    url: `http://localhost:5174/session/${token}`
  }));

  res.status(201).json({ sessionId, triggerConfig, portalLinks });
});

const updateSchema = z.object({
  coords: z.object({
    lat: z.number(),
    lng: z.number(),
    accuracyMeters: z.number().optional(),
    capturedAtIso: z.string()
  }),
  batteryPercent: z.number().int().min(0).max(100),
  timestampIso: z.string()
});

app.post("/sessions/:sessionId/update", (req, res) => {
  const session = getSession(req.params.sessionId);
  if (!session) return res.status(404).json({ error: "Session not found" });
  if (!session.state.isActive) return res.status(409).json({ error: "Session is not active" });

  const parsed = updateSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { nextState, events } = evaluateSafetyTriggers(
    session.state,
    parsed.data,
    session.config
  );
  session.state = nextState;
  session.events.push(...events);
  saveSession(session.state.sessionId, session);

  // In production: dispatch SMS/email alerts for each event here.
  for (const event of events) {
    console.log("[Alert Dispatch Placeholder]", event.type, event.message, event.coords);
  }

  res.json({ state: nextState, newEvents: events });
});

app.post("/sessions/:sessionId/proof-of-life/pass", (req, res) => {
  const session = getSession(req.params.sessionId);
  if (!session) return res.status(404).json({ error: "Session not found" });

  const nowIso = new Date().toISOString();
  session.state.proofOfLifeStatus = "PASSED";
  const event: SafetyEvent = {
    id: crypto.randomUUID(),
    type: "PROOF_OF_LIFE_PASSED",
    sessionId: session.state.sessionId,
    createdAtIso: nowIso,
    message: "Proof of life completed."
  };
  session.events.push(event);
  saveSession(session.state.sessionId, session);
  res.json({ ok: true, event });
});

app.post("/sessions/:sessionId/end", (req, res) => {
  const session = getSession(req.params.sessionId);
  if (!session) return res.status(404).json({ error: "Session not found" });

  const nowIso = new Date().toISOString();
  session.state.isActive = false;
  session.state.endedAtIso = nowIso;
  const event: SafetyEvent = {
    id: crypto.randomUUID(),
    type: "DATE_ENDED",
    sessionId: session.state.sessionId,
    createdAtIso: nowIso,
    message: "Date session ended."
  };
  session.events.push(event);
  saveSession(session.state.sessionId, session);
  res.json({ ok: true, event });
});

app.get("/contact-view/:token", (req, res) => {
  const session = getSessionByContactToken(req.params.token);
  if (!session) return res.status(404).json({ error: "Invalid contact token" });

  res.json({
    session: session.state,
    events: session.events.slice(-50)
  });
});

const port = Number(process.env.PORT || 4000);
app.listen(port, () => {
  console.log(`Safe Date API running at http://localhost:${port}`);
});
```

## File: apps/api/src/store.ts

```typescript
import type {
  SafetyEvent,
  SessionState,
  TriggerConfig
} from "@safe-date/shared";

type SessionRecord = {
  state: SessionState;
  events: SafetyEvent[];
  config: TriggerConfig;
  contactTokens: string[];
};

const sessions = new Map<string, SessionRecord>();
const contactTokenToSession = new Map<string, string>();

export function saveSession(sessionId: string, record: SessionRecord) {
  sessions.set(sessionId, record);
  for (const token of record.contactTokens) {
    contactTokenToSession.set(token, sessionId);
  }
}

export function getSession(sessionId: string) {
  return sessions.get(sessionId);
}

export function getSessionByContactToken(token: string) {
  const sessionId = contactTokenToSession.get(token);
  if (!sessionId) return null;
  return sessions.get(sessionId) ?? null;
}
```

## File: apps/api/tsconfig.json

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "dist"
  },
  "include": ["src/**/*"]
}
```

## File: apps/mobile/App.tsx

```typescript
import { useMemo, useState } from "react";
import { SafeAreaView, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { StatusBar } from "expo-status-bar";
import { api } from "./src/api";

function Button({
  label,
  onPress,
  disabled = false,
  tone = "primary"
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  tone?: "primary" | "danger" | "ghost";
}) {
  return (
    <TouchableOpacity
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.button,
        tone === "danger" ? styles.buttonDanger : tone === "ghost" ? styles.buttonGhost : styles.buttonPrimary,
        disabled && styles.buttonDisabled
      ]}
    >
      <Text style={styles.buttonText}>{label}</Text>
    </TouchableOpacity>
  );
}

export default function App() {
  const [userId, setUserId] = useState("user-001");
  const [contacts, setContacts] = useState("Alex,Jamie");
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [portalLinks, setPortalLinks] = useState<string[]>([]);
  const [lat, setLat] = useState("40.7128");
  const [lng, setLng] = useState("-74.0060");
  const [battery, setBattery] = useState("24");
  const [log, setLog] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);

  const canUpdate = useMemo(() => Boolean(sessionId), [sessionId]);

  const appendLog = (line: string) =>
    setLog((prev) => [`${new Date().toLocaleTimeString()}  ${line}`, ...prev].slice(0, 80));

  const startDate = async () => {
    setBusy(true);
    try {
      const data = await api.startSession({
        userId,
        contactNames: contacts.split(",").map((x) => x.trim()).filter(Boolean)
      });
      setSessionId(data.sessionId);
      setPortalLinks(data.portalLinks.map((p) => p.url));
      appendLog(`Date started. Session=${data.sessionId}`);
    } catch (error) {
      appendLog(`Start failed: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const sendUpdate = async () => {
    if (!sessionId) return;
    setBusy(true);
    try {
      const data = await api.sendUpdate(sessionId, {
        coords: {
          lat: Number(lat),
          lng: Number(lng),
          capturedAtIso: new Date().toISOString()
        },
        batteryPercent: Number(battery),
        timestampIso: new Date().toISOString()
      });
      appendLog(`Update sent. New events=${data.newEvents.length}`);
      data.newEvents.forEach((ev) => appendLog(`Event: ${ev.type} - ${ev.message}`));
    } catch (error) {
      appendLog(`Update failed: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const passProof = async () => {
    if (!sessionId) return;
    setBusy(true);
    try {
      await api.passProofOfLife(sessionId);
      appendLog("Proof of life marked PASSED.");
    } catch (error) {
      appendLog(`Proof action failed: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  const endDate = async () => {
    if (!sessionId) return;
    setBusy(true);
    try {
      await api.endSession(sessionId);
      appendLog("Date ended.");
      setSessionId(null);
    } catch (error) {
      appendLog(`End failed: ${String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <SafeAreaView style={styles.container}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={styles.title}>Safe Date MVP</Text>
        <Text style={styles.subtitle}>Phase 1 simulation console</Text>

        <View style={styles.card}>
          <Text style={styles.label}>User ID</Text>
          <TextInput value={userId} onChangeText={setUserId} style={styles.input} />

          <Text style={styles.label}>Contacts (comma-separated)</Text>
          <TextInput value={contacts} onChangeText={setContacts} style={styles.input} />

          <Button label={sessionId ? "Date Session Active" : "Start Date Session"} onPress={startDate} disabled={busy || Boolean(sessionId)} />
          <Text style={styles.mono}>{sessionId ? `Session: ${sessionId}` : "No active session"}</Text>
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>Latitude</Text>
          <TextInput value={lat} onChangeText={setLat} style={styles.input} keyboardType="decimal-pad" />
          <Text style={styles.label}>Longitude</Text>
          <TextInput value={lng} onChangeText={setLng} style={styles.input} keyboardType="decimal-pad" />
          <Text style={styles.label}>Battery %</Text>
          <TextInput value={battery} onChangeText={setBattery} style={styles.input} keyboardType="number-pad" />

          <Button label="Send Safety Update" onPress={sendUpdate} disabled={busy || !canUpdate} />
          <Button label="Proof of Life Passed" onPress={passProof} disabled={busy || !canUpdate} tone="ghost" />
          <Button label="End Date Session" onPress={endDate} disabled={busy || !canUpdate} tone="danger" />
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>Contact Portal Links</Text>
          {portalLinks.length === 0 ? <Text style={styles.muted}>No links yet.</Text> : portalLinks.map((x) => <Text key={x} style={styles.mono}>{x}</Text>)}
        </View>

        <View style={styles.card}>
          <Text style={styles.label}>Event Log</Text>
          {log.length === 0 ? <Text style={styles.muted}>No events yet.</Text> : log.map((x, i) => <Text key={`${x}-${i}`} style={styles.logLine}>{x}</Text>)}
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: "#020617" },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  title: { color: "#f8fafc", fontSize: 28, fontWeight: "700" },
  subtitle: { color: "#93c5fd", fontSize: 14, marginTop: -6 },
  card: { backgroundColor: "#0f172a", borderColor: "#1e293b", borderWidth: 1, borderRadius: 14, padding: 12, gap: 8 },
  label: { color: "#cbd5e1", fontSize: 13, fontWeight: "600" },
  input: { backgroundColor: "#111827", color: "#f8fafc", borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, borderColor: "#334155", borderWidth: 1 },
  button: { borderRadius: 10, paddingVertical: 12, alignItems: "center", marginTop: 4 },
  buttonPrimary: { backgroundColor: "#0ea5e9" },
  buttonDanger: { backgroundColor: "#ef4444" },
  buttonGhost: { backgroundColor: "#334155" },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: "white", fontWeight: "700", fontSize: 14 },
  muted: { color: "#94a3b8" },
  mono: { color: "#bfdbfe", fontSize: 12 },
  logLine: { color: "#e2e8f0", fontSize: 12, marginBottom: 4 }
});
```

## File: apps/mobile/app.json

```json
{
  "expo": {
    "name": "Safe Date MVP",
    "slug": "safe-date-mvp",
    "version": "1.0.0",
    "orientation": "portrait",
    "platforms": ["ios", "android"],
    "splash": {
      "resizeMode": "contain",
      "backgroundColor": "#0f172a"
    }
  }
}
```

## File: apps/mobile/index.js

```javascript
import { registerRootComponent } from "expo";
import App from "./App";

registerRootComponent(App);
```

## File: apps/mobile/package.json

```json
{
  "name": "@safe-date/mobile",
  "version": "0.1.0",
  "private": true,
  "main": "index.js",
  "scripts": {
    "dev": "expo start",
    "build": "echo mobile-build",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "@safe-date/shared": "workspace:*",
    "expo": "~51.0.0",
    "expo-status-bar": "~1.12.1",
    "react": "18.2.0",
    "react-native": "0.74.5"
  },
  "devDependencies": {
    "@types/react": "^18.3.12",
    "typescript": "^5.6.3"
  }
}
```

## File: apps/mobile/src/api.ts

```typescript
const API_BASE_URL = "http://localhost:4000";

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: {
      "Content-Type": "application/json",
      ...(init?.headers ?? {})
    }
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`API ${res.status}: ${text}`);
  }
  return res.json() as Promise<T>;
}

type StartInput = {
  userId: string;
  contactNames: string[];
};

type UpdateInput = {
  coords: {
    lat: number;
    lng: number;
    capturedAtIso: string;
  };
  batteryPercent: number;
  timestampIso: string;
};

export const api = {
  startSession(input: StartInput) {
    return request<{
      sessionId: string;
      portalLinks: Array<{ token: string; url: string }>;
    }>("/sessions/start", {
      method: "POST",
      body: JSON.stringify(input)
    });
  },
  sendUpdate(sessionId: string, input: UpdateInput) {
    return request<{
      newEvents: Array<{ type: string; message: string }>;
    }>(`/sessions/${sessionId}/update`, {
      method: "POST",
      body: JSON.stringify(input)
    });
  },
  passProofOfLife(sessionId: string) {
    return request<{ ok: boolean }>(`/sessions/${sessionId}/proof-of-life/pass`, {
      method: "POST"
    });
  },
  endSession(sessionId: string) {
    return request<{ ok: boolean }>(`/sessions/${sessionId}/end`, {
      method: "POST"
    });
  }
};
```

## File: apps/mobile/tsconfig.json

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "jsx": "react-jsx"
  },
  "include": ["App.tsx", "src/**/*"]
}
```

## File: apps/portal/index.html

```
<!doctype html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Safe Date Contact Portal</title>
  </head>
  <body>
    <div id="root"></div>
    <script type="module" src="/src/main.tsx"></script>
  </body>
</html>
```

## File: apps/portal/package.json

```json
{
  "name": "@safe-date/portal",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "scripts": {
    "dev": "vite --port 5174",
    "build": "vite build",
    "typecheck": "tsc --noEmit"
  },
  "dependencies": {
    "react": "^18.3.1",
    "react-dom": "^18.3.1",
    "react-router-dom": "^6.28.0"
  },
  "devDependencies": {
    "@types/react": "^18.3.12",
    "@types/react-dom": "^18.3.1",
    "@vitejs/plugin-react": "^4.3.3",
    "typescript": "^5.6.3",
    "vite": "^5.4.10"
  }
}
```

## File: apps/portal/src/App.tsx

```typescript
import { useEffect, useState } from "react";
import { Route, Routes, useParams } from "react-router-dom";

const API_BASE_URL = "http://localhost:4000";

type ContactView = {
  session: {
    sessionId: string;
    userId: string;
    isActive: boolean;
    startedAtIso: string;
    endedAtIso?: string;
    lastCoordinates?: { lat: number; lng: number; capturedAtIso: string };
    lastBatteryPercent?: number;
    proofOfLifeStatus: string;
  };
  events: Array<{
    id: string;
    type: string;
    createdAtIso: string;
    message: string;
    coords?: { lat: number; lng: number };
  }>;
};

function SessionPage() {
  const { token } = useParams();
  const [data, setData] = useState<ContactView | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch(`${API_BASE_URL}/contact-view/${token}`);
        if (!res.ok) throw new Error(await res.text());
        const body = (await res.json()) as ContactView;
        if (alive) {
          setData(body);
          setError(null);
        }
      } catch (e) {
        if (alive) setError(String(e));
      }
    };
    load();
    const id = setInterval(load, 10000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [token]);

  if (error) return <div className="panel">Unable to load contact view: {error}</div>;
  if (!data) return <div className="panel">Loading session...</div>;

  return (
    <div className="layout">
      <h1>Safe Date Contact Portal</h1>
      <p className={`badge ${data.session.isActive ? "ok" : "off"}`}>
        {data.session.isActive ? "Session Active" : "Session Ended"}
      </p>

      <div className="panel">
        <h2>Current Status</h2>
        <p>User: <strong>{data.session.userId}</strong></p>
        <p>Proof of Life: <strong>{data.session.proofOfLifeStatus}</strong></p>
        <p>Battery: <strong>{data.session.lastBatteryPercent ?? "--"}%</strong></p>
        {data.session.lastCoordinates ? (
          <p>
            Last Known: <strong>{data.session.lastCoordinates.lat.toFixed(5)}, {data.session.lastCoordinates.lng.toFixed(5)}</strong>
          </p>
        ) : (
          <p>Last Known: --</p>
        )}
      </div>

      <div className="panel">
        <h2>Event History</h2>
        {data.events.length === 0 ? (
          <p>No events yet.</p>
        ) : (
          <ul className="events">
            {data.events
              .slice()
              .reverse()
              .map((ev) => (
                <li key={ev.id}>
                  <div className="eventTop">
                    <strong>{ev.type}</strong>
                    <span>{new Date(ev.createdAtIso).toLocaleString()}</span>
                  </div>
                  <p>{ev.message}</p>
                  {ev.coords && (
                    <p className="coords">Coords: {ev.coords.lat.toFixed(5)}, {ev.coords.lng.toFixed(5)}</p>
                  )}
                </li>
              ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function Home() {
  return (
    <div className="layout">
      <h1>Safe Date Contact Portal</h1>
      <div className="panel">
        <p>Open a secure session link in this format:</p>
        <code>/session/&lt;token&gt;</code>
      </div>
    </div>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/session/:token" element={<SessionPage />} />
    </Routes>
  );
}
```

## File: apps/portal/src/main.tsx

```typescript
import React from "react";
import ReactDOM from "react-dom/client";
import { BrowserRouter } from "react-router-dom";
import { App } from "./App";
import "./styles.css";

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
```

## File: apps/portal/src/styles.css

```css
:root {
  color-scheme: dark;
  font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, sans-serif;
}

body {
  margin: 0;
  background: radial-gradient(circle at 20% 10%, #1e293b, #020617 60%);
  color: #e2e8f0;
}

.layout {
  max-width: 820px;
  margin: 24px auto;
  padding: 0 16px 24px;
}

.panel {
  background: rgba(15, 23, 42, 0.9);
  border: 1px solid #334155;
  border-radius: 12px;
  padding: 14px;
  margin-top: 12px;
}

.badge {
  display: inline-block;
  padding: 6px 10px;
  border-radius: 999px;
  font-weight: 700;
  font-size: 12px;
}

.badge.ok {
  background: #14532d;
  color: #bbf7d0;
}

.badge.off {
  background: #7f1d1d;
  color: #fecaca;
}

.events {
  list-style: none;
  margin: 0;
  padding: 0;
}

.events li {
  border-top: 1px solid #334155;
  padding: 10px 0;
}

.events li:first-child {
  border-top: 0;
}

.eventTop {
  display: flex;
  justify-content: space-between;
  gap: 10px;
  font-size: 13px;
}

.coords {
  color: #93c5fd;
}

code {
  background: #111827;
  border: 1px solid #374151;
  border-radius: 8px;
  padding: 2px 6px;
}
```

## File: apps/portal/tsconfig.json

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "jsx": "react-jsx"
  },
  "include": ["src/**/*", "vite.config.ts"]
}
```

## File: apps/portal/vite.config.ts

```typescript
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()]
});
```

## File: package.json

```json
{
  "name": "safe-date-mvp",
  "private": true,
  "version": "0.1.0",
  "packageManager": "pnpm@10.4.1",
  "workspaces": [
    "apps/*",
    "packages/*"
  ],
  "scripts": {
    "dev": "pnpm -r --parallel dev",
    "build": "pnpm -r build",
    "typecheck": "pnpm -r typecheck"
  }
}
```

## File: packages/shared/package.json

```json
{
  "name": "@safe-date/shared",
  "version": "0.1.0",
  "private": true,
  "type": "module",
  "main": "src/index.ts",
  "types": "src/index.ts",
  "scripts": {
    "dev": "echo shared-ready",
    "build": "echo shared-build",
    "typecheck": "tsc --noEmit"
  }
}
```

## File: packages/shared/src/index.ts

```typescript
export type Coordinates = {
  lat: number;
  lng: number;
  accuracyMeters?: number;
  capturedAtIso: string;
};

export type ProofOfLifeStatus = "IDLE" | "REQUESTED" | "PASSED" | "CANCELED" | "FAILED";

export type SafetyEventType =
  | "DATE_STARTED"
  | "DATE_ENDED"
  | "STATIONARY_TRIGGER"
  | "MOVED_AFTER_STOP"
  | "LOW_BATTERY"
  | "PROOF_OF_LIFE_REQUESTED"
  | "PROOF_OF_LIFE_PASSED"
  | "PROOF_OF_LIFE_CANCELED"
  | "PROOF_OF_LIFE_FAILED";

export type SafetyEvent = {
  id: string;
  type: SafetyEventType;
  sessionId: string;
  createdAtIso: string;
  message: string;
  coords?: Coordinates;
  meta?: Record<string, string | number | boolean>;
};

export type TriggerConfig = {
  stationaryMinutes: number;
  movementMetersAfterStop: number;
  lowBatteryPercent: number;
  requestProofOfLifeOnLowBattery: boolean;
};

export type SessionState = {
  sessionId: string;
  userId: string;
  isActive: boolean;
  startedAtIso: string;
  endedAtIso?: string;
  lastCoordinates?: Coordinates;
  lastBatteryPercent?: number;
  proofOfLifeStatus: ProofOfLifeStatus;
  stationaryAnchor?: Coordinates;
  stationarySinceIso?: string;
  stationaryTriggered: boolean;
  movedAfterStopTriggered: boolean;
};

export type SafetyUpdateInput = {
  coords: Coordinates;
  batteryPercent: number;
  timestampIso: string;
};

export function distanceMeters(a: Coordinates, b: Coordinates): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

function minutesBetweenIso(aIso: string, bIso: string): number {
  return Math.abs(new Date(bIso).getTime() - new Date(aIso).getTime()) / 60000;
}

export function evaluateSafetyTriggers(
  state: SessionState,
  input: SafetyUpdateInput,
  config: TriggerConfig
): { nextState: SessionState; events: SafetyEvent[] } {
  const events: SafetyEvent[] = [];
  const next: SessionState = {
    ...state,
    lastCoordinates: input.coords,
    lastBatteryPercent: input.batteryPercent
  };

  if (!next.stationaryAnchor) {
    next.stationaryAnchor = input.coords;
    next.stationarySinceIso = input.timestampIso;
  } else {
    const movedMeters = distanceMeters(next.stationaryAnchor, input.coords);
    if (movedMeters >= config.movementMetersAfterStop) {
      if (next.stationaryTriggered && !next.movedAfterStopTriggered) {
        next.movedAfterStopTriggered = true;
        events.push({
          id: crypto.randomUUID(),
          type: "MOVED_AFTER_STOP",
          sessionId: next.sessionId,
          createdAtIso: input.timestampIso,
          message: "User appears to be moving again.",
          coords: input.coords,
          meta: { movedMeters: Math.round(movedMeters) }
        });
      }
      next.stationaryAnchor = input.coords;
      next.stationarySinceIso = input.timestampIso;
      next.stationaryTriggered = false;
    } else if (next.stationarySinceIso) {
      const stationaryFor = minutesBetweenIso(next.stationarySinceIso, input.timestampIso);
      if (!next.stationaryTriggered && stationaryFor >= config.stationaryMinutes) {
        next.stationaryTriggered = true;
        next.movedAfterStopTriggered = false;
        events.push({
          id: crypto.randomUUID(),
          type: "STATIONARY_TRIGGER",
          sessionId: next.sessionId,
          createdAtIso: input.timestampIso,
          message: "User has remained stationary beyond safety threshold.",
          coords: input.coords,
          meta: { stationaryMinutes: Math.round(stationaryFor) }
        });
      }
    }
  }

  if (
    input.batteryPercent <= config.lowBatteryPercent &&
    (state.lastBatteryPercent ?? 101) > config.lowBatteryPercent
  ) {
    events.push({
      id: crypto.randomUUID(),
      type: "LOW_BATTERY",
      sessionId: next.sessionId,
      createdAtIso: input.timestampIso,
      message: "Battery dropped below configured threshold.",
      coords: input.coords,
      meta: { batteryPercent: input.batteryPercent }
    });

    if (config.requestProofOfLifeOnLowBattery && next.proofOfLifeStatus === "IDLE") {
      next.proofOfLifeStatus = "REQUESTED";
      events.push({
        id: crypto.randomUUID(),
        type: "PROOF_OF_LIFE_REQUESTED",
        sessionId: next.sessionId,
        createdAtIso: input.timestampIso,
        message: "Proof of life requested due to low battery.",
        coords: input.coords
      });
    }
  }

  return { nextState: next, events };
}
```

## File: packages/shared/tsconfig.json

```json
{
  "extends": "../../tsconfig.base.json",
  "compilerOptions": {
    "outDir": "dist"
  },
  "include": ["src/**/*"]
}
```

## File: pnpm-workspace.yaml

```yaml
packages:
  - "apps/*"
  - "packages/*"
```

## File: tsconfig.base.json

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "module": "ESNext",
    "moduleResolution": "Bundler",
    "strict": true,
    "skipLibCheck": true,
    "esModuleInterop": true,
    "resolveJsonModule": true,
    "forceConsistentCasingInFileNames": true
  }
}
```

