export type ScreenPoint = {
  x: number;
  y: number;
  visible: boolean;
};

function projectAxis(deltaDeg: number, fullFovDeg: number): number | null {
  const halfFovDeg = fullFovDeg / 2;
  if (halfFovDeg <= 0 || Math.abs(deltaDeg) >= 89.9) return null;

  const deltaRad = (deltaDeg * Math.PI) / 180;
  const halfFovRad = (halfFovDeg * Math.PI) / 180;
  const denominator = Math.tan(halfFovRad);

  if (!Number.isFinite(denominator) || denominator === 0) return null;

  const projected = Math.tan(deltaRad) / denominator;
  return Number.isFinite(projected) ? projected : null;
}

export function projectSkyToScreen(
  azDeg: number,
  altDeg: number,
  camHeading: number,
  camTilt: number,
  width: number,
  height: number,
  hFovDeg: number,
  vFovDeg: number,
  angleDiff: (a: number, b: number) => number
): ScreenPoint {
  const dAz = angleDiff(azDeg, camHeading);
  const dAlt = altDeg - camTilt;

  const projectedX = projectAxis(dAz, hFovDeg);
  const projectedY = projectAxis(dAlt, vFovDeg);
  const visible = projectedX !== null && projectedY !== null && Math.abs(projectedX) <= 1 && Math.abs(projectedY) <= 1;

  return {
    x: width / 2 + (projectedX ?? Math.sign(dAz || 1) * 2) * (width / 2),
    y: height / 2 - (projectedY ?? Math.sign(dAlt || 1) * 2) * (height / 2),
    visible,
  };
}
