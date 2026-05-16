typescript
import { useState, useEffect, useCallback, useRef } from "react";

export interface DeviceOrientationData {
  /** Compass heading in degrees (0-360, 0=North, 90=East) */
  heading: number | null;
  /** Camera elevation angle in degrees.
   *  0 = phone held vertically, camera pointing at horizon
   *  +90 = phone tilted back, camera pointing straight up at zenith
   *  -90 = phone tilted forward, camera pointing at ground
   */
  tilt: number | null;
  /** Raw sensor values for debugging */
  rawAlpha: number | null;
  rawBeta: number | null;
  rawGamma: number | null;
  /** Whether orientation is available */
  isSupported: boolean;
  /** Whether permission has been granted */
  hasPermission: boolean;
  /** Request permission (needed on iOS 13+) */
  requestPermission: () => Promise<boolean>;
}

export function useDeviceOrientation(): DeviceOrientationData {
  const [heading, setHeading] = useState<number | null>(null);
  const [tilt, setTilt] = useState<number | null>(null);
  const [rawAlpha, setRawAlpha] = useState<number | null>(null);
  const [rawBeta, setRawBeta] = useState<number | null>(null);
  const [rawGamma, setRawGamma] = useState<number | null>(null);
  const [isSupported, setIsSupported] = useState(false);
  const [hasPermission, setHasPermission] = useState(false);
  const listenerAdded = useRef(false);

  useEffect(() => {
    const supported =
      typeof window !== "undefined" &&
      ("DeviceOrientationEvent" in window || "ondeviceorientation" in window);
    setIsSupported(supported);
  }, []);

  const handleOrientation = useCallback((event: DeviceOrientationEvent) => {
    const alpha = event.alpha;
    const beta = event.beta;
    const gamma = event.gamma;

    setRawAlpha(alpha);
    setRawBeta(beta);
    setRawGamma(gamma);

    // ── Compass heading ──
    // iOS provides webkitCompassHeading (0=N, 90=E, 180=S, 270=W)
    const webkitHeading = (event as any).webkitCompassHeading;
    if (webkitHeading !== undefined && webkitHeading !== null) {
      setHeading(webkitHeading);
    } else if (alpha !== null) {
      // Android: alpha is 0-360 measured counter-clockwise from north
      // Compass heading = (360 - alpha) % 360
      setHeading((360 - alpha) % 360);
    }

    // ── Camera elevation (tilt) ──
    // We compute where the phone's rear camera is pointing in elevation.
    //
    // DeviceOrientation in portrait mode:
    //   beta  = front-to-back tilt (0-180 in portrait, can be -180 to 180)
    //   gamma = left-to-right tilt (-90 to 90)
    //
    // When phone is in portrait (held upright):
    //   beta ≈ 90  → camera points at horizon → elevation = 0°
    //   beta ≈ 0   → phone flat, screen up, camera points at zenith → elevation = +90°
    //   beta ≈ 180 → phone flat, screen down, camera points at nadir → elevation = -90°
    //
    // The camera looks out the BACK of the phone.
    // elevation = 90 - beta
    //   beta=90  → elevation=0   (horizon) ✓
    //   beta=0   → elevation=+90 (zenith/sky) ✓
    //   beta=180 → elevation=-90 (ground) ✓

    if (beta !== null) {
      let elevation: number;

      if (beta >= -90 && beta <= 180) {
        elevation = 90 - beta;
      } else {
        elevation = 90 - Math.max(0, Math.min(180, beta));
      }

      // Compensate for gamma (side tilt) — when phone is tilted sideways,
      // the effective elevation changes. Apply a small correction.
      if (gamma !== null) {
        const gammaRad = (gamma * Math.PI) / 180;
        // When phone is tilted sideways, the effective forward tilt changes
        // This is a simplified correction for moderate gamma values
        const gammaCorrection = Math.abs(gamma) > 45
          ? (Math.abs(gamma) - 45) * 0.3 * Math.sign(elevation)
          : 0;
        elevation -= gammaCorrection;
      }

      elevation = Math.max(-90, Math.min(90, elevation));
      setTilt(elevation);
    }
  }, []);

  const addListener = useCallback(() => {
    if (listenerAdded.current) return;
    window.addEventListener("deviceorientation", handleOrientation, true);
    listenerAdded.current = true;
    setHasPermission(true);
  }, [handleOrientation]);

  const requestPermission = useCallback(async (): Promise<boolean> => {
    const DOE = DeviceOrientationEvent as any;
    if (typeof DOE.requestPermission === "function") {
      try {
        const permission = await DOE.requestPermission();
        if (permission === "granted") {
          addListener();
          return true;
        }
        return false;
      } catch {
        return false;
      }
    } else {
      addListener();
      return true;
    }
  }, [addListener]);

  useEffect(() => {
    if (!isSupported) return;
    const DOE = DeviceOrientationEvent as any;
    if (typeof DOE.requestPermission !== "function") {
      addListener();
    }
    return () => {
      if (listenerAdded.current) {
        window.removeEventListener("deviceorientation", handleOrientation, true);
        listenerAdded.current = false;
      }
    };
  }, [isSupported, addListener, handleOrientation]);

  return {
    heading,
    tilt,
    rawAlpha,
    rawBeta,
    rawGamma,
    isSupported,
    hasPermission,
    requestPermission,
  };
}