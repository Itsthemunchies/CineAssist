typescript
import { useState, useRef, useEffect, useCallback } from "react";
import { useCamera } from "@/hooks/useCamera";
import { usePreferences } from "@/contexts/PreferencesContext";
import {
  FOCAL_LENGTHS,
  SENSOR_FORMATS,
  ASPECT_RATIOS,
  TITLE_SAFE,
  ACTION_SAFE,
  COMPOSITION_GUIDES,
  type CompositionGuideId,
} from "@/lib/filmmaker-constants";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Camera,
  CameraOff,
  Download,
  Eye,
  EyeOff,
  FlipHorizontal,
  LayoutGrid,
} from "lucide-react";
import { toast } from "sonner";

/**
 * Focal length zoom calculation:
 * A phone camera typically has a ~26mm equivalent focal length (full frame equiv).
 * To simulate a given focal length on a given sensor, we compute:
 *   effectiveFocalLength = focalLength * sensorCropFactor
 *   zoomFactor = effectiveFocalLength / phoneFocalLengthEquiv
 */
const PHONE_EQUIV_FL = 26;

const PHI = 1.61803398875;

/** Draw a single composition guide onto ctx within the overlay rect (ox,oy,overlayW,overlayH) */
function drawCompositionGuide(
  ctx: CanvasRenderingContext2D,
  guide: CompositionGuideId,
  ox: number,
  oy: number,
  overlayW: number,
  overlayH: number
) {
  ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
  ctx.lineWidth = 0.8;
  ctx.setLineDash([]);

  switch (guide) {
    case "rule-of-thirds": {
      for (let i = 1; i <= 2; i++) {
        const x = ox + (overlayW / 3) * i;
        ctx.beginPath(); ctx.moveTo(x, oy); ctx.lineTo(x, oy + overlayH); ctx.stroke();
        const y = oy + (overlayH / 3) * i;
        ctx.beginPath(); ctx.moveTo(ox, y); ctx.lineTo(ox + overlayW, y); ctx.stroke();
      }
      break;
    }
    case "golden-ratio": {
      // Vertical lines at 1/phi and 1-1/phi
      const gx1 = ox + overlayW / PHI;
      const gx2 = ox + overlayW - overlayW / PHI;
      const gy1 = oy + overlayH / PHI;
      const gy2 = oy + overlayH - overlayH / PHI;
      ctx.strokeStyle = "rgba(255, 215, 0, 0.30)";
      [gx1, gx2].forEach((x) => {
        ctx.beginPath(); ctx.moveTo(x, oy); ctx.lineTo(x, oy + overlayH); ctx.stroke();
      });
      [gy1, gy2].forEach((y) => {
        ctx.beginPath(); ctx.moveTo(ox, y); ctx.lineTo(ox + overlayW, y); ctx.stroke();
      });
      break;
    }
    case "phi-grid": {
      // Fibonacci-style spiral grid (simplified: nested golden rectangles)
      ctx.strokeStyle = "rgba(255, 215, 0, 0.28)";
      const drawGoldenRect = (x: number, y: number, w: number, h: number, depth: number) => {
        if (depth <= 0 || w < 10 || h < 10) return;
        ctx.strokeRect(x, y, w, h);
        if (w > h) {
          const sq = h;
          drawGoldenRect(x + sq, y, w - sq, h, depth - 1);
        } else {
          const sq = w;
          drawGoldenRect(x, y + sq, w, h - sq, depth - 1);
        }
      };
      drawGoldenRect(ox, oy, overlayW, overlayH, 5);
      break;
    }
    case "diagonal": {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
      // Main diagonals
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + overlayW, oy + overlayH); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ox + overlayW, oy); ctx.lineTo(ox, oy + overlayH); ctx.stroke();
      break;
    }
    case "triangle": {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
      // Two triangles from corners to midpoints
      const mx = ox + overlayW / 2;
      ctx.beginPath(); ctx.moveTo(ox, oy + overlayH); ctx.lineTo(mx, oy); ctx.lineTo(ox + overlayW, oy + overlayH); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ox, oy); ctx.lineTo(ox + overlayW, oy + overlayH); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ox + overlayW, oy); ctx.lineTo(ox, oy + overlayH); ctx.stroke();
      break;
    }
    case "center-cross": {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.22)";
      const cx = ox + overlayW / 2;
      const cy = oy + overlayH / 2;
      ctx.beginPath(); ctx.moveTo(cx, oy); ctx.lineTo(cx, oy + overlayH); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(ox, cy); ctx.lineTo(ox + overlayW, cy); ctx.stroke();
      // Circle at center
      ctx.beginPath();
      ctx.arc(cx, cy, Math.min(overlayW, overlayH) * 0.08, 0, Math.PI * 2);
      ctx.stroke();
      break;
    }
  }
}

export default function Viewfinder() {
  const { prefs, updatePrefs } = usePreferences();
  const [facingMode, setFacingMode] = useState<"environment" | "user">("environment");
  const { videoRef, isActive, error, startCamera, stopCamera, captureFrame } =
    useCamera({ facingMode });

  const handleFlipCamera = useCallback(() => {
    if (isActive) stopCamera();
    setFacingMode((m) => (m === "environment" ? "user" : "environment"));
  }, [isActive, stopCamera]);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const [focalLength, setFocalLength] = useState(
    FOCAL_LENGTHS.includes(prefs.defaultLens as any) ? prefs.defaultLens : FOCAL_LENGTHS[0]
  );
  const [sensorName, setSensorName] = useState(prefs.defaultSensor);
  const [aspectRatioName, setAspectRatioName] = useState(prefs.defaultAspectRatio);
  const [showSafeAreas, setShowSafeAreas] = useState(false);
  const [compositionGuide, setCompositionGuide] = useState<CompositionGuideId | null>(null);
  const [showGuideMenu, setShowGuideMenu] = useState(false);
  const [isLandscape, setIsLandscape] = useState(window.innerWidth > window.innerHeight);

  const sensor = SENSOR_FORMATS.find((s) => s.name === sensorName) || SENSOR_FORMATS[1];
  const aspectRatio = ASPECT_RATIOS.find((a) => a.name === aspectRatioName) || ASPECT_RATIOS[0];

  useEffect(() => {
    const handleResize = () => setIsLandscape(window.innerWidth > window.innerHeight);
    window.addEventListener("resize", handleResize);
    window.addEventListener("orientationchange", handleResize);
    return () => {
      window.removeEventListener("resize", handleResize);
      window.removeEventListener("orientationchange", handleResize);
    };
  }, []);

  useEffect(() => {
    setFocalLength(
      FOCAL_LENGTHS.includes(prefs.defaultLens as any) ? prefs.defaultLens : FOCAL_LENGTHS[0]
    );
    setSensorName(prefs.defaultSensor);
    setAspectRatioName(prefs.defaultAspectRatio);
  }, [prefs.defaultLens, prefs.defaultSensor, prefs.defaultAspectRatio]);

  useEffect(() => {
    const handler = () => handleScreenshot();
    window.addEventListener("cineassist:screenshot", handler);
    return () => window.removeEventListener("cineassist:screenshot", handler);
  }, []);

  useEffect(() => {
    updatePrefs({ defaultLens: focalLength, defaultSensor: sensorName, defaultAspectRatio: aspectRatioName });
  }, [focalLength, sensorName, aspectRatioName]);

  const effectiveFL = focalLength * sensor.cropFactor;
  const zoomFactor = effectiveFL / PHONE_EQUIV_FL;
  const videoScale = Math.max(1, zoomFactor);

  const drawOverlays = useCallback(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    const video = videoRef.current;
    if (!canvas || !container || !video || !isActive) return;

    const cw = container.clientWidth;
    const ch = container.clientHeight;
    if (cw === 0 || ch === 0) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = cw * dpr;
    canvas.height = ch * dpr;
    canvas.style.width = `${cw}px`;
    canvas.style.height = `${ch}px`;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);

    // Calculate aspect ratio overlay area
    const ar = aspectRatio.value;
    let overlayW: number, overlayH: number;
    if (cw / ch > ar) {
      overlayH = ch; overlayW = ch * ar;
    } else {
      overlayW = cw; overlayH = cw / ar;
    }
    const ox = (cw - overlayW) / 2;
    const oy = (ch - overlayH) / 2;

    // Letterbox/pillarbox
    ctx.fillStyle = "rgba(0, 0, 0, 0.65)";
    if (ox > 0.5) { ctx.fillRect(0, 0, ox, ch); ctx.fillRect(cw - ox, 0, ox, ch); }
    if (oy > 0.5) { ctx.fillRect(0, 0, cw, oy); ctx.fillRect(0, ch - oy, cw, oy); }

    // Aspect ratio border
    ctx.strokeStyle = "rgba(255, 255, 255, 0.5)";
    ctx.lineWidth = 1;
    ctx.strokeRect(ox, oy, overlayW, overlayH);

    // Safe areas
    if (showSafeAreas) {
      const asInsetX = overlayW * ACTION_SAFE;
      const asInsetY = overlayH * ACTION_SAFE;
      ctx.strokeStyle = "rgba(0, 162, 255, 0.45)";
      ctx.lineWidth = 1;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(ox + asInsetX, oy + asInsetY, overlayW - 2 * asInsetX, overlayH - 2 * asInsetY);

      const tsInsetX = overlayW * TITLE_SAFE;
      const tsInsetY = overlayH * TITLE_SAFE;
      ctx.strokeStyle = "rgba(255, 200, 0, 0.45)";
      ctx.strokeRect(ox + tsInsetX, oy + tsInsetY, overlayW - 2 * tsInsetX, overlayH - 2 * tsInsetY);
      ctx.setLineDash([]);
    }

    // Composition guide
    if (compositionGuide) {
      drawCompositionGuide(ctx, compositionGuide, ox, oy, overlayW, overlayH);
    }

    // Crosshair
    const ccx = cw / 2, ccy = ch / 2;
    ctx.strokeStyle = "rgba(255, 255, 255, 0.25)";
    ctx.lineWidth = 0.5;
    ctx.beginPath();
    ctx.moveTo(ccx - 14, ccy); ctx.lineTo(ccx + 14, ccy);
    ctx.moveTo(ccx, ccy - 14); ctx.lineTo(ccx, ccy + 14);
    ctx.stroke();

    // Info labels
    ctx.fillStyle = "rgba(255, 255, 255, 0.65)";
    ctx.font = "11px Inter, system-ui, sans-serif";
    ctx.textAlign = "left";
    ctx.fillText(`${focalLength}mm  ${sensorName}  (${videoScale.toFixed(1)}x)`, ox + 8, oy + 16);
    ctx.textAlign = "right";
    ctx.fillText(aspectRatioName, ox + overlayW - 8, oy + 16);

    if (showSafeAreas) {
      ctx.fillStyle = "rgba(0, 162, 255, 0.5)";
      ctx.font = "9px Inter, system-ui, sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("ACTION SAFE", ox + overlayW * ACTION_SAFE + 4, oy + overlayH * ACTION_SAFE + 12);
      ctx.fillStyle = "rgba(255, 200, 0, 0.5)";
      ctx.fillText("TITLE SAFE", ox + overlayW * TITLE_SAFE + 4, oy + overlayH * TITLE_SAFE + 12);
    }

    if (compositionGuide) {
      const guideLabel = COMPOSITION_GUIDES.find((g) => g.id === compositionGuide)?.label ?? "";
      ctx.fillStyle = "rgba(255, 255, 255, 0.45)";
      ctx.font = "9px Inter, system-ui, sans-serif";
      ctx.textAlign = "center";
      ctx.fillText(guideLabel, ox + overlayW / 2, oy + overlayH - 8);
    }
  }, [
    isActive, aspectRatio, focalLength, sensorName, aspectRatioName,
    showSafeAreas, compositionGuide, videoScale,
  ]);

  useEffect(() => {
    if (!isActive) return;
    let animId: number;
    const loop = () => { drawOverlays(); animId = requestAnimationFrame(loop); };
    animId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(animId);
  }, [isActive, drawOverlays]);

  const handleScreenshot = useCallback(() => {
    const dataUrl = captureFrame();
    if (!dataUrl) { toast.error("No camera feed to capture"); return; }
    const link = document.createElement("a");
    link.download = `cineassist_${focalLength}mm_${sensorName}_${Date.now()}.jpg`;
    link.href = dataUrl;
    link.click();
    toast.success("Frame captured and saved!");
  }, [captureFrame, focalLength, sensorName]);

  return (
    <div className="flex flex-col h-full bg-black">
      {/* Camera View */}
      <div ref={containerRef} className="relative flex-1 bg-black overflow-hidden">
        <video
          ref={videoRef}
          autoPlay playsInline muted
          className="absolute w-full h-full object-cover"
          style={{
            transform: isActive ? `scale(${videoScale})` : "none",
            transformOrigin: "center center",
            visibility: isActive ? "visible" : "hidden",
            top: 0, left: 0,
          }}
        />
        {isActive && (
          <canvas
            ref={canvasRef}
            className="absolute inset-0 pointer-events-none"
            style={{ zIndex: 2, width: "100%", height: "100%" }}
          />
        )}
        {!isActive && (
          <div className="flex flex-col items-center justify-center h-full gap-4">
            <Camera size={48} className="text-muted-foreground/30" />
            <p className="text-sm text-muted-foreground text-center px-4">
              {error || "Tap Start Camera to begin"}
            </p>
            <Button onClick={startCamera} variant="outline" size="sm">
              <Camera size={14} className="mr-2" />
              Start Camera
            </Button>
          </div>
        )}
        {isActive && (
          <div className="absolute top-3 left-1/2 -translate-x-1/2 z-10 bg-black/60 backdrop-blur-sm rounded-full px-3 py-1">
            <span className="text-xs font-mono text-white/80">
              {focalLength}mm · {sensorName} · {videoScale.toFixed(1)}x
            </span>
          </div>
        )}
      </div>

      {/* Controls */}
      <div className={`flex-shrink-0 bg-card/95 backdrop-blur-sm border-t border-border ${isLandscape ? "py-1" : ""}`}>
        {/* Lens selector */}
        <div className="flex items-center gap-1 px-3 py-1.5 overflow-x-auto scrollbar-hide">
          {FOCAL_LENGTHS.map((fl) => (
            <button
              key={fl}
              onClick={() => setFocalLength(fl)}
              className={`shrink-0 px-2.5 py-1 rounded-full text-xs font-medium transition-all ${
                focalLength === fl
                  ? "bg-primary text-primary-foreground shadow-md shadow-primary/30"
                  : "bg-secondary text-secondary-foreground hover:bg-accent"
              }`}
            >
              {fl}mm
            </button>
          ))}
        </div>

        {/* Sensor, Aspect Ratio, and action buttons */}
        <div className="flex items-center gap-2 px-3 py-1.5 border-t border-border/50">
          <Select value={sensorName} onValueChange={setSensorName}>
            <SelectTrigger className="h-8 text-xs flex-1 bg-secondary border-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {SENSOR_FORMATS.map((s) => (
                <SelectItem key={s.name} value={s.name}>{s.name} ({s.cropFactor}x)</SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select value={aspectRatioName} onValueChange={setAspectRatioName}>
            <SelectTrigger className="h-8 text-xs flex-1 bg-secondary border-0">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {ASPECT_RATIOS.map((a) => (
                <SelectItem key={a.name} value={a.name}>{a.name}</SelectItem>
              ))}
            </SelectContent>
          </Select>

          {/* Composition guide picker */}
          <div className="relative">
            <Button
              variant={compositionGuide ? "default" : "ghost"}
              size="icon"
              className="h-8 w-8 shrink-0"
              onClick={() => setShowGuideMenu((v) => !v)}
              title="Composition guides"
            >
              <LayoutGrid size={14} />
            </Button>
            {showGuideMenu && (
              <div className="absolute bottom-full right-0 mb-1 bg-card border border-border rounded-xl shadow-xl z-50 min-w-[160px] py-1">
                <button
                  className={`w-full text-left px-3 py-1.5 text-xs hover:bg-accent transition-colors ${!compositionGuide ? "text-primary font-semibold" : ""}`}
                  onClick={() => { setCompositionGuide(null); setShowGuideMenu(false); }}
                >
                  None
                </button>
                {COMPOSITION_GUIDES.map((g) => (
                  <button
                    key={g.id}
                    className={`w-full text-left px-3 py-1.5 text-xs hover:bg-accent transition-colors ${compositionGuide === g.id ? "text-primary font-semibold" : ""}`}
                    onClick={() => { setCompositionGuide(g.id as CompositionGuideId); setShowGuideMenu(false); }}
                  >
                    {g.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          <Button
            variant={showSafeAreas ? "default" : "ghost"}
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={() => setShowSafeAreas(!showSafeAreas)}
            title="Safe areas"
          >
            {showSafeAreas ? <Eye size={14} /> : <EyeOff size={14} />}
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={handleScreenshot}
            disabled={!isActive}
            title="Screenshot"
          >
            <Download size={14} />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={handleFlipCamera}
            title="Flip camera (front/rear)"
          >
            <FlipHorizontal size={14} />
          </Button>

          <Button
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={isActive ? stopCamera : startCamera}
            title={isActive ? "Stop camera" : "Start camera"}
          >
            {isActive ? <CameraOff size={14} className="text-destructive" /> : <Camera size={14} />}
          </Button>
        </div>
      </div>
    </div>
  );
}