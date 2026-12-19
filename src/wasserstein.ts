// Exact p-Wasserstein matching cost for finite diagrams, on a sparse graph.
//
// Every point of A goes to a point of B or to the diagonal, and every point of B is fed by a
// point of A or by the diagonal. Pay for "every B point from the diagonal" up front (sum of
// e_j); then sending A_i to B_j costs w_ij - e_j, and sending A_i to the diagonal costs d_i.
// What is left is an assignment of A's points to distinct B points or to the diagonal, which
// has unlimited room. That removes the complete diagonal-to-diagonal block of the usual
// (m + k) x (m + k) formulation, so the graph is sparse:
// - A pair is worth matching only if w_ij < d_i + e_j (otherwise both to the diagonal is no
//   worse), which forces linf < 2^(1/p) * max(h_i, h_j): a range search, not all m x k pairs.
// - Rows are added one at a time with Dijkstra on reduced costs (the Hungarian algorithm's
//   shortest augmenting path), stopping at the first target. The diagonal is a target that
//   never fills, and is never passed through: rerouting another point off the diagonal would
//   be a negative cycle, which an optimal partial solution does not have.

interface Point {
  b: number;
  d: number;
  /** Distance to the diagonal: half the lifetime. */
  h: number;
}

class Heap {
  private keys: number[] = [];
  private nodes: number[] = [];

  get size() {
    return this.keys.length;
  }

  clear() {
    this.keys.length = 0;
    this.nodes.length = 0;
  }

  push(key: number, node: number) {
    const { keys, nodes } = this;
    let i = keys.length;
    keys.push(key);
    nodes.push(node);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent] <= key) break;
      keys[i] = keys[parent];
      nodes[i] = nodes[parent];
      i = parent;
    }
    keys[i] = key;
    nodes[i] = node;
  }

  /** Pop the minimum; its key is left in `topKey`. */
  topKey = 0;
  pop(): number {
    const { keys, nodes } = this;
    const node = nodes[0];
    this.topKey = keys[0];
    const lastKey = keys.pop()!, lastNode = nodes.pop()!;
    const n = keys.length;
    if (n > 0) {
      let i = 0;
      for (;;) {
        let c = 2 * i + 1;
        if (c >= n) break;
        if (c + 1 < n && keys[c + 1] < keys[c]) c++;
        if (keys[c] >= lastKey) break;
        keys[i] = keys[c];
        nodes[i] = nodes[c];
        i = c;
      }
      keys[i] = lastKey;
      nodes[i] = lastNode;
    }
    return node;
  }
}

/** Sum over the optimal matching of cost^p (L-infinity ground metric), finite diagrams only. */
export function finiteWassersteinCost(
  a: readonly { birth: number; death: number }[],
  b: readonly { birth: number; death: number }[],
  p: number,
  scale = 1,
): number {
  return finiteWassersteinMatching(a, b, p, scale).total;
}

/**
 * The optimal matching itself: `toB[i]` is the index in `b` matched to `a[i]`, or -1 for the
 * diagonal (b's points that no `a` point reaches go to the diagonal). `total` is the sum of
 * cost^p over it, as in finiteWassersteinCost.
 */
export function finiteWassersteinMatching(
  a: readonly { birth: number; death: number }[],
  b: readonly { birth: number; death: number }[],
  p: number,
  scale = 1,
): { total: number; toB: Int32Array } {
  const toPoint = (x: { birth: number; death: number }): Point => ({ b: x.birth, d: x.death,
    h: Number.isFinite(x.death - x.birth) ? (x.death - x.birth) / 2 : x.death / 2 - x.birth / 2 });
  const A = a.map(toPoint), B = b.map(toPoint);
  const m = A.length, k = B.length;
  const dA = A.map((x) => (x.h / scale) ** p), eB = B.map((x) => (x.h / scale) ** p);
  let sumE = 0;
  for (const e of eB) sumE += e;
  if (m === 0) return { total: sumE, toB: new Int32Array(0) };
  if (k === 0) return { total: dA.reduce((s, x) => s + x, 0), toB: new Int32Array(m).fill(-1) };
  const cost = (x: Point, y: Point) => (Math.max(Math.abs(x.b - y.b), Math.abs(x.d - y.d)) / scale) ** p;

  // ---- candidate pairs: w < d + e. The point with the larger h searches; ties go to A.
  const reach = 2 ** (1 / p) * (1 + 1e-12);
  const byBirth = (P: Point[]) => {
    const order = Array.from(P.keys()).sort((x, y) => P[x].b - P[y].b);
    return { order, births: Float64Array.from(order, (i) => P[i].b) };
  };
  const sortedA = byBirth(A), sortedB = byBirth(B);
  const lowerBound = (births: Float64Array, x: number) => {
    let lo = 0, hi = births.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (births[mid] < x) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  // Count then fill contiguous rows directly. Revisit geometric candidates rather
  // than holding three growable arrays and a second copy of every edge at once.
  const scan = (emit: (i: number, j: number, cost: number) => void) => {
    const consider = (i: number, j: number) => {
      const w = cost(A[i], B[j]);
      if (w < dA[i] + eB[j]) emit(i, j, w - eB[j]);
    };
    for (let i = 0; i < m; i++) {
      const p0 = A[i], r = reach * p0.h;
      if (r === 0) continue;
      for (let t = lowerBound(sortedB.births, p0.b - r); t < k && sortedB.births[t] <= p0.b + r; t++) {
        const j = sortedB.order[t];
        if (B[j].h <= p0.h && Math.abs(B[j].d - p0.d) <= r) consider(i, j);
      }
    }
    for (let j = 0; j < k; j++) {
      const q = B[j], r = reach * q.h;
      if (r === 0) continue;
      for (let t = lowerBound(sortedA.births, q.b - r); t < m && sortedA.births[t] <= q.b + r; t++) {
        const i = sortedA.order[t];
        if (A[i].h < q.h && Math.abs(A[i].d - q.d) <= r) consider(i, j);
      }
    }
  };
  const rowStart = new Int32Array(m + 1);
  let E = 0;
  scan(i => { rowStart[i + 1]++; E++; });
  if (E > 0x7fffffff) throw new RangeError("too many Wasserstein candidate edges");
  for (let i = 0; i < m; i++) rowStart[i + 1] += rowStart[i];
  const edgeCol = new Int32Array(E), edgeCost = new Float64Array(E), edgeRow = new Int32Array(E);
  {
    const fill = rowStart.slice(0, m);
    scan((i, j, w) => {
      const s = fill[i]++;
      edgeCol[s] = j;
      edgeCost[s] = w;
      edgeRow[s] = i;
    });
  }

  // ---- nodes: rows 0..m-1, columns m..m+k-1, the diagonal D, the sink Z
  const D = m + k, Z = m + k + 1, N = m + k + 2;
  const pot = new Float64Array(N);
  // Reduced costs must start non-negative: a column's potential is its cheapest incoming edge.
  for (let t = 0; t < E; t++) pot[m + edgeCol[t]] = Math.min(pot[m + edgeCol[t]], edgeCost[t]);
  let lowest = 0;
  for (let j = 0; j < k; j++) lowest = Math.min(lowest, pot[m + j]);
  pot[Z] = lowest; // arcs into the sink cost 0, reduced pot[x] - pot[Z] >= 0

  const DIAG = -2, NONE = -1;
  const rowEdge = new Int32Array(m).fill(NONE); // edge the row is matched along, DIAG, or NONE
  const colRow = new Int32Array(k).fill(NONE); // row matched to the column
  const dist = new Float64Array(N).fill(Infinity);
  const prev = new Int32Array(N); // row -> its old column node; column -> edge; D -> row; Z -> target
  const settled: number[] = [], touched: number[] = [];
  // Settled nodes are final. Rounding can make a reduced cost a hair below zero; letting it
  // re-open a settled node would rewrite its path pointer and could close a loop.
  const done = new Uint8Array(N);
  const heap = new Heap();
  const relax = (v: number, nd: number, from: number) => {
    if (!done[v] && nd < dist[v]) {
      if (dist[v] === Infinity) touched.push(v);
      dist[v] = nd;
      prev[v] = from;
      heap.push(nd, v);
    }
  };

  // Shortest bars first: they settle near the diagonal with short searches, and leave the
  // contested long bars to paths that are already well guided by the potentials (measured:
  // about half the search work of index order on image diagrams).
  const rowOrder = Array.from({ length: m }, (_, i) => i).sort((x, y) => A[x].h - A[y].h);
  for (const start of rowOrder) {
    heap.clear();
    relax(start, 0, -1);
    while (heap.size > 0) {
      const u = heap.pop();
      const du = heap.topKey;
      if (du > dist[u]) continue; // stale
      if (u === Z) break;
      settled.push(u);
      done[u] = 1;
      if (u < m) {
        // a row: to its candidate columns (not the one it holds), and to the diagonal
        const held = rowEdge[u];
        for (let s = rowStart[u]; s < rowStart[u + 1]; s++) {
          if (s === held) continue;
          const v = m + edgeCol[s];
          relax(v, du + edgeCost[s] + pot[u] - pot[v], s);
        }
        if (held !== DIAG) relax(D, du + dA[u] + pot[u] - pot[D], u);
      } else if (u < D) {
        const j = u - m, r = colRow[j];
        if (r === NONE) relax(Z, du + pot[u] - pot[Z], u); // a free column: done here
        else relax(r, du - edgeCost[rowEdge[r]] + pot[u] - pot[r], u); // take it from its row
      } else {
        relax(Z, du + pot[D] - pot[Z], D); // the diagonal never fills
      }
    }
    const total = dist[Z];
    if (total === Infinity) throw new Error("wasserstein: internal error, no augmenting path");

    // Augment: walk back from the target, handing each column to the row that reached it.
    let x = prev[Z];
    for (;;) {
      let r: number;
      if (x === D) {
        r = prev[D];
        rowEdge[r] = DIAG;
      } else {
        const s = prev[x];
        r = edgeRow[s];
        rowEdge[r] = s;
        colRow[x - m] = r;
      }
      if (r === start) break;
      x = prev[r]; // the column r held before; the row that reached it takes it next
    }

    // Potentials: settled nodes move by dist - total, which keeps every reduced cost >= 0.
    for (const v of settled) {
      pot[v] += dist[v] - total;
      done[v] = 0;
    }
    for (const v of touched) dist[v] = Infinity;
    settled.length = 0;
    touched.length = 0;
  }

  // The cost of the matching found, from the original costs.
  let total = 0;
  for (let i = 0; i < m; i++) total += rowEdge[i] === DIAG ? dA[i] : cost(A[i], B[edgeCol[rowEdge[i]]]);
  for (let j = 0; j < k; j++) if (colRow[j] === NONE) total += eB[j];
  const toB = Int32Array.from(rowEdge, (s) => (s === DIAG ? -1 : edgeCol[s]));
  return { total, toB };
}
