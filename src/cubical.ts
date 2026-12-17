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
  /** Keep bars with birth === death. Default false. */
  keepZeroPersistence?: boolean;
}

export interface CubicalResult {
  /** H0 (components, basins) and H1 (loops, enclosed holes) of the sublevel filtration. */
  pairs: CubicalPair[];
  width: number;
  height: number;
}

function toGrid(input: Grid | ArrayLike<ArrayLike<number>>): Grid {
  if ("width" in input && "height" in input && "data" in input) return input;
  const rows = input as ArrayLike<ArrayLike<number>>;
  const height = rows.length;
  const width = height > 0 ? rows[0].length : 0;
  const data = new Float64Array(width * height);
  for (let y = 0; y < height; y++) {
    if (rows[y].length !== width) throw new Error(`row ${y} has ${rows[y].length} values, expected ${width}`);
    for (let x = 0; x < width; x++) data[y * width + x] = rows[y][x];
  }
  return { width, height, data };
}

const littleEndian = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

/**
 * Pixel indices sorted by (value, index). LSD radix sort on the IEEE-754 bit patterns, mapped
 * so unsigned order equals numeric order; being stable, it keeps equal values in index order.
 * 4-7x faster than a comparator sort on a megapixel. Values must be finite, with no -0.
 */
function sortedOrder(v: Float64Array): Uint32Array {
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

function find(parent: Int32Array, x: number): number {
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
  const { width: w, height: h, data } = toGrid(input);
  const connectivity = options.connectivity ?? 4;
  if (connectivity !== 4 && connectivity !== 8) throw new Error("connectivity must be 4 or 8");
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 0 || h < 0) throw new Error("width and height must be non-negative integers");
  const n = w * h;
  if (data.length !== n) throw new Error(`data has ${data.length} values, expected width x height = ${n}`);
  const v = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const x = data[i];
    if (!Number.isFinite(x)) throw new Error(`pixel ${i} is not finite`);
    v[i] = x === 0 ? 0 : x; // fold -0 into 0 so the radix order sees them as equal
  }
  const pairs: CubicalPair[] = [];
  if (n === 0) return { pairs, width: w, height: h };
  const keepZero = options.keepZeroPersistence ?? false;

  // One total order on pixels (value, then index) drives both passes, so ties are consistent.
  const order = sortedOrder(v);
  const rank = new Uint32Array(n);
  for (let k = 0; k < n; k++) rank[order[k]] = k;

  const push = (dim: number, birthAt: number, deathAt: number) => {
    const birth = v[birthAt];
    const death = deathAt < 0 ? Infinity : v[deathAt];
    if (keepZero || death > birth) pairs.push({ dim, birth, death, birthAt, deathAt });
  };

  // H0: add pixels in rising order; when two components meet, the younger one dies (elder rule).
  const parent = new Int32Array(n).fill(-1);
  const born = new Int32Array(n);
  // Neighbour steps: the first four are the sides, the last four the diagonals.
  const DX = [1, -1, 0, 0, 1, 1, -1, -1];
  const DY = [0, 0, 1, -1, 1, -1, 1, -1];
  for (let k = 0; k < n; k++) {
    const p = order[k];
    const x = p % w;
    const y = (p - x) / w;
    parent[p] = p;
    born[p] = p;
    for (let s = 0; s < connectivity; s++) {
      const qx = x + DX[s];
      const qy = y + DY[s];
      if (qx < 0 || qy < 0 || qx >= w || qy >= h) continue;
      const q = qy * w + qx;
      if (parent[q] < 0) continue;
      let a = find(parent, p);
      let b = find(parent, q);
      if (a === b) continue;
      if (rank[born[a]] < rank[born[b]]) [a, b] = [b, a];
      push(0, born[a], p);
      parent[a] = b;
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
      push(1, p, dualBorn[ra]);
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
      push(1, p, dualBorn[ra]);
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
  return { pairs, width: w, height: h };
}
