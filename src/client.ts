import type { NaturalClusters } from "./clusters.js";
import type { alphaPersistence2d } from "./alpha.js";
import type { graphPersistence, lowerStarPersistence } from "./complex.js";
import type { graphPersistenceBounds } from "./uncertainty.js";
import type { MapperGraph, MapperOptions } from "./mapper.js";
import type { ImageComparison, ImageComparisonOptions } from "./compare.js";
import { DistanceMatrix } from "./distance.js";
import { cubicalPairs, type CubicalBars, type CubicalOptions, type CubicalPair, type CubicalResult, type Grid } from "./cubical.js";
import type { Cubical3dOptions, Cubical3dResult, Volume } from "./cubical3d.js";
import type { Bar } from "./diagram.js";
import type { PersistenceImageOptions } from "./persistence-image.js";
import type { RipsOptions, RipsResult } from "./rips.js";
import type { PeriodicityOptions, PeriodicityResult, RegimeOptions, RegimeResult } from "./timeseries.js";
import type { PackedDistanceMatrixArg, WorkerFunction, WorkerResponse } from "./worker-core.js";

/** A Web Worker or a Node worker_threads Worker running `@gsknnft/tda/worker`. */
export interface WorkerLike {
  /**
   * Both Web Workers and Node workers take a transfer list as the second argument. It is
   * required here (wrapWorker always passes one, `[]` when nothing moves) so that a DOM `Worker`,
   * whose transfer-list overload requires it, type-checks as a WorkerLike.
   */
  postMessage(message: unknown, transfer: ArrayBuffer[]): void;
  terminate(): unknown;
  addEventListener?(type: "message", handler: (event: { data: unknown }) => void): void;
  on?(event: "message", handler: (data: unknown) => void): void;
}

type Points = number[][];

/**
 * The same functions as the package, run on the worker. Inputs are copied (structured clone);
 * a DistanceMatrix is sent as one packed copy whose buffer is transferred, never re-measured.
 */
export interface TdaWorker {
  compareImages(original: Grid | Points, copy: Grid | Points, options?: ImageComparisonOptions): Promise<ImageComparison>;
  mapperGraph(input: Points | DistanceMatrix, lens: ArrayLike<number>, options: MapperOptions): Promise<MapperGraph>;
  ripsPersistence(input: Points | DistanceMatrix, options?: RipsOptions): Promise<RipsResult>;
  alphaPersistence2d(input: Parameters<typeof alphaPersistence2d>[0]): Promise<ReturnType<typeof alphaPersistence2d>>;
  lowerStarPersistence(...args: Parameters<typeof lowerStarPersistence>): Promise<ReturnType<typeof lowerStarPersistence>>;
  graphPersistence(...args: Parameters<typeof graphPersistence>): Promise<ReturnType<typeof graphPersistence>>;
  graphPersistenceBounds(...args: Parameters<typeof graphPersistenceBounds>): Promise<ReturnType<typeof graphPersistenceBounds>>;
  cubicalPersistence(input: Grid | Points, options?: CubicalOptions): Promise<CubicalResult>;
  cubicalPersistence3d(input: Volume, options?: Cubical3dOptions): Promise<Cubical3dResult>;
  naturalClusters(input: Points | DistanceMatrix, factor?: number): Promise<NaturalClusters>;
  embeddingClusters(vectors: Points, factor?: number): Promise<NaturalClusters>;
  periodicity(series: number[], options?: PeriodicityOptions): Promise<PeriodicityResult>;
  detectRegimeChanges(series: number[], options: RegimeOptions): Promise<RegimeResult>;
  wasserstein(a: Bar[], b: Bar[], p?: number): Promise<number>;
  bottleneck(a: Bar[], b: Bar[]): Promise<number>;
  persistenceImage(items: readonly Bar[], options: PersistenceImageOptions): Promise<Float64Array>;
  /** Stop the worker; calls still waiting are rejected. */
  terminate(): void;
}

/** Wrap a worker running `@gsknnft/tda/worker` in a promise API. */
export function wrapWorker(worker: WorkerLike, options: { maxPending?: number } = {}): TdaWorker {
  const maxPending = options.maxPending ?? Number.MAX_SAFE_INTEGER;
  if (!Number.isSafeInteger(maxPending) || maxPending < 1) throw new Error("maxPending must be a positive safe integer");
  let nextId = 1;
  const pending = new Map<number, { resolve: (value: unknown) => void; reject: (error: Error) => void }>();
  const receive = (data: unknown) => {
    const message = data as WorkerResponse;
    if (!Number.isSafeInteger(message?.id)) return unreadable();
    const call = pending.get(message.id);
    if (!call) return;
    pending.delete(message.id);
    if (typeof message.ok !== "boolean" || (message.ok ? !("value" in message) : typeof message.error !== "string"))
      return call.reject(new Error("malformed worker response"));
    if (message.ok) call.resolve(message.value);
    else call.reject(new Error(message.error));
  };
  let failure: Error | undefined;
  const fail = (error: Error) => {
    failure ??= error;
    for (const { reject } of pending.values()) reject(failure);
    pending.clear();
  };
  const unreadable = () => fail(new Error("worker message could not be decoded"));
  if (typeof worker.addEventListener === "function") {
    worker.addEventListener("message", (event) => receive(event.data));
    const events = worker as { addEventListener(type: string, handler: () => void): void };
    events.addEventListener("error", () => fail(new Error("worker error")));
    events.addEventListener("messageerror", unreadable);
  } else if (typeof worker.on === "function") {
    worker.on("message", receive);
    const events = worker as { on(event: string, listener: (value: unknown) => void): void };
    events.on("error", error => fail(error instanceof Error ? error : new Error(String(error))));
    events.on("messageerror", unreadable);
    events.on("exit", code => fail(new Error("worker exited with code " + code)));
  }
  else throw new Error("worker must support addEventListener('message') or on('message')");

  const call = (fn: WorkerFunction, args: unknown[], transfer: ArrayBuffer[] = []) =>
    new Promise<unknown>((resolve, reject) => {
      if (failure) return reject(failure);
      if (pending.size >= maxPending) return reject(new Error("worker maxPending exceeded"));
      const id = nextId++;
      pending.set(id, { resolve, reject });
      try {
        worker.postMessage({ id, fn, args }, transfer);
      } catch (error) {
        pending.delete(id);
        reject(error);
      }
    });

  // A DistanceMatrix is packed into a fresh copy, so transferring that copy's buffer never
  // detaches anything the caller holds.
  const callWithInput = (fn: WorkerFunction, input: unknown, rest: unknown[]) => {
    if (!(input instanceof DistanceMatrix)) return call(fn, [input, ...rest]);
    if (failure) return Promise.reject(failure);
    if (pending.size >= maxPending) return Promise.reject(new Error("worker maxPending exceeded"));
    try {
      const packed: PackedDistanceMatrixArg = { tda: "DistanceMatrix", ...input.toPacked() };
      return call(fn, [packed, ...rest], [packed.distances.buffer as ArrayBuffer]);
    } catch (error) {
      return Promise.reject(error);
    }
  };

  return {
    ripsPersistence: (input, options) => callWithInput("ripsPersistence", input, [options]) as Promise<RipsResult>,
    alphaPersistence2d: input => call("alphaPersistence2d", [input]) as Promise<ReturnType<typeof alphaPersistence2d>>,
    lowerStarPersistence: (...args) => call("lowerStarPersistence", args) as Promise<ReturnType<typeof lowerStarPersistence>>,
    graphPersistence: (...args) => call("graphPersistence", args) as Promise<ReturnType<typeof graphPersistence>>,
    graphPersistenceBounds: (...args) => call("graphPersistenceBounds", args) as Promise<ReturnType<typeof graphPersistenceBounds>>,
    async cubicalPersistence(input, options) {
      const { bars, width, height } = (await call("cubicalPersistence", [input, options])) as {
        bars: CubicalBars;
        width: number;
        height: number;
      };
      let pairs: CubicalPair[] | undefined;
      return {
        bars,
        width,
        height,
        get pairs() {
          return (pairs ??= cubicalPairs(bars));
        },
      };
    },
    async cubicalPersistence3d(input, options) {
      const { bars, width, height, depth } = (await call("cubicalPersistence3d", [input, options])) as {
        bars: CubicalBars;
        width: number;
        height: number;
        depth: number;
      };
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
    },
    compareImages: (original, copy, options) => call("compareImages", [original, copy, options]) as Promise<ImageComparison>,
    mapperGraph: (input, lens, options) => callWithInput("mapperGraph", input, [lens, options]) as Promise<MapperGraph>,
    naturalClusters: (input, factor) => callWithInput("naturalClusters", input, [factor]) as Promise<NaturalClusters>,
    embeddingClusters: (vectors, factor) => call("embeddingClusters", [vectors, factor]) as Promise<NaturalClusters>,
    periodicity: (series, options) => call("periodicity", [series, options]) as Promise<PeriodicityResult>,
    detectRegimeChanges: (series, options) => call("detectRegimeChanges", [series, options]) as Promise<RegimeResult>,
    wasserstein: (a, b, p) => call("wasserstein", [a, b, p]) as Promise<number>,
    bottleneck: (a, b) => call("bottleneck", [a, b]) as Promise<number>,
    persistenceImage: (items, options) => call("persistenceImage", [items, options]) as Promise<Float64Array>,
    terminate() {
      fail(new Error("worker terminated"));
      worker.terminate();
    },
  };
}

/** Several workers behind one TdaWorker API. */
export interface TdaPool extends TdaWorker {
  /** Number of workers. */
  readonly size: number;
  /** Calls sent and not yet settled, per worker. */
  readonly busy: readonly number[];
}

type Computation = Exclude<keyof TdaWorker, "terminate">;
const computations: readonly Computation[] = [
  "graphPersistence", "lowerStarPersistence", "graphPersistenceBounds",
  "compareImages", "mapperGraph", "ripsPersistence", "alphaPersistence2d", "cubicalPersistence", "cubicalPersistence3d", "naturalClusters",
  "embeddingClusters", "periodicity", "detectRegimeChanges", "wasserstein", "bottleneck", "persistenceImage",
];

/**
 * Spread calls over several distinct workers, each running `@gsknnft/tda/worker`: every call goes to the
 * worker with the fewest calls in flight, so independent jobs (many point clouds, windows of a
 * series, image tiles, the pairwise distances of a diagram collection) run in parallel, one per
 * core. A single diagram is still computed by one worker: the reduction is sequential.
 *
 *   const pool = workerPool(Array.from({ length: navigator.hardwareConcurrency - 1 }, () =>
 *     new Worker(new URL("@gsknnft/tda/worker", import.meta.url), { type: "module" })));
 *   const results = await Promise.all(clouds.map(c => pool.ripsPersistence(c)));
 *
 * `maxPending` limits calls in flight across the pool (the excess is rejected before anything
 * is copied). A worker that fails rejects its calls, and the pool does not route around it:
 * terminate the pool and build a new one.
 */
export function workerPool(workers: readonly WorkerLike[], options: { maxPending?: number } = {}): TdaPool {
  if (!Array.isArray(workers) || workers.length === 0) throw new Error("workerPool needs at least one worker");
  const maxPending = options.maxPending ?? Number.MAX_SAFE_INTEGER;
  if (!Number.isSafeInteger(maxPending) || maxPending < 1) throw new Error("maxPending must be a positive safe integer");
  if (new Set(workers).size !== workers.length) throw new Error("workerPool requires distinct workers");
  const members = workers.map(worker => wrapWorker(worker));
  const busy = members.map(() => 0);
  let inFlight = 0;
  const route = (name: Computation) => (...args: unknown[]) => {
    if (inFlight >= maxPending) return Promise.reject(new Error("pool maxPending exceeded"));
    let k = 0;
    for (let i = 1; i < busy.length; i++) if (busy[i] < busy[k]) k = i;
    busy[k]++;
    inFlight++;
    const settle = () => { busy[k]--; inFlight--; };
    const run = members[k][name] as (...a: unknown[]) => Promise<unknown>;
    try {
      return run(...args).finally(settle);
    } catch (error) {
      settle();
      return Promise.reject(error);
    }
  };
  const pool = Object.fromEntries(computations.map(name => [name, route(name)])) as unknown as TdaWorker;
  return Object.assign(pool, {
    size: members.length,
    busy: busy as readonly number[],
    terminate() { for (const member of members) member.terminate(); },
  });
}
