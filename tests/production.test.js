import { expect, test, vi } from "vitest";
import * as tda from "../src/index.ts";
import { handleRequest } from "../src/worker-core.ts";
import { compareTo, fingerprint, neighbors } from "../studio/collection.js";

test("collection ranking skips self and empty images and separates channel scores", () => {
  const region = new Float64Array(288);
  region[0] = 1;
  const hole = new Float64Array(288);
  hole[144] = 1;
  const rows = [region, hole, null, region.slice(), region.slice()].map(vector => ({ vector }));
  const ranked = compareTo(rows, 0);
  expect(ranked.map(r => r.index)).toEqual([3, 4, 1]);
  expect(ranked[0]).toMatchObject({ ...neighbors(rows)[0], regions: 1, holes: null });
  expect(ranked[2]).toMatchObject({ score: 0, regions: 0, holes: 0 });
  expect(compareTo(rows, 2)).toEqual([]);
});

test("rescaling a signal or diagram preserves normalized answers", () => {
  const sine = Array.from({ length: 120 }, (_, i) =>
    Math.sin((i * Math.PI) / 10),
  );
  const baseline = tda.periodicity(sine, { period: 20 }).score;
  for (const scale of [1e-200, 1e200]) {
    expect(
      tda.periodicity(
        sine.map((v) => v * scale),
        { period: 20 },
      ).score,
    ).toBeCloseTo(baseline, 10);
    const a = [{ birth: 0, death: scale }],
      b = [{ birth: 0, death: 0.9 * scale }];
    expect(tda.wasserstein(a, []) / scale).toBeCloseTo(0.5, 12);
    expect(tda.wasserstein(a, b) / scale).toBeCloseTo(0.1, 12);
    expect(tda.bottleneck(a, b) / scale).toBeCloseTo(0.1, 12);
  }
  expect(tda.linspace(-1e308, 1e308, 3)).toEqual([-1e308, 0, 1e308]);
  for (const metric of [tda.wasserstein, tda.bottleneck])
    expect(metric([{ birth: -1e308, death: 1e308 }], [])).toBe(1e308);
  const large = [{ birth: 0, death: 1.7e308 }],
    close = [{ birth: 0, death: 1.5e308 }];
  expect(tda.bottleneck(large, close) / 1e308).toBeCloseTo(0.2, 12);
});

test("Prim H0 matches the independent Kruskal pass on disconnected, tied and duplicate clouds", () => {
  for (let n = 0; n <= 24; n++) {
    const points = Array.from({ length: n }, (_, i) => [
      (i * i + 7 * n) % 6,
      (i * 11 + n) % 5,
    ]);
    const matrix = tda.DistanceMatrix.fromPoints(points);
    for (const threshold of [undefined, 0, 2, Infinity])
      for (const keepZeroPersistence of [true, false]) {
        const ref = tda.ripsPersistence(matrix, {
          maxDim: 1,
          threshold: threshold ?? matrix.diameter(),
          keepZeroPersistence,
        });
        for (const input of [points, matrix]) {
          const result = tda.ripsPersistence(input, {
            maxDim: 0,
            threshold,
            keepZeroPersistence,
          });
          expect(result.pairs).toEqual(ref.pairs.filter((b) => b.dim === 0));
          expect(result.stats.edges).toBe(ref.stats.edges);
          expect(result.threshold).toBe(ref.threshold);
        }
      }
  }
});

test("Rips checks resource limits before touching the cloud", () => {
  const cloud = {
    length: 15001,
    get 0() {
      throw Error("read input");
    },
  };
  expect(() => tda.ripsPersistence(cloud, { maxDim: 2 })).toThrow(/15,000/);
  expect(() => tda.ripsPersistence(cloud, { maxPairs: 200 })).toThrow(
    /maxPairs/,
  );
  expect(() => tda.ripsPersistence(cloud, { threshold: NaN })).toThrow(
    /threshold/,
  );
  for (const maxSimplices of [NaN, -1, 1.1, Infinity])
    expect(() => tda.ripsPersistence(cloud, { maxSimplices })).toThrow(
      /maxSimplices/,
    );
  const ring = Array.from({ length: 16 }, (_, i) => [
    Math.sin((i * Math.PI) / 8),
    Math.cos((i * Math.PI) / 8),
  ]);
  expect(() => tda.ripsPersistence(ring, { maxSimplices: 1 })).toThrow(
    /coface/,
  );
});

test("finite extreme metrics and entropy avoid intermediate overflow and underflow", () => {
  for (const a of [1e200, 1e-200]) expect(tda.euclidean([a], [0])).toBe(a);
  expect(tda.circularDistance(1e308, -1e308, 10)).toBe(2);
  for (const birth of [0, -1e308])
    expect(
      tda.persistentEntropy(Array(2).fill({ birth, death: 1e308 })).entropy,
    ).toBe(1);
  for (const death of [null, undefined, "1", NaN])
    for (const metric of [tda.wasserstein, tda.bottleneck])
      expect(() => metric([{ birth: 0, death }], [])).toThrow(/invalid bar/);
});

test("reject invalid cubical inputs before allocation or numeric coercion", () => {
  expect(() => tda.cubicalPersistence([["3"]])).toThrow(/finite/);
  expect(() =>
    tda.cubicalPersistence({ width: 2 ** 30, height: 2, data: [] }),
  ).toThrow(/indices/);
  const bad = {
    width: 1,
    height: 1,
    depth: 1,
    data: {
      length: 1,
      get 0() {
        throw Error("read input");
      },
    },
  };
  for (const fn of [tda.cubicalPersistence, tda.cubicalPersistence3d])
    expect(() => fn(bad, { minPersistence: NaN })).toThrow(/minPersistence/);
});

test("cached and uncached feature masses agree for repeated and mixed centers", () => {
  const items = Array.from({ length: 35 }, (_, i) => ({
    birth: i % 2 === 0 ? i + 0.25 : i,
    death: 150 + (i % 4),
  }));
  const padding = Array(64).fill({ birth: 1, death: Infinity });
  for (const weight of ["uniform", "lifetime", { power: 2 }, { arctan: 0.1 }]) {
    const opts = {
      birthRange: [0, 255],
      persistenceRange: [0, 255],
      sigma: 11,
      weight,
    };
    expect(tda.persistenceImage([...items, ...padding], opts)).toEqual(
      tda.persistenceImage(items, opts),
    );
  }
  expect(() =>
    tda.persistenceImage(Array(3).fill({ birth: 0, death: 1e308 }), {
      birthRange: [-1, 1],
      persistenceRange: [0, 1.1e308],
      width: 1,
      height: 1,
      sigma: 0.01,
    }),
  ).toThrow(/overflow/);
});

test("worker rejects malformed envelopes and limits queued copies", async () => {
  expect(handleRequest(null).response.ok).toBe(false);
  const worker = Object.assign(new EventTarget(), {
    postMessage: vi.fn(),
    terminate: vi.fn(),
  });
  const client = tda.wrapWorker(worker, { maxPending: 1 });
  const matrix = tda.DistanceMatrix.fromPoints([[0], [1]]);
  const copy = vi.spyOn(matrix, "toPacked");
  const pending = client.bottleneck([], []);
  await expect(client.ripsPersistence(matrix)).rejects.toThrow(/maxPending/);
  expect(copy).not.toHaveBeenCalled();
  worker.dispatchEvent(new MessageEvent("message", { data: { id: 1 } }));
  await expect(pending).rejects.toThrow(/malformed/);
  const waiting = client.bottleneck([], []);
  worker.dispatchEvent(new MessageEvent("message", { data: null }));
  await expect(waiting).rejects.toThrow(/decoded/);
  await expect(client.ripsPersistence(matrix)).rejects.toThrow(/decoded/);
  expect(copy).not.toHaveBeenCalled();
  client.terminate();
});

test("collection ranks ties deterministically and excludes empty features", async () => {
  const grid = {
    width: 3,
    height: 3,
    data: Uint8Array.of(0, 0, 0, 0, 255, 0, 0, 0, 0),
  };
  const vector = await fingerprint(tda, grid, true);
  expect(vector.length).toBe(288);
  expect(
    await fingerprint(tda, { ...grid, data: new Uint8Array(9) }, true),
  ).toBeNull();
  const result = neighbors([
    { vector },
    { vector: null },
    { vector },
    { vector },
  ]);
  expect(result.map((r) => r.index)).toEqual([2, -1, 0, 0]);
  expect(result[0].score).toBe(1);
  expect(result[1].score).toBeNull();
});
