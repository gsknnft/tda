import { finiteBottleneck } from "./bottleneck.js";
import { finiteWassersteinCost } from "./wasserstein.js";
import type { Bar } from "./diagram.js";

function split(items: readonly Bar[]) {
  const finite: Bar[] = [], essential: number[] = [];
  for (const b of items) {
    if (!Number.isFinite(b.birth) || typeof b.death !== "number" || Number.isNaN(b.death) || b.death < b.birth)
      throw new Error(`invalid bar [${b.birth}, ${b.death})`);
    if (Number.isFinite(b.death)) finite.push(b);
    else essential.push(b.birth);
  }
  return { finite, essential: essential.sort((x, y) => x - y) };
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
  if (!Number.isFinite(p) || !(p >= 1)) throw new Error("p must be >= 1");
  const A = split(a), B = split(b);
  if (A.essential.length !== B.essential.length) return Infinity;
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
  if (largest === Infinity) return Infinity;
  if (largest === 0) return checkZero();
  const scale = Math.abs(Math.log2(largest) * p) > 900 ? largest : 1;
  let total = 0;
  for (let i = 0; i < A.essential.length; i++) total += (Math.abs(A.essential[i] - B.essential[i]) / scale) ** p;
  total += finiteWassersteinCost(A.finite, B.finite, p, scale);
  const distance = scale * (total ** (1 / p));
  return distance === 0 ? checkZero() : distance;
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
