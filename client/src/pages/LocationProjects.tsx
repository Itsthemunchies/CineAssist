typescript
import { useState, useEffect, useRef, useCallback } from "react";
import { useLocation } from "wouter";
import { useLocationProjects } from "@/hooks/useLocationProjects";
import { Button } from "@/components/ui/button";
import {
  MapPin,
  ArrowLeft,
  Trash2,
  ChevronRight,
  Calendar,
  Image,
  Aperture,
  Loader2,
  Map,
  FolderOpen,
  Navigation,
  Eye,
  Route,
  X,
  GripVertical,
  Clock,
  Milestone,
  Edit3,
  Plus,
} from "lucide-react";
import { motion, AnimatePresence } from "framer-motion";
import type { LocationProject } from "@/hooks/useLocationProjects";
import { MapView } from "@/components/Map";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

// ── Street View Modal ─────────────────────────────────────────────────────────
function StreetViewModal({
  lat,
  lng,
  name,
  onClose,
}: {
  lat: number;
  lng: number;
  name: string;
  onClose: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);

  const handleMapReady = useCallback(
    (map: google.maps.Map) => {
      if (!containerRef.current) return;
      const panorama = new google.maps.StreetViewPanorama(containerRef.current, {
        position: { lat, lng },
        pov: { heading: 0, pitch: 0 },
        zoom: 1,
        addressControl: false,
        fullscreenControl: false,
        motionTracking: false,
        motionTrackingControl: false,
      });
      map.setStreetView(panorama);
    },
    [lat, lng]
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-black/80 backdrop-blur-sm flex-shrink-0">
        <div className="flex items-center gap-2">
          <Eye size={16} className="text-primary" />
          <span className="text-sm font-semibold text-white truncate max-w-[200px]">{name}</span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-white hover:bg-white/10"
          onClick={onClose}
        >
          <X size={18} />
        </Button>
      </div>

      {/* Street View container — MapView loads Google Maps SDK, then we init panorama */}
      <div className="relative flex-1">
        {/* Hidden map just to load the SDK */}
        <div className="absolute inset-0 opacity-0 pointer-events-none">
          <MapView onMapReady={handleMapReady} />
        </div>
        {/* Actual street view target */}
        <div ref={containerRef} className="absolute inset-0" />
      </div>
    </div>
  );
}

// ── Route Planner Modal ───────────────────────────────────────────────────────
function RoutePlannerModal({
  projects,
  onClose,
}: {
  projects: LocationProject[];
  onClose: () => void;
}) {
  const gpsProjects = projects.filter((p) => p.lat && p.lng);
  const [ordered, setOrdered] = useState<LocationProject[]>(gpsProjects);
  const [routeInfo, setRouteInfo] = useState<{
    distance: string;
    duration: string;
  } | null>(null);
  const [routeError, setRouteError] = useState<string | null>(null);
  const mapRef = useRef<google.maps.Map | null>(null);
  const rendererRef = useRef<google.maps.DirectionsRenderer | null>(null);

  const handleMapReady = useCallback((map: google.maps.Map) => {
    mapRef.current = map;
    rendererRef.current = new google.maps.DirectionsRenderer({
      map,
      suppressMarkers: false,
    });
  }, []);

  const calculateRoute = useCallback(() => {
    if (!mapRef.current || ordered.length < 2) return;
    setRouteError(null);

    const service = new google.maps.DirectionsService();
    const origin = { lat: ordered[0].lat!, lng: ordered[0].lng! };
    const destination = {
      lat: ordered[ordered.length - 1].lat!,
      lng: ordered[ordered.length - 1].lng!,
    };
    const waypoints = ordered.slice(1, -1).map((p) => ({
      location: { lat: p.lat!, lng: p.lng! },
      stopover: true,
    }));

    service.route(
      {
        origin,
        destination,
        waypoints,
        travelMode: google.maps.TravelMode.DRIVING,
        optimizeWaypoints: false,
      },
      (result, status) => {
        if (status === "OK" && result) {
          rendererRef.current?.setDirections(result);
          // Sum up all legs
          let totalDistance = 0;
          let totalDuration = 0;
          result.routes[0].legs.forEach((leg) => {
            totalDistance += leg.distance?.value ?? 0;
            totalDuration += leg.duration?.value ?? 0;
          });
          const km = (totalDistance / 1000).toFixed(1);
          const mins = Math.round(totalDuration / 60);
          const hrs = Math.floor(mins / 60);
          const remMins = mins % 60;
          setRouteInfo({
            distance: `${km} km`,
            duration: hrs > 0 ? `${hrs}h ${remMins}m` : `${remMins} min`,
          });
        } else {
          setRouteError("Could not calculate route. Locations may be too far apart or in different regions.");
        }
      }
    );
  }, [ordered]);

  // Move item up/down
  const moveItem = (idx: number, dir: -1 | 1) => {
    const next = [...ordered];
    const swap = idx + dir;
    if (swap < 0 || swap >= next.length) return;
    [next[idx], next[swap]] = [next[swap], next[idx]];
    setOrdered(next);
    setRouteInfo(null);
    rendererRef.current?.setDirections({ routes: [] } as any);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3 bg-black/80 backdrop-blur-sm flex-shrink-0">
        <div className="flex items-center gap-2">
          <Route size={16} className="text-primary" />
          <span className="text-sm font-semibold text-white">Route Planner</span>
        </div>
        <Button
          variant="ghost"
          size="icon"
          className="h-8 w-8 text-white hover:bg-white/10"
          onClick={onClose}
        >
          <X size={18} />
        </Button>
      </div>

      {gpsProjects.length < 2 ? (
        <div className="flex-1 flex items-center justify-center p-6 text-center">
          <div>
            <Milestone size={32} className="text-muted-foreground mx-auto mb-3" />
            <p className="text-sm font-medium text-white mb-1">Not enough GPS locations</p>
            <p className="text-xs text-white/60">
              You need at least 2 projects with GPS coordinates to plan a route.
            </p>
          </div>
        </div>
      ) : (
        <div className="flex-1 flex flex-col overflow-hidden">
          {/* Map */}
          <div className="flex-1 min-h-0">
            <MapView onMapReady={handleMapReady} />
          </div>

          {/* Bottom panel */}
          <div className="bg-black/80 backdrop-blur-sm p-4 space-y-3 flex-shrink-0" style={{ maxHeight: "55%" , overflowY: "auto" }}>
            {/* Route info */}
            {routeInfo && (
              <div className="flex gap-4 text-sm text-white bg-primary/20 rounded-lg px-3 py-2">
                <span className="flex items-center gap-1">
                  <Milestone size={13} className="text-primary" />
                  {routeInfo.distance}
                </span>
                <span className="flex items-center gap-1">
                  <Clock size={13} className="text-primary" />
                  {routeInfo.duration}
                </span>
              </div>
            )}
            {routeError && (
              <p className="text-xs text-destructive">{routeError}</p>
            )}

            {/* Ordered location list */}
            <div className="space-y-2">
              {ordered.map((project, idx) => (
                <div
                  key={project.id}
                  className="flex items-center gap-2 bg-white/10 rounded-lg px-3 py-2"
                >
                  <span className="text-xs font-bold text-primary w-5 text-center">
                    {idx + 1}
                  </span>
                  <span className="flex-1 text-xs text-white truncate">{project.name}</span>
                  <div className="flex gap-1">
                    <button
                      onClick={() => moveItem(idx, -1)}
                      disabled={idx === 0}
                      className="text-white/50 hover:text-white disabled:opacity-20 p-1"
                    >
                      ▲
                    </button>
                    <button
                      onClick={() => moveItem(idx, 1)}
                      disabled={idx === ordered.length - 1}
                      className="text-white/50 hover:text-white disabled:opacity-20 p-1"
                    >
                      ▼
                    </button>
                  </div>
                </div>
              ))}
            </div>

            <Button
              className="w-full gap-2"
              onClick={calculateRoute}
              disabled={ordered.length < 2}
            >
              <Navigation size={15} />
              Calculate Route
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Main Component ────────────────────────────────────────────────────────────
export default function LocationProjects() {
  const [, navigate] = useLocation();
  const { projects, loading, removeProject, updateProject } = useLocationProjects();
  const [selectedProject, setSelectedProject] = useState<LocationProject | null>(null);
  const [view, setView] = useState<"list" | "map" | "detail">("list");
  const [streetViewProject, setStreetViewProject] = useState<LocationProject | null>(null);
  const [showRoutePlanner, setShowRoutePlanner] = useState(false);
  const [editingName, setEditingName] = useState(false);
  const [newName, setNewName] = useState("");
  const photoInputRef = useRef<HTMLInputElement>(null);
  const mapContainerRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<any>(null);

  // Initialize Leaflet map when switching to map view
  useEffect(() => {
    if (view !== "map" || !mapContainerRef.current) return;
    if (mapInstanceRef.current) return;

    let L: any;
    const initMap = async () => {
      try {
        L = (await import("leaflet")).default;
        delete (L.Icon.Default.prototype as any)._getIconUrl;
        L.Icon.Default.mergeOptions({
          iconRetinaUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png",
          iconUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png",
          shadowUrl: "https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png",
        });

        const map = L.map(mapContainerRef.current!, {
          center: [20, 0],
          zoom: 2,
          zoomControl: true,
        });

        L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
          attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
          maxZoom: 19,
        }).addTo(map);

        mapInstanceRef.current = map;

        const bounds: [number, number][] = [];
        projects.forEach((project) => {
          if (project.lat && project.lng) {
            const marker = L.marker([project.lat, project.lng]).addTo(map);
            // Popup with Street View button
            const popupDiv = document.createElement("div");
            popupDiv.style.fontFamily = "sans-serif";
            popupDiv.style.minWidth = "170px";
            popupDiv.innerHTML = `
              <strong style="font-size:13px;">${project.name}</strong>
              <p style="font-size:11px;color:#666;margin:4px 0 0;">${new Date(project.createdAt).toLocaleDateString()}</p>
              <p style="font-size:11px;margin:4px 0 0;">${project.shots.length} shot${project.shots.length !== 1 ? "s" : ""}</p>
            `;
            const svBtn = document.createElement("button");
            svBtn.textContent = "🔭 Street View";
            svBtn.style.cssText =
              "margin-top:8px;width:100%;padding:4px 8px;background:#2563eb;color:#fff;border:none;border-radius:6px;font-size:11px;cursor:pointer;";
            svBtn.onclick = () => {
              setStreetViewProject(project);
              map.closePopup();
            };
            popupDiv.appendChild(svBtn);

            const detailBtn = document.createElement("button");
            detailBtn.textContent = "📋 View Details";
            detailBtn.style.cssText =
              "margin-top:4px;width:100%;padding:4px 8px;background:#374151;color:#fff;border:none;border-radius:6px;font-size:11px;cursor:pointer;";
            detailBtn.onclick = () => {
              setSelectedProject(project);
              setView("detail");
              map.closePopup();
            };
            popupDiv.appendChild(detailBtn);

            marker.bindPopup(L.popup({ maxWidth: 200 }).setContent(popupDiv));
            bounds.push([project.lat, project.lng]);
          }
        });

        if (bounds.length > 0) {
          map.fitBounds(bounds, { padding: [40, 40] });
        }
      } catch (err) {
        console.error("Failed to initialize map:", err);
      }
    };

    initMap();

    return () => {
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [view, projects]);

  const handleDelete = async (id: string) => {
    await removeProject(id);
    if (selectedProject?.id === id) {
      setSelectedProject(null);
      setView("list");
    }
  };

  const handleSaveName = async () => {
    if (!selectedProject || !newName.trim()) return;
    const updated = { ...selectedProject, name: newName.trim() };
    await updateProject(updated);
    setSelectedProject(updated);
    setEditingName(false);
  };

  const handleAddPhotos = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!selectedProject || !e.target.files) return;
    const files = Array.from(e.target.files);
    const newUrls: string[] = [];

    for (const file of files) {
      try {
        const reader = new FileReader();
        await new Promise<void>((resolve) => {
          reader.onload = async () => {
            const base64 = reader.result as string;
            newUrls.push(base64);
            resolve();
          };
          reader.readAsDataURL(file);
        });
      } catch (err) {
        console.error("Failed to read file:", err);
      }
    }

    if (newUrls.length > 0) {
      const updated = { ...selectedProject, imageUrls: [...selectedProject.imageUrls, ...newUrls] };
      await updateProject(updated);
      setSelectedProject(updated);
    }

    if (photoInputRef.current) photoInputRef.current.value = "";
  };

  const gpsCount = projects.filter((p) => p.lat && p.lng).length;

  return (
    <>
      {/* Street View overlay */}
      {streetViewProject && streetViewProject.lat && streetViewProject.lng && (
        <StreetViewModal
          lat={streetViewProject.lat}
          lng={streetViewProject.lng}
          name={streetViewProject.name}
          onClose={() => setStreetViewProject(null)}
        />
      )}

      {/* Route Planner overlay */}
      {showRoutePlanner && (
        <RoutePlannerModal
          projects={projects}
          onClose={() => setShowRoutePlanner(false)}
        />
      )}

      <div className="flex flex-col h-full overflow-hidden">
        {/* Header */}
        <div className="flex items-center justify-between px-4 py-3 border-b border-border bg-card/80 backdrop-blur-sm flex-shrink-0">
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="icon"
              className="h-8 w-8"
              onClick={() => {
                if (view === "detail") {
                  setView("list");
                } else {
                  navigate("/scout");
                }
              }}
            >
              <ArrowLeft size={18} />
            </Button>
            <h1 className="text-base font-semibold">
              {view === "detail" ? selectedProject?.name || "Project" : "Location Projects"}
            </h1>
          </div>
          <div className="flex items-center gap-1">
            {view !== "detail" && (
              <>
                <Button
                  variant={view === "list" ? "secondary" : "ghost"}
                  size="sm"
                  className="h-7 text-xs gap-1"
                  onClick={() => setView("list")}
                >
                  <FolderOpen size={13} />
                  List
                </Button>
                <Button
                  variant={view === "map" ? "secondary" : "ghost"}
                  size="sm"
                  className="h-7 text-xs gap-1"
                  onClick={() => setView("map")}
                >
                  <Map size={13} />
                  Map
                </Button>
                {gpsCount >= 2 && (
                  <Button
                    variant="ghost"
                    size="sm"
                    className="h-7 text-xs gap-1"
                    onClick={() => setShowRoutePlanner(true)}
                  >
                    <Route size={13} />
                    Route
                  </Button>
                )}
              </>
            )}
            {view === "detail" && selectedProject && (
              <>
                {selectedProject.lat && selectedProject.lng && (
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-8 w-8"
                    title="Street View"
                    onClick={() => setStreetViewProject(selectedProject)}
                  >
                    <Eye size={16} />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8"
                  title="Edit Project Name"
                  onClick={() => {
                    setNewName(selectedProject.name);
                    setEditingName(true);
                  }}
                >
                  <Edit3 size={16} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-destructive hover:text-destructive"
                  onClick={() => handleDelete(selectedProject.id)}
                >
                  <Trash2 size={16} />
                </Button>
              </>
            )}
          </div>
        </div>

        {/* Content */}
        <div className="flex-1 min-h-0 overflow-hidden">
          {/* List view */}
          {view === "list" && (
            <div
              style={{
                height: "100%",
                overflowY: "auto",
                WebkitOverflowScrolling: "touch" as any,
              }}
            >
              <div className="p-4 space-y-3" style={{ paddingBottom: "6rem" }}>
                {loading ? (
                  <div className="flex items-center justify-center py-16">
                    <Loader2 size={24} className="animate-spin text-primary" />
                  </div>
                ) : projects.length === 0 ? (
                  <motion.div
                    initial={{ opacity: 0, y: 10 }}
                    animate={{ opacity: 1, y: 0 }}
                    className="flex flex-col items-center justify-center py-16 gap-4 text-center"
                  >
                    <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center">
                      <FolderOpen size={32} className="text-primary" />
                    </div>
                    <div>
                      <p className="text-sm font-medium mb-1">No projects yet</p>
                      <p className="text-xs text-muted-foreground max-w-[240px]">
                        Scout a location and save it as a project to see it here.
                      </p>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      className="gap-2"
                      onClick={() => navigate("/scout")}
                    >
                      <MapPin size={14} />
                      Scout a Location
                    </Button>
                  </motion.div>
                ) : (
                  projects.map((project, i) => (
                    <motion.div
                      key={project.id}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ delay: i * 0.05 }}
                      className="bg-card rounded-xl border border-border overflow-hidden cursor-pointer hover:border-primary/40 transition-colors"
                      onClick={() => {
                        setSelectedProject(project);
                        setView("detail");
                      }}
                    >
                      {project.imageUrls.length > 0 && (
                        <div className="flex h-20 overflow-hidden">
                          {project.imageUrls.slice(0, 3).map((url, idx) => (
                            <img
                              key={idx}
                              src={url}
                              alt=""
                              className="flex-1 object-cover"
                              style={{ minWidth: 0 }}
                            />
                          ))}
                        </div>
                      )}
                      <div className="p-3 flex items-center gap-3">
                        <div className="flex-1 min-w-0">
                          <p className="text-sm font-semibold truncate">{project.name}</p>
                          <div className="flex items-center gap-3 mt-0.5">
                            <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                              <Calendar size={10} />
                              {new Date(project.createdAt).toLocaleDateString()}
                            </span>
                            <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                              <Aperture size={10} />
                              {project.shots.length} shot{project.shots.length !== 1 ? "s" : ""}
                            </span>
                            {project.lat && (
                              <span className="flex items-center gap-1 text-[10px] text-muted-foreground">
                                <MapPin size={10} />
                                GPS
                              </span>
                            )}
                          </div>
                        </div>
                        <ChevronRight size={16} className="text-muted-foreground flex-shrink-0" />
                      </div>
                    </motion.div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* Map view */}
          {view === "map" && (
            <div className="relative h-full">
              <link
                rel="stylesheet"
                href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"
              />
              <div ref={mapContainerRef} className="w-full h-full" />
              {projects.filter((p) => p.lat).length === 0 && (
                <div className="absolute inset-0 flex items-center justify-center pointer-events-none">
                  <div className="bg-card/90 backdrop-blur-sm rounded-xl p-4 text-center mx-4">
                    <MapPin size={24} className="text-muted-foreground mx-auto mb-2" />
                    <p className="text-sm font-medium">No GPS locations saved</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      Projects with GPS coordinates will appear as pins on the map
                    </p>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Detail view */}
          {view === "detail" && selectedProject && (
            <div
              style={{
                height: "100%",
                overflowY: "auto",
                WebkitOverflowScrolling: "touch" as any,
              }}
            >
              <div className="p-4 space-y-4" style={{ paddingBottom: "6rem" }}>
                {/* Location description */}
                <div className="bg-card rounded-xl border border-border p-4">
                  <p className="text-xs font-medium text-primary uppercase tracking-wider mb-2">
                    Location Analysis
                  </p>
                  <p className="text-sm text-foreground/90">
                    {selectedProject.locationDescription || "No AI analysis — photos saved locally."}
                  </p>
                  {selectedProject.lat && selectedProject.lng && (
                    <div className="flex items-center justify-between mt-2">
                      <button
                        className="text-xs text-primary hover:underline flex items-center gap-1 cursor-pointer"
                        title="Open in Google Maps navigation"
                        onClick={() => {
                          const url = `https://www.google.com/maps/dir/?api=1&destination=${selectedProject.lat},${selectedProject.lng}`;
                          window.open(url, '_blank');
                        }}
                      >
                        <Navigation size={10} />
                        {selectedProject.lat.toFixed(4)}, {selectedProject.lng.toFixed(4)}
                      </button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 text-[10px] gap-1 text-primary"
                        onClick={() => setStreetViewProject(selectedProject)}
                      >
                        <Eye size={10} />
                        Street View
                      </Button>
                    </div>
                  )}
                </div>

                {/* Source images — always visible so user can add photos */}
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                      <Image size={12} />
                      Location Photos ({selectedProject.imageUrls.length})
                    </p>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 text-[10px] gap-1"
                      onClick={() => photoInputRef.current?.click()}
                    >
                      <Plus size={10} />
                      Add Photos
                    </Button>
                    <input
                      ref={photoInputRef}
                      type="file"
                      accept="image/*"
                      multiple
                      className="hidden"
                      onChange={handleAddPhotos}
                    />
                  </div>
                  {selectedProject.imageUrls.length > 0 ? (
                    <div className="flex gap-2 overflow-x-auto pb-1">
                      {selectedProject.imageUrls.map((url, i) => (
                        <div
                          key={i}
                          className="w-24 h-24 rounded-lg overflow-hidden border border-border flex-shrink-0"
                        >
                          <img src={url} alt="" className="w-full h-full object-cover" />
                        </div>
                      ))}
                    </div>
                  ) : (
                    <button
                      className="w-full border-2 border-dashed border-border rounded-xl py-6 flex flex-col items-center gap-2 text-muted-foreground hover:border-primary/50 hover:text-primary transition-colors"
                      onClick={() => photoInputRef.current?.click()}
                    >
                      <Plus size={20} />
                      <span className="text-xs">Tap to add location photos</span>
                    </button>
                  )}
                </div>

                {/* Shot suggestions */}
                {selectedProject.shots.length > 0 && (
                  <div>
                    <p className="text-xs font-medium text-muted-foreground uppercase tracking-wider mb-2 flex items-center gap-1">
                      <Aperture size={12} />
                      Shot Suggestions ({selectedProject.shots.length})
                    </p>
                    <div className="space-y-3">
                      {selectedProject.shots.map((shot, i) => (
                        <div
                          key={i}
                          className="bg-card rounded-xl border border-border overflow-hidden"
                        >
                          {shot.generatedImageUrl && (
                            <div className="aspect-[16/9] overflow-hidden">
                              <img
                                src={shot.generatedImageUrl}
                                alt={shot.title}
                                className="w-full h-full object-cover"
                              />
                            </div>
                          )}
                          <div className="p-3">
                            <div className="flex items-center justify-between mb-1">
                              <p className="text-sm font-semibold">{shot.title}</p>
                              <span className="text-[10px] font-mono bg-secondary px-2 py-0.5 rounded-full">
                                {shot.focalLength}
                              </span>
                            </div>
                            <p className="text-xs text-muted-foreground">{shot.description}</p>
                            <div className="flex flex-wrap gap-1.5 mt-2">
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground">
                                {shot.angle}
                              </span>
                              <span className="text-[10px] px-2 py-0.5 rounded-full bg-secondary text-secondary-foreground">
                                {shot.lighting}
                              </span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {selectedProject.shots.length === 0 && (
                  <div className="bg-card rounded-xl border border-border p-4 text-center">
                    <Aperture size={24} className="text-muted-foreground mx-auto mb-2" />
                    <p className="text-sm font-medium mb-1">No AI shot suggestions yet</p>
                    <p className="text-xs text-muted-foreground">
                      Log in to Manus and use Location Scout to analyze this location and generate shot ideas.
                    </p>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
      {/* Edit Name Dialog */}
      <Dialog open={editingName} onOpenChange={setEditingName}>
        <DialogContent className="w-[90vw] max-w-sm rounded-xl">
          <DialogHeader>
            <DialogTitle>Rename Project</DialogTitle>
          </DialogHeader>
          <Input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="Project name"
            className="text-sm"
            autoFocus
            onKeyDown={(e) => e.key === "Enter" && handleSaveName()}
          />
          <DialogFooter className="flex gap-2 mt-2">
            <Button variant="ghost" className="flex-1" onClick={() => setEditingName(false)}>
              Cancel
            </Button>
            <Button className="flex-1" onClick={handleSaveName} disabled={!newName.trim()}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}