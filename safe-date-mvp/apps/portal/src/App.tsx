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
