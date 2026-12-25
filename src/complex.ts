import type { PersistencePair } from "./rips.js";

/** A bar of a filtered complex, with the simplices that create and destroy it. */
export interface ComplexPair extends PersistencePair {
  /** Vertex indices of the simplex that creates the feature: a vertex, an edge or a triangle. */
  birthSimplex: number[];
  /** Vertex indices of the simplex that destroys it, or null if it never dies. */
  deathSimplex: number[] | null;
  /**
   * For loops (dim 1) when `representatives` is on: edges [u, v] of a cycle that represents
   * the bar. Every edge is present by the birth value, and the cycle is not filled in before
   * the death value. A finite bar's cycle is the boundary of the chain of triangles that fills
   * it; an essential bar's cycle is its birth edge closed through the spanning forest.
   * Representatives are not unique: cycles that differ by filled triangles (or earlier
   * loops) represent the same bar, so compare diagrams over time, not chosen edges.
   */
  cycle?: [number, number][];
}

export interface ComplexResult {
  pairs: ComplexPair[];
  stats: { vertices: number; edges: number; triangles: number };
}

export interface ComplexOptions {
  /** Keep bars that are born and die at the same value. Default false. */
  keepZeroPersistence?: boolean;
  /** Attach a representative cycle to every H1 bar. Default false. */
  representatives?: boolean;
}

export interface LowerStarOptions extends ComplexOptions {
  /** Explicit edges, for graphs or for edges that belong to no triangle. Triangle edges are added automatically. */
  edges?: readonly (readonly [number, number])[];
}

export interface GraphOptions extends ComplexOptions {
  /** Birth value of each node. Default 0 for every node. An edge enters at max(weight, its nodes' values). */
  nodeValues?: ArrayLike<number>;
  /**
   * "none" (default): the graph alone, so every independent cycle is an essential H1 bar.
   * "flag": also fill every triangle of the graph when its last edge appears (the clique,
   * or Vietoris–Rips, complex of the weighted graph, up to triangles), so cycles die.
   */
  triangles?: "none" | "flag";
  /** Upper limit on flag triangles. Default 5,000,000. */
  maxTriangles?: number;
}

/** Edges sorted by key u * n + v (u < v), with their entry values; triangles with sorted vertices. */
interface Complex {
  keys: Float64Array;
  ew: Float64Array;
  ta: Int32Array;
  tb: Int32Array;
  tc: Int32Array;
  tw: Float64Array;
  /** Every edge and triangle enters at its largest vertex value, so orders follow from vertex ranks. */
  lowerStar: boolean;
}

/**
 * Persistent homology (H0, H1, H2 over Z/2) of a scalar function on the vertices of a
 * triangle mesh or graph, under the lower-star filtration: each edge and triangle enters at
 * the largest value of its vertices. For terrain and simulation meshes, sensor networks,
 * or any function sampled on a surface. A closed surface reports its essential H2 bar.
 */
export function lowerStarPersistence(
  values: ArrayLike<number>,
  triangles: readonly (readonly [number, number, number])[] = [],
  options: LowerStarOptions = {},
): ComplexResult {
  const n = values.length;
  for (let i = 0; i < n; i++) if (!Number.isFinite(values[i])) throw new Error(`vertex ${i} has a non-finite value`);
  const T = triangles.length, extra = options.edges ?? [];
  const ta = new Int32Array(T), tb = new Int32Array(T), tc = new Int32Array(T), tw = new Float64Array(T);
  const all = new Float64Array(3 * T + extra.length);
  let k = 0;
  for (let t = 0; t < T; t++) {
    let [a, b, c] = triangles[t];
    checkVertex(a, n); checkVertex(b, n); checkVertex(c, n);
    if (a > b) [a, b] = [b, a];
    if (b > c) [b, c] = [c, b];
    if (a > b) [a, b] = [b, a];
    if (a === b || b === c) throw new Error(`triangle [${triangles[t]}] repeats a vertex`);
    ta[t] = a; tb[t] = b; tc[t] = c;
    tw[t] = Math.max(values[a], values[b], values[c]);
    all[k++] = a * n + b; all[k++] = b * n + c; all[k++] = a * n + c;
  }
  for (const [a, b] of extra) {
    checkVertex(a, n); checkVertex(b, n);
    if (a === b) throw new Error(`edge [${a}, ${b}] is a self-loop`);
    all[k++] = Math.min(a, b) * n + Math.max(a, b);
  }
  all.sort();
  let m = 0;
  for (let i = 0; i < all.length; i++) if (i === 0 || all[i] !== all[i - 1]) all[m++] = all[i];
  const keys = all.slice(0, m), ew = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    const u = Math.floor(keys[i] / n);
    ew[i] = Math.max(values[u], values[keys[i] - u * n]);
  }
  return persistence(values, { keys, ew, ta, tb, tc, tw, lowerStar: true }, options);
}

/**
 * Persistent homology of a weighted graph: nodes enter at their value (default 0) and each
 * edge at its weight, so H0 tracks how components merge and H1 how cycles close. With
 * `triangles: "flag"`, triangles fill in as their last edge appears and cycles can die,
 * which is Vietoris–Rips on the graph's own edges (no shortest-path completion).
 * Repeated edges keep the smallest weight.
 */
export function graphPersistence(
  nodes: number,
  edges: readonly (readonly [number, number, number])[],
  options: GraphOptions = {},
): ComplexResult {
  if (!Number.isInteger(nodes) || nodes < 0) throw new Error("nodes must be a non-negative integer");
  const values = options.nodeValues ?? new Float64Array(nodes);
  if (values.length !== nodes) throw new Error(`nodeValues has ${values.length} entries for ${nodes} nodes`);
  for (let i = 0; i < nodes; i++) if (!Number.isFinite(values[i])) throw new Error(`node ${i} has a non-finite value`);
  if (options.triangles !== undefined && options.triangles !== "none" && options.triangles !== "flag")
    throw new Error('triangles must be "none" or "flag"');
  const byKey = new Map<number, number>();
  for (const [a, b, w] of edges) {
    checkVertex(a, nodes); checkVertex(b, nodes);
    if (a === b) throw new Error(`edge [${a}, ${b}] is a self-loop`);
    if (Number.isNaN(w) || w === -Infinity) throw new Error(`edge [${a}, ${b}] has an invalid weight`);
    if (w === Infinity) continue; // never enters
    const u = Math.min(a, b), v = Math.max(a, b), value = Math.max(w, values[u], values[v]);
    const old = byKey.get(u * nodes + v);
    if (old === undefined || value < old) byKey.set(u * nodes + v, value);
  }
  const keys = Float64Array.from(byKey.keys()).sort();
  const m = keys.length, ew = Float64Array.from(keys, key => byKey.get(key)!);
  const ta: number[] = [], tb: number[] = [], tc: number[] = [], tw: number[] = [];
  if (options.triangles === "flag") {
    const limit = options.maxTriangles ?? 5_000_000;
    // Orient each edge from lower to higher degree (ties by index) so every triangle is
    // found once, from its lowest-ranked vertex, in O(m sqrt m).
    const degree = new Int32Array(nodes);
    const us = new Int32Array(m), vs = new Int32Array(m);
    for (let i = 0; i < m; i++) {
      us[i] = Math.floor(keys[i] / nodes); vs[i] = keys[i] - us[i] * nodes;
      degree[us[i]]++; degree[vs[i]]++;
    }
    const out: Map<number, number>[] = Array.from({ length: nodes }, () => new Map());
    for (let i = 0; i < m; i++) {
      const u = us[i], v = vs[i];
      if (degree[u] < degree[v] || (degree[u] === degree[v] && u < v)) out[u].set(v, ew[i]);
      else out[v].set(u, ew[i]);
    }
    for (let a = 0; a < nodes; a++) {
      for (const [b, wab] of out[a]) {
        for (const [c, wbc] of out[b]) {
          const wac = out[a].get(c);
          if (wac === undefined) continue;
          if (ta.length >= limit) throw new RangeError(`more than ${limit} flag triangles; raise maxTriangles`);
          const [x, y, z] = [a, b, c].sort((p, q) => p - q);
          ta.push(x); tb.push(y); tc.push(z); tw.push(Math.max(wab, wbc, wac));
        }
      }
    }
  }
  return persistence(values, {
    keys, ew, ta: Int32Array.from(ta), tb: Int32Array.from(tb), tc: Int32Array.from(tc), tw: Float64Array.from(tw), lowerStar: false,
  }, options);
}

function checkVertex(i: number, n: number) {
  if (!Number.isInteger(i) || i < 0 || i >= n) throw new Error(`vertex ${i} is out of range for ${n} vertices`);
}

function find(parent: Int32Array, i: number) {
  while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
  return i;
}

function lookup(keys: Float64Array, start: Int32Array, u: number, key: number): number {
  for (let i = start[u], end = start[u + 1]; i < end; i++) if (keys[i] === key) return i;
  throw new Error("triangle edge missing from the complex");
}

function persistence(values: ArrayLike<number>, c: Complex, options: ComplexOptions): ComplexResult {
  const n = values.length, m = c.keys.length, T = c.ta.length;
  const keepZero = options.keepZeroPersistence ?? false, reps = options.representatives ?? false;
  const pairs: ComplexPair[] = [];
  const endpoints = (key: number): [number, number] => { const u = Math.floor(key / n); return [u, key - u * n]; };

  // Filtration order: by value, then dimension (edges and triangles are reduced as
  // separate lists, which is the same for the pairing), then a fixed index order. Ties
  // between equal values change only which zero-length bars appear, never the others.
  const vertexOrder = Uint32Array.from({ length: n }, (_, i) => i).sort((a, b) => values[a] - values[b] || a - b);
  const vertexRank = new Int32Array(n);
  for (let r = 0; r < n; r++) vertexRank[vertexOrder[r]] = r;
  const ew = c.ew;
  // Edges grouped by their lower endpoint (keys are sorted), for constant-time lookups.
  const start = new Int32Array(n + 1);
  for (let i = 0; i < m; i++) start[Math.floor(c.keys[i] / n) + 1]++;
  for (let u = 0; u < n; u++) start[u + 1] += start[u];
  const edgeOrder = c.lowerStar ? packedOrder(m, i => {
    const u = Math.floor(c.keys[i] / n), v = c.keys[i] - u * n, a = vertexRank[u], b = vertexRank[v];
    return a > b ? a * n + b : b * n + a;
  }, n * n) : Uint32Array.from({ length: m }, (_, i) => i).sort((a, b) => ew[a] - ew[b] || a - b);
  const rankOfKey = new Int32Array(m);
  for (let r = 0; r < m; r++) rankOfKey[edgeOrder[r]] = r;

  // H0 and the positive edges: union-find with the elder rule.
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const oldest = Int32Array.from({ length: n }, (_, i) => i); // root -> earliest vertex of its component
  const positive = new Uint8Array(m); // by rank: 1 = creates a loop, 2 = that loop is paired
  const forestHead = reps ? new Int32Array(n).fill(-1) : undefined;
  const forestNext = reps ? new Int32Array(2 * n) : undefined, forestTo = reps ? new Int32Array(2 * n) : undefined;
  let forestEdges = 0;
  for (let r = 0; r < m; r++) {
    const [u, v] = endpoints(c.keys[edgeOrder[r]]), value = ew[edgeOrder[r]];
    const a = find(parent, u), b = find(parent, v);
    if (a === b) { positive[r] = 1; continue; }
    const [elder, younger] = vertexRank[oldest[a]] < vertexRank[oldest[b]] ? [a, b] : [b, a];
    const dying = oldest[younger];
    if (keepZero || values[dying] !== value)
      pairs.push({ dim: 0, birth: values[dying], death: value, birthSimplex: [dying], deathSimplex: [u, v] });
    parent[younger] = elder;
    if (reps) {
      forestTo![forestEdges] = v; forestNext![forestEdges] = forestHead![u]; forestHead![u] = forestEdges++;
      forestTo![forestEdges] = u; forestNext![forestEdges] = forestHead![v]; forestHead![v] = forestEdges++;
    }
  }
  for (let i = 0; i < n; i++) if (find(parent, i) === i) pairs.push({ dim: 0, birth: values[oldest[i]], death: Infinity, birthSimplex: [oldest[i]], deathSimplex: null });

  // H1 deaths and H2: reduce triangle boundaries (ascending edge ranks, pivot = last). A
  // triangle whose largest edge is still unclaimed pairs at once with no allocation, which
  // is most of them in lower-star filtrations; only collisions build reduced columns.
  const tw = c.tw;
  const triangleOrder = c.lowerStar
    ? packedOrder(T, t => Math.max(vertexRank[c.ta[t]], vertexRank[c.tb[t]], vertexRank[c.tc[t]]), n)
    : Uint32Array.from({ length: T }, (_, i) => i).sort((a, b) => tw[a] - tw[b] || a - b);
  const boundary = new Int32Array(3 * T);
  for (let t = 0; t < T; t++) {
    const a = c.ta[t], b = c.tb[t], cc = c.tc[t];
    let x = rankOfKey[lookup(c.keys, start, a, a * n + b)], y = rankOfKey[lookup(c.keys, start, b, b * n + cc)], z = rankOfKey[lookup(c.keys, start, a, a * n + cc)];
    if (Math.max(ew[edgeOrder[x]], ew[edgeOrder[y]], ew[edgeOrder[z]]) > tw[t]) throw new Error(`triangle [${a}, ${b}, ${cc}] enters before one of its edges`);
    if (x > y) [x, y] = [y, x];
    if (y > z) [y, z] = [z, y];
    if (x > y) [x, y] = [y, x];
    boundary[3 * t] = x; boundary[3 * t + 1] = y; boundary[3 * t + 2] = z;
  }
  const owner = new Int32Array(m).fill(-1);
  const reducedColumns = new Map<number, Int32Array>();
  const column = (t: number) => reducedColumns.get(t) ?? boundary.subarray(3 * t, 3 * t + 3);
  for (let i = 0; i < T; i++) {
    const t = triangleOrder[i];
    let pivot = boundary[3 * t + 2];
    if (owner[pivot] !== -1) {
      let col: Int32Array = boundary.subarray(3 * t, 3 * t + 3);
      while (col.length && owner[col[col.length - 1]] !== -1) col = xor(col, column(owner[col[col.length - 1]]));
      if (!col.length) {
        pairs.push({ dim: 2, birth: tw[t], death: Infinity, birthSimplex: [c.ta[t], c.tb[t], c.tc[t]], deathSimplex: null });
        continue;
      }
      reducedColumns.set(t, col.slice());
      pivot = col[col.length - 1];
    }
    owner[pivot] = t;
    positive[pivot] = 2;
    const birth = ew[edgeOrder[pivot]];
    if (!keepZero && birth === tw[t]) continue;
    const pair: ComplexPair = { dim: 1, birth, death: tw[t], birthSimplex: endpoints(c.keys[edgeOrder[pivot]]), deathSimplex: [c.ta[t], c.tb[t], c.tc[t]] };
    if (reps) pair.cycle = Array.from(column(t), r => endpoints(c.keys[edgeOrder[r]]));
    pairs.push(pair);
  }

  // Essential loops: positive edges never paired.
  let depth: Int32Array | undefined, up: Int32Array | undefined;
  for (let r = 0; r < m; r++) {
    if (positive[r] !== 1) continue;
    const [u, v] = endpoints(c.keys[edgeOrder[r]]);
    const pair: ComplexPair = { dim: 1, birth: ew[edgeOrder[r]], death: Infinity, birthSimplex: [u, v], deathSimplex: null };
    if (reps) {
      if (!depth) ({ depth, up } = root(forestHead!, forestNext!, forestTo!));
      pair.cycle = [[u, v], ...treePath(u, v, depth, up!)];
    }
    pairs.push(pair);
  }
  pairs.sort((a, b) => a.dim - b.dim || a.birth - b.birth || a.death - b.death);
  return { pairs, stats: { vertices: n, edges: m, triangles: T } };
}

// Indices 0..count-1 ordered by an integer key in [0, range), ties by index, with one
// native numeric sort: key * count + index stays an exact integer below 2^53.
function packedOrder(count: number, key: (i: number) => number, range: number): Uint32Array {
  if (range * count >= 2 ** 53) return Uint32Array.from({ length: count }, (_, i) => i).sort((a, b) => key(a) - key(b) || a - b);
  const packed = new Float64Array(count);
  for (let i = 0; i < count; i++) packed[i] = key(i) * count + i;
  packed.sort();
  const out = new Uint32Array(count);
  for (let i = 0; i < count; i++) out[i] = packed[i] % count;
  return out;
}

function xor(a: Int32Array, b: Int32Array): Int32Array {
  const out = new Int32Array(a.length + b.length);
  let i = 0, j = 0, k = 0;
  while (i < a.length && j < b.length) {
    if (a[i] < b[j]) out[k++] = a[i++];
    else if (a[i] > b[j]) out[k++] = b[j++];
    else { i++; j++; }
  }
  while (i < a.length) out[k++] = a[i++];
  while (j < b.length) out[k++] = b[j++];
  return out.subarray(0, k);
}

function root(head: Int32Array, next: Int32Array, to: Int32Array) {
  const n = head.length, depth = new Int32Array(n).fill(-1), up = new Int32Array(n).fill(-1), queue = new Int32Array(n);
  for (let s = 0; s < n; s++) {
    if (depth[s] !== -1) continue;
    depth[s] = 0;
    let tail = 0;
    queue[tail++] = s;
    for (let q = 0; q < tail; q++) {
      const x = queue[q];
      for (let e = head[x]; e !== -1; e = next[e]) {
        const y = to[e];
        if (depth[y] === -1) { depth[y] = depth[x] + 1; up[y] = x; queue[tail++] = y; }
      }
    }
  }
  return { depth, up };
}

function treePath(u: number, v: number, depth: Int32Array, up: Int32Array): [number, number][] {
  const left: [number, number][] = [], right: [number, number][] = [];
  while (u !== v) {
    if (depth[u] >= depth[v]) { left.push([u, up[u]]); u = up[u]; }
    else { right.push([up[v], v]); v = up[v]; }
  }
  return [...left, ...right.reverse()];
}
