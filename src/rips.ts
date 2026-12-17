import { DistanceMatrix } from "./distance.js";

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
}

export interface RipsResult {
  /** Bars sorted by dimension, then birth, then death. */
  pairs: PersistencePair[];
  threshold: number;
  maxDim: number;
  /** Work done: edges in the filtration, columns reduced per dimension, and how many paired instantly. */
  stats: { vertices: number; edges: number; columns: number[]; apparentPairs: number[] };
}

/** C(n, k) for k <= 4 (all the combinatorial number system needs up to tetrahedra). */
function binom(n: number, k: number): number {
  if (n < k) return 0;
  switch (k) {
    case 1: return n;
    case 2: return (n * (n - 1)) / 2;
    case 3: return (n * (n - 1) * (n - 2)) / 6;
    default: return (n * (n - 1) * (n - 2) * (n - 3)) / 24;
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
  private keys = new Float64Array(64);
  private diams = new Float64Array(64);
  size = 0;
  constructor(private readonly limit: number) {}
  push(key: number, diam: number) {
    if (this.size === this.keys.length) {
      if (this.size >= this.limit) throw new Error(`more than ${this.limit} coface entries: lower threshold or maxDim, or raise maxSimplices`);
      const k = new Float64Array(this.size * 2), d = new Float64Array(this.size * 2);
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
 * The Ripser algorithm (Bauer 2021): H0 by union-find over the sorted edges; higher
 * dimensions by reducing the coboundary matrix in reverse filtration order, with cofaces
 * enumerated implicitly from vertex indices, apparent pairs taken without any reduction,
 * clearing of columns already known to vanish, and only the reduction matrix stored. Exact
 * for any finite metric: input is a point cloud (Euclidean) or a DistanceMatrix.
 */
export function ripsPersistence(input: DistanceMatrix | ArrayLike<ArrayLike<number>>, options: RipsOptions = {}): RipsResult {
  const dm = input instanceof DistanceMatrix ? input : DistanceMatrix.fromPoints(input);
  const n = dm.size;
  const maxDim = options.maxDim ?? 1;
  if (![0, 1, 2].includes(maxDim)) throw new Error("maxDim must be 0, 1 or 2");
  if (maxDim >= 2 && n > 15_000) throw new Error("maxDim 2 supports at most 15,000 points");
  const threshold = options.threshold ?? (maxDim === 0 ? dm.diameter() : dm.enclosingRadius());
  if (!(threshold >= 0)) throw new Error("threshold must be a non-negative number");
  const keepZero = options.keepZeroPersistence ?? false;
  const budget = options.maxSimplices ?? 20_000_000;
  const pairs: PersistencePair[] = [];
  const add = (dim: number, birth: number, death: number) => {
    if (keepZero || death > birth) pairs.push({ dim, birth, death });
  };

  // Dense copy for speed when it fits; the condensed matrix otherwise.
  const dense = n <= 4000 ? new Float64Array(n * n) : null;
  if (dense) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) dense[i * n + j] = dense[j * n + i] = dm.get(i, j);
  const dist = dense ? (i: number, j: number) => dense[i * n + j] : (i: number, j: number) => dm.get(i, j);

  // Edges in filtration order.
  const edges: Simplex[] = [];
  for (let j = 1; j < n; j++) {
    for (let i = 0; i < j; i++) {
      const d = dist(i, j);
      if (d <= threshold) edges.push({ verts: [j, i], key: binom(j, 2) + i, diam: d });
    }
  }
  edges.sort((a, b) => a.diam - b.diam || b.key - a.key);

  // H0: union-find; a merge kills the younger component, and that edge's cohomology column
  // is cleared (it is the pivot of a vertex coboundary).
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (x: number) => {
    while (parent[x] !== x) { parent[x] = parent[parent[x]]; x = parent[x]; }
    return x;
  };
  let columns: Simplex[] = [];
  let components = n;
  for (const e of edges) {
    const a = find(e.verts[0]), b = find(e.verts[1]);
    if (a === b) { columns.push(e); continue; }
    parent[Math.max(a, b)] = Math.min(a, b);
    components--;
    add(0, 0, e.diam);
  }
  for (let c = 0; c < components; c++) add(0, 0, Infinity);

  const stats = { vertices: n, edges: edges.length, columns: [] as number[], apparentPairs: [] as number[] };
  const heap = new CofaceHeap(budget);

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
  const simplexWith = (s: Simplex, v: number, diam: number): Simplex => {
    const verts = [...s.verts, v].sort((a, b) => b - a);
    return { verts, key: keyOf(verts), diam };
  };
  const diamOf = (verts: number[]) => {
    let d = 0;
    for (let a = 0; a < verts.length; a++) for (let b = a + 1; b < verts.length; b++) d = Math.max(d, dist(verts[a], verts[b]));
    return d;
  };

  for (let dim = 1; dim <= maxDim; dim++) {
    // Reverse filtration order: latest simplex first.
    columns.sort((a, b) => b.diam - a.diam || a.key - b.key);
    const owner = new Map<number, Owner>();
    let apparent = 0;

    for (const s of columns) {
      // Zero-apparent pair (s, t): t is s's earliest coface at s's own diameter, and s is t's
      // latest facet. Such pairs are always persistence pairs and need no reduction at all.
      const v = zeroCofaceVertex(s);
      if (v >= 0) {
        const tKey = cofaceKey(s, v);
        if (!owner.has(tKey)) {
          // s is t's latest facet unless another facet of the same diameter has a smaller index.
          const tv = [...s.verts, v].sort((a, b) => b - a);
          let latest = true;
          for (let drop = 0; drop < tv.length && latest; drop++) {
            if (tv[drop] === v) continue;
            const f = tv.filter((_, i) => i !== drop);
            if (diamOf(f) === s.diam && keyOf(f) < s.key) latest = false;
          }
          if (latest) {
            owner.set(tKey, { simplex: s, extra: [] });
            apparent++;
            if (keepZero) add(dim, s.diam, s.diam);
            continue;
          }
        }
      }

      // Full reduction: add owners' columns until the pivot is new (or nothing is left).
      heap.clear();
      cofaces(s, (key, diam) => heap.push(key, diam));
      const extra = new Map<number, Simplex>();
      const toggle = (x: Simplex) => { if (extra.has(x.key)) extra.delete(x.key); else extra.set(x.key, x); };
      for (;;) {
        const piv = heap.pivot();
        if (!piv) { add(dim, s.diam, Infinity); break; }
        const o = owner.get(piv.key);
        if (!o) {
          owner.set(piv.key, { simplex: s, extra: [...extra.values()] });
          add(dim, s.diam, piv.diam);
          break;
        }
        for (const x of [o.simplex, ...o.extra]) {
          cofaces(x, (key, diam) => heap.push(key, diam));
          toggle(x);
        }
      }
    }
    stats.columns.push(columns.length);
    stats.apparentPairs.push(apparent);

    if (dim < maxDim) {
      // Next dimension's columns: every (dim+1)-simplex in the filtration, minus the pivots
      // just found (clearing: their columns reduce to zero).
      const next: Simplex[] = [];
      let count = 0;
      for (const e of edges) {
        // Each triangle is generated exactly once, from its edge on the two smallest vertices.
        cofaces(e, (key, diam, v) => {
          if (v < e.verts[0]) return;
          if (++count > budget) throw new Error(`more than ${budget} triangles: lower threshold or maxDim, or raise maxSimplices`);
          if (!owner.has(key)) next.push(simplexWith(e, v, diam));
        });
      }
      columns = next;
    }
  }

  pairs.sort((a, b) => a.dim - b.dim || a.birth - b.birth || a.death - b.death);
  return { pairs, threshold, maxDim, stats };
}
