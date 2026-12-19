import { sortedOrder } from "./cubical.js";
import { DistanceMatrix, euclidean, validatePoints } from "./distance.js";

/** One bar of a persistence diagram. An essential class has death = Infinity. */
export interface PersistencePair {
  dim: number;
  birth: number;
  death: number;
}

export interface RipsOptions {
  /** Highest homology dimension: 0 (components), 1 (loops, default) or 2 (voids). */
  maxDim?: number;
  /**
   * Largest edge length in the filtration. Defaults to the enclosing radius for maxDim >= 1
   * (exact: past it the complex is a cone, so every loop and void has already died) and to
   * the diameter for maxDim 0.
   */
  threshold?: number;
  /** Keep bars with birth === death (default false: they carry no topology). */
  keepZeroPersistence?: boolean;
  /** Refuse to enumerate more than this many triangles (maxDim 2) or heap entries (default 20,000,000). */
  maxSimplices?: number;
  /** Refuse H1/H2 before building a quadratic matrix above this many unordered pairs. */
  maxPairs?: number;
  /**
   * Use 32-bit coface heap keys when all ranks fit. Reduces heap storage,
   * but can slow the reduction. Larger ranks retain exact Float64 storage.
   * Off by default. Does not bound total working memory.
   */
  compactCofaceKeys?: boolean;
  /**
   * Edge collapse before the reduction (Boissonnat and Pritam): drops or delays edges that a
   * neighbouring vertex dominates, which leaves every diagram unchanged and removes most of the
   * triangles. Default: on for maxDim 2, stopping early when the first edges show it gains
   * little; off for maxDim 1 (where it rarely pays for itself) and with keepZeroPersistence
   * (it changes how many zero-length bars there are). `true` runs the whole pass. Applies up to
   * 4,000 points.
   */
  collapse?: boolean;
}

export interface RipsResult {
  /** Bars sorted by dimension, then birth, then death. */
  pairs: PersistencePair[];
  threshold: number;
  maxDim: number;
  /**
   * Work done: edges in the filtration (after any collapse), edges the collapse removed,
   * columns reduced per dimension, and how many paired instantly.
   */
  stats: { vertices: number; edges: number; removedEdges: number; columns: number[]; apparentPairs: number[] };
}

/** A minimum spanning forest: each vertex's tree parent and the length of the edge to it. */
export interface SpanningForest {
  /** Tree parent of each vertex, or -1 for the first vertex of each tree. */
  parent: Int32Array;
  /** Length of the edge to the parent (the H0 merge scale), Infinity for a tree's first vertex. */
  weight: Float64Array;
  /** Largest distance measured. */
  diameter: number;
  /** Pairs within `limit`. */
  edges: number;
}

/**
 * Prim's minimum spanning forest over edges no longer than `limit`, in linear memory: each
 * unordered pair is measured exactly once and no distance matrix is built for a point cloud.
 * Prim's forest and Kruskal's filtration have the same multiset of merge weights, even on
 * ties, so the weights are the H0 deaths; and the forest's edges up to eps connect exactly the
 * single-linkage clusters at eps.
 */
export function spanningForest(input: DistanceMatrix | ArrayLike<ArrayLike<number>>, limit = Infinity): SpanningForest {
  const matrix = input instanceof DistanceMatrix ? input : null;
  const points = matrix ? null : (input as ArrayLike<ArrayLike<number>>);
  if (points) validatePoints(points);
  const n = matrix ? matrix.size : points!.length;
  const nearest = new Float64Array(n).fill(Infinity);
  const parent = new Int32Array(n).fill(-1);
  const weight = new Float64Array(n);
  let diameter = 0, edges = 0;
  for (let step = 0, next = 0; step < n; step++) {
    const v = next;
    weight[v] = nearest[v];
    nearest[v] = -1;
    next = -1;
    const pv = points ? points[v] : null;
    for (let j = 0; j < n; j++) {
      if (nearest[j] < 0) continue;
      const d = matrix ? matrix.get(v, j) : euclidean(pv!, points![j]);
      if (!Number.isFinite(d)) throw new Error("distance must be finite");
      if (d > diameter) diameter = d;
      if (d <= limit) {
        edges++;
        if (d < nearest[j]) { nearest[j] = d; parent[j] = v; }
      }
      if (next < 0 || nearest[j] < nearest[next]) next = j;
    }
  }
  return { parent, weight, diameter, edges };
}

function componentsOnly(input: DistanceMatrix | ArrayLike<ArrayLike<number>>, options: RipsOptions): RipsResult {
  const n = input instanceof DistanceMatrix ? input.size : input.length;
  const { weight, diameter, edges } = spanningForest(input, options.threshold ?? Infinity);
  const pairs: PersistencePair[] = [];
  for (let v = 0; v < n; v++) {
    const death = weight[v];
    if (death > 0 || options.keepZeroPersistence) pairs.push({ dim: 0, birth: 0, death: death || 0 });
  }
  pairs.sort((a, b) => a.death - b.death);
  return {
    pairs, threshold: options.threshold ?? diameter, maxDim: 0,
    stats: { vertices: n, edges, removedEdges: 0, columns: [], apparentPairs: [] },
  };
}

/**
 * Edge collapse of a flag filtration, in one pass from the last edge to the first (Glisse and
 * Pritam, "Swap, shift and trim to edge collapse a filtration", 2022; the algorithm behind
 * GUDHI's collapse_edges). Edge uv is dominated at time t by a common neighbour c when every
 * common neighbour of u and v at t is also a neighbour of c (or c itself). Then removing uv at t
 * is a strong collapse of the flag complex, and doing so at every t where it holds changes none
 * of the persistence diagrams. So each edge, taken latest first against the edges after it as
 * already rewritten, is moved to the first time its neighbourhood grows past every dominator,
 * or dropped when that never happens.
 *
 * `w` is the dense weight matrix, rewritten in place (Infinity for a dropped edge). Edges are
 * visited in reverse of `order`. Returns the number of edges dropped. With `probe`, the pass
 * gives up after the first 2,000 edges (or 5%) if under a tenth of them went: the latest edges
 * are the easiest to collapse, so a cloud that keeps them (points on a sphere, where every
 * point has an antipode about a diameter away) gains little. Stopping early is exact too, as
 * each edge is rewritten against the edges after it alone.
 *
 * The pass works on each edge's rank in the filtration (equal diameters share a rank) rather
 * than its length: every edge costs a scan of two matrix rows, and with integers the max and
 * the now/later/never tests are plain arithmetic instead of branches that mispredict.
 */
function collapseEdges(
  w: Float64Array, n: number,
  edges: { edgeCount: number; high: Uint32Array; low: Uint32Array; diameter: Float64Array; order: Uint32Array },
  probe = false,
): number {
  const { edgeCount, high, low, diameter, order } = edges;
  const ABSENT = 0x3fffffff; // above every rank; differences stay inside 32 bits
  const r = new Int32Array(n * n).fill(ABSENT);
  for (let x = 0; x < n; x++) r[x * n + x] = 0;
  const value = new Float64Array(edgeCount);
  let rank = -1;
  for (let i = 0; i < edgeCount; i++) {
    const e = order[i];
    if (i === 0 || diameter[e] !== diameter[order[i - 1]]) value[++rank] = diameter[e];
    r[high[e] * n + low[e]] = r[low[e] * n + high[e]] = rank;
  }
  const ngb = new Int32Array(n);
  const laterV = new Int32Array(n), laterT = new Int32Array(n);
  const perm = new Int32Array(n);
  let removed = 0;
  /** Whether c's closed neighbourhood at time t holds the first `len` common neighbours. */
  const dominates = (c: number, len: number, t: number) => {
    const rc = c * n;
    for (let k = 0; k < len; k++) {
      const x = ngb[k];
      if (x !== c && r[rc + x] > t) return false;
    }
    return true;
  };
  const checkpoint = edgeCount - Math.max(2000, Math.ceil(edgeCount / 20));
  for (let i = edgeCount - 1; i >= 0; i--) {
    if (probe && i === checkpoint && removed * 10 < edgeCount - 1 - i) break;
    const e = order[i], u = high[e], v = low[e];
    const ru = u * n, rv = v * n;
    let time = r[ru + v];
    // Common neighbours now (ngb) and later (laterV, at laterT). Branch-free: every vertex is
    // written to both lists and only the counts advance.
    let len = 0, m = 0;
    for (let x = 0; x < n; x++) {
      const a = r[ru + x], b = r[rv + x], d = a - b, f = a - (d & (d >> 31));
      ngb[len] = x;
      laterV[m] = x;
      laterT[m] = f;
      const now = (f - time - 1) >>> 31; // f <= time
      len += now;
      m += (1 - now) & ((f - ABSENT) >>> 31); // time < f < ABSENT
    }
    // u and v themselves pass (r[u][u] = 0, r[v][u] = time); drop them from ngb.
    let kept = 0;
    for (let k = 0; k < len; k++) { const x = ngb[k]; if (x !== u && x !== v) ngb[kept++] = x; }
    len = kept;
    let sorted = false, next = 0;
    search: for (;;) {
      let dom = -1;
      for (let k = 0; k < len; k++) if (dominates(ngb[k], len, time)) { dom = ngb[k]; break; }
      if (dom < 0) break;
      if (!sorted) {
        for (let k = 0; k < m; k++) perm[k] = k;
        perm.subarray(0, m).sort((p, q) => laterT[p] - laterT[q]);
        sorted = true;
      }
      // Ride forward while the same vertex keeps dominating: its neighbourhood only grows, so
      // only the newly arrived common neighbours need checking.
      const rd = dom * n;
      for (;;) {
        if (next >= m) { time = ABSENT; break search; }
        time = laterT[perm[next]];
        let still = true;
        while (next < m && laterT[perm[next]] === time) {
          const x = laterV[perm[next++]];
          ngb[len++] = x;
          if (x !== dom && r[rd + x] > time) still = false;
        }
        if (!still) break;
      }
    }
    r[ru + v] = r[rv + u] = time;
    const length = time === ABSENT ? Infinity : value[time];
    w[ru + v] = w[rv + u] = length;
    if (time === ABSENT) removed++;
  }
  return removed;
}

/** C(n, k) for k <= 4 (all the combinatorial number system needs up to tetrahedra). */
export function binom(n: number, k: number): number {
  if (n < k) return 0;
  switch (k) {
    case 1: return n;
    case 2: return (n * (n - 1)) / 2;
    case 3: return (n * (n - 1) * (n - 2)) / 6;
    // C(n,3) * (n-3) stays below 2^53 through the 15,000-vertex limit.
    default: return (((n * (n - 1) * (n - 2)) / 6) * (n - 3)) / 4;
  }
}

/** Combinatorial-number-system index of a simplex given by vertices in decreasing order. */
function keyOf(desc: ArrayLike<number>): number {
  let s = 0;
  for (let i = 0; i < desc.length; i++) s += binom(desc[i], desc.length - i);
  return s;
}

/**
 * Filtration order: by diameter, ties broken by decreasing index (Ripser's convention).
 * Cohomology reduces columns in the reverse of this order; a column's pivot is its
 * earliest coface in this order.
 */
const earlier = (da: number, ka: number, db: number, kb: number) => da < db || (da === db && ka > kb);

/** Min-heap of coface entries in filtration order; equal keys cancel in pairs (Z/2). */
class CofaceHeap {
  private keys: Uint32Array | Float64Array;
  private diams = new Float64Array(64);
  size = 0;
  constructor(private readonly limit: number, private readonly narrowKeys: boolean) {
    this.keys = narrowKeys ? new Uint32Array(64) : new Float64Array(64);
  }
  push(key: number, diam: number) {
    if (this.size >= this.limit) throw new Error(`more than ${this.limit} coface entries: lower threshold or maxDim, or raise maxSimplices`);
    if (this.size === this.keys.length) {
      const capacity = Math.min(this.limit, this.size * 2);
      const k = this.narrowKeys ? new Uint32Array(capacity) : new Float64Array(capacity);
      const d = new Float64Array(capacity);
      k.set(this.keys); d.set(this.diams);
      this.keys = k; this.diams = d;
    }
    let i = this.size++;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (!earlier(diam, key, this.diams[p], this.keys[p])) break;
      this.keys[i] = this.keys[p]; this.diams[i] = this.diams[p]; i = p;
    }
    this.keys[i] = key; this.diams[i] = diam;
  }
  private pop() {
    const key = this.keys[0], diam = this.diams[0];
    const lk = this.keys[--this.size], ld = this.diams[this.size];
    let i = 0;
    for (;;) {
      let c = 2 * i + 1;
      if (c >= this.size) break;
      if (c + 1 < this.size && earlier(this.diams[c + 1], this.keys[c + 1], this.diams[c], this.keys[c])) c++;
      if (!earlier(this.diams[c], this.keys[c], ld, lk)) break;
      this.keys[i] = this.keys[c]; this.diams[i] = this.diams[c]; i = c;
    }
    this.keys[i] = lk; this.diams[i] = ld;
    return { key, diam };
  }
  /** The surviving pivot (entries that occur an even number of times cancel), or null. */
  pivot(): { key: number; diam: number } | null {
    while (this.size) {
      const top = this.pop();
      if (this.size && this.keys[0] === top.key) { this.pop(); continue; }
      this.push(top.key, top.diam);
      return top;
    }
    return null;
  }
  clear() { this.size = 0; }
}

interface Simplex { verts: number[]; key: number; diam: number }
interface Owner { simplex: Simplex; extra: Simplex[] }

/**
 * Vietoris-Rips persistent homology over Z/2 in dimensions 0..maxDim (at most 2).
 *
 * H0 alone uses Prim's algorithm. For higher dimensions the Ripser algorithm
 * (Bauer 2021) computes H0 by union-find over the sorted edges and higher
 * dimensions by reducing the coboundary matrix in reverse filtration order, with cofaces
 * enumerated implicitly from vertex indices, apparent pairs taken without any reduction,
 * clearing of columns already known to vanish, and only the reduction matrix stored. Exact
 * for any finite metric: input is a point cloud (Euclidean) or a DistanceMatrix.
 */
export function ripsPersistence(input: DistanceMatrix | ArrayLike<ArrayLike<number>>, options: RipsOptions = {}): RipsResult {
  const n = input instanceof DistanceMatrix ? input.size : input.length;
  const maxDim = options.maxDim ?? 1;
  if (![0, 1, 2].includes(maxDim)) throw new Error("maxDim must be 0, 1 or 2");
  if (maxDim >= 2 && n > 15_000) throw new Error("maxDim 2 supports at most 15,000 points");
  if (options.threshold !== undefined && !(typeof options.threshold === "number" && options.threshold >= 0))
    throw new Error("threshold must be a non-negative number");
  const keepZero = options.keepZeroPersistence ?? false;
  const budget = options.maxSimplices ?? 20_000_000;
  if (!Number.isSafeInteger(budget) || budget < 1) throw new Error("maxSimplices must be a positive safe integer");
  if (maxDim === 0) return componentsOnly(input, options);
  const maxPairs = options.maxPairs ?? Number.MAX_SAFE_INTEGER;
  if (!Number.isSafeInteger(maxPairs) || maxPairs < 0) throw new Error("maxPairs must be a non-negative safe integer");
  if (n * (n - 1) / 2 > maxPairs) throw new Error("Rips exceeds maxPairs, use landmarks or a smaller cloud");
  const pairs: PersistencePair[] = [];
  const add = (dim: number, birth: number, death: number) => {
    if (keepZero || death > birth) pairs.push({ dim, birth, death });
  };

  // A dense n x n copy when it fits (rows are read contiguously on the hot paths); the
  // condensed matrix otherwise. A point cloud that fits is measured straight into the dense
  // copy, so no condensed matrix is built and each pair is computed once.
  let dm: DistanceMatrix | null = input instanceof DistanceMatrix ? input : null;
  const dense = n <= 4000 ? new Float64Array(n * n) : null;
  if (dense && dm) {
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) dense[i * n + j] = dense[j * n + i] = dm.get(i, j);
  } else if (dense) {
    const points = input as ArrayLike<ArrayLike<number>>;
    validatePoints(points);
    for (let i = 0; i < n; i++) {
      const p = points[i];
      for (let j = i + 1; j < n; j++) {
        const d = euclidean(p, points[j]);
        if (!Number.isFinite(d)) throw new Error(`distance(${i}, ${j}) = ${d} must be finite and non-negative`);
        dense[i * n + j] = dense[j * n + i] = d;
      }
    }
  } else {
    dm ??= DistanceMatrix.fromPoints(input as ArrayLike<ArrayLike<number>>);
  }
  const matrix = dm;
  const dist = dense ? (i: number, j: number) => dense[i * n + j] : (i: number, j: number) => matrix!.get(i, j);
  let threshold = options.threshold ?? 0;
  if (options.threshold === undefined) {
    if (dense) {
      // Enclosing radius (see DistanceMatrix.enclosingRadius), from the dense rows.
      threshold = n < 2 ? 0 : Infinity;
      for (let i = 0; i < n; i++) {
        let far = 0;
        for (let j = i * n, end = j + n; j < end; j++) if (dense[j] > far) far = dense[j];
        if (far < threshold) threshold = far;
      }
    } else threshold = matrix!.enclosingRadius();
  }

  // Count first so sparse thresholds allocate space only for retained edges.
  // Descending combinatorial index plus a stable diameter sort preserves ties.
  const listEdges = () => {
    let edgeCount = 0;
    if (dense) {
      for (let j = 1; j < n; j++) for (let i = 0, row = j * n; i < j; i++) if (dense[row + i] <= threshold) edgeCount++;
    } else {
      for (let j = 1; j < n; j++) for (let i = 0; i < j; i++) if (dist(i, j) <= threshold) edgeCount++;
    }
    if (edgeCount > 0xffffffff) throw new Error("too many edges for 32-bit indices");
    const high = new Uint32Array(edgeCount), low = new Uint32Array(edgeCount);
    const diameter = new Float64Array(edgeCount);
    let pos = 0;
    for (let j = n - 1; j > 0; j--) {
      const row = j * n;
      for (let i = j - 1; i >= 0; i--) {
        const d = dense ? dense[row + i] : dist(i, j);
        if (d > threshold) continue;
        high[pos] = j;
        low[pos] = i;
        diameter[pos++] = d || 0; // radix sort needs canonical +0
      }
    }
    // Avoid the radix histogram setup for small diagrams.
    const order = edgeCount < 8192
      ? Uint32Array.from({ length: edgeCount }, (_, i) => i).sort((a, b) => diameter[a] - diameter[b])
      : sortedOrder(diameter);
    return { edgeCount, high, low, diameter, order };
  };
  let edges = listEdges();
  const collapse = options.collapse ?? (maxDim === 2 && !keepZero);
  let removedEdges = 0;
  if (collapse && dense && edges.edgeCount) {
    removedEdges = collapseEdges(dense, n, edges, options.collapse === undefined);
    edges = listEdges();
  }
  const { edgeCount, high, low, diameter, order } = edges;

  // H0: union-find; a merge kills the younger component, and that edge's cohomology column
  // is cleared (it is the pivot of a vertex coboundary).
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (x: number) => {
    while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
    return x;
  };
  const clearedEdges = new Uint8Array(maxDim ? edgeCount : 0);
  let components = n;
  for (const e of order) {
    const a = find(high[e]), b = find(low[e]);
    if (a === b) continue;
    if (maxDim) clearedEdges[e] = 1;
    parent[Math.max(a, b)] = Math.min(a, b);
    components--;
    add(0, 0, diameter[e]);
    if (components === 1) break;
  }
  for (let c = 0; c < components; c++) add(0, 0, Infinity);

  const stats = { vertices: n, edges: edgeCount, removedEdges, columns: [] as number[], apparentPairs: [] as number[] };
  // Combinadic coface ranks are exact integers in [0, C(n, maxDim + 2)).
  const heap = new CofaceHeap(budget, options.compactCofaceKeys === true && binom(n, maxDim + 2) <= 0x1_0000_0000);

  /** Index of s + v: vertices above v keep their position, v slots in, the rest shift down one. */
  const cofaceKey = (s: Simplex, v: number) => {
    const vs = s.verts, k = vs.length;
    let key = 0, p = 0;
    while (p < k && vs[p] > v) { key += binom(vs[p], k + 1 - p); p++; }
    key += binom(v, k + 1 - p);
    for (let i = p; i < k; i++) key += binom(vs[i], k - i);
    return key;
  };

  /** Visit every coface of s within the threshold: (key, diam, added vertex). */
  const cofaces = (s: Simplex, visit: (key: number, diam: number, v: number) => void) => {
    const vs = s.verts, k = vs.length;
    outer: for (let v = n - 1; v >= 0; v--) {
      let diam = s.diam;
      for (let a = 0; a < k; a++) {
        const u = vs[a];
        if (u === v) continue outer;
        const d = dist(u, v);
        if (d > diam) diam = d;
      }
      if (diam <= threshold) visit(cofaceKey(s, v), diam, v);
    }
  };

  // Hot path for H1 (most of the work): an edge's cofaces read straight from two rows of the
  // dense matrix, with keys from binomial tables, pushed without a callback per vertex. For an
  // edge [a, b] (a > b) the coface with v has key C(max,3) + C(mid,2) + min, the same integer
  // cofaceKey computes (sums of integers below 2^53 are exact in any order).
  const B2 = new Float64Array(n), B3 = new Float64Array(n);
  for (let v = 0; v < n; v++) { B2[v] = binom(v, 2); B3[v] = binom(v, 3); }
  //
  // Lazy diameter bands: only the pivot (the earliest surviving coface) is ever needed, and in
  // a dense complex most cofaces come far later. So the heap holds just the cofaces with
  // diameter <= `upper`; later ones are skipped, remembering only the smallest (`skipped`).
  // A surviving heap minimum is then the true pivot. If everything up to `upper` cancels, the
  // band widens (doubling its distance from the column's own diameter, so O(log) times per
  // column) and every column added so far is enumerated again for the new slice only. Copies
  // of one coface have one diameter, so they always fall in the same band and still cancel.
  let origin = 0, upper = Infinity, skipped = Infinity;
  const added: Simplex[] = [];
  const pushEdgeBand = (s: Simplex, lo: number, hi: number) => {
    const vs = s.verts, a = vs[0], b = vs[1], ra = a * n, rb = b * n, base = B3[a] + B2[b], own = s.diam;
    const d = dense!;
    for (let v = n - 1; v >= 0; v--) {
      const da = d[ra + v], db = d[rb + v];
      let diam = da > own ? da : own;
      if (db > diam) diam = db;
      if (diam > threshold || diam <= lo || v === a || v === b) continue;
      if (diam > hi) { if (diam < skipped) skipped = diam; continue; }
      heap.push(v > a ? B3[v] + B2[a] + b : v > b ? B3[a] + B2[v] + b : base + v, diam);
    }
  };
  // H2 has the same filtration ordering: a tetrahedron's diameter is the
  // largest of the triangle's diameter and its three new edge lengths.
  const B4 = dense && maxDim === 2 ? Float64Array.from({ length: n }, (_, v) => binom(v, 4)) : null;
  const pushBand = (s: Simplex, lo: number, hi: number) => {
    if (s.verts.length === 2) return pushEdgeBand(s, lo, hi);
    const [a, b, c] = s.verts, ra = a * n, rb = b * n, rc = c * n;
    const d = dense!, b4 = B4!;
    const base = b4[a] + B3[b], tail = base + B2[c];
    for (let v = n - 1; v >= 0; v--) {
      if (v === a || v === b || v === c) continue;
      const da = d[ra + v], db = d[rb + v], dc = d[rc + v];
      let diam = s.diam;
      if (da > diam) diam = da;
      if (db > diam) diam = db;
      if (dc > diam) diam = dc;
      if (diam > threshold || diam <= lo) continue;
      if (diam > hi) { if (diam < skipped) skipped = diam; continue; }
      const key = v > a ? b4[v] + B3[a] + B2[b] + c :
        v > b ? b4[a] + B3[v] + B2[b] + c :
        v > c ? base + B2[v] + c : tail + v;
      heap.push(key, diam);
    }
  };
  const pushCofaces = (s: Simplex) => {
    if (!dense) { cofaces(s, (key, diam) => heap.push(key, diam)); return; }
    added.push(s);
    pushBand(s, -Infinity, upper);
  };
  const nextPivot = () => {
    for (;;) {
      const piv = heap.pivot();
      if (piv || skipped === Infinity) return piv;
      const lower = upper, grown = origin + 2 * (skipped - origin);
      upper = grown >= skipped ? grown : skipped;
      skipped = Infinity;
      for (const x of added) pushBand(x, lower, upper);
    }
  };

  /**
   * The vertex of s's earliest coface when that coface has s's own diameter, else -1.
   * Coface indices grow with the added vertex, so scanning down, the first vertex within
   * s.diam of all of s gives the largest index at the smallest possible diameter.
   */
  const zeroCofaceVertex = (s: Simplex) => {
    const vs = s.verts, k = vs.length, lim = s.diam;
    outer: for (let v = n - 1; v >= 0; v--) {
      for (let a = 0; a < k; a++) {
        const u = vs[a];
        if (u === v || dist(u, v) > lim) continue outer;
      }
      return v;
    }
    return -1;
  };

  // Recover apparent pairs on demand by unranking their cofaces and
  // removing the largest vertex that preserves the diameter.
  const implicitOwner = (dim: number, key: number, diam: number): Owner | undefined => {
    const coface: number[] = [];
    let hi = n;
    for (let k = dim + 2; k > 0; k--) {
      let lo = k - 1;
      while (lo + 1 < hi) {
        const mid = (lo + hi) >>> 1;
        if (binom(mid, k) <= key) lo = mid;
        else hi = mid;
      }
      coface.push(lo);
      key -= binom(lo, k);
      hi = lo;
    }
    for (const v of coface) {
      const verts = coface.filter(u => u !== v);
      const [a, b, c] = verts;
      const span = dim === 1 ? dist(a, b) : Math.max(dist(a, b), dist(a, c), dist(b, c));
      if (span !== diam) continue;
      const simplex = { verts, key: keyOf(verts), diam };
      return zeroCofaceVertex(simplex) === v ? { simplex, extra: [] } : undefined;
    }
    return undefined;
  };

  const owner = new Map<number, Owner>();
  const lookup = (dim: number, key: number, diam: number) => {
    let found = owner.get(key);
    if (!found && (dim === 2 || maxDim === 1)) {
      found = implicitOwner(dim, key, diam);
      if (found) owner.set(key, found);
    }
    return found;
  };

  const reduce = (s: Simplex, dim: number, v = zeroCofaceVertex(s)) => {
    // Emergent pair: an unclaimed equal-diameter first coface is already
    // the pivot, even if this column isn't its latest facet.
    if (v >= 0) {
      const key = cofaceKey(s, v);
      if (!lookup(dim, key, s.diam)) {
        owner.set(key, { simplex: s, extra: [] });
        add(dim, s.diam, s.diam);
        return;
      }
    }
    // Full reduction: add owners' columns until the pivot is new (or nothing is left).
    heap.clear();
    added.length = 0;
    origin = upper = s.diam;
    skipped = Infinity;
    pushCofaces(s);
    const extra = new Map<number, Simplex>();
    const toggle = (x: Simplex) => { if (extra.has(x.key)) extra.delete(x.key); else extra.set(x.key, x); };
    for (;;) {
      const piv = nextPivot();
      if (!piv) { add(dim, s.diam, Infinity); break; }
      const o = lookup(dim, piv.key, piv.diam);
      if (!o) {
        owner.set(piv.key, { simplex: s, extra: [...extra.values()] });
        add(dim, s.diam, piv.diam);
        break;
      }
      for (const x of [o.simplex, ...o.extra]) {
        pushCofaces(x);
        toggle(x);
      }
    }
  };

  if (maxDim >= 1) {
    let apparent = 0;
    // H2 needs all H1 pivot keys for clearing. For H1 alone the common
    // apparent pairs can be skipped without materializing an edge or owner.
    for (let i = edgeCount - 1; i >= 0; i--) {
      const e = order[i];
      if (clearedEdges[e]) continue;
      const a = high[e], b = low[e], diam = diameter[e];
      let v = n - 1;
      if (dense) {
        const ra = a * n, rb = b * n;
        while (v >= 0 && (v === a || v === b || dense[ra + v] > diam || dense[rb + v] > diam)) v--;
      } else {
        while (v >= 0 && (v === a || v === b || dist(a, v) > diam || dist(b, v) > diam)) v--;
      }
      if (v >= 0 && (a < v || dist(b, v) < diam) && (b < v || dist(a, v) < diam)) {
        apparent++;
        if (maxDim === 1) {
          add(1, diam, diam);
          continue;
        }
      }
      reduce({ verts: [a, b], key: binom(a, 2) + b, diam }, 1, v);
    }
    stats.columns.push(edgeCount - (n - components));
    stats.apparentPairs.push(apparent);
  }

  if (maxDim === 2) {
    const cleared = new Set(owner.keys());
    owner.clear();
    let count = 0, processed = 0, apparent = 0;
    const batch: Simplex[] = [];
    const neighbors = new Int32Array(n);
    // Stream one diameter at a time. Assign each triangle to the largest-key
    // edge attaining its diameter, including ties.
    for (let i = edgeCount - 1; i >= 0; i--) {
      const e = order[i], a = high[e], b = low[e], diam = diameter[e];
      let size = 0;
      for (let v = n - 1; v >= 0; v--) {
        if (v !== a && v !== b && dist(a, v) <= diam && dist(b, v) <= diam) neighbors[size++] = v;
      }
      for (let j = 0; j < size; j++) {
        const v = neighbors[j];
        if ((v > b && dist(a, v) === diam) || (v > a && dist(b, v) === diam)) continue;
        if (++count > budget) throw new Error("more than " + budget + " triangles: lower threshold or maxDim, or raise maxSimplices");
        const x = Math.max(a, v), z = Math.min(b, v), y = a + b + v - x - z;
        const key = binom(x, 3) + binom(y, 2) + z;
        if (cleared.has(key)) continue;
        processed++;

        // Only a larger neighbor can give an apparent pair: dropping v
        // also preserves edge (a,b). Test the earliest coface only.
        let paired = false;
        for (let k = 0; k < j; k++) {
          const w = neighbors[k];
          const d = dist(v, w);
          if (d > diam) continue;
          paired = (a < w || Math.max(dist(b, v), dist(b, w), d) < diam) &&
                   (b < w || Math.max(dist(a, v), dist(a, w), d) < diam);
          break;
        }
        if (paired) {
          apparent++;
          add(2, diam, diam);
        } else {
          batch.push({ verts: [x, y, z], key, diam });
        }
      }
      if (i === 0 || diameter[order[i - 1]] !== diam) {
        if (batch.length > 1) batch.sort((a, b) => a.key - b.key);
        for (const triangle of batch) reduce(triangle, 2);
        batch.length = 0;
      }
    }
    stats.columns.push(processed);
    stats.apparentPairs.push(apparent);
  }

  pairs.sort((a, b) => a.dim - b.dim || a.birth - b.birth || a.death - b.death);
  return { pairs, threshold, maxDim, stats };
}
