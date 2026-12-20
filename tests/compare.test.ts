import { describe, expect, it } from "vitest";
import {
  bars, compareImages, comparisonToCSV, cubicalPersistence, diagramFromJSON, diagramToCSV, diagramToJSON, ripsPersistence,
  wasserstein, wassersteinMatching, diagramFeatures, fitDiagramFeatures, type PersistencePair, type Bar,
} from "../src/index.js";
import { blockAverage, dumbbell, ring, withNoise } from "./fixtures/images.js";
import { rng } from "./helpers.js";

describe("compareImages: the two fixtures", () => {
  it("uses minPersistence as the noise floor and rejects conflicting thresholds", () => {
    const original = dumbbell(), copy = blockAverage(original, 4);
    const filtered = compareImages(original, copy, { minPersistence: 1e6 });
    expect(filtered.topologyChanged).toBe(false);
    expect(filtered).toEqual(compareImages(original, copy, { noiseFloor: 1e6 }));
    expect(compareImages(original, copy, { minPersistence: 0 }).noiseFloor).toBe(0);
    expect(() => compareImages(original, copy, { minPersistence: 1, noiseFloor: 2 })).toThrow(/minPersistence/);
  });

  it("rejects malformed endpoints before export, fitting or vectorization", () => {
    for (const death of [NaN, undefined, null, -Infinity, "Infinity", "2"]) {
      const pairs = [{ dim: 0, birth: -1, death }] as PersistencePair[];
      expect(() => diagramToJSON(pairs)).toThrow(/invalid bar/);
      expect(() => diagramToCSV(pairs)).toThrow(/invalid bar/);
      expect(() => diagramFeatures(pairs, { range: [0, 1] })).toThrow(/invalid bar/);
      expect(() => fitDiagramFeatures([pairs], { range: [0, 1] })).toThrow(/invalid bar/);
    }
  });
  it("finds the thin connection that lossy averaging breaks, at the bridge", () => {
    const original = dumbbell(), copy = blockAverage(original, 4);
    const result = compareImages(original, copy);
    expect(result.topologyChanged).toBe(true);
    const changes = result.features.filter(f => f.status !== "kept");
    expect(changes).toHaveLength(1);
    const [gained] = changes;
    expect(gained).toMatchObject({ dim: 0, status: "gained" });
    // A region split off: born at the disks' darkness, merging only when the faded bridge enters.
    expect(gained.b!.birth).toBeLessThan(40);
    expect(gained.b!.death).toBeGreaterThan(150);
    // The merge happens on the bridge, between the disks.
    expect(gained.b!.u).toBeGreaterThan(0.3);
    expect(gained.b!.u).toBeLessThan(0.7);
    expect(Math.abs(gained.b!.v - 0.5)).toBeLessThan(0.1);
    expect(result.summary.find(s => s.dim === 0)).toMatchObject({ gained: 1, lost: 0 });
  });

  it("reports no change when pixels differ but the topology is intact", () => {
    const original = ring(), copy = withNoise(original, 6, 7);
    let changed = 0;
    for (let i = 0; i < original.data.length; i++) if (copy.data[i] !== original.data[i]) changed++;
    expect(changed).toBeGreaterThan(0.45 * original.data.length); // noise clamped at white leaves the rest
    const result = compareImages(original, copy);
    expect(result.topologyChanged).toBe(false);
    expect(result.features.map(f => [f.dim, f.status])).toEqual([[0, "kept"], [1, "kept"]]);
    expect(Math.max(...result.features.map(f => f.shift))).toBeLessThanOrEqual(6);
  });

  it("compares images of different sizes through fractional places", () => {
    const small = ring(32), large = ring(64);
    const result = compareImages(small, large);
    expect(result.a).toEqual({ width: 32, height: 32 });
    expect(result.b).toEqual({ width: 64, height: 64 });
    const hole = result.features.find(f => f.dim === 1)!;
    expect(hole.status).toBe("kept");
    expect(Math.abs(hole.a!.u - hole.b!.u)).toBeLessThan(0.2);
  });

  it("accepts row arrays and validates options", () => {
    const rows = [[9, 9, 9], [9, 0, 9], [9, 9, 9]];
    expect(compareImages(rows, rows).topologyChanged).toBe(false);
    expect(() => compareImages(rows, rows, { noiseFloor: -1 })).toThrow(/noiseFloor/);
    expect(() => compareImages(rows, [[1, 2], [3]])).toThrow(/same length/);
  });
});

describe("wassersteinMatching", () => {
  const diagram = (r: () => number, n: number): Bar[] =>
    Array.from({ length: n }, () => { const b = r() * 10; return { birth: b, death: b + r() * 5 }; });

  it("attains the Wasserstein distance with a valid one-to-one matching", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const r = rng(seed), p = 1 + (seed % 3);
      const a = diagram(r, Math.floor(r() * 12)), b = diagram(r, Math.floor(r() * 12));
      if (seed % 4 === 0) { a.push({ birth: 0.5, death: Infinity }); b.push({ birth: 1.5, death: Infinity }); }
      const { distance, matches } = wassersteinMatching(a, b, p);
      expect(distance).toBe(wasserstein(a, b, p));
      const usedA = matches.filter(m => m.a >= 0).map(m => m.a).sort((x, y) => x - y);
      const usedB = matches.filter(m => m.b >= 0).map(m => m.b).sort((x, y) => x - y);
      expect(usedA).toEqual(a.map((_, i) => i));
      expect(usedB).toEqual(b.map((_, i) => i));
      const total = matches.reduce((s, m) => s + m.cost ** p, 0) ** (1 / p);
      expect(total).toBeCloseTo(distance, 9);
    }
  });

  it("refuses unequal essential counts and infinite p", () => {
    expect(() => wassersteinMatching([{ birth: 0, death: Infinity }], [])).toThrow(/essential/);
    expect(() => wassersteinMatching([], [], Infinity)).toThrow(/finite p/);
  });
});

describe("portable diagrams", () => {
  it("round-trip through JSON text, keeping infinity and pixel places", () => {
    const rips = ripsPersistence([[0, 0], [1, 0], [1, 1], [0, 1]]).pairs;
    expect(diagramFromJSON(JSON.parse(JSON.stringify(diagramToJSON(rips))))).toEqual(rips);
    const cubical = cubicalPersistence(ring(16)).pairs;
    const back = diagramFromJSON(JSON.parse(JSON.stringify(diagramToJSON(cubical))));
    expect(back).toEqual(cubical.map(p => ({ ...p })));
    expect(() => diagramFromJSON({ format: "other" })).toThrow(/tda-diagram/);
    expect(() => diagramFromJSON({ format: "tda-diagram", version: 1, pairs: [[0, 2, 1]] })).toThrow(/invalid pair/);
  });

  it("write CSV that spreadsheets and pandas read, infinity as inf", () => {
    const csv = diagramToCSV([{ dim: 0, birth: 0, death: Infinity }, { dim: 1, birth: 1, death: 1.5 }]);
    expect(csv).toBe("dim,birth,death\n0,0,inf\n1,1,1.5\n");
    const located = diagramToCSV(cubicalPersistence(ring(16)).pairs);
    expect(located.split("\n")[0]).toBe("dim,birth,death,birth_at,death_at");
    const comparison = compareImages(dumbbell(), blockAverage(dumbbell(), 4));
    const rows = comparisonToCSV(comparison).trim().split("\n");
    expect(rows).toHaveLength(comparison.features.length + 1);
    expect(rows.every(row => row.split(",").length === 19)).toBe(true);
    expect(bars(diagramFromJSON(diagramToJSON(cubicalPersistence(ring(16)).pairs)), 1)).toHaveLength(1);
  });
});
