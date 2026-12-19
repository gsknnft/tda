import { describe, expect, it } from "vitest";
import { DistanceMatrix, bars, bettiAt, ripsPersistence, type PersistencePair } from "../src/index.js";
import { rng } from "./helpers.js";

const close = (a: number, b: number) => Math.abs(a - b) < 1e-9;
const finiteOf = (pairs: PersistencePair[], dim: number) => bars(pairs, dim).filter((b) => Number.isFinite(b.death));

/** Betti numbers of Rips(eps) from boundary ranks over Z/2: an independent, brute-force oracle. */
function bruteBetti(dm: DistanceMatrix, eps: number): number[] {
  const n = dm.size;
  const simplices: number[][][] = [[], [], [], []];
  const inside = (s: number[]) => s.every((a, x) => s.every((b, y) => y <= x || dm.get(a, b) <= eps));
  const grow = (s: number[]) => {
    simplices[s.length - 1].push(s);
    if (s.length === 4) return;
    for (let v = s[s.length - 1] + 1; v < n; v++) if (inside([...s, v])) grow([...s, v]);
  };
  for (let v = 0; v < n; v++) grow([v]);
  const index = simplices.map((level) => new Map(level.map((s, i) => [s.join(","), i])));
  const rank = (k: number) => {
    // rank of the boundary map from k-simplices to (k-1)-simplices, by elimination over GF(2)
    const rows = simplices[k].map((s) => {
      const v = new Uint8Array(simplices[k - 1].length);
      for (let drop = 0; drop < s.length; drop++) v[index[k - 1].get(s.filter((_, i) => i !== drop).join(","))!] ^= 1;
      return v;
    });
    let r = 0;
    for (let col = 0; col < (simplices[k - 1].length); col++) {
      const pivot = rows.findIndex((row, i) => i >= r && row[col]);
      if (pivot < 0) continue;
      [rows[r], rows[pivot]] = [rows[pivot], rows[r]];
      for (let i = 0; i < rows.length; i++) if (i !== r && rows[i][col]) for (let c = 0; c < rows[i].length; c++) rows[i][c] ^= rows[r][c];
      r++;
    }
    return r;
  };
  const r = [0, rank(1), rank(2), rank(3)];
  return [0, 1, 2].map((k) => simplices[k].length - r[k] - r[k + 1]);
}

describe("ripsPersistence: exact diagrams", () => {
  it("agrees across implicit and explicit H1 clearing on tied and thresholded metrics", () => {
    for (let seed = 1; seed <= 15; seed++) {
      const r = rng(seed);
      const dm = DistanceMatrix.fromFunction(18, () => Math.floor(5 * r()));
      const options = { threshold: 1 + seed % 4, keepZeroPersistence: true };
      const h1 = ripsPersistence(dm, options);
      const h2 = ripsPersistence(dm, { ...options, maxDim: 2 });
      expect(h1.pairs).toEqual(h2.pairs.filter(p => p.dim < 2));
      expect(h1.stats.apparentPairs[0]).toEqual(h2.stats.apparentPairs[0]);
    }
  });

  it("preserves tie order through the radix path including signed zeros", () => {
    const dm = DistanceMatrix.fromFunction(132, (a, b) => (a + b) % 2 ? -0 : 0);
    const { stats, pairs } = ripsPersistence(dm, { keepZeroPersistence: true });
    expect(stats.edges).toBe(8646);
    expect(stats.apparentPairs).toEqual([8515]);
    expect(pairs.filter(p => p.dim === 1)).toHaveLength(8515);
    expect(pairs.every(p => p.birth === 0 && (p.death === 0 || p.death === Infinity))).toBe(true);
  });
  it("streams tied octahedron faces with the same essential and finite void", () => {
    const points = [[1,0,0], [-1,0,0], [0,1,0], [0,-1,0], [0,0,1], [0,0,-1]];
    for (const cloud of [points, [...points.slice(2), ...points.slice(0, 2), points[0]]]) {
      for (const threshold of [Math.SQRT2, 2]) {
        const { pairs } = ripsPersistence(cloud, { maxDim: 2, threshold });
        expect(bars(pairs, 2)).toEqual([{ birth: Math.SQRT2, death: threshold === 2 ? 2 : Infinity }]);
      }
    }
  });

  it("keeps wide coface keys exact above the uint32 range", () => {
    const local = [[1,0,0], [-1,0,0], [0,1,0], [0,-1,0], [0,0,1], [0,0,-1]];
    const isolated = Array.from({ length: 584 }, (_, i) => [100 + i * 3, 0, 0]);
    const options = { maxDim: 2, threshold: 2, collapse: false } as const;
    const expected = ripsPersistence(local, options);
    const compact = ripsPersistence(local, { ...options, compactCofaceKeys: true });
    expect(compact).toEqual(expected);
    const result = ripsPersistence([...isolated, ...local], { ...options, compactCofaceKeys: true });
    expect(bars(result.pairs, 2)).toEqual(bars(expected.pairs, 2));
    expect(bars(result.pairs, 2)).toEqual([{ birth: Math.SQRT2, death: 2 }]);
  });

  it("counts all tied triangles against the budget even when cleared or apparent", () => {
    const points = Array.from({ length: 8 }, () => [0]);
    const options = { maxDim: 2, keepZeroPersistence: true, maxSimplices: 56 };
    const { pairs, stats } = ripsPersistence(points, options);
    expect(stats.columns).toEqual([21, 35]);
    expect(bars(pairs, 2)).toEqual(Array(35).fill({ birth: 0, death: 0 }));
    expect(() => ripsPersistence(points, { ...options, maxSimplices: 55 })).toThrow(/triangles/);
  });

  it("unit square: three merges at 1, one loop [1, sqrt 2)", () => {
    const { pairs } = ripsPersistence([[0, 0], [1, 0], [1, 1], [0, 1]], { maxDim: 2 });
    expect(finiteOf(pairs, 0).map((b) => b.death)).toEqual([1, 1, 1]);
    expect(bars(pairs, 0).filter((b) => b.death === Infinity)).toHaveLength(1);
    const h1 = bars(pairs, 1);
    expect(h1).toHaveLength(1);
    expect(close(h1[0].birth, 1) && close(h1[0].death, Math.SQRT2)).toBe(true);
    expect(bars(pairs, 2)).toHaveLength(0);
  });

  it("regular hexagon: a loop [1, sqrt 3) that becomes a void [sqrt 3, 2) (the octahedron)", () => {
    const hex = Array.from({ length: 6 }, (_, k) => [Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3)]);
    const { pairs } = ripsPersistence(hex, { maxDim: 2 });
    const [h1] = bars(pairs, 1), [h2] = bars(pairs, 2);
    expect(bars(pairs, 1)).toHaveLength(1);
    expect(close(h1.birth, 1) && close(h1.death, Math.sqrt(3))).toBe(true);
    expect(bars(pairs, 2)).toHaveLength(1);
    expect(close(h2.birth, Math.sqrt(3)) && close(h2.death, 2)).toBe(true);
  });

  it("a noisy circle has one dominant loop", () => {
    const r = rng(7);
    const pts = Array.from({ length: 60 }, (_, k) => {
      const a = (2 * Math.PI * k) / 60;
      return [Math.cos(a) + 0.05 * (r() - 0.5), Math.sin(a) + 0.05 * (r() - 0.5)];
    });
    const h1 = finiteOf(ripsPersistence(pts).pairs, 1).map((b) => b.death - b.birth).sort((a, b) => b - a);
    expect(h1[0]).toBeGreaterThan(1.4);
    expect(h1[1] ?? 0).toBeLessThan(0.1);
  });

  it("figure eight: two loops", () => {
    const pts: number[][] = [];
    for (let k = 0; k < 40; k++) {
      const a = (2 * Math.PI * k) / 40;
      pts.push([Math.cos(a) - 1, Math.sin(a)], [Math.cos(a + Math.PI / 40) + 1.05, Math.sin(a + Math.PI / 40)]);
    }
    const strong = finiteOf(ripsPersistence(pts).pairs, 1).filter((b) => b.death - b.birth > 0.5);
    expect(strong).toHaveLength(2);
  });

  it("duplicate points give zero-length bars only when asked", () => {
    const pts = [[0, 0], [0, 0], [3, 0]];
    expect(finiteOf(ripsPersistence(pts, { maxDim: 0 }).pairs, 0).map((b) => b.death)).toEqual([3]);
    expect(finiteOf(ripsPersistence(pts, { maxDim: 0, keepZeroPersistence: true }).pairs, 0).map((b) => b.death)).toEqual([0, 3]);
  });

  it("handles 0, 1 and 2 points", () => {
    expect(ripsPersistence([]).pairs).toEqual([]);
    expect(ripsPersistence([[1, 2]]).pairs).toEqual([{ dim: 0, birth: 0, death: Infinity }]);
    expect(ripsPersistence([[0], [2]]).pairs).toEqual([{ dim: 0, birth: 0, death: 2 }, { dim: 0, birth: 0, death: Infinity }]);
  });

  it("rejects bad input instead of guessing", () => {
    expect(() => ripsPersistence([[0, 0], [1]])).toThrow(/coordinates/);
    expect(() => ripsPersistence([[0, NaN]])).toThrow(/non-finite/);
    expect(() => ripsPersistence([[0], [1]], { maxDim: 3 })).toThrow(/maxDim/);
    expect(() => DistanceMatrix.fromSquare([[0, 1], [2, 0]])).toThrow(/symmetric/);
    expect(() => DistanceMatrix.fromSquare([[1, 1], [1, 0]])).toThrow(/diagonal/);
    const many = Array.from({ length: 40 }, (_, i) => [i % 2, 0.001 * i]);
    expect(() => ripsPersistence(many, { maxDim: 2, maxSimplices: 100 })).toThrow(/maxSimplices/);
  });
});

describe("ripsPersistence: agrees with brute-force homology", () => {
  const check = (dm: DistanceMatrix) => {
    const { pairs } = ripsPersistence(dm, { maxDim: 2, threshold: dm.diameter() });
    const scales = [...new Set(Array.from({ length: (dm.size * (dm.size - 1)) / 2 }, (_, k) => k).map((k) => {
      let i = 0, rem = k;
      while (rem >= dm.size - 1 - i) { rem -= dm.size - 1 - i; i++; }
      return dm.get(i, i + 1 + rem);
    }))].sort((a, b) => a - b);
    const probes = [0, ...scales.map((s, i) => (i + 1 < scales.length ? (s + scales[i + 1]) / 2 : s + 1))];
    for (const eps of probes) {
      expect([0, 1, 2].map((d) => bettiAt(pairs, d, eps)), `eps ${eps}`).toEqual(bruteBetti(dm, eps));
    }
  };

  it("random point clouds in 2-D and 3-D", () => {
    for (let seed = 1; seed <= 12; seed++) {
      const r = rng(seed);
      const dims = seed % 2 ? 2 : 3;
      check(DistanceMatrix.fromPoints(Array.from({ length: 8 }, () => Array.from({ length: dims }, r))));
    }
  });

  it("random non-Euclidean metrics (any symmetric distances)", () => {
    for (let seed = 100; seed < 110; seed++) {
      const r = rng(seed);
      check(DistanceMatrix.fromFunction(8, () => 0.1 + r()));
    }
  });

  it("integer grids (exact ties at every scale): point input equals its distance matrix", () => {
    for (let seed = 300; seed < 312; seed++) {
      const r = rng(seed);
      const points = Array.from({ length: 8 }, () => [Math.floor(3 * r()), Math.floor(3 * r()), Math.floor(2 * r())]);
      const dm = DistanceMatrix.fromPoints(points);
      check(dm);
      for (const options of [{ maxDim: 1 }, { maxDim: 2, threshold: dm.diameter() }, { maxDim: 1, keepZeroPersistence: true }])
        expect(ripsPersistence(points, options)).toEqual(ripsPersistence(dm, options));
    }
  });

  it("tied dissimilarities across diameter batches", () => {
    for (let seed = 200; seed < 210; seed++) {
      const r = rng(seed);
      check(DistanceMatrix.fromFunction(8, () => 1 + Math.floor(3 * r())));
    }
  });
});

describe("ripsPersistence: edge collapse", () => {
  const positive = (pairs: PersistencePair[]) => pairs.filter(p => p.death > p.birth);
  it("changes no bar of positive length, on clouds, grids, metrics and thresholds", () => {
    for (let seed = 1; seed <= 60; seed++) {
      const r = rng(seed);
      const n = 6 + Math.floor(r() * 30), dim = 1 + seed % 3, kind = seed % 4;
      const points = Array.from({ length: n }, () => Array.from({ length: dim }, () =>
        kind === 1 ? Math.floor(4 * r()) : kind === 2 ? Math.floor(3 * r()) / 2 : r()));
      const input = kind === 3 ? DistanceMatrix.fromFunction(n, () => Math.floor(6 * r())) : points;
      const options = { maxDim: 1 + seed % 2, ...(seed % 5 === 0 ? { threshold: r() } : {}) };
      const off = ripsPersistence(input, { ...options, collapse: false });
      const on = ripsPersistence(input, { ...options, collapse: true });
      expect(positive(on.pairs)).toEqual(positive(off.pairs));
    }
  });

  it("is on by default for H2 and drops most edges of a torus sample, keeping its two loops", () => {
    const r = rng(9);
    const torus = Array.from({ length: 150 }, () => {
      const a = 2 * Math.PI * r(), b = 2 * Math.PI * r();
      return [(2 + Math.cos(b)) * Math.cos(a), (2 + Math.cos(b)) * Math.sin(a), Math.sin(b)];
    });
    const on = ripsPersistence(torus, { maxDim: 2 });
    const off = ripsPersistence(torus, { maxDim: 2, collapse: false });
    expect(on.pairs).toEqual(off.pairs);
    expect(on.stats.removedEdges).toBeGreaterThan(0.7 * off.stats.edges);
    expect(on.stats.edges + on.stats.removedEdges).toBe(off.stats.edges);
    expect(on.stats.columns[1]).toBeLessThan(off.stats.columns[1] / 10);
  });

  it("gives up early by default where little collapses (a sphere), exact either way", () => {
    const r = rng(4);
    const sphere = Array.from({ length: 90 }, () => {
      const v = [r() - 0.5, r() - 0.5, r() - 0.5], len = Math.hypot(...v);
      return v.map(x => x / len);
    });
    const probe = ripsPersistence(sphere, { maxDim: 2 });
    const full = ripsPersistence(sphere, { maxDim: 2, collapse: true });
    const off = ripsPersistence(sphere, { maxDim: 2, collapse: false });
    expect(probe.pairs).toEqual(off.pairs);
    expect(full.pairs).toEqual(off.pairs);
    expect(probe.stats.removedEdges).toBeLessThan(0.1 * off.stats.edges);
    expect(bars(off.pairs, 2).filter(b => b.death - b.birth > 0.5)).toHaveLength(1);
  });

  it("stays off when zero-length bars are requested, so those counts are unchanged", () => {
    const points = Array.from({ length: 30 }, (_, i) => [i % 5, Math.floor(i / 5)]);
    const result = ripsPersistence(points, { maxDim: 2, keepZeroPersistence: true });
    expect(result.stats.removedEdges).toBe(0);
  });
});

describe("ripsPersistence: theorems as properties", () => {
  it("the enclosing-radius cutoff loses nothing: same H1 as the full filtration", () => {
    for (let seed = 20; seed < 30; seed++) {
      const r = rng(seed);
      const dm = DistanceMatrix.fromPoints(Array.from({ length: 30 }, () => [r(), r()]));
      const fast = ripsPersistence(dm, { maxDim: 1 });
      const full = ripsPersistence(dm, { maxDim: 1, threshold: dm.diameter() });
      expect(fast.threshold).toBeLessThanOrEqual(full.threshold);
      expect(bars(fast.pairs, 1)).toEqual(bars(full.pairs, 1));
      expect(fast.stats.edges).toBeLessThanOrEqual(full.stats.edges);
    }
  });

  it("a below-cutoff threshold reports the loops still open as essential", () => {
    const sq = [[0, 0], [1, 0], [1, 1], [0, 1]];
    expect(bars(ripsPersistence(sq, { threshold: 1.2 }).pairs, 1)).toEqual([{ birth: 1, death: Infinity }]);
  });

  it("300 random points, H1, in well under a few seconds", () => {
    const r = rng(42);
    const t0 = performance.now();
    const res = ripsPersistence(Array.from({ length: 300 }, () => [r(), r()]));
    expect(res.pairs.length).toBeGreaterThan(300);
    expect(performance.now() - t0).toBeLessThan(10_000);
  });
});
