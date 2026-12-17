import { naturalClusters } from "./clusters.js";
import { embeddingDistances } from "./distance.js";
import { cubicalPersistence, type CubicalBars } from "./cubical.js";
import { cubicalPersistence3d } from "./cubical3d.js";
import { bottleneck, wasserstein } from "./matching.js";
import { persistenceImage } from "./persistence-image.js";
import { ripsPersistence } from "./rips.js";
import { detectRegimeChanges, periodicity } from "./timeseries.js";

/**
 * What can run off the main thread. Inputs must survive structured clone, so a point cloud or
 * a square matrix (`number[][]`), not a DistanceMatrix instance.
 */
export const workerFunctions = {
  persistenceImage,
  ripsPersistence,
  cubicalPersistence,
  cubicalPersistence3d,
  naturalClusters,
  embeddingClusters: (vectors: number[][], factor?: number) => naturalClusters(embeddingDistances(vectors), factor),
  periodicity,
  detectRegimeChanges,
  wasserstein,
  bottleneck,
} as const;

export type WorkerFunction = keyof typeof workerFunctions;

export interface WorkerRequest {
  id: number;
  fn: WorkerFunction;
  args: unknown[];
}

export type WorkerResponse =
  | { id: number; ok: true; value: unknown }
  | { id: number; ok: false; error: string };

/** Run one request. Cubical results travel as typed arrays, whose buffers are transferred. */
export function handleRequest(request: WorkerRequest): { response: WorkerResponse; transfer: ArrayBufferLike[] } {
  const { id, fn, args } = request;
  try {
    if (!Object.hasOwn(workerFunctions, fn)) throw new Error(`unknown function: ${String(fn)}`);
    const run = workerFunctions[fn] as (...a: unknown[]) => unknown;
    const value = run(...args);
    if (fn === "persistenceImage") {
      return { response: { id, ok: true, value }, transfer: [(value as Float64Array).buffer] };
    }
    if (fn === "cubicalPersistence" || fn === "cubicalPersistence3d") {
      // strip the lazy `pairs` getter: only the typed arrays and sizes travel
      const { bars, width, height, depth } = value as { bars: CubicalBars; width: number; height: number; depth?: number };
      const transfer = [bars.dim.buffer, bars.birth.buffer, bars.death.buffer, bars.birthAt.buffer, bars.deathAt.buffer];
      const sizes = depth === undefined ? { width, height } : { width, height, depth };
      return { response: { id, ok: true, value: { bars, ...sizes } }, transfer };
    }
    return { response: { id, ok: true, value }, transfer: [] };
  } catch (error) {
    return { response: { id, ok: false, error: error instanceof Error ? error.message : String(error) }, transfer: [] };
  }
}
