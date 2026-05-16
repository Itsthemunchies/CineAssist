typescript
import { useState, useEffect, useCallback } from "react";

export interface ShotSuggestion {
  title: string;
  description: string;
  focalLength: string;
  angle: string;
  lighting: string;
  composition: string;
  settings?: string;
  generatedImageUrl?: string;
}

export interface LocationProject {
  id: string;
  name: string;
  createdAt: number;
  lat: number | null;
  lng: number | null;
  locationDescription: string;
  imageUrls: string[];
  shots: ShotSuggestion[];
}

const DB_NAME = "cineassist_projects";
const DB_VERSION = 1;
const STORE_NAME = "location_projects";

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (e) => {
      const db = (e.target as IDBOpenDBRequest).result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: "id" });
        store.createIndex("createdAt", "createdAt", { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getAllProjects(): Promise<LocationProject[]> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readonly");
    const store = tx.objectStore(STORE_NAME);
    const idx = store.index("createdAt");
    const req = idx.getAll();
    req.onsuccess = () => resolve((req.result as LocationProject[]).reverse());
    req.onerror = () => reject(req.error);
  });
}

async function saveProject(project: LocationProject): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.put(project);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

async function deleteProjectById(id: string): Promise<void> {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, "readwrite");
    const store = tx.objectStore(STORE_NAME);
    const req = store.delete(id);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

export function useLocationProjects() {
  const [projects, setProjects] = useState<LocationProject[]>([]);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const all = await getAllProjects();
      setProjects(all);
    } catch (e) {
      console.error("Failed to load projects:", e);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  const addProject = useCallback(
    async (project: LocationProject) => {
      await saveProject(project);
      await refresh();
    },
    [refresh]
  );

  const removeProject = useCallback(
    async (id: string) => {
      await deleteProjectById(id);
      await refresh();
    },
    [refresh]
  );

  const updateProject = useCallback(
    async (project: LocationProject) => {
      await saveProject(project);
      await refresh();
    },
    [refresh]
  );

  return { projects, loading, addProject, removeProject, updateProject, refresh };
}