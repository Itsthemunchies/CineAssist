import { describe, expect, it } from "vitest";
import { projectSkyToScreen } from "../client/src/pages/sunProjection";

const angleDiff = (a: number, b: number) => {
  let d = a - b;
  while (d > 180) d -= 360;
  while (d < -180) d += 360;
  return d;
};

describe("projectSkyToScreen", () => {
  it("keeps the target centered when camera heading and tilt match", () => {
    const point = projectSkyToScreen(120, 18, 120, 18, 390, 844, 65, 50, angleDiff);

    expect(point.visible).toBe(true);
    expect(point.x).toBeCloseTo(195, 5);
    expect(point.y).toBeCloseTo(422, 5);
  });

  it("moves points to the screen edge at half FOV", () => {
    const point = projectSkyToScreen(32.5, 0, 0, 0, 390, 844, 65, 50, angleDiff);

    expect(point.visible).toBe(true);
    expect(point.x).toBeCloseTo(390, 4);
  });

  it("marks points beyond the camera frustum as off-screen", () => {
    const point = projectSkyToScreen(50, 0, 0, 0, 390, 844, 65, 50, angleDiff);

    expect(point.visible).toBe(false);
    expect(point.x).toBeGreaterThan(390);
  });
});
