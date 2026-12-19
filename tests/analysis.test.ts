import { describe, expect, it } from "vitest";
import {
  DistanceMatrix, bars, bettiCurve, bottleneck, componentsAt, delayEmbedding, detectRegimeChanges, embeddingDistances, landmarks, landscape,
  linspace, naturalClusters, periodicity, persistenceGap, persistentEntropy, phaseDistances, ripsPersistence, significant, similarityToDistance,
  topologicalDrift, totalPersistence, wasserstein, type Bar,
} from "../src/index.js";
import { rng } from "./helpers.js";

const randomDiagram = (r: () => number, n: number): Bar[] =>
  Array.from({ length: n }, () => { const b = r(); return { birth: b, death: b + r() }; });

describe("diagram distances", () => {
  it("known values", () => {
    expect(bottleneck([{ birth: 0, death: 2 }], [])).toBe(1);
    expect(wasserstein([{ birth: 0, death: 2 }], [], 2)).toBeCloseTo(1);
    expect(bottleneck([{ birth: 0, death: 2 }], [{ birth: 0, death: 2.5 }])).toBeCloseTo(0.5);
    expect(wasserstein([{ birth: 0, death: 2 }], [{ birth: 0, death: 2.5 }], 1)).toBeCloseTo(0.5);
    // two far bars: each goes to the diagonal rather than to the other
    expect(bottleneck([{ birth: 0, death: 1 }], [{ birth: 10, death: 11 }])).toBeCloseTo(0.5);
    expect(wasserstein([{ birth: 0, death: 1 }], [{ birth: 10, death: 11 }], 1)).toBeCloseTo(1);
  });

  it("essential bars: matched by birth, Infinity when counts differ", () => {
    expect(bottleneck([{ birth: 0, death: Infinity }], [{ birth: 0.3, death: Infinity }])).toBeCloseTo(0.3);
    expect(wasserstein([{ birth: 0, death: Infinity }], [], 2)).toBe(Infinity);
  });

  it("metric axioms and W_p >= bottleneck on random diagrams", () => {
    const r = rng(3);
    for (let t = 0; t < 25; t++) {
      const a = randomDiagram(r, 1 + Math.floor(r() * 6)), b = randomDiagram(r, Math.floor(r() * 6)), c = randomDiagram(r, Math.floor(r() * 6));
      for (const d of [(x: Bar[], y: Bar[]) => bottleneck(x, y), (x: Bar[], y: Bar[]) => wasserstein(x, y, 1), (x: Bar[], y: Bar[]) => wasserstein(x, y, 2)]) {
        expect(d(a, a)).toBeCloseTo(0, 9);
        expect(d(a, b)).toBeCloseTo(d(b, a), 9);
        expect(d(a, c)).toBeLessThanOrEqual(d(a, b) + d(b, c) + 1e-9);
      }
      expect(wasserstein(a, b, 2)).toBeGreaterThanOrEqual(bottleneck(a, b) - 1e-9);
    }
  });

  it("stability: moving every point by <= delta moves the diagram by <= 2 delta", () => {
    const r = rng(11);
    for (let t = 0; t < 8; t++) {
      const pts = Array.from({ length: 25 }, () => [r(), r()]);
      const delta = 0.02;
      const moved = pts.map(([x, y]) => { const a = 2 * Math.PI * r(), s = delta * r(); return [x + s * Math.cos(a), y + s * Math.sin(a)]; });
      const A = ripsPersistence(pts, { threshold: 2 }).pairs, B = ripsPersistence(moved, { threshold: 2 }).pairs;
      for (const dim of [0, 1]) expect(bottleneck(bars(A, dim), bars(B, dim))).toBeLessThanOrEqual(2 * delta + 1e-12);
    }
  });
});

describe("summaries", () => {
  const items: Bar[] = [{ birth: 0, death: 4 }, { birth: 1, death: 2 }, { birth: 0, death: Infinity }];

  it("betti curve, total persistence, entropy", () => {
    const pairs = items.map((b) => ({ dim: 1, ...b }));
    expect(bettiCurve(pairs, 1, [0, 1.5, 3, 5])).toEqual([2, 3, 2, 1]);
    expect(totalPersistence(items)).toBe(5);
    const e = persistentEntropy(items);
    expect(e.count).toBe(2);
    expect(e.entropy).toBeCloseTo(-(0.8 * Math.log2(0.8) + 0.2 * Math.log2(0.2)));
    expect(persistentEntropy([{ birth: 0, death: 1 }, { birth: 0, death: 1 }]).normalized).toBeCloseTo(1);
  });

  it("landscape levels are ordered tents", () => {
    const [l1, l2] = landscape(items, 2, linspace(0, 4, 9));
    expect(l1[4]).toBeCloseTo(2); // t = 2: tent of [0, 4]
    expect(l2[3]).toBeCloseTo(0.5); // t = 1.5: tent of [1, 2]
    l1.forEach((v, i) => expect(v).toBeGreaterThanOrEqual(l2[i]));
  });

  it("significant picks out the stand-out bars", () => {
    const noise = Array.from({ length: 20 }, (_, i) => ({ birth: i, death: i + 0.1 }));
    expect(significant([...noise, { birth: 0, death: 5 }])).toEqual([{ birth: 0, death: 5 }]);
  });
});

describe("time series", () => {
  it("delay embedding shape", () => {
    expect(delayEmbedding([0, 1, 2, 3, 4, 5], 3, 2)).toEqual([[0, 2, 4], [1, 3, 5]]);
    expect(() => delayEmbedding([1, 2], 3)).toThrow(/too short/);
  });

  it("periodicity: high for any periodic waveform, low for noise", () => {
    const r = rng(5);
    const sine = Array.from({ length: 400 }, (_, t) => 3 + 10 * Math.sin((2 * Math.PI * t) / 25));
    const saw = Array.from({ length: 400 }, (_, t) => (t % 25) / 25);
    const noise = Array.from({ length: 400 }, () => r());
    const s = periodicity(sine, { period: 25 }).score, w = periodicity(saw, { period: 25 }).score, n = periodicity(noise, { period: 25 }).score;
    expect(s).toBeGreaterThan(0.8);
    // a sawtooth's jump makes a lopsided loop: weaker than a sine, still well clear of noise
    expect(w).toBeGreaterThan(2 * n);
    expect(n).toBeLessThan(0.25);
  });

  const opts = { window: 60, step: 15, dim: 3, tau: 5 };
  const sine = (t: number, period = 20) => Math.sin((2 * Math.PI * t) / period);

  it("finds each regime switch within one window, for several seeds", () => {
    for (let seed = 1; seed <= 6; seed++) {
      const r = rng(seed);
      const cases = [
        [...Array.from({ length: 300 }, (_, t) => sine(t)), ...Array.from({ length: 300 }, () => 2 * (r() - 0.5))],
        [...Array.from({ length: 300 }, () => 2 * (r() - 0.5)), ...Array.from({ length: 300 }, (_, t) => sine(t))],
        [...Array.from({ length: 300 }, (_, t) => sine(t)), ...Array.from({ length: 300 }, (_, t) => 0.3 * sine(t, 7) + 0.02 * (r() - 0.5))],
      ];
      for (const series of cases) {
        const { changeAt } = detectRegimeChanges(series, opts);
        expect(changeAt, `seed ${seed}`).toHaveLength(1);
        expect(Math.abs(changeAt[0] - 300), `seed ${seed}`).toBeLessThanOrEqual(opts.window);
      }
    }
  });

  it("raises no false alarm on a steady signal", () => {
    for (let seed = 1; seed <= 6; seed++) {
      const r = rng(seed);
      expect(detectRegimeChanges(Array.from({ length: 600 }, () => 2 * (r() - 0.5)), opts).changeAt, `noise ${seed}`).toEqual([]);
      expect(detectRegimeChanges(Array.from({ length: 600 }, (_, t) => sine(t) + 0.05 * (r() - 0.5)), opts).changeAt, `sine ${seed}`).toEqual([]);
    }
  });

  it("topologicalDrift flags a jump in a steady sequence", () => {
    const calm = Array.from({ length: 8 }, (_, i) => [{ birth: 0, death: 1 + 0.01 * i }]);
    const { changes } = topologicalDrift([...calm, [{ birth: 0, death: 6 }], ...calm]);
    expect(changes).toContain(8);
  });
});

describe("clusters", () => {
  const blobs = (r: () => number) => [[0, 0], [5, 0], [0, 5]].flatMap(([cx, cy]) =>
    Array.from({ length: 15 }, () => [cx + 0.3 * r(), cy + 0.3 * r()]));

  it("naturalClusters finds the three blobs without being told how many", () => {
    const pts = blobs(rng(2));
    const res = naturalClusters(pts);
    expect(res.count).toBe(3);
    expect(new Set(res.labels.slice(0, 15)).size).toBe(1);
    expect(res.labels[0]).not.toBe(res.labels[15]);
    expect(componentsAt(pts, 100).every((l) => l === 0)).toBe(true);
  });

  it("phase distances wrap around the circle", () => {
    const dm = phaseDistances([0.1, 2 * Math.PI - 0.1, Math.PI]);
    expect(dm.get(0, 1)).toBeCloseTo(0.2);
    expect(dm.get(0, 2)).toBeCloseTo(Math.PI - 0.1);
    expect(naturalClusters(phaseDistances([0, 0.05, 0.1, 3, 3.05, 3.1])).count).toBe(2);
  });

  it("keeps uniform noise as one cluster, however dense", () => {
    for (let seed = 1; seed <= 6; seed++) {
      const r = rng(seed);
      expect(naturalClusters(Array.from({ length: 200 }, () => [r(), r()])).count).toBe(1);
      expect(naturalClusters(phaseDistances(Array.from({ length: 200 }, () => 2 * Math.PI * r()))).count).toBe(1);
    }
  });

  it("finds dense groups on the circle", () => {
    for (let seed = 1; seed <= 6; seed++) {
      const r = rng(seed);
      const phases = Array.from({ length: 300 }, (_, i) => (i % 3) * 2.1 + 0.3 * r());
      const res = naturalClusters(phaseDistances(phases));
      expect(res.count).toBe(3);
      expect(res.labels.every((l, i) => l === res.labels[i % 3])).toBe(true);
    }
  });

  it("counts groups of exact duplicates", () => {
    expect(naturalClusters([[0], [0], [0], [7], [7]]).count).toBe(2);
    expect(naturalClusters([[0], [1], [2], [3], [4]]).count).toBe(1);
  });

  it("does not split an even spacing because one point is (nearly) duplicated", () => {
    expect(naturalClusters([[0], [0], [0.1], [0.2], [0.3], [0.4]]).count).toBe(1);
    expect(naturalClusters([[0], [0.001], [0.1], [0.2], [0.3], [0.4]]).count).toBe(1);
    const r = rng(5);
    const blob = Array.from({ length: 60 }, () => [r(), r()]);
    expect(naturalClusters([...blob, blob[0], blob[1], blob[2]]).count).toBe(1);
    const groups = [[0], [0.1], [0.2], [9], [9.1], [9.2]];
    expect(naturalClusters([...groups, [0], [9]]).count).toBe(2);
  });

  it("componentsAt matches brute-force single linkage, ties and duplicates included", () => {
    // Every pair within eps joins; labels number clusters by first point. Integer grids make
    // many distances tie exactly with eps, which is where a forest cut could go wrong.
    const bruteForce = (pts: number[][], eps: number) => {
      const dm = DistanceMatrix.fromPoints(pts);
      const root = pts.map((_, i) => i);
      const find = (x: number): number => (root[x] === x ? x : (root[x] = find(root[x])));
      for (let i = 0; i < pts.length; i++)
        for (let j = i + 1; j < pts.length; j++) if (dm.get(i, j) <= eps) root[Math.max(find(i), find(j))] = Math.min(find(i), find(j));
      const label = new Map<number, number>();
      return pts.map((_, i) => { const r = find(i); if (!label.has(r)) label.set(r, label.size); return label.get(r)!; });
    };
    for (let seed = 1; seed <= 12; seed++) {
      const r = rng(seed);
      const pts = Array.from({ length: 40 }, () => [Math.floor(6 * r()), Math.floor(6 * r())]);
      for (const eps of [0, 1, Math.SQRT2, 1.5, 2, 3]) {
        expect(componentsAt(pts, eps)).toEqual(bruteForce(pts, eps));
        expect(componentsAt(DistanceMatrix.fromPoints(pts), eps)).toEqual(bruteForce(pts, eps));
      }
      const natural = naturalClusters(pts);
      expect(natural.labels).toEqual(bruteForce(pts, natural.scale));
    }
  });

  it("persistenceGap needs a clear jump", () => {
    const at = (...d: number[]) => d.map((death) => ({ birth: 0, death }));
    expect(persistenceGap([...at(1, 1, 1), { birth: 0, death: Infinity }])).toEqual({ count: 1, scale: 1 });
    expect(persistenceGap([...at(9, 0.1, 0.1), { birth: 0, death: Infinity }])).toEqual({ count: 2, scale: 4.55 });
    expect(persistenceGap([...at(2.5, 1, 0.9), { birth: 0, death: Infinity }]).count).toBe(1);
    expect(() => persistenceGap([], 1)).toThrow(/factor/);
  });

  it("similarityToDistance maps correlation to chord distance", () => {
    const dm = similarityToDistance([[1, 1, -1], [1, 1, -1], [-1, -1, 1]]);
    expect(dm.get(0, 1)).toBe(0);
    expect(dm.get(0, 2)).toBeCloseTo(2);
    expect(() => similarityToDistance([[1, 2], [2, 1]])).toThrow(/outside/);
  });

  it("DistanceMatrix round-trips a square matrix", () => {
    const sq = [[0, 1, 2], [1, 0, 3], [2, 3, 0]];
    expect(DistanceMatrix.fromSquare(sq).toSquare()).toEqual(sq);
    expect(DistanceMatrix.fromSquare(sq).enclosingRadius()).toBe(2);
    expect(DistanceMatrix.fromSquare(sq).subset([2, 0]).toSquare()).toEqual([[0, 2], [2, 0]]);
    expect(() => DistanceMatrix.fromSquare(sq).subset([3])).toThrow(/range/);
  });
});

describe("embeddings", () => {
  const gauss = (r: () => number) => Math.sqrt(-2 * Math.log(1 - r())) * Math.cos(2 * Math.PI * r());

  it("measures direction only, as a true metric", () => {
    const dm = embeddingDistances([[1, 0], [0, 3], [-2, 0], [5, 0]]);
    expect(dm.get(0, 1)).toBeCloseTo(Math.SQRT2);
    expect(dm.get(0, 2)).toBeCloseTo(2);
    expect(dm.get(0, 3)).toBe(0);
    expect(() => embeddingDistances([[1, 0], [0, 0]])).toThrow(/zero vector/);
    expect(() => embeddingDistances([[1, 0], [1]])).toThrow(/dimensions/);
    expect(() => embeddingDistances([[1, Number.NaN]])).toThrow(/non-finite/);
    expect(embeddingDistances([]).size).toBe(0);
  });

  // factor 2 for embeddings: distances concentrate in high dimensions (see README).
  const topicDocs = (r: () => number, noise: number) => {
    const centres = Array.from({ length: 3 }, () => Array.from({ length: 128 }, () => gauss(r)));
    return centres.flatMap((c) => Array.from({ length: 30 }, () => c.map((x) => (x + noise * gauss(r)) * (1 + 4 * r()))));
  };

  it("counts well-separated synthetic topics at factor 2", () => {
    for (let seed = 1; seed <= 6; seed++) {
      // noise 0.15: loosest in-topic link ~0.5, topics ~1.3 apart (ratio ~2.6)
      const topics = naturalClusters(embeddingDistances(topicDocs(rng(seed), 0.15)), 2);
      expect(topics.count).toBe(3);
      expect(topics.labels.every((l, i) => l === topics.labels[Math.floor(i / 30) * 30])).toBe(true);
    }
  });

  it("reads overlapping topics and random directions as one group", () => {
    for (let seed = 1; seed <= 6; seed++) {
      const r = rng(seed);
      // noise 0.5: in-topic links ~0.8 against ~1.3 between (ratio ~1.5): not separable
      expect(naturalClusters(embeddingDistances(topicDocs(r, 0.5)), 2).count).toBe(1);
      for (const dim of [8, 128, 384]) {
        const random = Array.from({ length: 90 }, () => Array.from({ length: dim }, () => gauss(r)));
        expect(naturalClusters(embeddingDistances(random), 2).count).toBe(1);
      }
    }
  });
});

describe("landmarks", () => {
  const circle = (r: () => number, n: number) => Array.from({ length: n }, () => {
    const t = 2 * Math.PI * r();
    return [Math.cos(t) + 0.05 * r(), Math.sin(t) + 0.05 * r()];
  });

  it("covers every point within the reported radius", () => {
    const pts = circle(rng(3), 300);
    const { indices, radius } = landmarks(pts, 40);
    expect(new Set(indices).size).toBe(40);
    for (const p of pts) {
      const near = Math.min(...indices.map((i) => Math.hypot(p[0] - pts[i][0], p[1] - pts[i][1])));
      expect(near).toBeLessThanOrEqual(radius + 1e-12);
    }
    expect(landmarks(pts, 80).radius).toBeLessThan(radius);
  });

  it("keeps the landmark diagram within 2 * radius of the full one", () => {
    for (let seed = 1; seed <= 4; seed++) {
      const dm = DistanceMatrix.fromPoints(circle(rng(seed), 150));
      const full = bars(ripsPersistence(dm).pairs, 1);
      for (const k of [15, 30, 60]) {
        const { indices, radius } = landmarks(dm, k);
        const sub = bars(ripsPersistence(dm.subset(indices)).pairs, 1);
        expect(bottleneck(full, sub)).toBeLessThanOrEqual(2 * radius + 1e-9);
      }
    }
  });

  it("handles duplicates, small inputs and bad arguments", () => {
    expect(landmarks([[1], [1], [1]], 3)).toEqual({ indices: [0], radius: 0 });
    expect(landmarks([], 5)).toEqual({ indices: [], radius: 0 });
    expect(landmarks([[0], [4]], 9)).toEqual({ indices: [0, 1], radius: 0 });
    expect(landmarks([[0], [4]], 1)).toEqual({ indices: [0], radius: 4 });
    expect(() => landmarks([[0]], 0)).toThrow(/count/);
    expect(() => landmarks([[0]], 1, { first: 2 })).toThrow(/first/);
  });
});
