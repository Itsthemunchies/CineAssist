typescript
// Lens focal lengths available in the viewfinder (14mm removed per v10 update)
export const FOCAL_LENGTHS = [24, 35, 50, 85, 100, 135, 200] as const;

// Sensor formats with crop factors relative to full frame (36mm x 24mm)
export const SENSOR_FORMATS = [
  { name: "Full Frame", cropFactor: 1.0, width: 36, height: 24 },
  { name: "Super 35", cropFactor: 1.5, width: 24.89, height: 18.66 },
  { name: "ARRI Alexa", cropFactor: 1.33, width: 28.17, height: 18.13 },
  { name: "RED Dragon", cropFactor: 1.35, width: 30.72, height: 15.21 },
  { name: "Micro 4/3", cropFactor: 2.0, width: 17.3, height: 13 },
] as const;

// Aspect ratios for overlay
export const ASPECT_RATIOS = [
  { name: "2.39:1 Anamorphic", value: 2.39 },
  { name: "1.85:1 Flat", value: 1.85 },
  { name: "16:9 HD", value: 16 / 9 },
  { name: "4:3 Academy", value: 4 / 3 },
  { name: "1:1 Square", value: 1 },
  { name: "1.43:1 IMAX", value: 1.43 },
] as const;

// Color temperature reference points
export const KELVIN_REFERENCES = [
  { kelvin: 1800, label: "Candle", color: "#ff8a00" },
  { kelvin: 2700, label: "Tungsten", color: "#ffb347" },
  { kelvin: 3200, label: "Halogen", color: "#ffc87c" },
  { kelvin: 4100, label: "Moonlight", color: "#ffddb0" },
  { kelvin: 5000, label: "Horizon", color: "#fff4e5" },
  { kelvin: 5600, label: "Daylight", color: "#fff8f0" },
  { kelvin: 6500, label: "Overcast", color: "#f0f4ff" },
  { kelvin: 7500, label: "Shade", color: "#dde6ff" },
  { kelvin: 10000, label: "Blue Sky", color: "#c0d4ff" },
] as const;

// Safe area percentages (EBU/SMPTE standards)
export const TITLE_SAFE = 0.1; // 10% inset
export const ACTION_SAFE = 0.05; // 5% inset

// Composition guide types
export const COMPOSITION_GUIDES = [
  { id: "rule-of-thirds", label: "Rule of Thirds" },
  { id: "golden-ratio", label: "Golden Ratio" },
  { id: "phi-grid", label: "Phi Grid" },
  { id: "diagonal", label: "Diagonal" },
  { id: "triangle", label: "Triangle" },
  { id: "center-cross", label: "Center Cross" },
] as const;

export type CompositionGuideId = typeof COMPOSITION_GUIDES[number]["id"];