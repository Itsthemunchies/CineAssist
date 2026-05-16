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
