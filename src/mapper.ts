import { componentsAt } from "./clusters.js";
import { DistanceMatrix, validatePoints } from "./distance.js";

export interface MapperOptions {
  /** Maximum single-linkage edge length inside each interval. */
  epsilon: number;
  /** Equal-width intervals, default 10. */
  intervals?: number;
  /** Fraction shared with the next interval, default 0.3. */
  overlap?: number;
  /** Limit on the sum of unordered pairs over all intervals. */
  maxPairs?: number;
}

export interface MapperGraph {
  /** IDs index this array. Members index the original samples. */
  nodes: { id: number; interval: number; members: number[] }[];
  /** Undirected edges weighted by shared sample count. */
  edges: { source: number; target: number; shared: number }[];
  cover: { start: number; end: number }[];
}

/**
 * Scalar Mapper. Cluster each interval's preimage independently. Connect
 * nodes sharing at least one sample. Intervals include their left endpoint
 * and exclude their right endpoint except for the last interval.
 */
export function mapperGraph(
  input: DistanceMatrix | ArrayLike<ArrayLike<number>>,
  lens: ArrayLike<number>,
  options: MapperOptions,
): MapperGraph {
  const { epsilon, intervals = 10, overlap = 0.3, maxPairs = Number.MAX_SAFE_INTEGER } = options;
  if (!Number.isFinite(epsilon) || epsilon < 0) throw new Error("epsilon must be finite and non-negative");
  if (!Number.isSafeInteger(intervals) || intervals < 1 || intervals > 1024)
    throw new Error("intervals must be an integer in [1, 1024]");
  if (!Number.isFinite(overlap) || overlap < 0 || overlap >= 1) throw new Error("overlap must be in [0, 1)");
  if (!Number.isSafeInteger(maxPairs) || maxPairs < 0) throw new Error("maxPairs must be a non-negative safe integer");
  const n = input instanceof DistanceMatrix ? input.size : input.length;
  if (lens.length !== n) throw new Error("lens must have one value per point");
  if (!(input instanceof DistanceMatrix)) validatePoints(input);
  const graph: MapperGraph = { nodes: [], edges: [], cover: [] };
  if (!n) return graph;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) {
    if (!Number.isFinite(lens[i])) throw new Error(`lens[${i}] must be finite`);
    lo = Math.min(lo, lens[i]);
    hi = Math.max(hi, lens[i]);
  }
  const count = lo === hi ? 1 : intervals;
  const stride = 1 - overlap;
  const span = 1 + (count - 1) * stride;
  const interpolate = (t: number) => Number.isFinite(hi - lo) ? lo + (hi - lo) * t : lo * (1 - t) + hi * t;
  const order = Array.from({ length: n }, (_, i) => i).sort((a, b) => lens[a] - lens[b]);
  const memberships = Array.from({ length: n }, (): number[] => []);
  let left = 0, right = 0, remaining = maxPairs;
  for (let interval = 0; interval < count; interval++) {
    const last = interval === count - 1;
    const start = interpolate(interval * stride / span);
    const end = last ? hi : interpolate((interval * stride + 1) / span);
    if (count > 1 && (start >= end || (interval && start <= graph.cover[interval - 1].start)))
      throw new Error("cover is too fine for the lens range");
    graph.cover.push({ start, end });
    while (left < n && lens[order[left]] < start) left++;
    while (right < n && (last || lens[order[right]] < end)) right++;
    const size = right - left;
    if (!size) continue;
    remaining -= size * (size - 1) / 2;
    if (remaining < 0) throw new Error("Mapper exceeds maxPairs");
    const indices = order.slice(left, right);
    const subset = input instanceof DistanceMatrix ? input.subset(indices) : indices.map(i => input[i]);
    const labels = componentsAt(subset, epsilon);
    const base = graph.nodes.length;
    for (let i = 0; i < size; i++) {
      const id = base + labels[i];
      if (!graph.nodes[id]) graph.nodes.push({ id, interval, members: [] });
      graph.nodes[id].members.push(indices[i]);
    }
    for (let id = base; id < graph.nodes.length; id++) {
      const sources = new Map<number, number>();
      for (const sample of graph.nodes[id].members) {
        for (const source of memberships[sample]) sources.set(source, (sources.get(source) ?? 0) + 1);
        memberships[sample].push(id);
      }
      for (const [source, shared] of sources) graph.edges.push({ source, target: id, shared });
    }
  }
  return graph;
}
