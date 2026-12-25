import { graphPersistence, type GraphOptions } from "./complex.js";
import type { Bar } from "./diagram.js";

/** An upper endpoint of Infinity allows the edge to be absent. */
export type IntervalEdge = readonly [u: number, v: number, lower: number, upper: number];

/**
 * Lower weights give the optimistic graph for connectivity at a fixed cutoff.
 * The diagrams are separate scenarios. Their bars need not correspond by index.
 * maxWeightSpan bounds the displacement from either endpoint filtration for
 * fixed finite edges. null means there is no finite bound from these intervals.
 */
export function graphPersistenceBounds(
  nodes: number,
  edges: readonly IntervalEdge[],
  options: GraphOptions = {},
) {
  const weights: [number, number, number][] = [];
  let span = 0;
  for (const [u, v, lower, upper] of edges) {
    if (!Number.isFinite(lower) || !(Number.isFinite(upper) || upper === Infinity) || upper < lower)
      throw new RangeError(`Invalid weight interval for edge [${u}, ${v}]`);
    weights.push([u, v, lower]);
    span = Math.max(span, upper - lower);
  }
  const optimistic = graphPersistence(nodes, weights, options);
  for (let i = 0; i < edges.length; i++) weights[i][2] = edges[i][3];
  const pessimistic = graphPersistence(nodes, weights, options);
  return { optimistic, pessimistic, maxWeightSpan: Number.isFinite(span) ? span : null };
}

/**
 * One flag per input bar. True means the bar cannot match the diagonal within
 * a supplied bottleneck bound. Essential bars always pass a finite bound.
 */
export function persistenceMask(items: readonly Bar[], epsilon: number): boolean[] {
  if (!Number.isFinite(epsilon) || epsilon < 0) throw new RangeError("epsilon must be finite and non-negative");
  return items.map(({birth, death}) => {
    if (!Number.isFinite(birth) || !(Number.isFinite(death) || death === Infinity) || death < birth)
      throw new RangeError("Invalid persistence interval");
    if (death === Infinity) return true;
    const length = death - birth;
    return Number.isFinite(length) ? length > 2 * epsilon : death / 2 - birth / 2 > epsilon;
  });
}
