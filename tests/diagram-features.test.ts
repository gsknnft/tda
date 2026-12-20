import { describe, expect, it } from "vitest";
import { cubicalPersistence, diagramFeatures, featureNames, featuresToCSV, fitDiagramFeatures, ripsPersistence, transformDiagramFeatures, type PersistencePair } from "../src/index.js";
import { dumbbell, ring } from "./fixtures/images.js";
import { rng } from "./helpers.js";

const circle = (n: number, noise: number, seed: number) => {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const a = (2 * Math.PI * i) / n;
    return [Math.cos(a) + noise * (r() - 0.5), Math.sin(a) + noise * (r() - 0.5)];
  });
};
const blob = (n: number, seed: number) => {
  const r = rng(seed);
  return Array.from({ length: n }, () => [r() * 2 - 1, r() * 2 - 1]);
};

describe("diagramFeatures", () => {
  it("has a fixed, named layout that depends only on the options", () => {
    const opts = { range: [0, 2] as const, dims: [0, 1], bins: 8, levels: 2 };
    const names = featureNames(opts);
    expect(names).toHaveLength(2 * (6 + 8 + 2 * 8));
    expect(names.slice(0, 7)).toEqual([
      "h0.count", "h0.essential", "h0.total_persistence", "h0.max_lifetime", "h0.mean_lifetime", "h0.entropy", "h0.betti.0",
    ]);
    expect(names).toContain("h1.landscape.2.7");
    expect(new Set(names).size).toBe(names.length);
    const a = diagramFeatures(ripsPersistence(circle(40, 0.1, 1), { maxDim: 1 }).pairs, opts);
    const b = diagramFeatures(ripsPersistence(blob(15, 2), { maxDim: 1 }).pairs, opts);
    const empty = diagramFeatures([], opts);
    for (const v of [a, b, empty]) {
      expect(v.names).toEqual(names);
      expect(v.values).toHaveLength(names.length);
      expect(v.values.every(Number.isFinite)).toBe(true);
    }
    expect(empty.values.every(x => x === 0)).toBe(true);
  });

  it("computes the statistics, curves and landscapes it names", () => {
    const pairs: PersistencePair[] = [
      { dim: 0, birth: 0, death: Infinity },
      { dim: 0, birth: 0, death: 1 },
      { dim: 0, birth: 0, death: 3 },
      { dim: 1, birth: 1, death: 2 },
    ];
    const { values, names } = diagramFeatures(pairs, { range: [0, 4], bins: 5, levels: 1 });
    const at = (name: string) => values[names.indexOf(name)];
    expect(at("h0.count")).toBe(2);
    expect(at("h0.essential")).toBe(1);
    expect(at("h0.total_persistence")).toBe(4);
    expect(at("h0.max_lifetime")).toBe(3);
    expect(at("h0.mean_lifetime")).toBe(2);
    expect(at("h1.count")).toBe(1);
    expect(at("h1.entropy")).toBe(0);
    // grid 0, 1, 2, 3, 4
    expect([0, 1, 2, 3, 4].map(i => at(`h0.betti.${i}`))).toEqual([3, 2, 2, 1, 1]);
    expect([0, 1, 2, 3, 4].map(i => at(`h1.betti.${i}`))).toEqual([0, 1, 0, 0, 0]);
    // the essential bar is clipped to [0, 4], so the top landscape peaks at 2 in the middle
    expect([0, 1, 2, 3, 4].map(i => at(`h0.landscape.1.${i}`))).toEqual([0, 1, 2, 1, 0]);
    expect([0, 1, 2, 3, 4].map(i => at(`h1.landscape.1.${i}`))).toEqual([0, 0, 0, 0, 0]);
  });

  it("separates circles from blobs with a nearest-centroid rule on the vectors", () => {
    const opts = { range: [0, 1.5] as const, bins: 12, levels: 2 };
    const vec = (pts: number[][]) => diagramFeatures(ripsPersistence(pts, { maxDim: 1 }).pairs, opts).values;
    const train = [
      ...[1, 2, 3, 4].map(s => ({ x: vec(circle(36, 0.2, s)), y: "circle" })),
      ...[5, 6, 7, 8].map(s => ({ x: vec(blob(36, s)), y: "blob" })),
    ];
    const centroid = (label: string) => {
      const rows = train.filter(r => r.y === label).map(r => r.x);
      return rows[0].map((_, j) => rows.reduce((s, r) => s + r[j], 0) / rows.length);
    };
    const c = { circle: centroid("circle"), blob: centroid("blob") };
    const dist = (a: Float64Array, b: number[]) => a.reduce((s, v, j) => s + (v - b[j]) ** 2, 0);
    const guess = (x: Float64Array) => (dist(x, c.circle) < dist(x, c.blob) ? "circle" : "blob");
    for (const s of [11, 12, 13, 14, 15]) {
      expect(guess(vec(circle(36, 0.2, s)))).toBe("circle");
      expect(guess(vec(blob(36, s + 10)))).toBe("blob");
    }
  });

  it("describes images on a fixed 8-bit range", () => {
    const opts = { range: [0, 255] as const, bins: 8 };
    const at = (img: number[][], name: string) => {
      const f = diagramFeatures(cubicalPersistence(img).pairs, opts);
      return f.values[f.names.indexOf(name)];
    };
    expect(at(ring(64), "h1.count") + at(ring(64), "h1.essential")).toBeGreaterThan(0);
    expect(at(dumbbell(64), "h1.count") + at(dumbbell(64), "h1.essential")).toBe(0);
  });

  it("rejects options that would make rows incomparable", () => {
    expect(() => featureNames({ range: [1, 1] })).toThrow(/range/);
    expect(() => featureNames({ range: [0, Infinity] })).toThrow(/range/);
    expect(() => featureNames({ range: [0, 1], bins: 1 })).toThrow(/bins/);
    expect(() => featureNames({ range: [0, 1], dims: [-1] })).toThrow(/dims/);
    expect(() => diagramFeatures([{ dim: 0, birth: 2, death: 1 }], { range: [0, 1] })).toThrow(/invalid bar/);
  });

  it("writes rows as CSV with an optional label column", () => {
    const opts = { range: [0, 1] as const, dims: [0], bins: 2, levels: 0 };
    const names = featureNames(opts);
    const row = diagramFeatures([{ dim: 0, birth: 0, death: 0.5 }], opts).values;
    const csv = featuresToCSV([row, row], names, ["a", 'b,"c"']);
    expect(csv.split("\n")[0]).toBe("label,h0.count,h0.essential,h0.total_persistence,h0.max_lifetime,h0.mean_lifetime,h0.entropy,h0.betti.0,h0.betti.1");
    expect(csv.split("\n")[2]).toBe('"b,""c""",1,0,0.5,0.5,0.5,0,1,0');
    expect(() => featuresToCSV([row], names, [])).toThrow(/label/);
    expect(() => featuresToCSV([row.subarray(1)], names)).toThrow(/values/);
  });
});
it("fitted settings survive JSON and keep training scales and columns on held-out data", () => {
  const settings = fitDiagramFeatures([
    [{ dim: 0, birth: -1, death: Infinity }, { dim: 1, birth: 2, death: 5 }],
    [{ dim: 9, birth: -100, death: 100 }],
  ], { dims: [1, 0], bins: 4, levels: 1 });
  expect(settings.range).toEqual([-1, 5]);
  const heldOut = [{ dim: 1, birth: 4, death: 200 }];
  const json = JSON.parse(JSON.stringify(settings));
  expect(transformDiagramFeatures(heldOut, json)).toEqual(diagramFeatures(heldOut, settings));
  expect(transformDiagramFeatures([], json).names).toEqual(transformDiagramFeatures(heldOut, json).names);
  expect(transformDiagramFeatures(heldOut, json).names[0]).toBe("h1.count");
});

it("degenerate training ranges need explicit bounds and settings versions are checked", () => {
  expect(() => fitDiagramFeatures([[{ dim: 0, birth: 0, death: Infinity }]])).toThrow("explicit range");
  const settings = fitDiagramFeatures([], { range: [0, 255] });
  expect(settings.range).toEqual([0, 255]);
  expect(() => fitDiagramFeatures([], { range: [0, 1], dims: [0, 0] })).toThrow("distinct");
  expect(() => transformDiagramFeatures([], { ...settings, version: 2 })).toThrow("version");
});
