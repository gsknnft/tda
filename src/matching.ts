import { finiteBottleneck } from "./bottleneck.js";
import type { Bar } from "./diagram.js";

const linf = (a: Bar, b: Bar) => Math.max(Math.abs(a.birth - b.birth), Math.abs(a.death - b.death));
const toDiagonal = (a: Bar) => (a.death - a.birth) / 2;

function split(items: readonly Bar[]) {
  const finite: Bar[] = [], essential: number[] = [];
  for (const b of items) {
    if (!Number.isFinite(b.birth) || Number.isNaN(b.death) || b.death < b.birth) throw new Error(`invalid bar [${b.birth}, ${b.death})`);
    if (Number.isFinite(b.death)) finite.push(b);
    else essential.push(b.birth);
  }
  return { finite, essential: essential.sort((x, y) => x - y) };
}

/** Minimum-cost perfect assignment on an n x n cost matrix (Kuhn-Munkres with potentials). */
function assignmentCost(cost: Float64Array, n: number): number {
  const u = new Float64Array(n + 1), v = new Float64Array(n + 1);
  const p = new Int32Array(n + 1), way = new Int32Array(n + 1);
  for (let i = 1; i <= n; i++) {
    p[0] = i;
    let j0 = 0;
    const minv = new Float64Array(n + 1).fill(Infinity);
    const used = new Uint8Array(n + 1);
    do {
      used[j0] = 1;
      const i0 = p[j0];
      let delta = Infinity, j1 = 0;
      for (let j = 1; j <= n; j++) {
        if (used[j]) continue;
        const cur = cost[(i0 - 1) * n + (j - 1)] - u[i0] - v[j];
        if (cur < minv[j]) { minv[j] = cur; way[j] = j0; }
        if (minv[j] < delta) { delta = minv[j]; j1 = j; }
      }
      for (let j = 0; j <= n; j++) {
        if (used[j]) { u[p[j]] += delta; v[j] -= delta; } else minv[j] -= delta;
      }
      j0 = j1;
    } while (p[j0] !== 0);
    do { const j1 = way[j0]; p[j0] = p[j1]; j0 = j1; } while (j0);
  }
  let total = 0;
  for (let j = 1; j <= n; j++) total += cost[(p[j] - 1) * n + (j - 1)];
  return total;
}

/**
 * p-Wasserstein distance between two diagrams of one dimension (L-infinity ground metric,
 * the usual convention). Unmatched bars go to the diagonal. Essential bars are matched to
 * each other by birth; different counts of essential bars give Infinity.
 */
export function wasserstein(a: readonly Bar[], b: readonly Bar[], p = 2): number {
  if (p === Infinity) return bottleneck(a, b);
  if (!(p >= 1)) throw new Error("p must be >= 1");
  const A = split(a), B = split(b);
  if (A.essential.length !== B.essential.length) return Infinity;
  let total = 0;
  for (let i = 0; i < A.essential.length; i++) total += Math.abs(A.essential[i] - B.essential[i]) ** p;

  const m = A.finite.length, k = B.finite.length, n = m + k;
  if (n > 0) {
    // Rows: A's bars, then k diagonal slots; columns: B's bars, then m diagonal slots.
    const cost = new Float64Array(n * n);
    for (let i = 0; i < n; i++) {
      for (let j = 0; j < n; j++) {
        let c = 0;
        if (i < m && j < k) c = linf(A.finite[i], B.finite[j]) ** p;
        else if (i < m) c = toDiagonal(A.finite[i]) ** p;
        else if (j < k) c = toDiagonal(B.finite[j]) ** p;
        cost[i * n + j] = c;
      }
    }
    total += assignmentCost(cost, n);
  }
  return total ** (1 / p);
}

/**
 * Bottleneck distance between two diagrams of one dimension: the smallest delta such that
 * every bar can be matched within delta (L-infinity) to a bar of the other diagram or to
 * the diagonal. The stability theorem bounds it by the sup-norm change of the input.
 *
 * Exact, and fast on large diagrams: Hopcroft-Karp with geometric neighbour search for each
 * decision, and a bisection over the doubles themselves (at most 64 decisions), so the
 * m x k pair distances are never listed.
 */
export function bottleneck(a: readonly Bar[], b: readonly Bar[]): number {
  const A = split(a), B = split(b);
  if (A.essential.length !== B.essential.length) return Infinity;
  let floor = 0;
  for (let i = 0; i < A.essential.length; i++) floor = Math.max(floor, Math.abs(A.essential[i] - B.essential[i]));
  return Math.max(floor, finiteBottleneck(A.finite, B.finite));
}
