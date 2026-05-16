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
