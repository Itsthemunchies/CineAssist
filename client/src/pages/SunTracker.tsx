typescript
import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { Button } from "@/components/ui/button";
import { Slider } from "@/components/ui/slider";
import { useCamera } from "@/hooks/useCamera";
import { useDeviceOrientation } from "@/hooks/useDeviceOrientation";
import {
  MapPin,
  Sun,
  Sunrise,
  Sunset,
  Calendar,
  RefreshCw,
  Camera,
  Compass,
  X,
  Clock,
  Crosshair,
  Bug,
  FlipHorizontal,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import SunCalc from "suncalc";
import { projectSkyToScreen } from "./sunProjection";

// ─── Types & Helpers ─────────────────────────────────────────────

interface SunData {
  azimuth: number;
  altitude: number;
  sunrise: Date;
  sunset: Date;
  solarNoon: Date;
  goldenHourStart: Date;
  goldenHourEnd: Date;
  blueHourMorningStart: Date;
  blueHourMorningEnd: Date;
  blueHourEveningStart: Date;
  blueHourEveningEnd: Date;
  dawn: Date;
  dusk: Date;
}

function formatTime(date: Date): string {
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

function formatDuration(start: Date, end: Date): string {
  const diff = Math.abs(end.getTime() - start.getTime());
  const mins = Math.round(diff / 60000);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

function radToDeg(rad: number): number {
  return (rad * 180) / Math.PI;
}

function getSunData(lat: number, lng: number, date: Date): SunData {
  const times = SunCalc.getTimes(date, lat, lng);
  const pos = SunCalc.getPosition(date, lat, lng);
  let azimuth = radToDeg(pos.azimuth) + 180;
  if (azimuth >= 360) azimuth -= 360;
  const altitude = radToDeg(pos.altitude);

  return {
    azimuth,
    altitude,
    sunrise: times.sunrise,
    sunset: times.sunset,
    solarNoon: times.solarNoon,
    goldenHourStart: times.goldenHour,
    goldenHourEnd: times.sunset,
    blueHourMorningStart: times.dawn,
    blueHourMorningEnd: times.sunrise,
    blueHourEveningStart: times.sunset,
    blueHourEveningEnd: times.dusk,
    dawn: times.dawn,
    dusk: times.dusk,
  };
}

function angleDiff(a: number, b: number): number {
  let d = a - b;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
}

function getSunDataAtTime(
  lat: number,
  lng: number,
  baseDate: Date,
  hour: number
): SunData {
  const d = new Date(baseDate);
  d.setHours(Math.floor(hour), Math.round((hour % 1) * 60), 0, 0);
  return getSunData(lat, lng, d);
}

// ─── 3D Rotatable Compass ──────────────────────────────────────

function Compass3D({
  sunData,
  lat,
  lng,
}: {
  sunData: SunData;
  lat: number;
  lng: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [rotation, setRotation] = useState({ x: -30, y: 0 });
  const dragging = useRef(false);
  const lastPos = useRef({ x: 0, y: 0 });

  const handlePointerDown = useCallback(
    (e: React.PointerEvent) => {
      dragging.current = true;
      lastPos.current = { x: e.clientX, y: e.clientY };
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
    },
    []
  );

  const handlePointerMove = useCallback(
    (e: React.PointerEvent) => {
      if (!dragging.current) return;
      const dx = e.clientX - lastPos.current.x;
      const dy = e.clientY - lastPos.current.y;
      lastPos.current = { x: e.clientX, y: e.clientY };
      setRotation((prev) => ({
        x: Math.max(-80, Math.min(10, prev.x + dy * 0.4)),
        y: prev.y + dx * 0.4,
      }));
    },
    []
  );

  const handlePointerUp = useCallback(() => {
    dragging.current = false;
  }, []);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const dpr = window.devicePixelRatio || 1;
    const size = 300;
    canvas.width = size * dpr;
    canvas.height = size * dpr;
    canvas.style.width = `${size}px`;
    canvas.style.height = `${size}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const cx = size / 2;
    const cy = size / 2;
    const r = size / 2 - 30;

    ctx.clearRect(0, 0, size, size);

    // Convert 3D rotation to projection helpers
    const rotX = (rotation.x * Math.PI) / 180;
    const rotY = (rotation.y * Math.PI) / 180;

    const project = (
      azDeg: number,
      altDeg: number
    ): { x: number; y: number; z: number } => {
      const azRad = ((azDeg - 90) * Math.PI) / 180;
      const altRad = (altDeg * Math.PI) / 180;
      // 3D point on hemisphere
      const px = Math.cos(altRad) * Math.cos(azRad);
      const py = -Math.sin(altRad); // up is negative y
      const pz = Math.cos(altRad) * Math.sin(azRad);

      // Rotate around X axis (tilt)
      const y1 = py * Math.cos(rotX) - pz * Math.sin(rotX);
      const z1 = py * Math.sin(rotX) + pz * Math.cos(rotX);
      // Rotate around Y axis (spin)
      const x2 = px * Math.cos(rotY) + z1 * Math.sin(rotY);
      const z2 = -px * Math.sin(rotY) + z1 * Math.cos(rotY);

      // Perspective projection
      const perspective = 3;
      const scale = perspective / (perspective + z2);
      return {
        x: cx + x2 * r * scale,
        y: cy + y1 * r * scale,
        z: z2,
      };
    };

    // Draw background circle
    ctx.beginPath();
    ctx.arc(cx, cy, r + 20, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(15, 15, 30, 0.95)";
    ctx.fill();

    // Draw horizon ring
    ctx.beginPath();
    const horizonPts: Array<{ x: number; y: number }> = [];
    for (let deg = 0; deg <= 360; deg += 2) {
      const p = project(deg, 0);
      horizonPts.push(p);
    }
    ctx.moveTo(horizonPts[0].x, horizonPts[0].y);
    for (const p of horizonPts) ctx.lineTo(p.x, p.y);
    ctx.closePath();
    ctx.strokeStyle = "rgba(255, 255, 255, 0.2)";
    ctx.lineWidth = 1;
    ctx.stroke();

    // Altitude rings at 30° and 60°
    for (const alt of [30, 60]) {
      ctx.beginPath();
      const pts: Array<{ x: number; y: number; z: number }> = [];
      for (let deg = 0; deg <= 360; deg += 3) {
        pts.push(project(deg, alt));
      }
      let started = false;
      for (const p of pts) {
        if (p.z < -0.3) {
          started = false;
          continue;
        }
        if (!started) {
          ctx.moveTo(p.x, p.y);
          started = true;
        } else {
          ctx.lineTo(p.x, p.y);
        }
      }
      ctx.strokeStyle = "rgba(255, 255, 255, 0.06)";
      ctx.lineWidth = 0.5;
      ctx.stroke();
    }

    // Cardinal directions
    const cardinals = [
      { label: "N", deg: 0, color: "#ff6b6b" },
      { label: "E", deg: 90, color: "rgba(255,255,255,0.5)" },
      { label: "S", deg: 180, color: "rgba(255,255,255,0.5)" },
      { label: "W", deg: 270, color: "rgba(255,255,255,0.5)" },
    ];
    ctx.font = "bold 12px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    for (const d of cardinals) {
      const p = project(d.deg, -5);
      if (p.z > -0.5) {
        ctx.fillStyle = d.color;
        ctx.globalAlpha = Math.max(0.3, Math.min(1, (p.z + 0.5) * 1.5));
        ctx.fillText(d.label, p.x, p.y);
        ctx.globalAlpha = 1;
      }
    }

    // Sun path arc
    const sunriseTime = sunData.sunrise.getTime();
    const sunsetTime = sunData.sunset.getTime();
    const pathPoints: Array<{
      x: number;
      y: number;
      z: number;
      t: number;
    }> = [];

    for (let t = sunriseTime; t <= sunsetTime; t += 600000) {
      const d = new Date(t);
      const pos = SunCalc.getPosition(d, lat, lng);
      let az = radToDeg(pos.azimuth) + 180;
      if (az >= 360) az -= 360;
      const alt = radToDeg(pos.altitude);
      const p = project(az, alt);
      pathPoints.push({ ...p, t });
    }

    // Draw path with color coding
    const ghStart = sunData.goldenHourStart.getTime();
    const bhMornEnd = sunData.blueHourMorningEnd.getTime();
    const bhEveStart = sunData.blueHourEveningStart.getTime();

    for (let i = 1; i < pathPoints.length; i++) {
      const prev = pathPoints[i - 1];
      const curr = pathPoints[i];
      if (prev.z < -0.5 && curr.z < -0.5) continue;

      const midT = (prev.t + curr.t) / 2;
      let color = "rgba(255, 220, 80, 0.6)";
      if (midT < bhMornEnd) color = "rgba(100, 150, 255, 0.7)";
      else if (midT >= ghStart && midT < sunsetTime)
        color = "rgba(255, 160, 50, 0.8)";
      else if (midT >= bhEveStart) color = "rgba(100, 150, 255, 0.7)";

      const alpha = Math.max(
        0.15,
        Math.min(1, ((prev.z + curr.z) / 2 + 0.5) * 1.2)
      );
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.moveTo(prev.x, prev.y);
      ctx.lineTo(curr.x, curr.y);
      ctx.strokeStyle = color;
      ctx.lineWidth = 3;
      ctx.lineCap = "round";
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Sunrise dot
    if (pathPoints.length > 0 && pathPoints[0].z > -0.5) {
      const sr = pathPoints[0];
      ctx.beginPath();
      ctx.arc(sr.x, sr.y, 5, 0, Math.PI * 2);
      ctx.fillStyle = "#ff9500";
      ctx.fill();
      ctx.font = "bold 9px Inter, system-ui, sans-serif";
      ctx.fillStyle = "#ff9500";
      ctx.fillText("RISE", sr.x, sr.y + 14);
    }

    // Sunset dot
    if (pathPoints.length > 1) {
      const ss = pathPoints[pathPoints.length - 1];
      if (ss.z > -0.5) {
        ctx.beginPath();
        ctx.arc(ss.x, ss.y, 5, 0, Math.PI * 2);
        ctx.fillStyle = "#ff4500";
        ctx.fill();
        ctx.font = "bold 9px Inter, system-ui, sans-serif";
        ctx.fillStyle = "#ff4500";
        ctx.fillText("SET", ss.x, ss.y + 14);
      }
    }

    // Current sun position
    const sunP = project(sunData.azimuth, Math.max(0, sunData.altitude));
    if (sunData.altitude > 0 && sunP.z > -0.5) {
      // Glow
      const gradient = ctx.createRadialGradient(
        sunP.x,
        sunP.y,
        0,
        sunP.x,
        sunP.y,
        22
      );
      gradient.addColorStop(0, "rgba(255, 220, 50, 0.6)");
      gradient.addColorStop(1, "rgba(255, 220, 50, 0)");
      ctx.beginPath();
      ctx.arc(sunP.x, sunP.y, 22, 0, Math.PI * 2);
      ctx.fillStyle = gradient;
      ctx.fill();

      ctx.beginPath();
      ctx.arc(sunP.x, sunP.y, 8, 0, Math.PI * 2);
      ctx.fillStyle = "#ffd700";
      ctx.fill();
      ctx.strokeStyle = "#fff";
      ctx.lineWidth = 1.5;
      ctx.stroke();

      ctx.fillStyle = "#fff";
      ctx.font = "bold 11px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(`${sunData.altitude.toFixed(0)}°`, sunP.x, sunP.y - 16);
    }

    // Center dot
    ctx.beginPath();
    ctx.arc(cx, cy, 2, 0, Math.PI * 2);
    ctx.fillStyle = "rgba(255, 255, 255, 0.3)";
    ctx.fill();

    // Instruction text
    ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
    ctx.font = "9px Inter, system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("Drag to rotate", cx, size - 10);
  }, [sunData, lat, lng, rotation]);

  return (
    <canvas
      ref={canvasRef}
      className="mx-auto block cursor-grab active:cursor-grabbing touch-none"
      style={{ width: 300, height: 300 }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
    />
  );
}

// ─── AR Sun Overlay with Animated Plasma Sun ───────────────────

function ARSunOverlay({
  sunData,
  lat,
  lng,
  heading,
  tilt,
  containerWidth,
  containerHeight,
}: {
  sunData: SunData;
  lat: number;
  lng: number;
  heading: number;
  tilt: number;
  containerWidth: number;
  containerHeight: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const animRef = useRef<number>(0);
  // Store heading/tilt in refs so the animation loop always reads the latest value
  // WITHOUT smoothing — sky elements must be anchored to real-world coordinates
  const headingRef = useRef(heading);
  const tiltRef = useRef(tilt);
  const timeRef = useRef(0);
  const spinRef = useRef(0); // slow sun rotation angle

  // Keep refs in sync with props
  useEffect(() => { headingRef.current = heading; }, [heading]);
  useEffect(() => { tiltRef.current = tilt; }, [tilt]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = containerWidth * dpr;
    canvas.height = containerHeight * dpr;
    canvas.style.width = `${containerWidth}px`;
    canvas.style.height = `${containerHeight}px`;

    const draw = () => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const cw = containerWidth;
      const ch = containerHeight;
      ctx.clearRect(0, 0, cw, ch);
      timeRef.current += 0.018;
      // Slow spin: one full rotation every ~60 seconds at 60fps
      spinRef.current += 0.00175;

      // Use raw (unsmoothed) orientation so AR elements are sky-anchored
      const camHeading = headingRef.current;
      const camTilt = tiltRef.current;
      // Horizontal FOV ~65°, vertical FOV ~50° (typical phone camera)
      const hFOV = 65;
      const vFOV = 50;

      // Map real-world sky coordinates to screen pixels.
      // Objects stay fixed in the sky — as the phone pans, different parts of
      // the sky come into view, just like a real camera looking through a window.
      const toScreen = (azDeg: number, altDeg: number) => {
        return projectSkyToScreen(
          azDeg,
          altDeg,
          camHeading,
          camTilt,
          cw,
          ch,
          hFOV,
          vFOV,
          angleDiff
        );
      };

      // Horizon line
      const horizonScreen = toScreen(camHeading, 0);
      ctx.beginPath();
      ctx.moveTo(0, horizonScreen.y);
      ctx.lineTo(cw, horizonScreen.y);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.15)";
      ctx.lineWidth = 1;
      ctx.setLineDash([10, 10]);
      ctx.stroke();
      ctx.setLineDash([]);

      // Horizon label
      ctx.fillStyle = "rgba(255, 255, 255, 0.25)";
      ctx.font = "10px Inter, system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("HORIZON", 10, horizonScreen.y - 5);

      // Sun path arc with color coding
      const sunriseTime = sunData.sunrise.getTime();
      const sunsetTime = sunData.sunset.getTime();
      const ghStart = sunData.goldenHourStart.getTime();
      const bhMornEnd = sunData.blueHourMorningEnd.getTime();
      const bhEveStart = sunData.blueHourEveningStart.getTime();

      const arcPoints: Array<{
        x: number;
        y: number;
        t: number;
        visible: boolean;
      }> = [];
      for (let t = sunriseTime; t <= sunsetTime; t += 300000) {
        const d = new Date(t);
        const pos = SunCalc.getPosition(d, lat, lng);
        let az = radToDeg(pos.azimuth) + 180;
        if (az >= 360) az -= 360;
        const alt = radToDeg(pos.altitude);
        const s = toScreen(az, alt);
        arcPoints.push({ x: s.x, y: s.y, t, visible: s.visible });
      }

      // Draw arc segments with color coding
      for (let i = 1; i < arcPoints.length; i++) {
        const prev = arcPoints[i - 1];
        const curr = arcPoints[i];
        if (!prev.visible && !curr.visible) continue;
        const midT = (prev.t + curr.t) / 2;

        let color = "rgba(255, 220, 80, 0.5)";
        if (midT < bhMornEnd) color = "rgba(100, 150, 255, 0.6)";
        else if (midT >= ghStart && midT < sunsetTime)
          color = "rgba(255, 160, 50, 0.7)";
        else if (midT >= bhEveStart) color = "rgba(100, 150, 255, 0.6)";

        ctx.beginPath();
        ctx.moveTo(prev.x, prev.y);
        ctx.lineTo(curr.x, curr.y);
        ctx.strokeStyle = color;
        ctx.lineWidth = 4;
        ctx.lineCap = "round";
        ctx.stroke();
      }

      // Sunrise marker
      if (arcPoints.length > 0) {
        const sr = arcPoints[0];
        if (sr.x > -80 && sr.x < cw + 80) {
          ctx.beginPath();
          ctx.arc(sr.x, sr.y, 7, 0, Math.PI * 2);
          ctx.fillStyle = "#ff9500";
          ctx.fill();
          ctx.fillStyle = "#ff9500";
          ctx.font = "bold 12px Inter, system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("RISE", sr.x, sr.y + 24);
          ctx.font = "11px Inter, system-ui, sans-serif";
          ctx.fillText(formatTime(sunData.sunrise), sr.x, sr.y + 38);
        }
      }

      // Sunset marker
      if (arcPoints.length > 1) {
        const ss = arcPoints[arcPoints.length - 1];
        if (ss.x > -80 && ss.x < cw + 80) {
          ctx.beginPath();
          ctx.arc(ss.x, ss.y, 7, 0, Math.PI * 2);
          ctx.fillStyle = "#ff4500";
          ctx.fill();
          ctx.fillStyle = "#ff4500";
          ctx.font = "bold 12px Inter, system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.fillText("SET", ss.x, ss.y + 24);
          ctx.font = "11px Inter, system-ui, sans-serif";
          ctx.fillText(formatTime(sunData.sunset), ss.x, ss.y + 38);
        }
      }

      // Golden hour label
      const ghIdx = arcPoints.findIndex((p) => p.t >= ghStart);
      if (
        ghIdx > 0 &&
        arcPoints[ghIdx].x > 30 &&
        arcPoints[ghIdx].x < cw - 30
      ) {
        ctx.fillStyle = "rgba(255, 160, 50, 0.9)";
        ctx.font = "bold 11px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.fillText(
          "GOLDEN HOUR",
          arcPoints[ghIdx].x,
          arcPoints[ghIdx].y + 20
        );
      }

      // ─── Animated Plasma Sun ───
      const sunScreen = toScreen(sunData.azimuth, sunData.altitude);
      if (sunData.altitude > -5 && sunScreen.visible) {
        const t = timeRef.current;
        const spin = spinRef.current; // slow rotation angle
        const sunX = sunScreen.x;
        const sunY = sunScreen.y;
        const baseR = 48; // bigger sun

        // ─ Outermost diffuse halo ─
        const haloR = baseR + 55 + Math.sin(t * 0.8) * 10;
        const haloGrad = ctx.createRadialGradient(sunX, sunY, baseR * 0.6, sunX, sunY, haloR);
        haloGrad.addColorStop(0, "rgba(255, 180, 30, 0.18)");
        haloGrad.addColorStop(0.5, "rgba(255, 120, 10, 0.07)");
        haloGrad.addColorStop(1, "rgba(255, 80, 0, 0)");
        ctx.beginPath();
        ctx.arc(sunX, sunY, haloR, 0, Math.PI * 2);
        ctx.fillStyle = haloGrad;
        ctx.fill();

        // ─ Pulsing corona ─
        const coronaR = baseR + 22 + Math.sin(t * 1.4) * 7;
        const coronaGrad = ctx.createRadialGradient(sunX, sunY, baseR * 0.7, sunX, sunY, coronaR);
        coronaGrad.addColorStop(0, "rgba(255, 210, 60, 0.45)");
        coronaGrad.addColorStop(0.5, "rgba(255, 160, 30, 0.18)");
        coronaGrad.addColorStop(1, "rgba(255, 100, 10, 0)");
        ctx.beginPath();
        ctx.arc(sunX, sunY, coronaR, 0, Math.PI * 2);
        ctx.fillStyle = coronaGrad;
        ctx.fill();

        // ─ Solar flare tongues (8 prominent plasma jets) ─
        // Each flare is a curved tongue that shoots out from the surface
        const numFlares = 8;
        for (let i = 0; i < numFlares; i++) {
          // Base angle rotates slowly with spin; each flare has its own offset
          const baseAngle = spin + (i / numFlares) * Math.PI * 2;
          // Flare length pulses independently per flare
          const flareLen = baseR * 0.7
            + Math.sin(t * 1.8 + i * 2.1) * baseR * 0.45
            + Math.sin(t * 3.2 + i * 1.3) * baseR * 0.2;
          const innerR = baseR * 0.88;
          const tipR = baseR + Math.max(8, flareLen);
          // Spread at base of flare
          const spread = 0.14 + Math.sin(t * 0.9 + i * 0.7) * 0.04;
          // Slight lateral bend for organic look
          const bend = Math.sin(t * 1.5 + i * 2.5) * 0.18;
          const midR = (innerR + tipR) / 2;

          ctx.beginPath();
          ctx.moveTo(
            sunX + innerR * Math.cos(baseAngle - spread),
            sunY + innerR * Math.sin(baseAngle - spread)
          );
          // Curved tip via quadratic bezier with lateral bend
          ctx.quadraticCurveTo(
            sunX + midR * Math.cos(baseAngle + bend),
            sunY + midR * Math.sin(baseAngle + bend),
            sunX + tipR * Math.cos(baseAngle),
            sunY + tipR * Math.sin(baseAngle)
          );
          ctx.quadraticCurveTo(
            sunX + midR * Math.cos(baseAngle + bend),
            sunY + midR * Math.sin(baseAngle + bend),
            sunX + innerR * Math.cos(baseAngle + spread),
            sunY + innerR * Math.sin(baseAngle + spread)
          );
          ctx.closePath();

          const flareAlpha = 0.55 + Math.sin(t * 2.2 + i * 1.1) * 0.25;
          const r = 255;
          const g = Math.round(130 + Math.sin(t * 1.3 + i) * 60);
          ctx.fillStyle = `rgba(${r}, ${g}, 20, ${flareAlpha})`;
          ctx.fill();
        }

        // ─ 4 extra large prominence arcs (looping plasma) ─
        for (let i = 0; i < 4; i++) {
          const arcBase = spin * 0.6 + (i / 4) * Math.PI * 2 + Math.sin(t * 0.4 + i) * 0.3;
          const arcH = baseR * (0.5 + Math.sin(t * 0.9 + i * 1.8) * 0.3);
          const arcW = 0.35 + Math.sin(t * 0.7 + i * 2) * 0.1;
          const ax1 = sunX + baseR * Math.cos(arcBase - arcW);
          const ay1 = sunY + baseR * Math.sin(arcBase - arcW);
          const ax2 = sunX + baseR * Math.cos(arcBase + arcW);
          const ay2 = sunY + baseR * Math.sin(arcBase + arcW);
          const cpx = sunX + (baseR + arcH) * Math.cos(arcBase);
          const cpy = sunY + (baseR + arcH) * Math.sin(arcBase);

          ctx.beginPath();
          ctx.moveTo(ax1, ay1);
          ctx.quadraticCurveTo(cpx, cpy, ax2, ay2);
          ctx.strokeStyle = `rgba(255, 80, 10, ${0.5 + Math.sin(t * 1.6 + i) * 0.2})`;
          ctx.lineWidth = 2.5;
          ctx.lineCap = "round";
          ctx.stroke();
        }

        // ─ Main sun body (with slow spin applied to surface texture) ─
        // Save context, rotate around sun center for spin effect
        ctx.save();
        ctx.translate(sunX, sunY);
        ctx.rotate(spin);

        const sunGrad = ctx.createRadialGradient(
          -baseR * 0.2, -baseR * 0.2, 0,
          0, 0, baseR
        );
        sunGrad.addColorStop(0, "#fffde0");
        sunGrad.addColorStop(0.25, "#ffe566");
        sunGrad.addColorStop(0.55, "#ffb300");
        sunGrad.addColorStop(0.8, "#ff8000");
        sunGrad.addColorStop(1, "#ff5500");
        ctx.beginPath();
        ctx.arc(0, 0, baseR, 0, Math.PI * 2);
        ctx.fillStyle = sunGrad;
        ctx.fill();

        // Surface convection cells (plasma granulation)
        for (let i = 0; i < 9; i++) {
          const cellAngle = (i / 9) * Math.PI * 2;
          const cellDist = baseR * (0.28 + Math.sin(t * 0.6 + i * 1.4) * 0.12);
          const cellR = baseR * (0.18 + Math.sin(t * 1.1 + i * 2.2) * 0.06);
          const cx2 = cellDist * Math.cos(cellAngle);
          const cy2 = cellDist * Math.sin(cellAngle);
          const cGrad = ctx.createRadialGradient(cx2, cy2, 0, cx2, cy2, cellR);
          cGrad.addColorStop(0, `rgba(255, ${220 + Math.sin(t * 0.8 + i) * 35}, 120, 0.28)`);
          cGrad.addColorStop(1, "rgba(255, 160, 40, 0)");
          ctx.beginPath();
          ctx.arc(cx2, cy2, cellR, 0, Math.PI * 2);
          ctx.fillStyle = cGrad;
          ctx.fill();
        }

        ctx.restore(); // end spin transform

        // ─ Bright limb highlight ─
        ctx.beginPath();
        ctx.arc(sunX, sunY, baseR, 0, Math.PI * 2);
        ctx.strokeStyle = "rgba(255, 255, 220, 0.6)";
        ctx.lineWidth = 2.5;
        ctx.stroke();

        // ─ Elevation label ─
        ctx.fillStyle = "#fff";
        ctx.font = "bold 15px Inter, system-ui, sans-serif";
        ctx.textAlign = "center";
        ctx.shadowColor = "rgba(0,0,0,0.9)";
        ctx.shadowBlur = 6;
        ctx.fillText(
          `${sunData.altitude.toFixed(0)}° EL`,
          sunX,
          sunY - baseR - 18
        );
        ctx.shadowBlur = 0;
      }

      // Off-screen sun indicator arrows
      if (sunData.altitude > -5) {
        const margin = 60;
        const isOffLeft = sunScreen.x < margin;
        const isOffRight = sunScreen.x > cw - margin;
        const isOffTop = sunScreen.y < margin;
        const isOffBottom = sunScreen.y > ch - margin;

        if (isOffLeft || isOffRight || isOffTop || isOffBottom) {
          const arrowX = Math.max(35, Math.min(cw - 35, sunScreen.x));
          const arrowY = Math.max(35, Math.min(ch - 80, sunScreen.y));

          ctx.fillStyle = "rgba(255, 215, 0, 0.9)";
          ctx.beginPath();
          ctx.roundRect(arrowX - 24, arrowY - 14, 48, 28, 14);
          ctx.fill();

          ctx.fillStyle = "#000";
          ctx.font = "bold 14px Inter, system-ui, sans-serif";
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          const arrow = isOffLeft
            ? "← ☀"
            : isOffRight
            ? "☀ →"
            : isOffTop
            ? "☀ ↑"
            : "☀ ↓";
          ctx.fillText(arrow, arrowX, arrowY);
          ctx.textBaseline = "alphabetic";
        }
      }

      // Top HUD — heading
      ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
      ctx.beginPath();
      ctx.roundRect(cw / 2 - 55, 10, 110, 32, 8);
      ctx.fill();
      ctx.fillStyle = "#fff";
      ctx.font = "bold 14px monospace";
      ctx.textAlign = "center";
      ctx.fillText(
        `${Math.round(camHeading)}° HDG · ${Math.round(camTilt)}° EL`,
        cw / 2,
        31
      );

      animRef.current = requestAnimationFrame(draw);
    };

    animRef.current = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(animRef.current);
  }, [sunData, lat, lng, heading, tilt, containerWidth, containerHeight]);

  return (
    <canvas
      ref={canvasRef}
      className="absolute inset-0 pointer-events-none"
      style={{ zIndex: 10, width: containerWidth, height: containerHeight }}
    />
  );
}

// ─── Main Page ──────────────────────────────────────────────────

export default function SunTracker() {
  const [location, setLocationState] = useState<{
    lat: number;
    lng: number;
  } | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(
    new Date().toISOString().split("T")[0]
  );
  const [sunData, setSunData] = useState<SunData | null>(null);
  const [loading, setLoading] = useState(false);
  const [arMode, setArMode] = useState(false);
  const arContainerRef = useRef<HTMLDivElement>(null);
  const [arSize, setArSize] = useState({ w: 0, h: 0 });
  // Calibration: tilt offset set by user while pointing at horizon
  const [tiltOffset, setTiltOffset] = useState(() => {
    const saved = localStorage.getItem('cineassist_tilt_offset');
    return saved ? parseFloat(saved) : 0;
  });
  const [showDebugHUD, setShowDebugHUD] = useState(false);

  // Time slider: minutes since midnight (5AM=300 to 21PM=1260)
  const [timeSliderActive, setTimeSliderActive] = useState(false);
  const [sliderMinutes, setSliderMinutes] = useState(() => {
    const now = new Date();
    return now.getHours() * 60 + now.getMinutes();
  });

  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const { videoRef, isActive: cameraActive, startCamera, stopCamera } =
    useCamera({ facingMode });

  const handleFlipCamera = useCallback(() => {
    if (cameraActive) stopCamera();
    setFacingMode((m) => (m === "environment" ? "user" : "environment"));
  }, [cameraActive, stopCamera]);

  const {
    heading,
    tilt,
    rawAlpha,
    rawBeta,
    rawGamma,
    isSupported: orientationSupported,
    hasPermission: orientationPermission,
    requestPermission: requestOrientationPermission,
  } = useDeviceOrientation();

  // Apply calibration offset to tilt
  const calibratedTilt = tilt !== null ? tilt + tiltOffset : null;

  const calibrateHorizon = useCallback(() => {
    if (tilt === null) return;
    // When user taps calibrate while pointing at horizon, the current tilt
    // should be 0. So offset = -currentTilt to make it 0.
    const offset = -tilt;
    setTiltOffset(offset);
    localStorage.setItem('cineassist_tilt_offset', String(offset));
  }, [tilt]);

  // Track AR container size
  useEffect(() => {
    if (!arMode) return;
    const el = arContainerRef.current;
    if (!el) return;
    const update = () => setArSize({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [arMode]);

  const requestLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationError("Geolocation not supported");
      return;
    }
    setLoading(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocationState({
          lat: pos.coords.latitude,
          lng: pos.coords.longitude,
        });
        setLocationError(null);
        setLoading(false);
      },
      (err) => {
        setLocationError(
          err.code === 1 ? "Location access denied" : "Unable to get location"
        );
        setLoading(false);
      },
      { enableHighAccuracy: true, timeout: 10000 }
    );
  }, []);

  useEffect(() => {
    requestLocation();
  }, [requestLocation]);

  // Compute sun data based on date and optional time slider
  useEffect(() => {
    if (!location) return;
    if (timeSliderActive) {
      const baseDate = new Date(selectedDate + "T12:00:00");
      const hour = sliderMinutes / 60;
      const data = getSunDataAtTime(
        location.lat,
        location.lng,
        baseDate,
        hour
      );
      setSunData(data);
    } else {
      const date = new Date(selectedDate + "T12:00:00");
      const now = new Date();
      const isToday = selectedDate === now.toISOString().split("T")[0];
      const calcDate = isToday ? now : date;
      const data = getSunData(location.lat, location.lng, calcDate);
      setSunData(data);
    }
  }, [location, selectedDate, timeSliderActive, sliderMinutes]);

  // Live update when not using slider
  useEffect(() => {
    if (!location || timeSliderActive) return;
    const today = new Date().toISOString().split("T")[0];
    if (selectedDate !== today) return;
    const interval = setInterval(() => {
      setSunData(getSunData(location.lat, location.lng, new Date()));
    }, arMode ? 15000 : 60000);
    return () => clearInterval(interval);
  }, [location, selectedDate, arMode, timeSliderActive]);

  const isToday = selectedDate === new Date().toISOString().split("T")[0];

  const currentPeriod = useMemo(() => {
    if (!sunData) return null;
    const checkTime = timeSliderActive
      ? (() => {
          const d = new Date(selectedDate + "T12:00:00");
          d.setHours(Math.floor(sliderMinutes / 60), sliderMinutes % 60, 0, 0);
          return d;
        })()
      : isToday
      ? new Date()
      : null;

    if (!checkTime) return null;

    if (checkTime < sunData.dawn) return "Night";
    if (checkTime < sunData.blueHourMorningEnd) return "Blue Hour";
    if (checkTime < sunData.goldenHourStart) return "Daylight";
    if (checkTime < sunData.sunset) return "Golden Hour";
    if (checkTime < sunData.dusk) return "Blue Hour";
    return "Night";
  }, [sunData, isToday, timeSliderActive, sliderMinutes, selectedDate]);

  const sliderTimeLabel = useMemo(() => {
    const h = Math.floor(sliderMinutes / 60);
    const m = sliderMinutes % 60;
    const ampm = h >= 12 ? "PM" : "AM";
    const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
    return `${h12}:${m.toString().padStart(2, "0")} ${ampm}`;
  }, [sliderMinutes]);

  const toggleAR = useCallback(async () => {
    if (arMode) {
      stopCamera();
      setArMode(false);
    } else {
      if (orientationSupported && !orientationPermission) {
        await requestOrientationPermission();
      }
      setArMode(true);
      setTimeout(() => startCamera(), 100);
    }
  }, [
    arMode,
    stopCamera,
    startCamera,
    orientationSupported,
    orientationPermission,
    requestOrientationPermission,
  ]);

  return (
    <div className="flex flex-col h-full bg-background">
      {/* ── AR Camera View ── */}
      <AnimatePresence>
        {arMode && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            ref={arContainerRef}
            className="flex-1 relative bg-black overflow-hidden"
            style={{ minHeight: "200px" }}
          >
            <video
              ref={videoRef}
              autoPlay
              playsInline
              muted
              className="absolute inset-0 w-full h-full object-cover"
            />

            {sunData && location && arSize.w > 0 && (
              <ARSunOverlay
                sunData={sunData}
                lat={location.lat}
                lng={location.lng}
                heading={heading ?? 0}
                tilt={calibratedTilt ?? 0}
                containerWidth={arSize.w}
                containerHeight={arSize.h}
              />
            )}

            {/* Bottom info strip */}
            <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 via-black/40 to-transparent p-4 pt-10 z-20">
              <div className="flex items-end justify-between">
                <div>
                  {currentPeriod && (
                    <span
                      className={`inline-block px-2 py-0.5 rounded-full text-[10px] font-bold mb-1 ${
                        currentPeriod === "Golden Hour"
                          ? "bg-amber-500/30 text-amber-300"
                          : currentPeriod === "Blue Hour"
                          ? "bg-blue-500/30 text-blue-300"
                          : currentPeriod === "Night"
                          ? "bg-indigo-500/30 text-indigo-300"
                          : "bg-yellow-500/30 text-yellow-200"
                      }`}
                    >
                      {currentPeriod}
                    </span>
                  )}
                  <p className="text-white font-mono text-sm">
                    AZ {sunData?.azimuth.toFixed(0)}° · EL{" "}
                    {sunData?.altitude.toFixed(0)}°
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] text-white/50 uppercase">
                    Golden Hour
                  </p>
                  <p className="text-amber-400 font-mono text-sm font-bold">
                    {sunData ? formatTime(sunData.goldenHourStart) : "--:--"}
                  </p>
                </div>
              </div>
              {heading === null && (
                <p className="text-xs text-amber-400/80 mt-2 text-center">
                  Compass not available — try rotating your device
                </p>
              )}
              {showDebugHUD && (
                <div className="mt-2 bg-black/70 rounded-lg p-2 font-mono text-[10px] text-green-400 space-y-0.5">
                  <p>α(alpha): {rawAlpha?.toFixed(1) ?? 'n/a'}°</p>
                  <p>β(beta): {rawBeta?.toFixed(1) ?? 'n/a'}°</p>
                  <p>γ(gamma): {rawGamma?.toFixed(1) ?? 'n/a'}°</p>
                  <p>heading: {heading?.toFixed(1) ?? 'n/a'}°</p>
                  <p>tilt(raw): {tilt?.toFixed(1) ?? 'n/a'}°</p>
                  <p>tilt(cal): {calibratedTilt?.toFixed(1) ?? 'n/a'}°</p>
                  <p>offset: {tiltOffset.toFixed(1)}°</p>
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* ── Data View (scrollable) ── */}
      {!arMode && (
        <div className="flex-1 overflow-y-auto p-4 space-y-3 pb-2">
          {!location && (
            <div className="flex flex-col items-center justify-center py-12 gap-3">
              <MapPin size={36} className="text-muted-foreground/30" />
              <p className="text-sm text-muted-foreground text-center">
                {locationError || "Getting your location..."}
              </p>
              {locationError && (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={requestLocation}
                >
                  <MapPin size={14} className="mr-2" />
                  Allow Location
                </Button>
              )}
            </div>
          )}

          {location && sunData && (
            <>
              {/* Sun position card */}
              <div className="bg-card rounded-xl p-4 border border-border">
                <div className="flex items-center justify-between mb-2">
                  <p className="text-[10px] uppercase tracking-wider text-muted-foreground">
                    Sun Position{" "}
                    {timeSliderActive
                      ? `(${sliderTimeLabel})`
                      : isToday
                      ? "(Live)"
                      : `(${selectedDate})`}
                  </p>
                  {currentPeriod && (
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold ${
                        currentPeriod === "Golden Hour"
                          ? "bg-amber-500/20 text-amber-400"
                          : currentPeriod === "Blue Hour"
                          ? "bg-blue-500/20 text-blue-400"
                          : currentPeriod === "Night"
                          ? "bg-indigo-500/20 text-indigo-400"
                          : "bg-yellow-500/20 text-yellow-400"
                      }`}
                    >
                      {currentPeriod}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-4">
                  <div>
                    <span className="text-2xl font-mono font-bold">
                      {sunData.azimuth.toFixed(1)}°
                    </span>
                    <span className="text-xs text-muted-foreground ml-1">
                      AZ
                    </span>
                  </div>
                  <div className="w-px h-6 bg-border" />
                  <div>
                    <span className="text-2xl font-mono font-bold">
                      {sunData.altitude.toFixed(1)}°
                    </span>
                    <span className="text-xs text-muted-foreground ml-1">
                      EL
                    </span>
                  </div>
                </div>
                <p className="text-[10px] text-muted-foreground mt-2">
                  <MapPin size={10} className="inline mr-1" />
                  {location.lat.toFixed(4)}°, {location.lng.toFixed(4)}°
                </p>
              </div>

              {/* 3D Compass */}
              <div className="bg-card rounded-xl p-3 border border-border">
                <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1 text-center">
                  Sun Path (drag to rotate)
                </p>
                <Compass3D
                  sunData={sunData}
                  lat={location.lat}
                  lng={location.lng}
                />
              </div>

              {/* Key times */}
              <div className="grid grid-cols-2 gap-2">
                <TimeCard
                  icon={<Sunrise size={16} className="text-orange-400" />}
                  label="Sunrise"
                  time={formatTime(sunData.sunrise)}
                />
                <TimeCard
                  icon={<Sunset size={16} className="text-red-400" />}
                  label="Sunset"
                  time={formatTime(sunData.sunset)}
                />
                <TimeCard
                  icon={<Sun size={16} className="text-yellow-400" />}
                  label="Solar Noon"
                  time={formatTime(sunData.solarNoon)}
                />
                <TimeCard
                  icon={<Compass size={16} className="text-sky-400" />}
                  label="Day Length"
                  time={formatDuration(sunData.sunrise, sunData.sunset)}
                />
              </div>

              {/* Golden Hour */}
              <div className="bg-gradient-to-r from-amber-500/10 to-orange-500/10 rounded-xl p-4 border border-amber-500/20">
                <div className="flex items-center gap-2 mb-2">
                  <Sun size={16} className="text-amber-400" />
                  <span className="text-sm font-semibold text-amber-400">
                    Golden Hour
                  </span>
                </div>
                <div className="flex justify-between">
                  <div>
                    <p className="text-[10px] text-muted-foreground">Evening</p>
                    <p className="font-mono text-sm">
                      {formatTime(sunData.goldenHourStart)} –{" "}
                      {formatTime(sunData.goldenHourEnd)}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[10px] text-muted-foreground">
                      Duration
                    </p>
                    <p className="font-mono text-sm">
                      {formatDuration(
                        sunData.goldenHourStart,
                        sunData.goldenHourEnd
                      )}
                    </p>
                  </div>
                </div>
              </div>

              {/* Blue Hour */}
              <div className="bg-gradient-to-r from-blue-500/10 to-indigo-500/10 rounded-xl p-4 border border-blue-500/20">
                <div className="flex items-center gap-2 mb-2">
                  <MoonIcon size={16} className="text-blue-400" />
                  <span className="text-sm font-semibold text-blue-400">
                    Blue Hour
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-3 text-sm">
                  <div>
                    <p className="text-[10px] text-muted-foreground">Morning</p>
                    <p className="font-mono text-xs">
                      {formatTime(sunData.blueHourMorningStart)} –{" "}
                      {formatTime(sunData.blueHourMorningEnd)}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] text-muted-foreground">Evening</p>
                    <p className="font-mono text-xs">
                      {formatTime(sunData.blueHourEveningStart)} –{" "}
                      {formatTime(sunData.blueHourEveningEnd)}
                    </p>
                  </div>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ── Bottom control tray ── */}
      <div className="flex-shrink-0 border-t border-border bg-card/90 backdrop-blur-sm px-4 py-2 space-y-2">
        {/* Time slider */}
        <div className="space-y-1">
          <div className="flex items-center justify-between">
            <button
              onClick={() => {
                if (timeSliderActive) {
                  setTimeSliderActive(false);
                } else {
                  setTimeSliderActive(true);
                  const now = new Date();
                  setSliderMinutes(now.getHours() * 60 + now.getMinutes());
                }
              }}
              className={`flex items-center gap-1.5 text-xs font-medium transition-colors ${
                timeSliderActive
                  ? "text-primary"
                  : "text-muted-foreground hover:text-foreground"
              }`}
            >
              <Clock size={13} />
              Time Scrub
            </button>
            {timeSliderActive && (
              <span className="text-xs font-mono text-primary font-bold">
                {sliderTimeLabel}
              </span>
            )}
          </div>
          {timeSliderActive && (
            <div className="flex items-center gap-2">
              <span className="text-[10px] text-muted-foreground w-10">
                4 AM
              </span>
              <Slider
                min={240}
                max={1320}
                step={5}
                value={[sliderMinutes]}
                onValueChange={(v) => setSliderMinutes(v[0])}
                className="flex-1"
              />
              <span className="text-[10px] text-muted-foreground w-10 text-right">
                10 PM
              </span>
            </div>
          )}
        </div>

        {/* Date picker (data mode only) */}
        {!arMode && (
          <div className="flex items-center gap-2">
            <Calendar
              size={14}
              className="text-muted-foreground flex-shrink-0"
            />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="flex-1 bg-secondary text-foreground text-sm rounded-lg px-3 py-2 border-0 outline-none ring-1 ring-border focus:ring-primary"
            />
          </div>
        )}

        {/* Action buttons */}
        <div className="flex gap-3">
          {!arMode && (
            <Button
              variant="outline"
              className="flex-1 h-10 gap-2 text-sm"
              onClick={requestLocation}
              disabled={loading}
            >
              <RefreshCw
                size={15}
                className={loading ? "animate-spin" : ""}
              />
              {loading ? "Locating…" : "Refresh"}
            </Button>
          )}

          {arMode && (
            <Button
              variant="outline"
              className="h-10 gap-1.5 text-xs px-3"
              onClick={calibrateHorizon}
              title="Tap while pointing camera at horizon to calibrate tilt"
            >
              <Crosshair size={13} />
              Cal
            </Button>
          )}
          {arMode && (
            <Button
              variant="ghost"
              className={`h-10 gap-1.5 text-xs px-3 ${showDebugHUD ? 'text-green-400' : ''}`}
              onClick={() => setShowDebugHUD(v => !v)}
            >
              <Bug size={13} />
            </Button>
          )}
          {arMode && (
            <Button
              variant="ghost"
              className="h-10 gap-1.5 text-xs px-3"
              onClick={handleFlipCamera}
              title="Flip camera (front/rear)"
            >
              <FlipHorizontal size={13} />
            </Button>
          )}
          {((location && sunData && (isToday || timeSliderActive)) ||
            arMode) && (
            <Button
              variant={arMode ? "destructive" : "default"}
              className="flex-1 h-10 gap-2 text-sm"
              onClick={toggleAR}
            >
              {arMode ? (
                <>
                  <X size={15} />
                  Exit AR
                </>
              ) : (
                <>
                  <Camera size={15} />
                  AR Sun View
                </>
              )}
            </Button>
          )}

          {!location && locationError && !arMode && (
            <Button
              className="flex-1 h-10 gap-2 text-sm"
              onClick={requestLocation}
            >
              <MapPin size={15} />
              Allow Location
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}

// ─── Helper Components ──────────────────────────────────────────

function TimeCard({
  icon,
  label,
  time,
}: {
  icon: React.ReactNode;
  label: string;
  time: string;
}) {
  return (
    <div className="bg-card rounded-xl p-3 border border-border flex items-center gap-3">
      {icon}
      <div>
        <p className="text-[10px] text-muted-foreground">{label}</p>
        <p className="text-sm font-mono font-semibold">{time}</p>
      </div>
    </div>
  );
}

function MoonIcon(props: { size?: number; className?: string }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={props.size || 24}
      height={props.size || 24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={props.className}
    >
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  );
}
