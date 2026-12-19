import { expect, test } from "vitest";
import { compareImages } from "../src/index.ts";
import { changes, connectivityFor, defaultFloor, describe, fitSize, markers, statusOf, toGrid, verdict } from "../studio/lab.js";
import { labSamples } from "../studio/lab-samples.js";

test("pixels become the grid compareImages filters, per mode", () => {
  // opaque black, transparent, half-transparent white, opaque mid-grey
  const rgba = Uint8ClampedArray.of(0, 0, 0, 255, 0, 0, 0, 0, 255, 255, 255, 128, 128, 128, 128, 255);
  expect([...toGrid(rgba, 2, 2, "brightness").data]).toEqual([0, 255, 255, 128]);
  expect([...toGrid(rgba, 2, 2, "transparency").data]).toEqual([0, 255, 127, 0]);
  expect(connectivityFor("transparency")).toBe(8);
  expect(connectivityFor("brightness")).toBe(4);
  expect(fitSize(1280, 640)).toEqual({ width: 320, height: 160 });
  expect(fitSize(50, 20)).toEqual({ width: 50, height: 20 });
});

test("the thin-bridge sample reads as one gained region, marked on the copy at the bridge", () => {
  const { original, copy } = labSamples.bridge.make();
  const comparison = compareImages(original, copy, { connectivity: connectivityFor("brightness") });
  expect(defaultFloor(original, copy)).toBe(comparison.noiseFloor);
  const list = changes(comparison);
  expect(list).toHaveLength(1);
  expect(list[0]).toMatchObject({ n: 1, status: "gained", kind: "dark region" });
  expect(verdict(comparison)).toBe("Shapes changed: 1 gained; 1 kept.");
  expect(markers(list, "a")).toEqual([]);
  const [mark] = markers(list, "b");
  expect(mark.u).toBeGreaterThan(0.3);
  expect(mark.u).toBeLessThan(0.7);
  expect(Math.abs(mark.v - 0.5)).toBeLessThan(0.05);
  expect(describe(list[0])).toMatch(/^A new dark region in the copy \(20–196\.3\) at \(\d+, 48\)\.$/);
});

test("the noisy-ring sample reads as intact, with nothing to mark", () => {
  const { original, copy } = labSamples.ring.make();
  const comparison = compareImages(original, copy);
  expect(changes(comparison)).toEqual([]);
  expect(verdict(comparison)).toBe("Shapes intact: all 2 features above the noise floor kept.");
});

test("a kept feature past the tolerance is reported as moved, on both sides", () => {
  const ring = labSamples.ring.make().original;
  const darker = { ...ring, data: ring.data.map((v) => (v === 255 ? 160 : v)) }; // the gap fills earlier
  const comparison = compareImages(ring, darker, { noiseFloor: 10 });
  const list = changes(comparison);
  expect(list.some((c) => c.status === "moved" && c.kind === "enclosed gap")).toBe(true);
  const moved = list.find((c) => c.kind === "enclosed gap");
  expect(statusOf(comparison.features.find((f) => f.dim === 1), comparison.tolerance)).toBe("moved");
  expect(markers([moved], "a")).toHaveLength(1);
  expect(markers([moved], "b")).toHaveLength(1);
  expect(describe(moved)).toMatch(/moved by 95: 20–255 → 20–160/);
});

test("the darkest value changing is not a moved shape", () => {
  const ring = labSamples.ring.make().original;
  const deeper = { ...ring, data: ring.data.map((v) => (v === 20 ? 0 : v)) }; // ink 20 -> 0
  const comparison = compareImages(ring, deeper, { noiseFloor: 10 });
  expect(comparison.features.find((f) => f.a?.death === Infinity).shift).toBe(20);
  expect(comparison.summary.find((s) => s.dim === 0).moved).toBe(0);
  expect(changes(comparison).filter((c) => c.dim === 0)).toEqual([]);
});
