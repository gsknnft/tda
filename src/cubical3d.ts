// Persistent homology of 3-D volumes (H0 components, H1 tunnels, H2 voids).
//
// All cells of the cubical complex live on one doubled grid: a cell's dimension is the number
// of its odd coordinates. Every cell enters with one voxel (its "owner": the highest of its
// vertices in the 6-connected construction, the lowest of its incident voxels in the
// 26-connected one), and cells are totally ordered by (owner's rank, dimension, offset from the
// owner). Each cell's key is rank * 32 + offset, which encodes it completely.
//
// With that single order:
// - H0 is union-find over vertices and edges, rising.
// - H2 is union-find over the complement (cubes joined across squares, plus the outside),
//   falling: Alexander duality, as in 2-D.
// - H1 is matrix reduction of the squares' boundaries, but only for squares the H2 pass did
//   not claim (clearing), with edges that H0 already paired removed from every column
//   (compression). What is left is usually a handful of additions per column.

import { BarBuffer, cubicalPairs, find, sortedOrder, type CubicalBars, type CubicalPair } from "./cubical.js";

/** A volume of voxels: voxel (x, y, z) is data[(z * height + y) * width + x]. */
export interface Volume {
  width: number;
  height: number;
  depth: number;
  data: ArrayLike<number>;
}

export interface Cubical3dOptions {
  /**
   * 6: voxels are the vertices of the grid (V-construction); regions connect through shared
   * faces only. 26: voxels are closed cubes (T-construction); they also touch along edges and
   * at corners. Default 6.
   */
  connectivity?: 6 | 26;
  /** Only report bars that live longer than this (death - birth > minPersistence). Default 0. */
  minPersistence?: number;
  /** Keep bars with birth === death (only when minPersistence is 0). Default false. */
  keepZeroPersistence?: boolean;
}

export interface Cubical3dResult {
  /**
   * H0 (components, basins), H1 (tunnels, handles) and H2 (voids, enclosed cavities) of the
   * sublevel filtration. birthAt and deathAt are voxel indices.
   */
  readonly pairs: CubicalPair[];
  /** The same bars as typed arrays; `pairs` is built from it on first access. */
  bars: CubicalBars;
  width: number;
  height: number;
  depth: number;
}

/** A max-heap of keys read as a Z/2 column: entries that occur twice cancel. */
class Column {
  private a: number[] = [];

  clear() {
    this.a.length = 0;
  }

  push(x: number) {
    const a = this.a;
    let i = a.length;
    a.push(x);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (a[parent] >= x) break;
      a[i] = a[parent];
      i = parent;
    }
    a[i] = x;
  }

  private pop(): number {
    const a = this.a;
    const top = a[0];
    const last = a.pop()!;
    const n = a.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && a[c + 1] > a[c]) c++;
        if (a[c] <= last) break;
        a[i] = a[c];
        i = c;
      }
      a[i] = last;
    }
    return top;
  }

  /** The largest key present an odd number of times (left in the column), or -1 if none. */
  pivot(): number {
    const a = this.a;
    while (a.length > 0) {
      const top = this.pop();
      if (a.length > 0 && a[0] === top) {
        this.pop();
        continue;
      }
      this.push(top);
      return top;
    }
    return -1;
  }

  /** Remove and return every surviving entry, largest first. */
  drain(): number[] {
    const out: number[] = [];
    for (let p = this.pivot(); p >= 0; p = this.pivot()) {
      out.push(p);
      this.pop();
    }
    return out;
  }
}

function result(bars: CubicalBars, width: number, height: number, depth: number): Cubical3dResult {
  let pairs: CubicalPair[] | undefined;
  return {
    bars,
    width,
    height,
    depth,
    get pairs() {
      return (pairs ??= cubicalPairs(bars));
    },
  };
}

// Offsets o = (dz + 1) * 9 + (dy + 1) * 3 + (dx + 1), in increasing cell-index order.
const OX = new Int8Array(27), OY = new Int8Array(27), OZ = new Int8Array(27);
for (let o = 0; o < 27; o++) {
  OX[o] = (o % 3) - 1;
  OY[o] = (Math.floor(o / 3) % 3) - 1;
  OZ[o] = Math.floor(o / 9) - 1;
}

/**
 * Persistent homology of a 3-D volume (CT or MRI scan, density field, voxel terrain) under the
 * sublevel filtration: the set of voxels with value <= t, as t rises. H0 bars are basins, H1
 * bars are tunnels (a loop that cannot be shrunk, like the hole of a ring), and H2 bars are
 * voids (cavities sealed off from the outside). For superlevel sets, pass the negated values.
 *
 * Exact. One sort, two union-find passes and a cleared, compressed reduction for H1.
 */
export function cubicalPersistence3d(input: Volume, options: Cubical3dOptions = {}): Cubical3dResult {
  const { width: w, height: h, depth: d, data } = input;
  const connectivity = options.connectivity ?? 6;
  if (connectivity !== 6 && connectivity !== 26) throw new Error("connectivity must be 6 or 26");
  for (const [name, size] of [["width", w], ["height", h], ["depth", d]] as const) {
    if (!Number.isSafeInteger(size) || size < 0) throw new Error(`${name} must be a non-negative integer`);
  }
  const n = w * h * d;
  if (data.length !== n) throw new Error(`data has ${data.length} values, expected width x height x depth = ${n}`);
  if (n > 0x3ffffff) throw new Error("volumes are limited to 2^26 voxels");
  const minPersistence = options.minPersistence ?? 0;
  if (!Number.isFinite(minPersistence) || minPersistence < 0) throw new Error("minPersistence must be a finite number >= 0");
  const v = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const x = data[i];
    if (!Number.isFinite(x)) throw new Error(`voxel ${i} is not finite`);
    v[i] = x === 0 ? 0 : x; // fold -0 into 0
  }
  const keepZero = (options.keepZeroPersistence ?? false) && minPersistence === 0;
  const out = new BarBuffer(Math.max(16, Math.min(2 * n, 1 << 16)));
  if (n === 0) return result(out.finish(), w, h, d);

  const order = sortedOrder(v);
  const rank = new Uint32Array(n);
  for (let k = 0; k < n; k++) rank[order[k]] = k;
  const push = (dim: number, birthAt: number, deathAt: number) => {
    const birth = v[birthAt];
    const death = deathAt < 0 ? Infinity : v[deathAt];
    if (death - birth > minPersistence || (keepZero && death === birth)) out.push(dim, birth, death, birthAt, deathAt);
  };

  // ---- the doubled grid
  const T = connectivity === 26;
  const base = T ? 1 : 0; // voxel (x, y, z) sits at (2x + base, 2y + base, 2z + base)
  const W = 2 * w - 1 + 2 * base, H = 2 * h - 1 + 2 * base, D = 2 * d - 1 + 2 * base;
  const cellIndex = (X: number, Y: number, Z: number) => (Z * H + Y) * W + X;

  // Owner of a cell: max-rank vertex (6) or min-rank incident voxel (26).
  let lo = 0, hi = 0;
  const span = (X: number, size: number) => {
    if (!T) { lo = X >> 1; hi = (X + 1) >> 1; }
    else if (X & 1) { lo = hi = X >> 1; }
    else { lo = Math.max(0, (X >> 1) - 1); hi = Math.min(size - 1, X >> 1); }
  };
  const owner = (X: number, Y: number, Z: number): number => {
    span(X, w); const x0 = lo, x1 = hi;
    span(Y, h); const y0 = lo, y1 = hi;
    span(Z, d); const z0 = lo, z1 = hi;
    let best = -1, bestRank = T ? n : -1;
    for (let z = z0; z <= z1; z++) {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const q = (z * h + y) * w + x;
          const r = rank[q];
          if (T ? r < bestRank : r > bestRank) { bestRank = r; best = q; }
        }
      }
    }
    return best;
  };
  // Decoded cell coordinates (written by `decode`, read right after).
  let cX = 0, cY = 0, cZ = 0;
  const place = (q: number) => {
    const x = q % w, t = (q - x) / w, y = t % h;
    cX = 2 * x + base; cY = 2 * y + base; cZ = 2 * ((t - y) / h) + base;
  };
  const keyOf = (X: number, Y: number, Z: number): number => {
    const q = owner(X, Y, Z);
    place(q);
    return rank[q] * 32 + (Z - cZ + 1) * 9 + (Y - cY + 1) * 3 + (X - cX + 1);
  };
  const decode = (key: number) => {
    const o = key & 31;
    place(order[key >>> 5]);
    cX += OX[o]; cY += OY[o]; cZ += OZ[o];
  };

  // Which of the 27 cells around each voxel it owns, as a bit mask. The cell at offset o touches
  // the voxels at p + {0, ox} x {0, oy} x {0, oz} (as vertices, or as incident cubes), so p owns
  // it when each of those neighbours is "good": exists and ranks below p (6), or is absent or
  // ranks above p (26).
  const need = new Uint32Array(27);
  for (let o = 0; o < 27; o++) {
    for (let s = 0; s < 27; s++) {
      const fits = (a: number, b: number) => b === 0 || b === a;
      if (s !== 13 && fits(OX[o], OX[s]) && fits(OY[o], OY[s]) && fits(OZ[o], OZ[s])) need[o] |= 1 << s;
    }
  }
  const own = new Uint32Array(n);
  for (let z = 0, p = 0; z < d; z++) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++, p++) {
        const r = rank[p];
        let good = 0;
        for (let s = 0; s < 27; s++) {
          if (s === 13) continue;
          const qx = x + OX[s], qy = y + OY[s], qz = z + OZ[s];
          const inside = qx >= 0 && qy >= 0 && qz >= 0 && qx < w && qy < h && qz < d;
          if (T ? !inside || rank[(qz * h + qy) * w + qx] > r : inside && rank[(qz * h + qy) * w + qx] < r) good |= 1 << s;
        }
        let mask = 0;
        for (let o = 0; o < 27; o++) if ((good & need[o]) === need[o]) mask |= 1 << o;
        own[p] = mask;
      }
    }
  }
  // Offsets by the dimension of the cell they reach: odd coordinates count.
  const byDim: number[][] = [[], [], [], []];
  for (let o = 0; o < 27; o++) {
    let odd = 0;
    for (const s of [OX[o], OY[o], OZ[o]]) if ((s + base) & 1) odd++;
    byDim[odd].push(o);
  }

  // Edge flags: 1 = negative edge (paired by H0). Square flags: 2 = positive square (paired by
  // H2), 4 = its reduced column is stored.
  const flags = new Uint8Array(W * H * D);

  // ---- H0: vertices and edges, rising. Vertices are the even-coordinate cells.
  {
    const VW = (W + 1) >> 1, VH = (H + 1) >> 1, VD = (D + 1) >> 1;
    const parent = new Int32Array(VW * VH * VD).fill(-1);
    const born = new Float64Array(VW * VH * VD); // key of the component's oldest vertex
    const vid = (X: number, Y: number, Z: number) => ((Z >> 1) * VH + (Y >> 1)) * VW + (X >> 1);
    for (let k = 0; k < n; k++) {
      const p = order[k];
      const mask = own[p];
      place(p);
      const PX = cX, PY = cY, PZ = cZ;
      for (const o of byDim[0]) {
        if (!(mask & (1 << o))) continue;
        const id = vid(PX + OX[o], PY + OY[o], PZ + OZ[o]);
        parent[id] = id;
        born[id] = k * 32 + o;
      }
      for (const o of byDim[1]) {
        if (!(mask & (1 << o))) continue;
        const X = PX + OX[o], Y = PY + OY[o], Z = PZ + OZ[o];
        const a = (X & 1) ? vid(X - 1, Y, Z) : (Y & 1) ? vid(X, Y - 1, Z) : vid(X, Y, Z - 1);
        const b = (X & 1) ? vid(X + 1, Y, Z) : (Y & 1) ? vid(X, Y + 1, Z) : vid(X, Y, Z + 1);
        const ra = find(parent, a), rb = find(parent, b);
        if (ra === rb) continue; // positive edge: starts a loop
        const young = born[ra] > born[rb] ? ra : rb;
        push(0, order[born[young] >>> 5], p);
        parent[young] = young === ra ? rb : ra;
        flags[cellIndex(X, Y, Z)] |= 1;
      }
    }
    push(0, order[0], -1);
  }

  // ---- H2 by duality: cubes joined across squares, falling. Cubes are the all-odd cells.
  {
    const CW = W >> 1, CH = H >> 1, CD = D >> 1;
    const outside = CW * CH * CD;
    const dual = new Int32Array(outside + 1).fill(-1);
    const born = new Float64Array(outside + 1); // key of the component's first (highest) cube
    dual[outside] = outside;
    born[outside] = Infinity;
    const cid = (X: number, Y: number, Z: number) =>
      X < 0 || Y < 0 || Z < 0 || X >= W || Y >= H || Z >= D ? outside : ((Z >> 1) * CH + (Y >> 1)) * CW + (X >> 1);
    const cubes = byDim[3].slice().reverse(), squares = byDim[2].slice().reverse();
    for (let k = n - 1; k >= 0; k--) {
      const p = order[k];
      const mask = own[p];
      place(p);
      const PX = cX, PY = cY, PZ = cZ;
      for (const o of cubes) {
        if (!(mask & (1 << o))) continue;
        const id = cid(PX + OX[o], PY + OY[o], PZ + OZ[o]);
        dual[id] = id;
        born[id] = k * 32 + o;
      }
      for (const o of squares) {
        if (!(mask & (1 << o))) continue;
        const X = PX + OX[o], Y = PY + OY[o], Z = PZ + OZ[o];
        // the square's one even coordinate points at the cubes on either side
        const a = !(X & 1) ? cid(X - 1, Y, Z) : !(Y & 1) ? cid(X, Y - 1, Z) : cid(X, Y, Z - 1);
        const b = !(X & 1) ? cid(X + 1, Y, Z) : !(Y & 1) ? cid(X, Y + 1, Z) : cid(X, Y, Z + 1);
        const ra = find(dual, a), rb = find(dual, b);
        if (ra === rb) continue; // negative square: kills a tunnel (H1, below)
        const young = born[ra] < born[rb] ? ra : rb;
        push(2, p, order[born[young] >>> 5]);
        dual[young] = young === ra ? rb : ra;
        flags[cellIndex(X, Y, Z)] |= 2;
      }
    }
  }

  // ---- H1: reduce the remaining squares' boundaries over the edges H0 left unpaired.
  {
    // Edge -> key of the square it pairs with, indexed by (owner rank, edge offset slot): pivots
    // sit close in rank to the square being reduced, so this stays in cache.
    const slots = byDim[1].length;
    const slotOf = new Int8Array(27).fill(-1);
    byDim[1].forEach((o, s) => (slotOf[o] = s));
    const pivotOf = new Int32Array(n * slots).fill(-1);
    const stored = new Map<number, number[]>(); // reduced columns that differ from the boundary (flag 4)
    const col = new Column();
    const pushBoundary = (X: number, Y: number, Z: number) => {
      // the square's two odd coordinates each give two edges
      if (X & 1) { pushEdge(X - 1, Y, Z); pushEdge(X + 1, Y, Z); }
      if (Y & 1) { pushEdge(X, Y - 1, Z); pushEdge(X, Y + 1, Z); }
      if (Z & 1) { pushEdge(X, Y, Z - 1); pushEdge(X, Y, Z + 1); }
    };
    const pushEdge = (X: number, Y: number, Z: number) => {
      if (!(flags[cellIndex(X, Y, Z)] & 1)) col.push(keyOf(X, Y, Z));
    };
    for (let k = 0; k < n; k++) {
      const p = order[k];
      const mask = own[p];
      place(p);
      const PX = cX, PY = cY, PZ = cZ;
      for (const o of byDim[2]) {
        if (!(mask & (1 << o))) continue;
        const X = PX + OX[o], Y = PY + OY[o], Z = PZ + OZ[o];
        if (flags[cellIndex(X, Y, Z)] & 2) continue; // cleared: it starts a void
        const key = k * 32 + o;
        col.clear();
        pushBoundary(X, Y, Z);
        let added = false;
        for (;;) {
          const pivot = col.pivot();
          if (pivot < 0) throw new Error("cubicalPersistence3d: internal error, a negative square reduced to zero");
          const slot = (pivot >>> 5) * slots + slotOf[pivot & 31];
          const other = pivotOf[slot];
          if (other < 0) {
            pivotOf[slot] = key;
            if (added) {
              stored.set(key, col.drain());
              flags[cellIndex(X, Y, Z)] |= 4;
            }
            push(1, order[pivot >>> 5], p);
            break;
          }
          added = true;
          decode(other);
          if (flags[cellIndex(cX, cY, cZ)] & 4) for (const e of stored.get(other)!) col.push(e);
          else pushBoundary(cX, cY, cZ);
        }
      }
    }
  }

  return result(out.finish(), w, h, d);
}
