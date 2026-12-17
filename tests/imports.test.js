import { existsSync } from "node:fs";
import { Worker } from "node:worker_threads";
import { expect, it } from "vitest";
import { readData, intensityGrid } from "../demo/imports.js";
import { cubicalPersistence, wrapWorker } from "../src/index.js";

const file = text => new File([text], "sample");
const samples = Array.from({ length: 128 }, (_, i) => Math.sin(i * Math.PI / 8));

it("preserves terrain dimensions, elevation range and constant surfaces", async () => {
  const terrain = await readData(file("\uFEFF-3,0,3\r\n3,0,-3\r\n"), 0);
  expect(terrain).toMatchObject({ low: -3, high: 3, grid: { width: 3, height: 2 } });
  expect([...terrain.grid.data]).toEqual([0, 50, 100, 100, 50, 0]);
  const flat = await readData(file("5,5\n5,5"), 0);
  expect([...flat.grid.data]).toEqual([0, 0, 0, 0]);
});

it("composites transparent pixels on white and detects the enclosed gap", () => {
  const rgba = new Uint8ClampedArray(3 * 3 * 4);
  for (let i = 0; i < 9; i++) rgba[4 * i + 3] = i === 4 ? 0 : 255;
  const { grid, low, high } = intensityGrid(3, 3, rgba);
  expect([low, high]).toEqual([0, 255]);
  expect(cubicalPersistence(grid).pairs).toContainEqual(expect.objectContaining({ dim: 1, birth: 0, death: 100 }));
});

it("accepts point headers, scientific notation, and one or two signal columns", async () => {
  const cloud = await readData(file("x, y, z\n1e2,-1.5,0\n2,3,4"), 2);
  expect(cloud.points).toEqual([[100, -1.5, 0], [2, 3, 4]]);
  const rows = samples.map((v, i) => i + "," + v);
  expect((await readData(file("time,value\n" + rows.join("\n")), 3)).series).toEqual(samples);
  expect((await readData(file(samples.join("\n")), 3)).series).toEqual(samples);
});

it.each([
  [0, "1,2\n3"], [0, "1,\n2,3"], [0, "1,2\nNaN,3"], [2, "0,1\n1,1e999"],
  [2, "x,y\n0,1"], [2, "0,1\n".repeat(513)], [3, "1\n2"], [3, "1\n".repeat(4097)],
  [4, "[[0,0],[1,2]]"], [4, "[[1,2],[3]]"], [4, '[[1,2],["3",4]]'],
  [4, '{"labels":["one"],"vectors":[[1],[2]]}'],
])("rejects invalid or out-of-range data in view %i", async (mode, text) => {
  await expect(readData(file(text), mode)).rejects.toThrow();
});

it("checks the byte limit before decoding", async () => {
  await expect(readData({ size: 8 * 1024 * 1024 + 1 }, 1)).rejects.toThrow(/8 MiB/);
});

it("accepts finite nonzero embeddings at extreme scales", async () => {
  const vectors = [[Number.MIN_VALUE, 0], [Number.MAX_VALUE, 0]];
  expect((await readData(file(JSON.stringify(vectors)), 4)).points).toEqual(vectors);
});

const built = new URL("../dist/worker.js", import.meta.url);
it.skipIf(!existsSync(built))("analyzes imported arrays through the packaged worker protocol", async () => {
  const client = wrapWorker(new Worker(built));
  try {
    const terrain = await readData(file("-3,0,3\n3,0,-3"), 0);
    const { bars } = await client.cubicalPersistence(terrain.grid);
    expect([...bars.death]).toContain(50);
    const cloud = await readData(file("0,0\n0,1\n50,0\n50,1"), 2);
    expect((await client.naturalClusters(cloud.points)).labels).toEqual([0, 0, 1, 1]);
    const labels = ["north", "up", "east", "right"];
    const vectors = [[0, 1], [0, 2], [1, 0], [2, 0]];
    const input = await readData(file(JSON.stringify({ vectors, labels })), 4);
    expect(input.labels).toEqual(labels);
    expect((await client.embeddingClusters(input.points, 2)).labels).toEqual([0, 0, 1, 1]);
    expect((await readData(file(JSON.stringify(vectors)), 4)).labels[0]).toBe("#1");
    const { series } = await readData(file(samples.join("\n")), 3);
    expect((await client.periodicity(series, { dim: 4, tau: 4 })).score).toBeGreaterThan(0.5);
    expect((await client.detectRegimeChanges(series, { window: 64, step: 8, tau: 4 })).changeAt).toEqual([]);
  } finally {
    client.terminate();
  }
});
