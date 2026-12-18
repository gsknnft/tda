import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { Worker } from "node:worker_threads";
import { describe, expect, it } from "vitest";
import {
  DistanceMatrix, cubicalPersistence, cubicalPersistence3d, handleRequest, manhattan, naturalClusters, ripsPersistence, wrapWorker,
} from "../src/index.js";

const square = [[0, 0], [1, 0], [1, 1], [0, 1]];
const ring = [[9, 9, 9, 9, 9], [9, 0, 0, 0, 9], [9, 0, 9, 0, 9], [9, 0, 0, 0, 9], [9, 9, 9, 9, 9]];
// a 3 x 3 x 3 shell of 0 around a 9: one void
const shell = { width: 3, height: 3, depth: 3, data: Array.from({ length: 27 }, (_, i) => (i === 13 ? 9 : 0)) };

// Manhattan distances differ from the Euclidean ones the worker would compute from points.
const cityBlock = DistanceMatrix.fromPoints([[0, 0], [3, 0], [3, 4], [0, 4], [1.5, 2]], manhattan);

describe("packed distance matrices", () => {
  it("round-trips, copies on the way out and validates on the way in", () => {
    const packed = cityBlock.toPacked();
    expect(packed.distances).toHaveLength(10);
    const back = DistanceMatrix.fromPacked(packed);
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) expect(back.get(i, j)).toBe(cityBlock.get(i, j));
    packed.distances[0] = 99;
    expect(cityBlock.get(0, 1)).toBe(3); // toPacked hands out a copy
    expect(DistanceMatrix.fromPacked({ size: 0, distances: new Float64Array(0) }).size).toBe(0);
    expect(() => DistanceMatrix.fromPacked({ size: 3, distances: new Float64Array(2) })).toThrow(/expected 3/);
    expect(() => DistanceMatrix.fromPacked({ size: 2, distances: Float64Array.of(-1) })).toThrow(/non-negative/);
    expect(() => DistanceMatrix.fromPacked({ size: 2, distances: Float64Array.of(NaN) })).toThrow(/finite/);
    expect(() => DistanceMatrix.fromPacked({ size: 1.5, distances: new Float64Array(0) })).toThrow(/integer/);
    expect(() => DistanceMatrix.fromPacked({ size: 2, distances: [1] as unknown as Float64Array })).toThrow(/Float64Array/);
  });

  it("is rebuilt by the worker, not read as points", () => {
    const arg = { tda: "DistanceMatrix", ...cityBlock.toPacked() };
    const result = handleRequest({ id: 1, fn: "ripsPersistence", args: [arg] }).response;
    expect(result).toEqual({ id: 1, ok: true, value: ripsPersistence(cityBlock) });
    expect(ripsPersistence(cityBlock).pairs).not.toEqual(ripsPersistence([[0, 0], [3, 0], [3, 4], [0, 4], [1.5, 2]]).pairs);
    const clusters = handleRequest({ id: 2, fn: "naturalClusters", args: [arg, 2] }).response;
    expect(clusters).toEqual({ id: 2, ok: true, value: naturalClusters(cityBlock, 2) });
    const bad = handleRequest({ id: 3, fn: "ripsPersistence", args: [{ tda: "DistanceMatrix", size: 3, distances: new Float64Array(1) }] });
    expect(bad.response).toMatchObject({ id: 3, ok: false });
  });

  it("wrapWorker transfers a packed copy and leaves the caller's matrix intact", async () => {
    const sent: { message: { id: number; fn: string; args: unknown[] }; transfer?: ArrayBuffer[] }[] = [];
    const worker = Object.assign(new EventTarget(), {
      postMessage(message: { id: number; fn: string; args: unknown[] }, transfer?: ArrayBuffer[]) {
        sent.push({ message, transfer });
        const { response } = handleRequest(structuredClone(message, { transfer }) as never);
        queueMicrotask(() => worker.dispatchEvent(Object.assign(new Event("message"), { data: response })));
      },
      terminate() {},
    });
    const tda = wrapWorker(worker);
    expect((await tda.ripsPersistence(cityBlock)).pairs).toEqual(ripsPersistence(cityBlock).pairs);
    expect((await tda.naturalClusters(cityBlock)).count).toBe(naturalClusters(cityBlock).count);
    expect(sent[0].transfer).toHaveLength(1);
    expect(sent[0].transfer![0].byteLength).toBe(0); // the copy went to the worker
    expect(sent[0].message.args[0]).toMatchObject({ tda: "DistanceMatrix", size: 5 });
    expect(cityBlock.get(2, 4)).toBe(3.5); // the caller's matrix still works
    await tda.ripsPersistence([[0], [1]]);
    expect(sent[2].transfer).toEqual([]);
  });
});

describe("worker protocol", () => {
  it("runs a request and transfers cubical buffers", () => {
    const rips = handleRequest({ id: 1, fn: "ripsPersistence", args: [square] });
    expect(rips.response).toEqual({ id: 1, ok: true, value: ripsPersistence(square) });
    expect(rips.transfer).toEqual([]);

    const cubical = handleRequest({ id: 2, fn: "cubicalPersistence", args: [ring] });
    expect(cubical.transfer).toHaveLength(5);
    expect(cubical.response.ok && (cubical.response.value as { bars: unknown }).bars).toEqual(cubicalPersistence(ring).bars);

    const volume = handleRequest({ id: 5, fn: "cubicalPersistence3d", args: [shell] });
    expect(volume.transfer).toHaveLength(5);
    expect(volume.response).toMatchObject({ ok: true, value: { width: 3, height: 3, depth: 3 } });
  });

  it("reports errors and refuses unknown functions", () => {
    expect(handleRequest({ id: 3, fn: "ripsPersistence", args: [[[0], [0, 1]]] }).response).toMatchObject({ id: 3, ok: false });
    const sneaky = handleRequest({ id: 4, fn: "constructor" as "bottleneck", args: [] }).response;
    expect(sneaky).toEqual({ id: 4, ok: false, error: "unknown function: constructor" });
  });

  const built = fileURLToPath(new URL("../dist/worker.js", import.meta.url));
  it.skipIf(!existsSync(built))("rejects outstanding and future calls on external exit", async () => {
    const worker = new Worker(built);
    const client = wrapWorker(worker);
    const stopped = worker.terminate();
    const waiting = Promise.allSettled([client.ripsPersistence(square), client.naturalClusters(square)]);
    await stopped;
    expect((await waiting).map(r => r.status)).toEqual(["rejected", "rejected"]);
    await expect(client.naturalClusters(square)).rejects.toThrow(/exit/);
  });

  it("rejects browser errors and subsequent calls", async () => {
    const worker = Object.assign(new EventTarget(), { postMessage() {}, terminate() {} });
    const client = wrapWorker(worker);
    const pending = client.naturalClusters(square);
    worker.dispatchEvent(new Event("error"));
    await expect(pending).rejects.toThrow(/worker/);
    await expect(client.naturalClusters(square)).rejects.toThrow(/worker/);
  });
  it.skipIf(!existsSync(built))("round-trips through a real worker_threads Worker (built dist)", async () => {
    const tda = wrapWorker(new Worker(built));
    try {
      const [rips, cubical] = await Promise.all([tda.ripsPersistence(square), tda.cubicalPersistence(ring)]);
      expect(rips.pairs).toEqual(ripsPersistence(square).pairs);
      expect(cubical.pairs).toEqual(cubicalPersistence(ring).pairs);
      expect(cubical.bars.birth).toBeInstanceOf(Float64Array);
      const volume = await tda.cubicalPersistence3d(shell);
      expect(volume.pairs).toEqual(cubicalPersistence3d(shell).pairs);
      expect(volume.pairs.filter((p) => p.dim === 2)).toHaveLength(1);
      expect((await tda.embeddingClusters([[1, 0], [2, 0], [0, 1], [0, 3]])).count).toBe(2);
      await expect(tda.ripsPersistence([[0], [0, 1]])).rejects.toThrow(/coordinates/);
      expect(await tda.bottleneck([{ birth: 0, death: 1 }], [])).toBeCloseTo(0.5);
      expect((await tda.ripsPersistence(cityBlock)).pairs).toEqual(ripsPersistence(cityBlock).pairs);
    } finally {
      tda.terminate();
    }
  });
});
