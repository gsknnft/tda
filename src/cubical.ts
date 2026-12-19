import type { PersistencePair } from "./rips.js";

/** A row-major grid of values: pixel (x, y) is data[y * width + x]. */
export interface Grid {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

export interface CubicalPair extends PersistencePair {
  /**
   * Pixel (y * width + x) whose value is the birth. For H0 it is the local minimum that
   * starts the component; for H1 it is the pixel whose arrival closes the loop.
   */
  birthAt: number;
  /**
   * Pixel whose value is the death. For H0 it is the saddle where the component merges into
   * an older one; for H1 it is the highest pixel inside the hole, the last to fill it.
   * -1 for the bar that never dies.
   */
  deathAt: number;
}

export interface CubicalOptions {
  /**
   * 4: pixels are the vertices of the grid (V-construction); regions connect through shared
   * sides, and diagonal neighbours do not touch. 8: pixels are closed squares
   * (T-construction); diagonal neighbours touch at a corner. Default 4.
   */
  connectivity?: 4 | 8;
  /**
   * Only report bars that live longer than this (death - birth > minPersistence). On noisy
   * images most bars are tiny; skipping them saves most of the memory. Default 0.
   */
  minPersistence?: number;
  /** Keep bars with birth === death (only when minPersistence is 0). Default false. */
  keepZeroPersistence?: boolean;
}

/** The bars as parallel typed arrays: bar i is (dim[i], birth[i], death[i], birthAt[i], deathAt[i]). */
export interface CubicalBars {
  length: number;
  dim: Uint8Array;
  birth: Float64Array;
  death: Float64Array;
  birthAt: Int32Array;
  deathAt: Int32Array;
}

export interface CubicalResult {
  /** H0 (components, basins) and H1 (loops, enclosed holes) of the sublevel filtration. */
  readonly pairs: CubicalPair[];
  /**
   * The same bars as typed arrays, with no per-bar object. Prefer this for large images, or
   * to post the result between threads (the buffers are transferable). `pairs` is built from
   * it on first access.
   */
  bars: CubicalBars;
  width: number;
  height: number;
}

export class BarBuffer {
  length = 0;
  dim: Uint8Array;
  birth: Float64Array;
  death: Float64Array;
  birthAt: Int32Array;
  deathAt: Int32Array;

  constructor(capacity: number) {
    this.dim = new Uint8Array(capacity);
    this.birth = new Float64Array(capacity);
    this.death = new Float64Array(capacity);
    this.birthAt = new Int32Array(capacity);
    this.deathAt = new Int32Array(capacity);
  }

  push(dim: number, birth: number, death: number, birthAt: number, deathAt: number) {
    if (this.length === this.dim.length) this.grow();
    const i = this.length++;
    this.dim[i] = dim;
    this.birth[i] = birth;
    this.death[i] = death;
    this.birthAt[i] = birthAt;
    this.deathAt[i] = deathAt;
  }

  private grow() {
    const size = this.dim.length * 2;
    const copy = <T extends Uint8Array | Float64Array | Int32Array>(a: T, make: (n: number) => T) => {
      const b = make(size);
      b.set(a as never);
      return b;
    };
    this.dim = copy(this.dim, (n) => new Uint8Array(n));
    this.birth = copy(this.birth, (n) => new Float64Array(n));
    this.death = copy(this.death, (n) => new Float64Array(n));
    this.birthAt = copy(this.birthAt, (n) => new Int32Array(n));
    this.deathAt = copy(this.deathAt, (n) => new Int32Array(n));
  }

  finish(): CubicalBars {
    const n = this.length;
    return {
      length: n,
      dim: this.dim.slice(0, n),
      birth: this.birth.slice(0, n),
      death: this.death.slice(0, n),
      birthAt: this.birthAt.slice(0, n),
      deathAt: this.deathAt.slice(0, n),
    };
  }
}

/** Turn typed-array bars (e.g. received from a worker) into pair objects. */
export function cubicalPairs(bars: CubicalBars): CubicalPair[] {
  const out: CubicalPair[] = new Array(bars.length);
  for (let i = 0; i < bars.length; i++) {
    out[i] = { dim: bars.dim[i], birth: bars.birth[i], death: bars.death[i], birthAt: bars.birthAt[i], deathAt: bars.deathAt[i] };
  }
  return out;
}

function result(bars: CubicalBars, width: number, height: number): CubicalResult {
  let pairs: CubicalPair[] | undefined;
  return {
    bars,
    width,
    height,
    get pairs() {
      return (pairs ??= cubicalPairs(bars));
    },
  };
}

function pixelCount(w: number, h: number) {
  if (!Number.isSafeInteger(w) || !Number.isSafeInteger(h) || w < 0 || h < 0)
    throw new Error("width and height must be non-negative integers");
  const n = w * h;
  if (n > 0x3fffffff) throw new Error("grid too large for 32-bit indices");
  return n;
}

function toGrid(input: Grid | ArrayLike<ArrayLike<number>>): Grid {
  if ("width" in input && "height" in input && "data" in input) return input;
  const rows = input as ArrayLike<ArrayLike<number>>;
  const height = rows.length;
  const width = height > 0 ? rows[0].length : 0;
  const data = new Float64Array(pixelCount(width,height));
  for (let y = 0; y < height; y++) {
    if (rows[y].length !== width) throw new Error(`row ${y} has ${rows[y].length} values, expected ${width}`);
    for (let x = 0; x < width; x++) {
      const value = rows[y][x];
      if (!Number.isFinite(value)) throw new Error(`pixel ${y * width + x} is not finite`);
      data[y * width + x] = value === 0 ? 0 : value;
    }
  }
  return { width, height, data };
}

const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/**
 * Pixel indices sorted by (value, index). LSD radix sort on the IEEE-754 bit patterns, mapped
 * so unsigned order equals numeric order; being stable, it keeps equal values in index order.
 * 4-7x faster than a comparator sort on a megapixel. Values must be finite, with no -0.
 */
export function sortedOrder(v: Float64Array): Uint32Array {
  const n = v.length;
  let order = new Uint32Array(n);
  for (let i = 0; i < n; i++) order[i] = i;
  if (!littleEndian) return order.sort((a, b) => v[a] - v[b] || a - b);
  const words = new Uint32Array(v.buffer, v.byteOffset, 2 * n);
  const lo = new Uint32Array(n);
  const hi = new Uint32Array(n);
  for (let i = 0; i < n; i++) {
    const h = words[2 * i + 1];
    const l = words[2 * i];
    if (h & 0x80000000) {
      hi[i] = ~h >>> 0;
      lo[i] = ~l >>> 0;
    } else {
      hi[i] = (h | 0x80000000) >>> 0;
      lo[i] = l;
    }
  }
  let next = new Uint32Array(n);
  const count = new Uint32Array(65536);
  const passes: [Uint32Array, number][] = [[lo, 0], [lo, 16], [hi, 0], [hi, 16]];
  for (const [key, shift] of passes) {
    count.fill(0);
    for (let i = 0; i < n; i++) count[(key[i] >>> shift) & 0xffff]++;
    if (count[(key[0] >>> shift) & 0xffff] === n) continue; // one digit everywhere: nothing moves
    let sum = 0;
    for (let d = 0; d < 65536; d++) {
      const c = count[d];
      count[d] = sum;
      sum += c;
    }
    for (let k = 0; k < n; k++) {
      const i = order[k];
      next[count[(key[i] >>> shift) & 0xffff]++] = i;
    }
    [order, next] = [next, order];
  }
  return order;
}

export function find(parent: Int32Array, x: number): number {
  while (parent[x] !== x) {
    parent[x] = parent[parent[x]];
    x = parent[x];
  }
  return x;
}

/**
 * Persistent homology of an image or heightmap under the sublevel filtration: the set of
 * pixels with value <= t, as t rises. H0 bars are basins (born at a local minimum, dying at
 * the saddle where they spill into an older basin); H1 bars are enclosed holes (born when a
 * ring closes, dying when the hole's highest pixel fills it). For peaks and ridges instead,
 * pass the negated values.
 *
 * Exact, and near-linear: one sort, then union-find. H0 merges the pixels in rising order;
 * H1 is computed by duality, merging the complement in falling order (Alexander duality in
 * the plane). Every bar carries the pixel where it is born and the pixel where it dies.
 */
export function cubicalPersistence(input: Grid | ArrayLike<ArrayLike<number>>, options: CubicalOptions = {}): CubicalResult {
  const connectivity = options.connectivity ?? 4;
  if (connectivity !== 4 && connectivity !== 8) throw new Error("connectivity must be 4 or 8");
  const minPersistence = options.minPersistence ?? 0;
  if (!Number.isFinite(minPersistence) || minPersistence < 0) throw new Error("minPersistence must be a finite number >= 0");
  const grid = toGrid(input);
  const { width: w, height: h, data } = grid;
  const n = pixelCount(w,h);
  if (data.length !== n) throw new Error(`data has ${data.length} values, expected width x height = ${n}`);
  // Nested rows were validated and copied while flattening. Grid input
  // remains caller-owned, including typed arrays with negative zero.
  const v = grid !== input ? data as Float64Array : new Float64Array(n);
  if (grid === input) for (let i = 0; i < n; i++) {
    const x = data[i];
    if (!Number.isFinite(x)) throw new Error(`pixel ${i} is not finite`);
    v[i] = x === 0 ? 0 : x; // fold -0 into 0 so the radix order sees them as equal
  }
  const keepZero = (options.keepZeroPersistence ?? false) && minPersistence === 0;
  const out = new BarBuffer(Math.max(16, Math.min(2 * n, 1 << 16)));
  if (n === 0) return result(out.finish(), w, h);

  // One total order on pixels (value, then index) drives both passes, so ties are consistent.
  const order = sortedOrder(v);
  const rank = new Uint32Array(n);
  for (let k = 0; k < n; k++) rank[order[k]] = k;

  const push = (dim: number, birthAt: number, deathAt: number) => {
    const birth = v[birthAt];
    const death = deathAt < 0 ? Infinity : v[deathAt];
    if (death - birth > minPersistence || (keepZero && death === birth)) out.push(dim, birth, death, birthAt, deathAt);
  };

  // H0: add pixels in rising order; when two components meet, the younger one dies (elder rule).
  // Unions always keep the older root, so a component's root is its birth pixel (its minimum).
  const parent = new Int32Array(n).fill(-1);
  // Neighbour steps: the first four are the sides, the last four the diagonals.
  const DX = [1, -1, 0, 0, 1, 1, -1, -1];
  const DY = [0, 0, 1, -1, 1, -1, 1, -1];
  // Merge p's component with q's (q already present): the younger root dies at p.
  const merge = (p: number, root: number, q: number) => {
    const other = find(parent, q);
    if (other === root) return root;
    const otherOlder = rank[other] < rank[root];
    const young = otherOlder ? root : other;
    const old = otherOlder ? other : root;
    // the young root is p itself on p's first merge: a zero-length bar, skipped cheaply
    if (young !== p || keepZero) push(0, young, p);
    parent[young] = old;
    return old;
  };
  if (connectivity === 4) {
    // The default, unrolled: the four side neighbours, in the same order as DX/DY below.
    for (let k = 0; k < n; k++) {
      const p = order[k];
      const x = p % w;
      parent[p] = p;
      let root = p;
      if (x + 1 < w && parent[p + 1] >= 0) root = merge(p, root, p + 1);
      if (x > 0 && parent[p - 1] >= 0) root = merge(p, root, p - 1);
      if (p + w < n && parent[p + w] >= 0) root = merge(p, root, p + w);
      if (p >= w && parent[p - w] >= 0) root = merge(p, root, p - w);
    }
  } else for (let k = 0; k < n; k++) {
    const p = order[k];
    const x = p % w;
    const y = (p - x) / w;
    parent[p] = p;
    let root = p; // p's component, tracked here so it needs no find
    for (let s = 0; s < connectivity; s++) {
      const qx = x + DX[s];
      const qy = y + DY[s];
      if (qx < 0 || qy < 0 || qx >= w || qy >= h) continue;
      const q = qy * w + qx;
      if (parent[q] < 0) continue;
      const other = find(parent, q);
      if (other === root) continue;
      const otherOlder = rank[other] < rank[root];
      const young = otherOlder ? root : other;
      const old = otherOlder ? other : root;
      // the young root is p itself on p's first merge: a zero-length bar, skipped cheaply
      if (young !== p || keepZero) push(0, young, p);
      parent[young] = old;
      root = old;
    }
  }
  push(0, order[0], -1);

  // H1 by duality: the holes of {value <= t} are the bounded components of its complement.
  // Merge the complement in falling order; `outside` is the oldest node and never dies.
  // A node's birth pixel ranks higher the older it is (-1 = outside = oldest).
  const older = (a: number, b: number) => b >= 0 && (a < 0 || rank[a] > rank[b]);

  if (connectivity === 4) {
    // Pixels are vertices; the complement's pieces are the grid squares (2 x 2 blocks), each
    // present above its highest pixel, joined across a grid edge above the edge's higher end.
    const sw = w - 1;
    const squares = w > 1 && h > 1 ? sw * (h - 1) : 0;
    const outside = squares;
    const dual = new Int32Array(squares + 1).fill(-1);
    const dualBorn = new Int32Array(squares + 1);
    dual[outside] = outside;
    dualBorn[outside] = -1;
    const square = (sx: number, sy: number) => (sx >= 0 && sy >= 0 && sx < sw && sy < h - 1 ? sy * sw + sx : outside);
    const join = (a: number, b: number, p: number) => {
      let ra = find(dual, a);
      let rb = find(dual, b);
      if (ra === rb) return;
      if (older(dualBorn[ra], dualBorn[rb])) [ra, rb] = [rb, ra];
      if (dualBorn[ra] !== p || keepZero) push(1, p, dualBorn[ra]);
      dual[ra] = rb;
    };
    for (let k = n - 1; k >= 0; k--) {
      const p = order[k];
      const x = p % w;
      const y = (p - x) / w;
      // squares whose highest pixel is p
      for (let sy = y - 1; sy <= y; sy++) {
        for (let sx = x - 1; sx <= x; sx++) {
          if (sx < 0 || sy < 0 || sx >= sw || sy >= h - 1) continue;
          const c = sy * w + sx;
          if (rank[c] > k || rank[c + 1] > k || rank[c + w] > k || rank[c + w + 1] > k) continue;
          const s = sy * sw + sx;
          dual[s] = s;
          dualBorn[s] = p;
        }
      }
      // edges whose higher end is p: join the squares (or outside) on either side
      if (x + 1 < w && rank[p + 1] < k) join(square(x, y - 1), square(x, y), p);
      if (x > 0 && rank[p - 1] < k) join(square(x - 1, y - 1), square(x - 1, y), p);
      if (y + 1 < h && rank[p + w] < k) join(square(x - 1, y), square(x, y), p);
      if (y > 0 && rank[p - w] < k) join(square(x - 1, y - 1), square(x, y - 1), p);
    }
  } else {
    // Pixels are closed squares; the complement's pieces are the pixels themselves, joined
    // through shared sides (4-connectivity), with border pixels open to the outside.
    const outside = n;
    const dual = new Int32Array(n + 1).fill(-1);
    const dualBorn = new Int32Array(n + 1);
    dual[outside] = outside;
    dualBorn[outside] = -1;
    const join = (a: number, b: number, p: number) => {
      let ra = find(dual, a);
      let rb = find(dual, b);
      if (ra === rb) return;
      if (older(dualBorn[ra], dualBorn[rb])) [ra, rb] = [rb, ra];
      if (dualBorn[ra] !== p || keepZero) push(1, p, dualBorn[ra]);
      dual[ra] = rb;
    };
    for (let k = n - 1; k >= 0; k--) {
      const p = order[k];
      const x = p % w;
      const y = (p - x) / w;
      dual[p] = p;
      dualBorn[p] = p;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) join(p, outside, p);
      for (let s = 0; s < 4; s++) {
        const qx = x + DX[s];
        const qy = y + DY[s];
        if (qx < 0 || qy < 0 || qx >= w || qy >= h) continue;
        const q = qy * w + qx;
        if (dual[q] >= 0) join(p, q, p);
      }
    }
  }
  return result(out.finish(), w, h);
}
