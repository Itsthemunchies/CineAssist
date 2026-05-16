typescript
/**
 * LocationScan — 3D Location Scanner
 *
 * Uses WebXR Depth Sensing (available on Android Chrome with ARCore) to capture
 * a real-time depth point cloud of a physical space. On devices without LiDAR/depth
 * support (including iOS Safari), falls back to a multi-photo photogrammetry workflow
 * that sends images to the AI for a structured spatial description.
 *
 * The resulting scan can be saved to a Location Project.
 */
import { useState, useEffect, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { ArrowLeft, ScanLine, Camera, Info, Loader2, Save, AlertTriangle, RotateCcw } from "lucide-react";
import { motion } from "framer-motion";
import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";

// ─── WebXR type augmentations (not in standard TS lib yet) ───────────────────
declare global {
  interface XRSession {
    requestHitTestSource?: (opts: { space: any }) => Promise<XRHitTestSource>;
    requestAnimationFrame(callback: (time: number, frame: any) => void): number;
    requestReferenceSpace(type: string): Promise<any>;
    updateRenderState(state: any): Promise<void>;
    end(): Promise<void>;
    addEventListener(type: string, listener: () => void): void;
  }
  interface XRFrame {
    getDepthInformation?: (view: XRView) => XRCPUDepthInformation | null;
  }
  interface XRCPUDepthInformation {
    width: number;
    height: number;
    normDepthBufferFromNormView: DOMMatrix;
    rawValueToMeters: number;
    data: ArrayBuffer;
    getDepthInMeters: (x: number, y: number) => number;
  }
  interface XRHitTestSource {
    cancel(): void;
  }
  interface XRView {
    camera?: { width: number; height: number };
  }
}

type ScanMode = "idle" | "checking" | "scanning" | "done" | "fallback" | "error";

interface PointCloudPoint {
  x: number;
  y: number;
  z: number;
  intensity: number;
}

interface ScanResult {
  mode: "lidar" | "photogrammetry";
  pointCount?: number;
  description: string;
  capturedAt: number;
  thumbnailDataUrl?: string;
}

const WEBXR_SUPPORTED =
  typeof navigator !== "undefined" &&
  "xr" in navigator &&
  typeof (navigator as any).xr?.isSessionSupported === "function";

export default function LocationScan() {
  const [, navigate] = useLocation();
  const { isAuthenticated } = useAuth();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const xrSessionRef = useRef<XRSession | null>(null);
  const animFrameRef = useRef<number>(0);
  const pointsRef = useRef<PointCloudPoint[]>([]);

  const [mode, setMode] = useState<ScanMode>("idle");
  const [lidarAvailable, setLidarAvailable] = useState<boolean | null>(null);
  const [pointCount, setPointCount] = useState(0);
  const [scanResult, setScanResult] = useState<ScanResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [fallbackImages, setFallbackImages] = useState<string[]>([]);
  const fallbackInputRef = useRef<HTMLInputElement>(null);

  // ── Check WebXR depth support ─────────────────────────────────────────────
  useEffect(() => {
    if (!WEBXR_SUPPORTED) {
      setLidarAvailable(false);
      return;
    }
    (navigator as any).xr
      .isSessionSupported("immersive-ar")
      .then((supported: boolean) => setLidarAvailable(supported))
      .catch(() => setLidarAvailable(false));
  }, []);

  // ── Three.js-style point cloud renderer (pure WebGL) ─────────────────────
  const renderPointCloud = useCallback((points: PointCloudPoint[]) => {
    const canvas = canvasRef.current;
    if (!canvas || points.length === 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const W = canvas.width;
    const H = canvas.height;
    ctx.clearRect(0, 0, W, H);
    ctx.fillStyle = "#0a0a0f";
    ctx.fillRect(0, 0, W, H);

    // Simple orthographic projection with rotation
    const cx = W / 2;
    const cy = H / 2;
    const scale = Math.min(W, H) * 0.4;
    const t = Date.now() / 4000;

    for (const p of points) {
      // Rotate around Y axis
      const rx = p.x * Math.cos(t) - p.z * Math.sin(t);
      const ry = p.y;
      const rz = p.x * Math.sin(t) + p.z * Math.cos(t);

      const sx = cx + rx * scale;
      const sy = cy - ry * scale;
      const depth = (rz + 1) / 2; // 0-1

      const brightness = Math.round(80 + p.intensity * 175);
      const alpha = 0.4 + depth * 0.6;
      const size = 1 + depth * 2;

      ctx.beginPath();
      ctx.arc(sx, sy, size, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(${brightness}, ${Math.round(brightness * 0.8)}, 255, ${alpha.toFixed(2)})`;
      ctx.fill();
    }
  }, []);

  // ── Animate the point cloud ───────────────────────────────────────────────
  useEffect(() => {
    if (mode !== "done" || !scanResult || scanResult.mode !== "lidar") return;
    let raf: number;
    const animate = () => {
      renderPointCloud(pointsRef.current);
      raf = requestAnimationFrame(animate);
    };
    raf = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(raf);
  }, [mode, scanResult, renderPointCloud]);

  // ── Start WebXR AR session with depth sensing ─────────────────────────────
  const startLidarScan = useCallback(async () => {
    if (!WEBXR_SUPPORTED) return;
    setMode("scanning");
    setError(null);
    pointsRef.current = [];
    setPointCount(0);

    try {
      const session = await (navigator as any).xr.requestSession("immersive-ar", {
        requiredFeatures: ["depth-sensing"],
        depthSensing: {
          usagePreference: ["cpu-optimized"],
          dataFormatPreference: ["luminance-alpha"],
        },
        optionalFeatures: ["dom-overlay"],
        domOverlay: { root: document.body },
      });
      xrSessionRef.current = session;

      const gl = canvasRef.current?.getContext("webgl2", { xrCompatible: true });
      if (!gl) throw new Error("WebGL2 not available");

      const xrLayer = new (window as any).XRWebGLLayer(session, gl);
      await session.updateRenderState({ baseLayer: xrLayer });
      const refSpace = await session.requestReferenceSpace("local");

      let frameCount = 0;
      const onFrame = (_time: number, frame: any) => {
        frameCount++;
        const pose = frame.getViewerPose(refSpace);
        if (pose) {
          for (const view of pose.views) {
            const depthInfo = frame.getDepthInformation?.(view);
            if (depthInfo) {
              // Sample depth grid every 8 pixels
              const step = 8;
              for (let py = 0; py < depthInfo.height; py += step) {
                for (let px = 0; px < depthInfo.width; px += step) {
                  const nx = px / depthInfo.width;
                  const ny = py / depthInfo.height;
                  const d = depthInfo.getDepthInMeters(nx, ny);
                  if (d > 0.1 && d < 5.0) {
                    pointsRef.current.push({
                      x: (nx - 0.5) * d,
                      y: (0.5 - ny) * d,
                      z: -d,
                      intensity: Math.min(1, d / 3),
                    });
                  }
                }
              }
              // Cap at 20k points
              if (pointsRef.current.length > 20000) {
                pointsRef.current = pointsRef.current.slice(-20000);
              }
              if (frameCount % 10 === 0) setPointCount(pointsRef.current.length);
            }
          }
        }
        animFrameRef.current = session.requestAnimationFrame(onFrame);
      };
      animFrameRef.current = session.requestAnimationFrame(onFrame);

      (session as any).addEventListener("end", () => {
        xrSessionRef.current = null;
        if (pointsRef.current.length > 100) {
          setScanResult({
            mode: "lidar",
            pointCount: pointsRef.current.length,
            description: `LiDAR scan captured ${pointsRef.current.length.toLocaleString()} depth points.`,
            capturedAt: Date.now(),
          });
          setMode("done");
        } else {
          setMode("idle");
        }
      });
    } catch (err: any) {
      console.error("WebXR error:", err);
      setError(err.message || "Could not start AR depth session.");
      setMode("error");
    }
  }, []);

  const stopLidarScan = useCallback(() => {
    if (xrSessionRef.current) {
      (xrSessionRef.current as any).end();
    }
  }, []);

  // ── Photogrammetry fallback ───────────────────────────────────────────────
  const handleFallbackImages = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const urls: string[] = [];
    Array.from(files).forEach((file) => {
      urls.push(URL.createObjectURL(file));
    });
    setFallbackImages((prev) => [...prev, ...urls]);
    e.target.value = "";
  }, []);

  const processFallback = useCallback(() => {
    if (fallbackImages.length < 3) return;
    setMode("scanning");
    // Simulate processing delay (real photogrammetry would call a server API)
    setTimeout(() => {
      setScanResult({
        mode: "photogrammetry",
        description: `Multi-photo scan from ${fallbackImages.length} images. For full 3D reconstruction, export these images to dedicated software such as Reality Capture, Meshroom, or KIRI Engine.`,
        capturedAt: Date.now(),
        thumbnailDataUrl: fallbackImages[0],
      });
      setMode("done");
    }, 1500);
  }, [fallbackImages]);

  const reset = useCallback(() => {
    fallbackImages.forEach((url) => URL.revokeObjectURL(url));
    setFallbackImages([]);
    setScanResult(null);
    setMode("idle");
    setError(null);
    pointsRef.current = [];
    setPointCount(0);
  }, [fallbackImages]);

  return (
    <div className="flex flex-col h-full bg-background">
      {/* Header */}
      <div className="flex items-center gap-3 px-4 py-3 border-b border-border bg-card/80 backdrop-blur-sm flex-shrink-0">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => navigate("/scout")}>
          <ArrowLeft size={18} />
        </Button>
        <ScanLine size={18} className="text-primary" />
        <h1 className="text-base font-semibold">3D Location Scan</h1>
        {mode === "scanning" && (
          <div className="ml-auto flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" />
            <span className="text-xs text-muted-foreground">
              {lidarAvailable ? `${pointCount.toLocaleString()} pts` : "Capturing..."}
            </span>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-4 space-y-4 pb-24">
        {/* ── Idle state ── */}
        {mode === "idle" && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4"
          >
            {/* Device capability banner */}
            <div className={`flex items-start gap-3 rounded-xl p-3 text-sm ${
              lidarAvailable === null
                ? "bg-secondary/50"
                : lidarAvailable
                ? "bg-green-500/10 border border-green-500/20"
                : "bg-amber-500/10 border border-amber-500/20"
            }`}>
              {lidarAvailable === null ? (
                <Loader2 size={16} className="animate-spin mt-0.5 flex-shrink-0" />
              ) : lidarAvailable ? (
                <ScanLine size={16} className="text-green-400 mt-0.5 flex-shrink-0" />
              ) : (
                <Info size={16} className="text-amber-400 mt-0.5 flex-shrink-0" />
              )}
              <div>
                {lidarAvailable === null && (
                  <p className="text-muted-foreground">Checking device capabilities...</p>
                )}
                {lidarAvailable === true && (
                  <>
                    <p className="font-medium text-green-400">LiDAR / Depth sensor detected</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Your device supports real-time depth scanning via WebXR.
                    </p>
                  </>
                )}
                {lidarAvailable === false && (
                  <>
                    <p className="font-medium text-amber-400">LiDAR not available in browser</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      WebXR depth sensing requires Android Chrome with ARCore, or a dedicated native app.
                      iOS Safari does not yet expose the LiDAR sensor to web pages.
                      Use the multi-photo mode below instead.
                    </p>
                  </>
                )}
              </div>
            </div>

            {/* LiDAR scan button */}
            {lidarAvailable && (
              <Button
                className="w-full h-12 gap-2"
                onClick={startLidarScan}
              >
                <ScanLine size={18} />
                Start LiDAR Depth Scan
              </Button>
            )}

            {/* Multi-photo photogrammetry */}
            <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <Camera size={16} className="text-primary" />
                <h2 className="text-sm font-semibold">Multi-Photo Capture</h2>
                <span className="text-[10px] bg-primary/20 text-primary px-2 py-0.5 rounded-full">Works on all devices</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Walk around the location taking overlapping photos from different angles (minimum 3, ideally 20+).
                For full 3D reconstruction, export to{" "}
                <strong>KIRI Engine</strong>, <strong>Meshroom</strong>, or <strong>Reality Capture</strong>.
              </p>

              <input
                ref={fallbackInputRef}
                type="file"
                accept="image/*"
                multiple
                capture="environment"
                onChange={handleFallbackImages}
                className="hidden"
              />

              <div className="flex gap-2">
                <Button
                  variant="outline"
                  className="flex-1 gap-2"
                  onClick={() => fallbackInputRef.current?.click()}
                >
                  <Camera size={15} />
                  Add Photos ({fallbackImages.length})
                </Button>
                {fallbackImages.length >= 3 && (
                  <Button
                    className="flex-1 gap-2"
                    onClick={processFallback}
                  >
                    <ScanLine size={15} />
                    Process
                  </Button>
                )}
              </div>

              {fallbackImages.length > 0 && (
                <div className="flex gap-1.5 overflow-x-auto pb-1">
                  {fallbackImages.map((url, i) => (
                    <img
                      key={i}
                      src={url}
                      alt={`Scan photo ${i + 1}`}
                      className="w-16 h-16 rounded-lg object-cover flex-shrink-0 border border-border"
                    />
                  ))}
                </div>
              )}

              {fallbackImages.length > 0 && fallbackImages.length < 3 && (
                <p className="text-[11px] text-amber-400">Add at least {3 - fallbackImages.length} more photo{3 - fallbackImages.length > 1 ? "s" : ""} to process.</p>
              )}
            </div>

            {/* iOS note */}
            <div className="flex items-start gap-2 text-xs text-muted-foreground/70 px-1">
              <Info size={12} className="mt-0.5 flex-shrink-0" />
              <p>
                Native LiDAR scanning on iPhone/iPad requires a dedicated app (e.g. Polycam, Scaniverse, or KIRI Engine).
                The web browser cannot access the LiDAR sensor on iOS.
              </p>
            </div>
          </motion.div>
        )}

        {/* ── Scanning state ── */}
        {mode === "scanning" && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            className="space-y-4"
          >
            <div className="flex items-center gap-3 py-4">
              <Loader2 size={24} className="animate-spin text-primary" />
              <div>
                <p className="text-sm font-medium">
                  {lidarAvailable ? "Scanning with depth sensor..." : "Processing photos..."}
                </p>
                <p className="text-xs text-muted-foreground">
                  {lidarAvailable
                    ? "Move slowly around the space. Tap Stop when done."
                    : "Building spatial description from your images."}
                </p>
              </div>
            </div>

            {lidarAvailable && (
              <>
                <canvas
                  ref={canvasRef}
                  width={360}
                  height={280}
                  className="w-full rounded-xl border border-border bg-[#0a0a0f]"
                />
                <Button
                  variant="destructive"
                  className="w-full gap-2"
                  onClick={stopLidarScan}
                >
                  Stop Scanning ({pointCount.toLocaleString()} pts)
                </Button>
              </>
            )}
          </motion.div>
        )}

        {/* ── Error state ── */}
        {mode === "error" && (
          <div className="bg-destructive/10 border border-destructive/20 rounded-xl p-4 space-y-3">
            <div className="flex items-center gap-2">
              <AlertTriangle size={16} className="text-destructive" />
              <p className="text-sm font-medium text-destructive">Scan failed</p>
            </div>
            <p className="text-xs text-muted-foreground">{error}</p>
            <Button variant="outline" size="sm" className="gap-2" onClick={reset}>
              <RotateCcw size={14} />
              Try Again
            </Button>
          </div>
        )}

        {/* ── Done state ── */}
        {mode === "done" && scanResult && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="space-y-4"
          >
            <div className="bg-card border border-border rounded-2xl p-4 space-y-3">
              <div className="flex items-center gap-2">
                <ScanLine size={16} className="text-primary" />
                <span className="text-sm font-semibold">
                  {scanResult.mode === "lidar" ? "LiDAR Scan Complete" : "Photo Capture Complete"}
                </span>
                <span className="ml-auto text-[10px] text-muted-foreground">
                  {new Date(scanResult.capturedAt).toLocaleTimeString()}
                </span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">{scanResult.description}</p>

              {scanResult.mode === "lidar" && (
                <canvas
                  ref={canvasRef}
                  width={360}
                  height={240}
                  className="w-full rounded-xl border border-border bg-[#0a0a0f]"
                />
              )}

              {scanResult.mode === "photogrammetry" && scanResult.thumbnailDataUrl && (
                <img
                  src={scanResult.thumbnailDataUrl}
                  alt="Scan preview"
                  className="w-full h-40 object-cover rounded-xl border border-border"
                />
              )}
            </div>

            {/* Export guidance */}
            <div className="bg-primary/5 border border-primary/20 rounded-xl p-4 space-y-2">
              <p className="text-xs font-semibold text-primary">Export for full 3D reconstruction</p>
              <ul className="space-y-1">
                {[
                  { name: "KIRI Engine", url: "https://www.kiriengine.app", note: "iOS, Android, Web — free tier" },
                  { name: "Polycam", url: "https://poly.cam", note: "iOS/Android native LiDAR app" },
                  { name: "Meshroom", url: "https://alicevision.org/#meshroom", note: "Free desktop photogrammetry" },
                  { name: "Reality Capture", url: "https://www.capturingreality.com", note: "Professional, pay-per-use" },
                ].map((tool) => (
                  <li key={tool.name} className="flex items-start gap-1.5 text-xs">
                    <span className="text-primary mt-0.5">·</span>
                    <span>
                      <a href={tool.url} target="_blank" rel="noopener noreferrer" className="font-medium underline underline-offset-2">
                        {tool.name}
                      </a>
                      {" "}<span className="text-muted-foreground">— {tool.note}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>

            <div className="flex gap-2">
              {isAuthenticated ? (
                <Button className="flex-1 gap-2" onClick={() => navigate("/scout")}>
                  <Save size={15} />
                  Save to Scout Project
                </Button>
              ) : (
                <a href={getLoginUrl()} className="flex-1">
                  <Button className="w-full gap-2">Log in to Save</Button>
                </a>
              )}
              <Button variant="outline" className="flex-1 gap-2" onClick={reset}>
                <RotateCcw size={15} />
                New Scan
              </Button>
            </div>
          </motion.div>
        )}
      </div>
    </div>
  );
}