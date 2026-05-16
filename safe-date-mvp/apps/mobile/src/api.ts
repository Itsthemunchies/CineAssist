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
