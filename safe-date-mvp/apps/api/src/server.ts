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
