import { finiteBottleneck } from "./bottleneck.js";
import { finiteWassersteinMatching } from "./wasserstein.js";
import type { Bar } from "./diagram.js";

function split(items: readonly Bar[]) {
  const finite: Bar[] = [], finiteAt: number[] = [], essentialAt: number[] = [];
  items.forEach((b, i) => {
    if (!Number.isFinite(b.birth) || typeof b.death !== "number" || Number.isNaN(b.death) || b.death < b.birth)
      throw new Error(`invalid bar [${b.birth}, ${b.death})`);
    if (Number.isFinite(b.death)) { finite.push(b); finiteAt.push(i); }
    else essentialAt.push(i);
  });
  // Essential bars match each other in order of birth (ties by input position).
  essentialAt.sort((x, y) => items[x].birth - items[y].birth || x - y);
  return { finite, finiteAt, essentialAt, essential: essentialAt.map(i => items[i].birth) };
}

/** One solve shared by wasserstein and wassersteinMatching. */
function solve(a: readonly Bar[], b: readonly Bar[], p: number) {
  if (!Number.isFinite(p) || !(p >= 1)) throw new Error("p must be >= 1");
  const A = split(a), B = split(b);
  if (A.essential.length !== B.essential.length) return { distance: Infinity, A, B, toB: null };
  // A finite-p result can vanish after normalized p-th powers underflow.
  // Zero is valid only for equal off-diagonal multisets and equal essential births.
  const checkZero = () => {
    const sortedPositive = (bars: Bar[]) => bars.filter(({ birth, death }) => birth !== death)
      .sort((x, y) => x.birth - y.birth || x.death - y.death);
    const left = sortedPositive(A.finite), right = sortedPositive(B.finite);
    if (left.length !== right.length ||
        A.essential.some((v, i) => v !== B.essential[i]) ||
        left.some((v, i) => v.birth !== right[i].birth || v.death !== right[i].death))
      throw new RangeError("Wasserstein distance underflow; rescale or use a smaller p where appropriate");
    return 0;
  };
  // Scale costs before exponentiation when a direct p-th power would
  // overflow or underflow. Keep the ordinary path bit-for-bit unchanged.
  let largest = 0;
  for (const diagram of [A.finite, B.finite]) for (const {birth, death} of diagram) {
    const span = death - birth;
    largest = Math.max(largest, Number.isFinite(span) ? span / 2 : death / 2 - birth / 2);
  }
  for (let i = 0; i < A.essential.length; i++)
    largest = Math.max(largest, Math.abs(A.essential[i] - B.essential[i]));
  if (largest === Infinity) return { distance: Infinity, A, B, toB: null };
  if (largest === 0) {
    const toB = finiteWassersteinMatching(A.finite, B.finite, p).toB;
    return { distance: checkZero(), A, B, toB };
  }
  const scale = Math.abs(Math.log2(largest) * p) > 900 ? largest : 1;
  let total = 0;
  for (let i = 0; i < A.essential.length; i++) total += (Math.abs(A.essential[i] - B.essential[i]) / scale) ** p;
  const finite = finiteWassersteinMatching(A.finite, B.finite, p, scale);
  total += finite.total;
  const distance = scale * (total ** (1 / p));
  return { distance: distance === 0 ? checkZero() : distance, A, B, toB: finite.toB };
}

/**
 * p-Wasserstein distance between two diagrams of one dimension (L-infinity ground metric,
 * the usual convention). Unmatched bars go to the diagonal. Essential bars are matched to
 * each other by birth; different counts of essential bars give Infinity.
 *
 * Exact: shortest augmenting paths on a sparse graph (only pairs that could beat the diagonal),
 * with runtime depending on how many candidate matches survive. Throws a RangeError if
 * floating-point underflow would report zero for unequal diagrams.
 */
export function wasserstein(a: readonly Bar[], b: readonly Bar[], p = 2): number {
  if (p === Infinity) return bottleneck(a, b);
  return solve(a, b, p).distance;
}

/** An optimal matching between two diagrams: bar `a[a]` goes to `b[b]`, or -1 for the diagonal. */
export interface BarMatch {
  a: number;
  b: number;
  /** L-infinity distance between the matched bars, or the bar's distance to the diagonal (half its lifetime). */
  cost: number;
}

/**
 * The p-Wasserstein distance together with a matching that attains it: which bar of `a`
 * became which bar of `b`, and which were born or lost (matched to the diagonal). Indices are
 * positions in the arrays given. Essential bars pair with each other by birth. Throws when
 * the diagrams have different numbers of essential bars (the distance is infinite and no
 * matching exists).
 */
export function wassersteinMatching(a: readonly Bar[], b: readonly Bar[], p = 2): { distance: number; matches: BarMatch[] } {
  if (!(p >= 1) || !Number.isFinite(p)) throw new Error("wassersteinMatching needs a finite p >= 1");
  const { distance, A, B, toB } = solve(a, b, p);
  if (A.essential.length !== B.essential.length)
    throw new Error(`essential bar counts differ (${A.essential.length} vs ${B.essential.length}): no finite matching`);
  const half = (x: Bar) => (x.death - x.birth) / 2;
  const matches: BarMatch[] = [];
  A.essentialAt.forEach((i, k) => {
    const j = B.essentialAt[k];
    matches.push({ a: i, b: j, cost: Math.abs(a[i].birth - b[j].birth) });
  });
  const reached = new Uint8Array(B.finite.length);
  A.finiteAt.forEach((i, k) => {
    const t = toB ? toB[k] : -1;
    if (t < 0) { matches.push({ a: i, b: -1, cost: half(a[i]) }); return; }
    reached[t] = 1;
    const j = B.finiteAt[t];
    matches.push({ a: i, b: j, cost: Math.max(Math.abs(a[i].birth - b[j].birth), Math.abs(a[i].death - b[j].death)) });
  });
  B.finiteAt.forEach((j, t) => { if (!reached[t]) matches.push({ a: -1, b: j, cost: half(b[j]) }); });
  return { distance, matches };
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
