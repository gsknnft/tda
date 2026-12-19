// Exact bottleneck distance for large diagrams.
//
// Decision problem "is there a perfect matching with every pair within r?" on the usual
// bipartite graph: left = A's points + one diagonal slot per B point, right = B's points +
// one diagonal slot per A point. A point may go to its own diagonal slot (cost half its
// lifetime); diagonal slots match each other for free. Hopcroft-Karp with geometric
// neighbour search (Efrat, Itai and Katz): neighbours come from an L-infinity grid and are
// deleted once visited, so a phase is near-linear instead of quadratic. The answer is then
// found exactly by searching the candidate values without listing all m x k of them.

interface Point {
  b: number;
  d: number;
  /** Distance to the diagonal: half the lifetime. */
  h: number;
}

const linf = (p: Point, q: Point) => Math.max(Math.abs(p.b - q.b), Math.abs(p.d - q.d));

/** Points in square cells, with "take any present point within L-inf r of q, removing it". */
class Grid {
  private readonly cells = new Map<number, number[]>();

  constructor(
    private readonly pts: Point[],
    private readonly cell: number,
    private readonly ob: number,
    private readonly od: number,
  ) {}

  private key(cb: number, cd: number) {
    return cb * 4194304 + cd; // cb, cd < 2^22 by construction of `cell`
  }

  // Center queries on the same cell used for insertion. Computing x+r
  // in the original coordinates can overflow even with a finite radius.
  private bin(x: number, origin: number) {
    return this.cell === Infinity ? 0 : Math.floor((x - origin) / this.cell);
  }

  insert(i: number) {
    const p = this.pts[i];
    const k = this.key(this.bin(p.b, this.ob), this.bin(p.d, this.od));
    const list = this.cells.get(k);
    if (list) list.push(i);
    else this.cells.set(k, [i]);
  }

  /** Remove and return a point within r of q that passes `ok`, or -1. Points failing `ok` are dropped. */
  take(q: Point, r: number, ok: (i: number) => boolean): number {
    const b = this.bin(q.b, this.ob), d = this.bin(q.d, this.od);
    const b0 = b - 1, b1 = b + 1, d0 = d - 1, d1 = d + 1;
    for (let cb = Math.max(0, b0); cb <= b1; cb++) {
      for (let cd = Math.max(0, d0); cd <= d1; cd++) {
        const list = this.cells.get(this.key(cb, cd));
        if (!list) continue;
        for (let t = list.length - 1; t >= 0; t--) {
          const i = list[t];
          if (!ok(i)) { list[t] = list[list.length - 1]; list.pop(); continue; }
          if (linf(this.pts[i], q) <= r) {
            list[t] = list[list.length - 1];
            list.pop();
            return i;
          }
        }
      }
    }
    return -1;
  }

  /** Is any point within r of q? (No removal.) */
  any(q: Point, r: number): boolean {
    const b = this.bin(q.b, this.ob), d = this.bin(q.d, this.od);
    const b0 = b - 1, b1 = b + 1, d0 = d - 1, d1 = d + 1;
    for (let cb = Math.max(0, b0); cb <= b1; cb++) {
      for (let cd = Math.max(0, d0); cd <= d1; cd++) {
        const list = this.cells.get(this.key(cb, cd));
        if (list) for (const i of list) if (linf(this.pts[i], q) <= r) return true;
      }
    }
    return false;
  }
}

class Matcher {
  private readonly ob: number;
  private readonly od: number;
  private readonly span: number;
  private warm: { r: number; left: Int32Array; right: Int32Array } | undefined;
  private readonly nearA: Float64Array;
  private readonly nearB: Float64Array;

  constructor(private readonly A: Point[], private readonly B: Point[]) {
    let ob = Infinity, od = Infinity, hb = -Infinity, hd = -Infinity;
    for (const p of [...A, ...B]) {
      ob = Math.min(ob, p.b); od = Math.min(od, p.d);
      hb = Math.max(hb, p.b); hd = Math.max(hd, p.d);
    }
    this.ob = ob;
    this.od = od;
    this.span = Math.max(hb - ob, hd - od, 0);
    this.nearA = this.nearest(A, B);
    this.nearB = this.nearest(B, A);
    let lower = 0;
    for (let i = 0; i < A.length; i++) lower = Math.max(lower, Math.min(A[i].h, this.nearA[i]));
    for (let j = 0; j < B.length; j++) lower = Math.max(lower, Math.min(B[j].h, this.nearB[j]));
    this.lower = lower;
  }

  /** decide(r) is false for every r below this: some point is farther than r from both the diagonal and the other diagram. */
  readonly lower: number;

  /** L-infinity distance from each point of P to its nearest point of Q (Infinity if Q is empty). */
  private nearest(P: Point[], Q: Point[]): Float64Array {
    const out = new Float64Array(P.length).fill(Infinity);
    const nq = Q.length;
    if (nq === 0) return out;
    // Implicit k-d tree over Q: node [lo, hi) splits at mid = (lo + hi) >> 1 on birth (even
    // depth) or death (odd depth); everything left of mid is <= the split, right is >= it.
    // Internal nodes have distinct mids, so split values can be stored by mid.
    const qb = new Float64Array(nq), qd = new Float64Array(nq), split = new Float64Array(nq);
    {
      const idx = Array.from({ length: nq }, (_, j) => j);
      const build = (lo: number, hi: number, axis: number) => {
        if (hi - lo <= 8) return;
        const key = axis === 0 ? (j: number) => Q[j].b : (j: number) => Q[j].d;
        const part = idx.slice(lo, hi).sort((x, y) => key(x) - key(y));
        for (let t = 0; t < part.length; t++) idx[lo + t] = part[t];
        const mid = (lo + hi) >> 1;
        split[mid] = key(idx[mid]);
        build(lo, mid, axis ^ 1);
        build(mid, hi, axis ^ 1);
      };
      build(0, nq, 0);
      for (let t = 0; t < nq; t++) { qb[t] = Q[idx[t]].b; qd[t] = Q[idx[t]].d; }
    }
    let pb = 0, pd = 0, best = Infinity;
    const search = (lo: number, hi: number, axis: number) => {
      if (hi - lo <= 8) {
        for (let t = lo; t < hi; t++) {
          const dist = Math.max(Math.abs(pb - qb[t]), Math.abs(pd - qd[t]));
          if (dist < best) best = dist;
        }
        return;
      }
      const mid = (lo + hi) >> 1;
      const diff = (axis === 0 ? pb : pd) - split[mid];
      if (diff < 0) {
        search(lo, mid, axis ^ 1);
        if (-diff < best) search(mid, hi, axis ^ 1);
      } else {
        search(mid, hi, axis ^ 1);
        if (diff < best) search(lo, mid, axis ^ 1);
      }
    };
    for (let i = 0; i < P.length; i++) {
      pb = P[i].b; pd = P[i].d; best = Infinity;
      search(0, nq, 0);
      out[i] = best;
    }
    return out;
  }

  grid(pts: Point[], r: number): Grid {
    // Cells no smaller than r (so a query touches <= 3 x 3 cells) and few enough to keep keys exact.
    const cell = Math.max(r * (1 + 1e-8), this.span / 2097152, Number.MIN_VALUE);
    return new Grid(pts, cell, this.ob, this.od);
  }

  /** Is the bottleneck distance <= r? */
  decide(r: number): boolean {
    const { A, B } = this;
    const m = A.length, k = B.length, n = m + k;
    if (n === 0) return true;

    // Necessary condition, O(n): a point too far from the diagonal needs a partner within r.
    for (let i = 0; i < m; i++) if (A[i].h > r && this.nearA[i] > r) return false;
    for (let j = 0; j < k; j++) if (B[j].h > r && this.nearB[j] > r) return false;

    // Left u: u < m is A[u]; u >= m is B[u - m]'s diagonal slot.
    // Right v: v < k is B[v]; v >= k is A[v - k]'s diagonal slot.
    // Warm start: the maximum matching left by the last failed decision used only edges
    // <= that radius, which is below r, so every one of them is still allowed here.
    const warm = this.warm && this.warm.r < r ? this.warm : undefined;
    const matchL = warm ? warm.left.slice() : new Int32Array(n).fill(-1);
    const matchR = warm ? warm.right.slice() : new Int32Array(n).fill(-1);
    // Greedy fill: whatever may sit on its own diagonal slot does; spare diagonal slots pair up.
    for (let i = 0; i < m; i++) {
      if (matchL[i] < 0 && A[i].h <= r && matchR[k + i] < 0) { matchL[i] = k + i; matchR[k + i] = i; }
    }
    for (let j = 0; j < k; j++) {
      if (matchL[m + j] < 0 && B[j].h <= r && matchR[j] < 0) { matchL[m + j] = j; matchR[j] = m + j; }
    }
    const spareLeft: number[] = [], spareRight: number[] = [];
    for (let u = m; u < n; u++) if (matchL[u] < 0) spareLeft.push(u);
    for (let v = k; v < n; v++) if (matchR[v] < 0) spareRight.push(v);
    while (spareLeft.length && spareRight.length) {
      const u = spareLeft.pop()!, v = spareRight.pop()!;
      matchL[u] = v;
      matchR[v] = u;
    }
    let matched = 0;
    for (let u = 0; u < n; u++) if (matchL[u] >= 0) matched++;

    const dist = new Int32Array(n);
    const layerR = new Int32Array(n);
    const present = new Uint8Array(n);

    while (matched < n) {
      // ---- BFS: layer the left nodes from the free ones; each right node is visited once.
      dist.fill(-1);
      layerR.fill(-1);
      const queue: number[] = [];
      for (let u = 0; u < n; u++) if (matchL[u] < 0) { dist[u] = 0; queue.push(u); }
      const bfsB = this.grid(B, r);
      for (let j = 0; j < k; j++) bfsB.insert(j);
      const pool: number[] = [];
      for (let i = m - 1; i >= 0; i--) pool.push(k + i);
      let found = -1;
      const visit = (v: number, layer: number) => {
        layerR[v] = layer;
        const w = matchR[v];
        if (w < 0) { if (found < 0) found = layer; }
        else if (dist[w] < 0) { dist[w] = layer + 1; queue.push(w); }
      };
      for (let qi = 0; qi < queue.length; qi++) {
        const u = queue[qi];
        const layer = dist[u];
        if (found >= 0 && layer > found) break;
        if (u < m) {
          const p = A[u];
          if (p.h <= r && layerR[k + u] < 0) visit(k + u, layer);
          for (;;) {
            const j = bfsB.take(p, r, (x) => layerR[x] < 0);
            if (j < 0) break;
            visit(j, layer);
          }
        } else {
          const j = u - m;
          if (B[j].h <= r && layerR[j] < 0) visit(j, layer);
          while (pool.length) {
            const v = pool.pop()!;
            if (layerR[v] < 0) visit(v, layer);
          }
        }
      }
      if (found < 0) {
        // Maximum matching at r, short of perfect: keep it to warm-start larger radii.
        this.warm = { r, left: matchL, right: matchR };
        return false;
      }

      // ---- DFS: vertex-disjoint shortest augmenting paths, each right node used once.
      const layerGrids = new Map<number, Grid>();
      const layerPools = new Map<number, number[]>();
      present.fill(0);
      for (let v = 0; v < n; v++) {
        const L = layerR[v];
        if (L < 0 || L > found || (matchR[v] < 0 && L !== found)) continue;
        present[v] = 1;
        if (v < k) {
          let g = layerGrids.get(L);
          if (!g) { g = this.grid(B, r); layerGrids.set(L, g); }
          g.insert(v);
        } else {
          let pl = layerPools.get(L);
          if (!pl) { pl = []; layerPools.set(L, pl); }
          pl.push(v);
        }
      }
      const next = (u: number): number => {
        const L = dist[u];
        if (u < m) {
          const p = A[u];
          const own = k + u;
          if (p.h <= r && present[own] && layerR[own] === L) { present[own] = 0; return own; }
          const g = layerGrids.get(L);
          if (!g) return -1;
          const j = g.take(p, r, (x) => present[x] === 1);
          if (j >= 0) present[j] = 0;
          return j;
        }
        const j = u - m;
        if (B[j].h <= r && present[j] && layerR[j] === L) { present[j] = 0; return j; }
        const pl = layerPools.get(L);
        while (pl && pl.length) {
          const v = pl.pop()!;
          if (present[v]) { present[v] = 0; return v; }
        }
        return -1;
      };

      const stackU: number[] = [], stackV: number[] = [];
      for (let start = 0; start < n; start++) {
        if (dist[start] !== 0 || matchL[start] >= 0) continue;
        stackU.length = 0; stackV.length = 0;
        stackU.push(start);
        while (stackU.length) {
          const u = stackU[stackU.length - 1];
          const v = next(u);
          if (v < 0) { dist[u] = -1; stackU.pop(); stackV.pop(); continue; }
          const w = matchR[v];
          if (w < 0) {
            // augment along the path
            stackV.push(v);
            for (let t = 0; t < stackU.length; t++) {
              matchL[stackU[t]] = stackV[t];
              matchR[stackV[t]] = stackU[t];
            }
            matched++;
            break;
          }
          if (dist[w] === dist[u] + 1) { stackV.push(v); stackU.push(w); }
        }
      }
    }
    return true;
  }
}

const bits = new Float64Array(1);
const bitsView = new BigUint64Array(bits.buffer);
/** For non-negative doubles, the IEEE-754 bit pattern orders like the value. */
const toBits = (x: number): bigint => { bits[0] = x; return bitsView[0]; };
const fromBits = (b: bigint): number => { bitsView[0] = b; return bits[0]; };

/** Exact bottleneck distance between finite diagrams. */
export function finiteBottleneck(a: readonly { birth: number; death: number }[], b: readonly { birth: number; death: number }[]): number {
  const toPoint = (x: { birth: number; death: number }): Point => ({ b: x.birth, d: x.death,
    h: Number.isFinite(x.death - x.birth) ? (x.death - x.birth) / 2 : x.death / 2 - x.birth / 2 });
  const A = a.map(toPoint), B = b.map(toPoint);
  if (A.length + B.length === 0) return 0;
  const M = new Matcher(A, B);
  // The answer is at least M.lower, which is itself a candidate (a half-lifetime or a pair distance).
  if (M.decide(M.lower)) return M.lower;

  // 1. Binary search over distances to the diagonal above the lower bound: they are exact
  //    candidates, and matching everything to the diagonal (the largest of them) always works.
  const halves = [...new Set([...A, ...B].map((p) => p.h))].filter((h) => h > M.lower).sort((x, y) => x - y);
  let lo = M.lower, hi = halves[halves.length - 1];
  {
    let i = 0, j = halves.length - 1; // decide(halves[j]) is true
    while (i < j) {
      const mid = (i + j) >> 1;
      if (M.decide(halves[mid])) j = mid;
      else i = mid + 1;
    }
    hi = halves[j];
    lo = j > 0 ? halves[j - 1] : M.lower;
  }
  // decide(lo) is false and decide(hi) is true. decide compares exactly computed distances, so
  // it flips at precisely the answer: the smallest double r with decide(r). Bisecting the bit
  // patterns finds it in at most 64 steps, without listing the m x k pair distances.

  // 2. Bisect the doubles in (lo, hi].
  let loBits = toBits(lo), hiBits = toBits(hi);
  while (hiBits - loBits > 1n) {
    const midBits = (loBits + hiBits) >> 1n;
    if (M.decide(fromBits(midBits))) hiBits = midBits;
    else loBits = midBits;
  }
  return fromBits(hiBits);
}
