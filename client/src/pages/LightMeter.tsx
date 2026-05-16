typescript
import { useState, useEffect, useRef, useCallback } from "react";
import { useCamera } from "@/hooks/useCamera";
import { Button } from "@/components/ui/button";
import { KELVIN_REFERENCES } from "@/lib/filmmaker-constants";
import {
  Camera,
  CameraOff,
  Gauge,
  Pause,
  Play,
  Layers,
  FlipHorizontal,
} from "lucide-react";
import { motion } from "framer-motion";

// ── Types ─────────────────────────────────────────────────────────────────────
interface RawLightData {
  ev: number;
  avgBrightness: number;
  p5: number;   // 5th percentile luminance
  p95: number;  // 95th percentile luminance
  kelvin: number;
  histogram: number[];
}

interface StableLightData {
  ev: number;
  avgBrightness: number;
  contrastRatio: number;  // e.g. 4.0 → "4:1"
  contrastStops: number;  // e.g. 2.0 → "2 stops"
  kelvin: number;
  histogram: number[];
}

// ── Frame Analysis ────────────────────────────────────────────────────────────
function analyzeFrame(imageData: ImageData): RawLightData {
  const data = imageData.data;
  const len = data.length;
  const histogram = new Array(256).fill(0);
  const lumValues: number[] = [];

  let totalLum = 0;
  let totalR = 0, totalG = 0, totalB = 0;
  let pixelCount = 0;

  for (let i = 0; i < len; i += 16) {
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const lumInt = Math.min(255, Math.round(lum));

    totalLum += lum;
    histogram[lumInt]++;
    lumValues.push(lumInt);

    totalR += r; totalG += g; totalB += b;
    pixelCount++;
  }

  const avgBrightness = totalLum / pixelCount;
  const avgR = totalR / pixelCount;
  const avgG = totalG / pixelCount;
  const avgB = totalB / pixelCount;

  // EV from average brightness
  const normalizedBrightness = avgBrightness / 255;
  const ev = normalizedBrightness > 0
    ? Math.round((Math.log2(normalizedBrightness * 100 + 1) - 1) * 2) / 2
    : -4;

  // 5th / 95th percentile for stable contrast (avoids min/max noise)
  lumValues.sort((a, b) => a - b);
  const p5 = lumValues[Math.floor(lumValues.length * 0.05)] ?? 0;
  const p95 = lumValues[Math.floor(lumValues.length * 0.95)] ?? 255;

  // Color temperature via McCamy's formula
  const X = 0.4124 * avgR + 0.3576 * avgG + 0.1805 * avgB;
  const Y = 0.2126 * avgR + 0.7152 * avgG + 0.0722 * avgB;
  const Z = 0.0193 * avgR + 0.1192 * avgG + 0.9505 * avgB;
  const sum = X + Y + Z;
  const x = sum > 0 ? X / sum : 0.3127;
  const y = sum > 0 ? Y / sum : 0.3290;
  const n = (x - 0.3320) / (0.1858 - y);
  let kelvin = Math.round(449 * n * n * n + 3525 * n * n + 6823.3 * n + 5520.33);
  kelvin = Math.max(1800, Math.min(15000, kelvin));

  return {
    ev: Math.max(-4, Math.min(20, ev)),
    avgBrightness: Math.round(avgBrightness),
    p5,
    p95,
    kelvin,
    histogram,
  };
}

// ── ARRI False Color LUT ──────────────────────────────────────────────────────
// Based on ARRI standard: maps luminance 0-255 (≈ 0-100 IRE) to colors
// Purple: 0-10 (0-4 IRE), Blue: 11-25 (5-10 IRE), Grey: 26-100 (10-40 IRE)
// Green: 101-127 (40-50 IRE), Pink: 128-178 (50-70 IRE)
// Yellow: 204-242 (80-95 IRE), Red: 243-255 (95-100 IRE)
function getARRIFalseColor(lum: number): [number, number, number] | null {
  if (lum <= 10)  return [100, 0, 180];    // Purple — crushed blacks (0–4 IRE)
  if (lum <= 25)  return [0, 60, 220];     // Blue — deep shadows (5–10 IRE)
  if (lum <= 100) return null;             // Transparent — normal midtones (10–40 IRE)
  if (lum <= 127) return [0, 200, 80];     // Green — 18% grey / darker skin (40–50 IRE)
  if (lum <= 178) return [220, 100, 180];  // Pink — lighter skin tones (50–70 IRE)
  if (lum <= 203) return null;             // Transparent — upper midtones (70–80 IRE)
  if (lum <= 242) return [240, 220, 0];    // Yellow — near clipping (80–95 IRE)
  return [255, 30, 30];                    // Red — clipped highlights (95–100 IRE)
}

// ── EMA Smoother ──────────────────────────────────────────────────────────────
function makeEMA(alpha: number) {
  let value: number | null = null;
  return (newVal: number) => {
    if (value === null) value = newVal;
    else value = alpha * newVal + (1 - alpha) * value;
    return value;
  };
}

// ── Color helpers ─────────────────────────────────────────────────────────────
function getKelvinColor(kelvin: number): string {
  if (kelvin < 2000) return "#ff8a00";
  if (kelvin < 3000) return "#ffb347";
  if (kelvin < 4000) return "#ffc87c";
  if (kelvin < 5000) return "#ffddb0";
  if (kelvin < 5500) return "#fff4e5";
  if (kelvin < 6500) return "#fff8f0";
  if (kelvin < 8000) return "#f0f4ff";
  return "#c0d4ff";
}

function getKelvinLabel(kelvin: number): string {
  if (kelvin < 2200) return "Candle";
  if (kelvin < 3000) return "Tungsten";
  if (kelvin < 3500) return "Halogen";
  if (kelvin < 4500) return "Fluorescent";
  if (kelvin < 5200) return "Horizon";
  if (kelvin < 6000) return "Daylight";
  if (kelvin < 7000) return "Overcast";
  if (kelvin < 9000) return "Shade";
  return "Blue Sky";
}

function contrastRatioToStops(ratio: number): number {
  return Math.log2(ratio);
}

function contrastRatioLabel(ratio: number): string {
  // Round to nearest common ratio
  const stops = contrastRatioToStops(ratio);
  const roundedStops = Math.round(stops * 2) / 2;
  const roundedRatio = Math.pow(2, roundedStops);
  return `${roundedRatio.toFixed(1)}:1`;
}

// ── Component ─────────────────────────────────────────────────────────────────
export default function LightMeter() {
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const { videoRef, isActive, error, startCamera, stopCamera, getImageData } =
    useCamera({ facingMode });

  const histogramCanvasRef = useRef<HTMLCanvasElement>(null);
  const falseColorCanvasRef = useRef<HTMLCanvasElement>(null);
  const [lightData, setLightData] = useState<StableLightData | null>(null);
  const [frozen, setFrozen] = useState(false);
  const [falseColor, setFalseColor] = useState(false);

  // EMA smoothers — created once, persist across renders
  const evEMA = useRef(makeEMA(0.08));
  const kelvinEMA = useRef(makeEMA(0.05));
  const p5EMA = useRef(makeEMA(0.06));
  const p95EMA = useRef(makeEMA(0.06));
  const brightnessEMA = useRef(makeEMA(0.1));

  // Throttle display updates to every 500ms
  const lastUpdateRef = useRef(0);

  const drawFalseColor = useCallback((imgData: ImageData) => {
    const canvas = falseColorCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = imgData.width, h = imgData.height;
    canvas.width = w;
    canvas.height = h;
    const out = ctx.createImageData(w, h);
    for (let i = 0; i < imgData.data.length; i += 4) {
      const r = imgData.data[i], g = imgData.data[i + 1], b = imgData.data[i + 2];
      const lum = Math.round(0.2126 * r + 0.7152 * g + 0.0722 * b);
      const fc = getARRIFalseColor(lum);
      if (fc) {
        out.data[i] = fc[0]; out.data[i + 1] = fc[1]; out.data[i + 2] = fc[2]; out.data[i + 3] = 210;
      } else {
        // Transparent — show original image through
        out.data[i] = r; out.data[i + 1] = g; out.data[i + 2] = b; out.data[i + 3] = 255;
      }
    }
    ctx.putImageData(out, 0, 0);
  }, []);

  const drawHistogram = useCallback((histogram: number[]) => {
    const canvas = histogramCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const w = canvas.width, h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    const max = Math.max(...histogram);
    if (max === 0) return;
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.fillRect(0, 0, w, h);
    const barWidth = w / 256;
    for (let i = 0; i < 256; i++) {
      const barHeight = (histogram[i] / max) * h;
      const brightness = i / 255;
      ctx.fillStyle = `rgba(${Math.round(brightness * 100 + 155)},${Math.round(brightness * 200 + 55)},${Math.round(brightness * 50 + 100)},0.8)`;
      ctx.fillRect(i * barWidth, h - barHeight, barWidth + 0.5, barHeight);
    }
    ctx.strokeStyle = "rgba(255,255,255,0.15)";
    ctx.lineWidth = 0.5;
    for (let i = 1; i < 5; i++) {
      const x = (w / 5) * i;
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke();
    }
  }, []);

  useEffect(() => {
    if (!isActive || frozen) return;
    let animId: number;
    let frameCount = 0;

    const analyze = () => {
      frameCount++;
      if (frameCount % 3 === 0) {
        const imgData = getImageData();
        if (imgData) {
          const raw = analyzeFrame(imgData);

          // Smooth all values with EMA
          const smoothEV = evEMA.current(raw.ev);
          const smoothKelvin = kelvinEMA.current(raw.kelvin);
          const smoothP5 = p5EMA.current(raw.p5);
          const smoothP95 = p95EMA.current(raw.p95);
          const smoothBrightness = brightnessEMA.current(raw.avgBrightness);

          // Contrast ratio from 5th/95th percentile
          const effectiveMin = Math.max(1, smoothP5);
          const rawRatio = smoothP95 / effectiveMin;
          const contrastRatio = Math.max(1, Math.min(64, rawRatio));
          const contrastStops = Math.round(contrastRatioToStops(contrastRatio) * 2) / 2;

          // Throttle display to 500ms
          const now = Date.now();
          if (now - lastUpdateRef.current >= 500) {
            lastUpdateRef.current = now;
            setLightData({
              ev: Math.round(smoothEV * 2) / 2,
              avgBrightness: Math.round(smoothBrightness),
              contrastRatio,
              contrastStops,
              kelvin: Math.round(smoothKelvin / 50) * 50, // round to nearest 50K
              histogram: raw.histogram,
            });
            drawHistogram(raw.histogram);
          }

          if (falseColor) drawFalseColor(imgData);
        }
      }
      animId = requestAnimationFrame(analyze);
    };
    animId = requestAnimationFrame(analyze);
    return () => cancelAnimationFrame(animId);
  }, [isActive, frozen, falseColor, getImageData, drawFalseColor, drawHistogram]);

  // When facingMode changes and camera is active, restart
  const handleFlipCamera = useCallback(async () => {
    if (isActive) stopCamera();
    setFacingMode((m) => (m === "environment" ? "user" : "environment"));
  }, [isActive, stopCamera]);

  // Auto-restart after flip
  useEffect(() => {
    if (!isActive && facingMode) {
      // Don't auto-start on mount — only after a flip
    }
  }, [facingMode]);

  const kelvinPercent = lightData
    ? Math.min(100, Math.max(0, ((lightData.kelvin - 1800) / (10000 - 1800)) * 100))
    : 50;

  return (
    <div className="flex flex-col h-full bg-background">
      {/* ── Scrollable data area ── */}
      <div className="flex-1 overflow-y-auto">

        {/* Camera preview */}
        <div className="relative bg-black overflow-hidden" style={{ minHeight: "180px", height: "28vh" }}>
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className="absolute inset-0 w-full h-full object-cover"
            style={{ display: isActive ? "block" : "none" }}
          />
          {!isActive && (
            <div className="flex flex-col items-center justify-center h-full gap-2">
              <Gauge size={32} className="text-muted-foreground/30" />
              <p className="text-xs text-muted-foreground text-center px-4">
                {error || "Start camera to analyze light"}
              </p>
            </div>
          )}

          {/* ARRI False color overlay */}
          {falseColor && isActive && (
            <canvas
              ref={falseColorCanvasRef}
              className="absolute inset-0 w-full h-full pointer-events-none"
              style={{ zIndex: 3, objectFit: "cover" }}
            />
          )}

          {/* ARRI False color legend */}
          {falseColor && isActive && (
            <div className="absolute bottom-2 left-2 right-2 z-10 flex gap-1 justify-center flex-wrap">
              {[
                { color: "#6400b4", label: "Crushed" },
                { color: "#003cdc", label: "Shadows" },
                { color: "#00c850", label: "18% Grey" },
                { color: "#dc64b4", label: "Skin" },
                { color: "#f0dc00", label: "Near Clip" },
                { color: "#ff1e1e", label: "Clipped" },
              ].map((item) => (
                <div key={item.label} className="flex items-center gap-0.5 bg-black/60 rounded px-1 py-0.5">
                  <div className="w-2 h-2 rounded-sm flex-shrink-0" style={{ backgroundColor: item.color }} />
                  <span className="text-[8px] text-white/90 font-mono">{item.label}</span>
                </div>
              ))}
            </div>
          )}

          {/* Status badges */}
          {frozen && isActive && (
            <div className="absolute top-2 left-2 bg-amber-500/90 text-black text-[10px] font-bold px-2 py-0.5 rounded-full z-10">
              FROZEN
            </div>
          )}
          {falseColor && isActive && (
            <div className="absolute top-2 right-2 bg-primary/90 text-primary-foreground text-[10px] font-bold px-2 py-0.5 rounded-full z-10">
              ARRI FALSE COLOR
            </div>
          )}
          {isActive && (
            <div className="absolute top-2 left-2 bg-black/50 text-white text-[10px] px-2 py-0.5 rounded-full z-10" style={{ display: frozen ? 'none' : 'block' }}>
              {facingMode === "user" ? "Front Camera" : "Rear Camera"}
            </div>
          )}
        </div>

        {/* Metrics */}
        <div className="p-4 space-y-4 pb-2">
          {/* EV and Contrast */}
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-card rounded-xl p-4 border border-border">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
                Exposure Value
              </p>
              <p className="text-3xl font-mono font-bold text-foreground">
                {lightData ? `EV ${lightData.ev > 0 ? "+" : ""}${lightData.ev.toFixed(1)}` : "---"}
              </p>
              <p className="text-[10px] text-muted-foreground mt-1">
                Avg: {lightData ? `${lightData.avgBrightness}/255` : "---"}
              </p>
            </div>

            <div className="bg-card rounded-xl p-4 border border-border">
              <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-1">
                Contrast Ratio
              </p>
              <p className="text-2xl font-mono font-bold text-foreground">
                {lightData ? contrastRatioLabel(lightData.contrastRatio) : "---"}
              </p>
              <p className="text-[10px] text-muted-foreground mt-1">
                {lightData
                  ? `${lightData.contrastStops >= 0 ? "+" : ""}${lightData.contrastStops.toFixed(1)} stops`
                  : "Key:Fill ratio"}
              </p>
            </div>
          </div>

          {/* Contrast ratio context */}
          {lightData && (
            <div className="bg-card/50 rounded-lg px-3 py-2 border border-border text-[10px] text-muted-foreground">
              {lightData.contrastStops < 1 && "1:1 — Flat, even lighting (news/interview)"}
              {lightData.contrastStops >= 1 && lightData.contrastStops < 2 && "2:1 — Low contrast, soft and natural"}
              {lightData.contrastStops >= 2 && lightData.contrastStops < 3 && "4:1 — Moderate contrast, standard drama"}
              {lightData.contrastStops >= 3 && lightData.contrastStops < 4 && "8:1 — High contrast, noir / thriller"}
              {lightData.contrastStops >= 4 && lightData.contrastStops < 5 && "16:1 — Very high contrast, extreme drama"}
              {lightData.contrastStops >= 5 && "32:1+ — Extreme contrast"}
            </div>
          )}

          {/* Histogram */}
          <div className="bg-card rounded-xl p-4 border border-border">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">
              Histogram
            </p>
            <canvas
              ref={histogramCanvasRef}
              width={320}
              height={80}
              className="w-full h-20 rounded-lg"
            />
            <div className="flex justify-between mt-1">
              <span className="text-[9px] text-muted-foreground">Shadows</span>
              <span className="text-[9px] text-muted-foreground">Midtones</span>
              <span className="text-[9px] text-muted-foreground">Highlights</span>
            </div>
          </div>

          {/* Color Temperature */}
          <div className="bg-card rounded-xl p-4 border border-border">
            <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-2">
              Color Temperature
            </p>
            <div className="flex items-center gap-3 mb-3">
              <div
                className="w-10 h-10 rounded-full border-2 border-border flex-shrink-0"
                style={{
                  backgroundColor: lightData
                    ? getKelvinColor(lightData.kelvin)
                    : "#fff8f0",
                }}
              />
              <div>
                <p className="text-2xl font-mono font-bold">
                  {lightData ? `${lightData.kelvin.toLocaleString()}K` : "---"}
                </p>
                <p className="text-xs text-muted-foreground">
                  {lightData ? getKelvinLabel(lightData.kelvin) : "---"}
                </p>
              </div>
            </div>

            {/* Kelvin scale */}
            <div className="relative h-6 rounded-full overflow-hidden">
              <div
                className="absolute inset-0 rounded-full"
                style={{
                  background:
                    "linear-gradient(to right, #ff8a00, #ffb347, #ffc87c, #ffddb0, #fff4e5, #fff8f0, #f0f4ff, #dde6ff, #c0d4ff)",
                }}
              />
              {lightData && (
                <motion.div
                  className="absolute top-0 w-0.5 h-full bg-white shadow-lg"
                  style={{ left: `${kelvinPercent}%` }}
                  animate={{ left: `${kelvinPercent}%` }}
                  transition={{ type: "spring", stiffness: 80, damping: 20 }}
                />
              )}
            </div>
            <div className="flex justify-between mt-1">
              <span className="text-[9px] text-muted-foreground">1800K</span>
              <span className="text-[9px] text-muted-foreground">5600K</span>
              <span className="text-[9px] text-muted-foreground">10000K</span>
            </div>

            {/* Reference points */}
            <div className="flex flex-wrap gap-1.5 mt-3">
              {KELVIN_REFERENCES.filter((_, i) => i % 2 === 0).map((ref) => (
                <div
                  key={ref.kelvin}
                  className="flex items-center gap-1 bg-secondary/50 rounded-full px-2 py-0.5"
                >
                  <div
                    className="w-2 h-2 rounded-full"
                    style={{ backgroundColor: ref.color }}
                  />
                  <span className="text-[9px] text-muted-foreground">
                    {ref.label} {ref.kelvin}K
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* ── Bottom control tray ── */}
      <div className="flex-shrink-0 border-t border-border bg-card/90 backdrop-blur-sm px-4 py-3">
        {!isActive ? (
          <Button
            onClick={startCamera}
            className="w-full h-12 text-sm font-medium gap-2"
          >
            <Camera size={18} />
            Start Camera
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="icon"
              className="h-12 w-12"
              onClick={handleFlipCamera}
              title="Flip camera"
            >
              <FlipHorizontal size={16} />
            </Button>
            <Button
              variant="outline"
              className="flex-1 h-12 gap-2 text-sm"
              onClick={() => setFrozen((f) => !f)}
            >
              {frozen ? <><Play size={16} />Resume</> : <><Pause size={16} />Freeze</>}
            </Button>
            <Button
              variant={falseColor ? "default" : "outline"}
              className="flex-1 h-12 gap-2 text-sm"
              onClick={() => setFalseColor((f) => !f)}
              title="Toggle ARRI false color exposure overlay"
            >
              <Layers size={16} />
              {falseColor ? "FC ON" : "False Color"}
            </Button>
            <Button
              variant="outline"
              size="icon"
              className="h-12 w-12 text-destructive border-destructive/40 hover:bg-destructive/10"
              onClick={() => { stopCamera(); setFrozen(false); setFalseColor(false); }}
            >
              <CameraOff size={16} />
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}