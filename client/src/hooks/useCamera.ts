typescript
import { useState, useRef, useCallback, useEffect } from "react";

interface UseCameraOptions {
  facingMode?: "user" | "environment";
  width?: number;
  height?: number;
}

export function useCamera(options: UseCameraOptions = {}) {
  const { facingMode = "environment", width = 1280, height = 720 } = options;
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [isActive, setIsActive] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const startCamera = useCallback(async () => {
    try {
      setError(null);

      // Stop any existing stream first
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }

      const constraints: MediaStreamConstraints = {
        video: {
          facingMode: { ideal: facingMode },
          width: { ideal: width },
          height: { ideal: height },
        },
        audio: false,
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;

      const video = videoRef.current;
      if (!video) {
        console.warn("[useCamera] videoRef not attached to DOM yet");
        // Store stream, it will be attached when video element mounts
        setIsActive(true);
        return;
      }

      // Critical: set attributes for iOS Safari compatibility
      video.setAttribute("autoplay", "");
      video.setAttribute("playsinline", "");
      video.setAttribute("muted", "");
      video.muted = true;
      video.playsInline = true;

      // Set the stream
      video.srcObject = stream;

      // Wait for video to be ready to play
      await new Promise<void>((resolve, reject) => {
        const onLoadedMetadata = () => {
          video.removeEventListener("loadedmetadata", onLoadedMetadata);
          video.removeEventListener("error", onError);
          resolve();
        };
        const onError = () => {
          video.removeEventListener("loadedmetadata", onLoadedMetadata);
          video.removeEventListener("error", onError);
          reject(new Error("Video failed to load"));
        };

        // If metadata already loaded (e.g. re-using same element)
        if (video.readyState >= 1) {
          resolve();
        } else {
          video.addEventListener("loadedmetadata", onLoadedMetadata);
          video.addEventListener("error", onError);
        }
      });

      // Explicitly call play() — critical for iOS Safari
      try {
        await video.play();
      } catch (playErr) {
        // play() can fail if user hasn't interacted yet; log but don't fail
        console.warn("[useCamera] play() rejected:", playErr);
      }

      setIsActive(true);
    } catch (err: any) {
      console.error("[useCamera] Error:", err);
      const msg =
        err.name === "NotAllowedError"
          ? "Camera access denied. Please allow camera permissions."
          : err.name === "NotFoundError"
          ? "No camera found on this device."
          : err.name === "NotReadableError"
          ? "Camera is in use by another app."
          : `Camera error: ${err.message}`;
      setError(msg);
      setIsActive(false);
    }
  }, [facingMode, width, height]);

  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsActive(false);
  }, []);

  // If the video element mounts after startCamera was called, attach the stream
  useEffect(() => {
    const video = videoRef.current;
    const stream = streamRef.current;
    if (video && stream && !video.srcObject) {
      video.setAttribute("autoplay", "");
      video.setAttribute("playsinline", "");
      video.setAttribute("muted", "");
      video.muted = true;
      video.playsInline = true;
      video.srcObject = stream;
      video.play().catch(() => {});
    }
  });

  const captureFrame = useCallback((): string | null => {
    const video = videoRef.current;
    if (!video || !isActive || video.videoWidth === 0) return null;
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d");
    if (!ctx) return null;
    ctx.drawImage(video, 0, 0);
    return canvas.toDataURL("image/jpeg", 0.92);
  }, [isActive]);

  const getImageData = useCallback(
    (sx = 0, sy = 0, sw?: number, sh?: number): ImageData | null => {
      const video = videoRef.current;
      if (!video || !isActive || video.videoWidth === 0) return null;
      const canvas = document.createElement("canvas");
      const w = sw || video.videoWidth;
      const h = sh || video.videoHeight;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(video, sx, sy, w, h, 0, 0, w, h);
      return ctx.getImageData(0, 0, w, h);
    },
    [isActive]
  );

  useEffect(() => {
    return () => {
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  return {
    videoRef,
    isActive,
    error,
    startCamera,
    stopCamera,
    captureFrame,
    getImageData,
  };
}