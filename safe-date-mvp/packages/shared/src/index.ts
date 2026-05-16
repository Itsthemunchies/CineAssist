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
