typescript
import { useState, useCallback, useRef } from "react";
import { usePreferences } from "@/contexts/PreferencesContext";
import { useAuth } from "@/_core/hooks/useAuth";
import { getLoginUrl } from "@/const";
import { useLocation } from "wouter";
import { useLocationProjects } from "@/hooks/useLocationProjects";
import type { LocationProject } from "@/hooks/useLocationProjects";
import { trpc } from "@/lib/trpc";
import { Button } from "@/components/ui/button";
import {
  Camera,
  Upload,
  ImagePlus,
  Loader2,
  MapPin,
  Aperture,
  Crosshair,
  Lightbulb,
  LayoutGrid,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  X,
  Sparkles,
  Plus,
  Trash2,
  FolderOpen,
  Save,
  ScanLine,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";

interface ShotSuggestion {
  title: string;
  focalLength: string;
  angle: string;
  composition: string;
  lighting: string;
  description: string;
  imagePrompt: string;
  generatedImageUrl?: string | null;
  imageLoading?: boolean;
  imageError?: string | null;
}

interface AnalysisResult {
  locationDescription: string;
  shots: ShotSuggestion[];
}

interface UploadedImage {
  file: File;
  previewUrl: string;
  uploadedUrl?: string;
}

function LocationScoutInner() {
  const [, navigate] = useLocation();
  const { isAuthenticated } = useAuth();
  const { prefs } = usePreferences();
  // AI features require Manus login (protectedProcedure on backend)
  const hasApiKey = isAuthenticated;
  const { addProject } = useLocationProjects();
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [newProjectName, setNewProjectName] = useState("");
  const [creatingProject, setCreatingProject] = useState(false);
  const [images, setImages] = useState<UploadedImage[]>([]);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [phase, setPhase] = useState<
    "idle" | "uploading" | "analyzing" | "generating" | "done" | "error"
  >("idle");
  const [statusText, setStatusText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const addMoreInputRef = useRef<HTMLInputElement>(null);

  const uploadMutation = trpc.ai.uploadLocationImage.useMutation();
  const analyzeMutation = trpc.ai.analyzeLocation.useMutation();
  const generateImageMutation = trpc.ai.generateShotImage.useMutation();

  const addImages = useCallback((files: FileList | File[]) => {
    const newImages: UploadedImage[] = Array.from(files).map((file) => ({
      file,
      previewUrl: URL.createObjectURL(file),
    }));
    setImages((prev) => [...prev, ...newImages]);
  }, []);

  const removeImage = useCallback((index: number) => {
    setImages((prev) => {
      const img = prev[index];
      if (img?.previewUrl) URL.revokeObjectURL(img.previewUrl);
      return prev.filter((_, i) => i !== index);
    });
  }, []);

  const handleFileSelect = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const files = e.target.files;
      if (files && files.length > 0) {
        addImages(files);
      }
      e.target.value = "";
    },
    [addImages]
  );

  const handleCameraCapture = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        addImages([file]);
      }
      e.target.value = "";
    },
    [addImages]
  );

  const analyzeImages = useCallback(async () => {
    if (images.length === 0) return;

    setError(null);
    setAnalysis(null);
    setPhase("uploading");
    setStatusText(`Uploading ${images.length} image${images.length > 1 ? "s" : ""}...`);

    try {
      // Upload all images to S3
      const uploadedUrls: string[] = [];
      for (let i = 0; i < images.length; i++) {
        setStatusText(
          `Uploading image ${i + 1} of ${images.length}...`
        );
        const reader = new FileReader();
        const base64 = await new Promise<string>((resolve, reject) => {
          reader.onload = () => {
            const result = reader.result as string;
            resolve(result.split(",")[1]);
          };
          reader.onerror = reject;
          reader.readAsDataURL(images[i].file);
        });

        const { url } = await uploadMutation.mutateAsync({
          base64,
          mimeType: images[i].file.type || "image/jpeg",
        });
        uploadedUrls.push(url);

        // Update image with uploaded URL
        setImages((prev) =>
          prev.map((img, idx) =>
            idx === i ? { ...img, uploadedUrl: url } : img
          )
        );
      }

      // Analyze with GPT-4 Vision (send all images)
      setPhase("analyzing");
      setStatusText("AI is analyzing the location...");

      const result = await analyzeMutation.mutateAsync({
        imageUrls: uploadedUrls,
      });

      const analysisResult: AnalysisResult = {
        locationDescription: result.locationDescription,
        shots: result.shots.map((s: any) => ({
          ...s,
          generatedImageUrl: null,
          imageLoading: false,
          imageError: null,
        })),
      };

      setAnalysis(analysisResult);
      setPhase("generating");
      setStatusText("Generating reference images...");

      // Generate images for each shot
      for (let i = 0; i < analysisResult.shots.length; i++) {
        setStatusText(
          `Generating shot ${i + 1} of ${analysisResult.shots.length}...`
        );

        setAnalysis((prev) => {
          if (!prev) return prev;
          const shots = [...prev.shots];
          shots[i] = { ...shots[i], imageLoading: true };
          return { ...prev, shots };
        });

        try {
          const imgResult = await generateImageMutation.mutateAsync({
            prompt: analysisResult.shots[i].imagePrompt,
            shotTitle: analysisResult.shots[i].title,
            focalLength: analysisResult.shots[i].focalLength,
          });

          setAnalysis((prev) => {
            if (!prev) return prev;
            const shots = [...prev.shots];
            shots[i] = {
              ...shots[i],
              imageLoading: false,
              generatedImageUrl: imgResult.imageUrl,
              imageError: imgResult.error,
            };
            return { ...prev, shots };
          });
        } catch (err: any) {
          setAnalysis((prev) => {
            if (!prev) return prev;
            const shots = [...prev.shots];
            shots[i] = {
              ...shots[i],
              imageLoading: false,
              imageError: err.message || "Failed to generate image",
            };
            return { ...prev, shots };
          });
        }
      }

      setPhase("done");
      setStatusText("");
    } catch (err: any) {
      console.error("Location analysis error:", err);
      setError(err.message || "Analysis failed. Please try again.");
      setPhase("error");
    }
  }, [images, uploadMutation, analyzeMutation, generateImageMutation]);

  const resetAnalysis = useCallback(() => {
    setAnalysis(null);
    images.forEach((img) => {
      if (img.previewUrl) URL.revokeObjectURL(img.previewUrl);
    });
    setImages([]);
    setError(null);
    setPhase("idle");
    setStatusText("");
  }, [images]);

  const regenerateImage = useCallback(
    async (index: number) => {
      if (!analysis) return;
      const shot = analysis.shots[index];

      setAnalysis((prev) => {
        if (!prev) return prev;
        const shots = [...prev.shots];
        shots[index] = {
          ...shots[index],
          imageLoading: true,
          imageError: null,
        };
        return { ...prev, shots };
      });

      try {
        const imgResult = await generateImageMutation.mutateAsync({
          prompt: shot.imagePrompt,
          shotTitle: shot.title,
          focalLength: shot.focalLength,
        });

        setAnalysis((prev) => {
          if (!prev) return prev;
          const shots = [...prev.shots];
          shots[index] = {
            ...shots[index],
            imageLoading: false,
            generatedImageUrl: imgResult.imageUrl,
            imageError: imgResult.error,
          };
          return { ...prev, shots };
        });
      } catch (err: any) {
        setAnalysis((prev) => {
          if (!prev) return prev;
          const shots = [...prev.shots];
          shots[index] = {
            ...shots[index],
            imageLoading: false,
            imageError: err.message || "Failed to generate image",
          };
          return { ...prev, shots };
        });
      }
    },
    [analysis, generateImageMutation]
  );

  const handleCreateBlankProject = useCallback(async () => {
    if (!newProjectName.trim()) return;
    setCreatingProject(true);
    try {
      let lat: number | null = null;
      let lng: number | null = null;
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 5000 })
        );
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      } catch {}

      const project: LocationProject = {
        id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        createdAt: Date.now(),
        name: newProjectName.trim(),
        lat,
        lng,
        locationDescription: "",
        imageUrls: [],
        shots: [],
      };
      await addProject(project);
      setShowNewProjectModal(false);
      setNewProjectName("");
      navigate("/projects");
    } catch (err) {
      console.error("Failed to create project:", err);
    } finally {
      setCreatingProject(false);
    }
  }, [newProjectName, addProject, navigate]);

  const isProcessing =
    phase === "uploading" || phase === "analyzing" || phase === "generating";

  const saveAsProject = useCallback(async () => {
    if (!analysis) return;
    setSaving(true);
    try {
      // Get GPS location
      let lat: number | null = null;
      let lng: number | null = null;
      try {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 5000 })
        );
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      } catch {}

      const uploadedUrls = images
        .filter((img) => img.uploadedUrl)
        .map((img) => img.uploadedUrl!);

      const name = `Location ${new Date().toLocaleDateString("en-US", {
        month: "short",
        day: "numeric",
        year: "numeric",
      })}`;

      const project: LocationProject = {
        id: `proj_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        createdAt: Date.now(),
        name,
        lat,
        lng,
        locationDescription: analysis.locationDescription,
        imageUrls: uploadedUrls,
        shots: analysis.shots.map((s) => ({
          title: s.title,
          focalLength: s.focalLength,
          angle: s.angle,
          composition: s.composition,
          lighting: s.lighting,
          description: s.description,
          imagePrompt: s.imagePrompt,
          generatedImageUrl: s.generatedImageUrl ?? undefined,
        })),
      };
      await addProject(project);
      setSaved(true);
    } catch (err) {
      console.error("Failed to save project:", err);
    } finally {
      setSaving(false);
    }
  }, [analysis, images, addProject]);

  return (
    <div className="flex flex-col" style={{ height: '100%', overflow: 'hidden' }}>
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card/80 backdrop-blur-sm flex-shrink-0">
        <div className="flex items-center gap-2">
          <MapPin size={20} className="text-primary" />
          <h1 className="text-base font-semibold">Location Scout</h1>
        </div>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => navigate("/scan")}
              title="3D Location Scan"
            >
              <ScanLine size={16} />
            </Button>
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => navigate("/projects")}
              title="View saved projects"
            >
              <FolderOpen size={16} />
            </Button>
            {(analysis || images.length > 0) && (
              <Button
                variant="ghost"
                size="sm"
                className="h-8 text-xs gap-1"
                onClick={resetAnalysis}
                disabled={isProcessing}
              >
                <X size={14} />
                Start Over
              </Button>
            )}
          </div>
      </div>

      {/* Hidden file inputs */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFileSelect}
        className="hidden"
      />
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        onChange={handleCameraCapture}
        className="hidden"
      />
      <input
        ref={addMoreInputRef}
        type="file"
        accept="image/*"
        multiple
        onChange={handleFileSelect}
        className="hidden"
      />

      {/* Native scrollable area — works reliably on iOS Safari and Android Chrome */}
      <div
        style={{
          flex: 1,
          overflowY: 'auto',
          overflowX: 'hidden',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        <div className="p-4 space-y-4" style={{ paddingBottom: '6rem' }}>
          {/* ── Empty state ── */}
          {phase === "idle" && images.length === 0 && (
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              className="flex flex-col items-center justify-center py-12 gap-6"
            >
              <div className="w-20 h-20 rounded-2xl bg-primary/10 flex items-center justify-center">
                <ImagePlus size={40} className="text-primary" />
              </div>
              <div className="text-center">
                <h2 className="text-lg font-semibold mb-1">
                  Scout a Location
                </h2>
                <p className="text-sm text-muted-foreground max-w-[280px]">
                  Take photos or upload images of any location. AI will analyze
                  the space and suggest creative shot ideas with reference
                  images.
                </p>
                <p className="text-xs text-muted-foreground/70 mt-2">
                  Upload multiple images for better analysis
                </p>
              </div>

              <div className="flex flex-col gap-3 w-full max-w-xs">
                <Button
                  onClick={() => cameraInputRef.current?.click()}
                  className="w-full gap-2 h-12"
                  size="lg"
                >
                  <Camera size={20} />
                  Take Photo
                </Button>
                <Button
                  onClick={() => fileInputRef.current?.click()}
                  variant="outline"
                  className="w-full gap-2 h-12"
                  size="lg"
                >
                  <Upload size={20} />
                  Upload Images
                </Button>
                <Button
                  onClick={() => setShowNewProjectModal(true)}
                  variant="outline"
                  className="w-full gap-2 h-12"
                  size="lg"
                >
                  <Plus size={20} />
                  New Blank Project
                </Button>
              </div>
            </motion.div>
          )}

          {/* ── Image staging area (before analysis) ── */}
          {phase === "idle" && images.length > 0 && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="space-y-4"
            >
              <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                {images.length} image{images.length > 1 ? "s" : ""} selected
              </p>

              <div className="grid grid-cols-3 gap-2">
                {images.map((img, i) => (
                  <div
                    key={i}
                    className="relative aspect-square rounded-lg overflow-hidden border border-border group"
                  >
                    <img
                      src={img.previewUrl}
                      alt={`Location ${i + 1}`}
                      className="w-full h-full object-cover"
                    />
                    <button
                      onClick={() => removeImage(i)}
                      className="absolute top-1 right-1 w-6 h-6 rounded-full bg-black/70 flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
                    >
                      <X size={12} className="text-white" />
                    </button>
                    <div className="absolute bottom-1 left-1 bg-black/60 rounded px-1.5 py-0.5">
                      <span className="text-[9px] text-white font-mono">
                        {i + 1}
                      </span>
                    </div>
                  </div>
                ))}

                {/* Add more button */}
                <button
                  onClick={() => addMoreInputRef.current?.click()}
                  className="aspect-square rounded-lg border-2 border-dashed border-border hover:border-primary/50 flex flex-col items-center justify-center gap-1 transition-colors"
                >
                  <Plus size={20} className="text-muted-foreground" />
                  <span className="text-[9px] text-muted-foreground">
                    Add more
                  </span>
                </button>
              </div>

              <div className="flex gap-2">
                <Button
                  onClick={() => cameraInputRef.current?.click()}
                  variant="outline"
                  className="flex-1 gap-2"
                >
                  <Camera size={16} />
                  Take Photo
                </Button>
                {hasApiKey ? (
                  <Button
                    onClick={analyzeImages}
                    className="flex-1 gap-2"
                  >
                    <Sparkles size={16} />
                    Analyze with AI
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    className="flex-1 gap-2 opacity-70"
                    onClick={() => { window.location.href = getLoginUrl(); }}
                    title="Sign in to Manus to use AI analysis"
                  >
                    <Sparkles size={16} />
                    Sign in to Analyze
                  </Button>
                )}
              </div>
              {!hasApiKey && (
                <p className="text-[11px] text-muted-foreground text-center">
                  Photos saved locally. Sign in with Manus to unlock AI analysis.
                </p>
              )}
            </motion.div>
          )}

          {/* ── Processing state ── */}
          {isProcessing && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="space-y-4"
            >
              {/* Image thumbnails */}
              <div className="flex gap-2 overflow-x-auto pb-1">
                {images.map((img, i) => (
                  <div
                    key={i}
                    className="w-16 h-16 rounded-lg overflow-hidden border border-border flex-shrink-0"
                  >
                    <img
                      src={img.previewUrl}
                      alt={`Location ${i + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ))}
              </div>

              {/* Progress indicator */}
              <div className="flex items-center gap-3 py-4">
                <Loader2 size={24} className="animate-spin text-primary" />
                <div>
                  <p className="text-sm font-medium">{statusText}</p>
                  <p className="text-xs text-muted-foreground">
                    {phase === "uploading"
                      ? "Preparing images for analysis"
                      : phase === "analyzing"
                      ? "AI is studying the space for shot ideas"
                      : "Creating visual references for each shot"}
                  </p>
                </div>
              </div>

              {/* Show partial results while generating images */}
              {analysis && phase === "generating" && (
                <>
                  <div className="bg-card rounded-xl border border-border p-4">
                    <div className="flex items-center gap-2 mb-2">
                      <Sparkles size={14} className="text-primary" />
                      <p className="text-xs font-medium text-primary uppercase tracking-wider">
                        AI Analysis
                      </p>
                    </div>
                    <p className="text-sm text-foreground/90">
                      {analysis.locationDescription}
                    </p>
                  </div>

                  {analysis.shots.map((shot, index) => (
                    <ShotCard
                      key={index}
                      shot={shot}
                      index={index}
                      onRegenerate={() => regenerateImage(index)}
                    />
                  ))}
                </>
              )}
            </motion.div>
          )}

          {/* ── Error state ── */}
          {phase === "error" && error && (
            <div className="bg-destructive/10 border border-destructive/20 rounded-xl p-4 text-center">
              <p className="text-sm text-destructive mb-3">{error}</p>
              <div className="flex gap-2 justify-center">
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => {
                    setPhase("idle");
                    setError(null);
                  }}
                  className="gap-1"
                >
                  <RefreshCw size={14} />
                  Try Again
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={resetAnalysis}
                  className="gap-1"
                >
                  Start Over
                </Button>
              </div>
            </div>
          )}

          {/* ── Analysis results (done) ── */}
          {phase === "done" && analysis && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              className="space-y-4"
            >
              {/* Source images strip */}
              <div className="flex gap-2 overflow-x-auto pb-1">
                {images.map((img, i) => (
                  <div
                    key={i}
                    className="w-20 h-20 rounded-lg overflow-hidden border border-border flex-shrink-0"
                  >
                    <img
                      src={img.previewUrl}
                      alt={`Location ${i + 1}`}
                      className="w-full h-full object-cover"
                    />
                  </div>
                ))}
              </div>

              {/* Description */}
              <div className="bg-card rounded-xl border border-border p-4">
                <div className="flex items-center gap-2 mb-2">
                  <Sparkles size={14} className="text-primary" />
                  <p className="text-xs font-medium text-primary uppercase tracking-wider">
                    AI Analysis
                  </p>
                </div>
                <p className="text-sm text-foreground/90">
                  {analysis.locationDescription}
                </p>
              </div>

              {/* Shot suggestions */}
              <div className="flex items-center gap-2 px-1">
                <LayoutGrid size={14} className="text-muted-foreground" />
                <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
                  Shot Suggestions ({analysis.shots.length})
                </p>
              </div>

              {analysis.shots.map((shot, index) => (
                <ShotCard
                  key={index}
                  shot={shot}
                  index={index}
                  onRegenerate={() => regenerateImage(index)}
                />
              ))}

              {/* Save as Project button */}
              <div className="flex gap-2 pt-2">
                {!saved ? (
                  <Button
                    onClick={saveAsProject}
                    disabled={saving}
                    className="flex-1 gap-2"
                  >
                    {saving ? (
                      <Loader2 size={16} className="animate-spin" />
                    ) : (
                      <Save size={16} />
                    )}
                    {saving ? "Saving..." : "Save as Project"}
                  </Button>
                ) : (
                  <Button
                    variant="outline"
                    className="flex-1 gap-2 text-green-400 border-green-400/30"
                    onClick={() => navigate("/projects")}
                  >
                    <FolderOpen size={16} />
                    View in Projects
                  </Button>
                )}
              </div>

              {/* New scan buttons */}
              <div className="flex gap-2 pt-2 pb-4">
                <Button
                  onClick={() => {
                    resetAnalysis();
                    setTimeout(() => cameraInputRef.current?.click(), 100);
                  }}
                  className="flex-1 gap-2"
                  variant="outline"
                >
                  <Camera size={16} />
                  New Photo
                </Button>
                <Button
                  onClick={() => {
                    resetAnalysis();
                    setTimeout(() => fileInputRef.current?.click(), 100);
                  }}
                  className="flex-1 gap-2"
                  variant="outline"
                >
                  <Upload size={16} />
                  Upload
                </Button>
              </div>
            </motion.div>
          )}
         </div>
      </div>

      {/* ── New Blank Project Modal ── */}
      {showNewProjectModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4"
          onClick={(e) => { if (e.target === e.currentTarget) setShowNewProjectModal(false); }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95 }}
            animate={{ opacity: 1, scale: 1 }}
            className="bg-card border border-border rounded-2xl p-6 w-full max-w-sm shadow-xl"
          >
            <div className="flex items-center gap-2 mb-4">
              <MapPin size={18} className="text-primary" />
              <h2 className="text-base font-semibold">New Location Project</h2>
            </div>
            <p className="text-sm text-muted-foreground mb-4">
              Create a blank project to pin locations on the map, add photos, and build your scout notes — no AI analysis needed.
            </p>
            <input
              type="text"
              value={newProjectName}
              onChange={(e) => setNewProjectName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && newProjectName.trim()) {
                  handleCreateBlankProject();
                }
              }}
              placeholder="Project name (e.g. Warehouse District)"
              className="w-full px-3 py-2 rounded-lg border border-border bg-background text-sm mb-4 focus:outline-none focus:ring-2 focus:ring-primary/50"
              autoFocus
            />
            <div className="flex gap-2">
              <Button
                variant="outline"
                className="flex-1"
                onClick={() => { setShowNewProjectModal(false); setNewProjectName(""); }}
                disabled={creatingProject}
              >
                Cancel
              </Button>
              <Button
                className="flex-1 gap-2"
                onClick={handleCreateBlankProject}
                disabled={!newProjectName.trim() || creatingProject}
              >
                {creatingProject ? <Loader2 size={16} className="animate-spin" /> : <Plus size={16} />}
                Create Project
              </Button>
            </div>
          </motion.div>
        </div>
      )}
    </div>
  );
}
export default function LocationScout() {
  return <LocationScoutInner />;
}

function ShotCard({
  shot,
  index,
  onRegenerate,
}: {
  shot: ShotSuggestion;
  index: number;
  onRegenerate: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ delay: index * 0.08 }}
      className="bg-card rounded-xl border border-border overflow-hidden"
    >
      {/* Shot image */}
      <div className="relative aspect-[16/9] bg-secondary/50">
        {shot.imageLoading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2">
            <Loader2 size={24} className="animate-spin text-primary" />
            <p className="text-[10px] text-muted-foreground">
              Generating reference...
            </p>
          </div>
        )}
        {shot.generatedImageUrl && !shot.imageLoading && (
          <img
            src={shot.generatedImageUrl}
            alt={shot.title}
            className="w-full h-full object-cover"
          />
        )}
        {shot.imageError && !shot.imageLoading && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4">
            <p className="text-[10px] text-muted-foreground text-center">
              Image generation unavailable
            </p>
            <Button
              variant="ghost"
              size="sm"
              onClick={onRegenerate}
              className="h-7 text-xs gap-1"
            >
              <RefreshCw size={12} />
              Retry
            </Button>
          </div>
        )}
        {!shot.generatedImageUrl &&
          !shot.imageLoading &&
          !shot.imageError && (
            <div className="absolute inset-0 flex items-center justify-center">
              <ImagePlus size={24} className="text-muted-foreground/30" />
            </div>
          )}

        {/* Focal length badge */}
        <div className="absolute top-2 left-2 bg-black/70 backdrop-blur-sm rounded-lg px-2 py-1 flex items-center gap-1.5">
          <Aperture size={12} className="text-primary" />
          <span className="text-[11px] font-mono font-bold text-white">
            {shot.focalLength}
          </span>
        </div>

        {/* Shot number */}
        <div className="absolute top-2 right-2 bg-primary/90 rounded-full w-6 h-6 flex items-center justify-center">
          <span className="text-[10px] font-bold text-primary-foreground">
            {index + 1}
          </span>
        </div>
      </div>

      {/* Shot info */}
      <div className="p-3">
        <h3 className="text-sm font-semibold mb-1">{shot.title}</h3>
        <p className="text-xs text-muted-foreground line-clamp-2">
          {shot.description}
        </p>

        {/* Quick info pills */}
        <div className="flex flex-wrap gap-1.5 mt-2">
          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground">
            <Crosshair size={10} />
            {shot.angle.length > 30
              ? shot.angle.slice(0, 30) + "..."
              : shot.angle}
          </span>
          <span className="inline-flex items-center gap-1 text-[10px] px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground">
            <Lightbulb size={10} />
            {shot.lighting.length > 30
              ? shot.lighting.slice(0, 30) + "..."
              : shot.lighting}
          </span>
        </div>

        {/* Expand/collapse details */}
        <button
          onClick={() => setExpanded(!expanded)}
          className="flex items-center gap-1 mt-2 text-[10px] text-primary hover:text-primary/80 transition-colors"
        >
          {expanded ? (
            <>
              <ChevronUp size={12} /> Less details
            </>
          ) : (
            <>
              <ChevronDown size={12} /> More details
            </>
          )}
        </button>

        <AnimatePresence>
          {expanded && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: "auto", opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="mt-3 space-y-2 border-t border-border pt-3">
                <DetailRow label="Camera Angle" value={shot.angle} />
                <DetailRow label="Composition" value={shot.composition} />
                <DetailRow label="Lighting" value={shot.lighting} />
                <DetailRow label="Full Description" value={shot.description} />
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </motion.div>
  );
}

function DetailRow({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wider text-muted-foreground mb-0.5">
        {label}
      </p>
      <p className="text-xs text-foreground/90">{value}</p>
    </div>
  );
}