import { DistanceMatrix, euclidean, type Metric } from "./distance.js";

export interface Landmarks {
  /** Chosen point indices, in selection order. */
  indices: number[];
  /**
   * Covering radius: every point lies within this distance of some landmark. The Rips diagram
   * of the landmarks is within 2 * radius of the full diagram in bottleneck distance.
   */
  radius: number;
}

/**
 * Farthest-point (maxmin) sampling: start at `first`, then repeatedly add the point farthest
 * from the landmarks so far. Greedy, deterministic, O(n * count) distance evaluations and no
 * n x n matrix, so it works on clouds far too large for full Rips.
 */
export function landmarks(
  input: DistanceMatrix | ArrayLike<ArrayLike<number>>,
  count: number,
  options: { metric?: Metric; first?: number } = {},
): Landmarks {
  const n = input instanceof DistanceMatrix ? input.size : input.length;
  if (!Number.isInteger(count) || count < 1) throw new Error("count must be a positive integer");
  const first = options.first ?? 0;
  if (n === 0) return { indices: [], radius: 0 };
  if (!Number.isInteger(first) || first < 0 || first >= n) throw new Error(`first must be an index below ${n}`);

  let d: (i: number, j: number) => number;
  if (input instanceof DistanceMatrix) {
    d = (i, j) => input.get(i, j);
  } else {
    const dim = input[0].length;
    for (let i = 0; i < n; i++) {
      if (input[i].length !== dim) throw new Error(`point ${i} has ${input[i].length} coordinates, expected ${dim}`);
      for (let k = 0; k < dim; k++) if (!Number.isFinite(input[i][k])) throw new Error(`point ${i} has a non-finite coordinate`);
    }
    const metric = options.metric ?? euclidean;
    d = (i, j) => metric(input[i], input[j]);
  }

  const nearest = new Float64Array(n).fill(Infinity);
  const indices: number[] = [];
  let next = first;
  let radius = 0;
  while (indices.length < Math.min(count, n)) {
    indices.push(next);
    nearest[next] = 0;
    radius = 0;
    let far = -1;
    for (let i = 0; i < n; i++) {
      if (nearest[i] > 0) {
        const v = d(next, i);
        if (!Number.isFinite(v) || v < 0) throw new Error(`distance(${next}, ${i}) = ${v} must be finite and non-negative`);
        if (v < nearest[i]) nearest[i] = v;
      }
      if (nearest[i] > radius) { radius = nearest[i]; far = i; }
    }
    if (far < 0) break; // every remaining point duplicates a landmark
    next = far;
  }
  return { indices, radius };
}
