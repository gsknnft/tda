import type { DistanceMatrix } from "./distance.js";
import type { Bar } from "./diagram.js";
import { spanningForest, type SpanningForest } from "./rips.js";

/**
 * Connected components of the Rips complex at scale eps (single-linkage clusters).
 * Returns a label per point, numbered 0.. in order of each cluster's first point.
 */
export function componentsAt(input: DistanceMatrix | ArrayLike<ArrayLike<number>>, eps: number): number[] {
  if (!(eps >= 0)) throw new Error("eps must be a non-negative number");
  return cutForest(spanningForest(input, eps), eps);
}

/**
 * Labels of the clusters at scale eps: the forest's edges of length <= eps connect exactly the
 * single-linkage clusters. Linear memory, no distance matrix; numbered as componentsAt says.
 */
function cutForest({ parent, weight }: SpanningForest, eps: number): number[] {
  const n = parent.length;
  const root = Int32Array.from({ length: n }, (_, i) => i);
  const find = (x: number) => {
    while (root[x] !== x) { root[x] = root[root[x]]; x = root[x]; }
    return x;
  };
  for (let v = 0; v < n; v++) {
    if (parent[v] < 0 || weight[v] > eps) continue;
    const a = find(v), b = find(parent[v]);
    if (a !== b) root[Math.max(a, b)] = Math.min(a, b);
  }
  const label = new Int32Array(n).fill(-1);
  let next = 0;
  return Array.from({ length: n }, (_, i) => {
    const r = find(i);
    if (label[r] < 0) label[r] = next++;
    return label[r];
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
 * Where to cut an H0 barcode. Sort the merge scales (finite deaths, zero-length bars included)
 * from largest down and find the biggest drop between neighbours. If the scale above the drop
 * is at least `factor` times the one below it, the bars above are separate clusters; otherwise
 * nothing stands out and the data is one cluster (plus any bars that never die).
 *
 * Only the single biggest drop is tested, so the many tiny ratios between near-zero merge
 * scales inside a dense cluster can never split it. A cut must also leave no more clusters
 * than half the points: otherwise one duplicate (merge scale 0) below an even spacing would
 * "win" and make every point its own cluster.
 */
export function persistenceGap(items: readonly Bar[], factor = 3): { count: number; scale: number } {
  if (!(factor > 1)) throw new Error("factor must be greater than 1");
  const essential = items.filter((b) => !Number.isFinite(b.death)).length;
  const deaths = items.filter((b) => Number.isFinite(b.death)).map((b) => b.death).sort((a, b) => b - a);
  const maxCuts = Math.floor((deaths.length + essential) / 2) - essential;
  let cut = 0;
  let drop = 0;
  for (let k = 1; k <= Math.min(maxCuts, deaths.length - 1); k++) {
    const d = deaths[k - 1] - deaths[k];
    if (d > drop) { drop = d; cut = k; }
  }
  if (cut > 0 && deaths[cut - 1] >= factor * deaths[cut]) {
    return { count: cut + essential, scale: (deaths[cut - 1] + deaths[cut]) / 2 };
  }
  return { count: essential, scale: deaths[0] ?? 0 };
}

/**
 * Let the data choose the number of clusters: cut the single-linkage tree inside the biggest
 * clear gap of the H0 barcode (see `persistenceGap`). Uniform noise stays one cluster.
 */
export function naturalClusters(input: DistanceMatrix | ArrayLike<ArrayLike<number>>, factor = 3): NaturalClusters {
  if (!(factor > 1)) throw new Error("factor must be greater than 1");
  // One spanning forest gives both the H0 barcode (its edge lengths, zero-length merges
  // included) and the labels at the chosen cut, so the pairs are measured once.
  const forest = spanningForest(input);
  if (forest.parent.length === 0) return { count: 0, scale: 0, labels: [] };
  const h0: Bar[] = Array.from(forest.weight, (death) => ({ birth: 0, death }));
  const { scale } = persistenceGap(h0, factor);
  const labels = cutForest(forest, scale);
  return { count: labels.reduce((count, label) => Math.max(count, label + 1), 0), scale, labels };
}
