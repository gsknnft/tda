import { DistanceMatrix } from "./distance.js";
import { bars, significant } from "./diagram.js";
import { ripsPersistence } from "./rips.js";

/**
 * Connected components of the Rips complex at scale eps (single-linkage clusters).
 * Returns a label per point, numbered 0.. in order of each cluster's first point.
 */
export function componentsAt(input: DistanceMatrix | ArrayLike<ArrayLike<number>>, eps: number): number[] {
  if (!(eps >= 0)) throw new Error("eps must be a non-negative number");
  const dm = input instanceof DistanceMatrix ? input : DistanceMatrix.fromPoints(input);
  const n = dm.size;
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (x: number) => {
    while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
    return x;
  };
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (dm.get(i, j) > eps) continue;
      const a = find(i), b = find(j);
      if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
    }
  }
  const label = new Map<number, number>();
  return Array.from({ length: n }, (_, i) => {
    const r = find(i);
    if (!label.has(r)) label.set(r, label.size);
    return label.get(r)!;
  });
}

export interface NaturalClusters {
  /** Number of clusters the H0 barcode supports. */
  count: number;
  /** Scale at which the labels were cut: halfway into the persistent gap. */
  scale: number;
  labels: number[];
}

/**
 * Let the data choose the number of clusters: components whose H0 bars stand out from the
 * rest (lifetime > factor x median) are real; cut just below the scale where the first of
 * them would merge. With no stand-out bar, everything is one cluster.
 */
export function naturalClusters(input: DistanceMatrix | ArrayLike<ArrayLike<number>>, factor = 3): NaturalClusters {
  const dm = input instanceof DistanceMatrix ? input : DistanceMatrix.fromPoints(input);
  if (dm.size === 0) return { count: 0, scale: 0, labels: [] };
  const h0 = bars(ripsPersistence(dm, { maxDim: 0 }).pairs, 0);
  const strong = significant(h0, factor);
  if (strong.length === 0) {
    const scale = dm.diameter();
    return { count: 1, scale, labels: new Array(dm.size).fill(0) };
  }
  const weakest = Math.min(...strong.map((b) => b.death));
  const below = h0.filter((b) => Number.isFinite(b.death) && b.death < weakest).map((b) => b.death);
  const floor = below.length ? Math.max(...below) : 0;
  const scale = (floor + weakest) / 2;
  const labels = componentsAt(dm, scale);
  return { count: Math.max(...labels) + 1, scale, labels };
}
