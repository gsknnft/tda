import { existsSync } from "node:fs";
import { Worker } from "node:worker_threads";
import { expect, it } from "vitest";
import { handleRequest, persistenceImage, wrapWorker } from "../src/index.js";

const grid = { birthRange: [-1, 2], persistenceRange: [0, 2], width: 3, height: 2, sigma: 1 } as const;
const bar = { birth: 0, death: 1 };

it("integrates a Gaussian over each pixel, preserving row-major orientation and lifetime weight", () => {
  // Standard normal probabilities for intervals [-1,0], [1,2] and [2,3].
  const a = 0.3413447460685429, b = 0.13590512198327787, c = 0.02140023391654911;
  const image = persistenceImage([{ birth: 0, death: 2 }], { ...grid, birthRange: [0, 3] });
  expect(image).toBeInstanceOf(Float64Array);
  expect(image.length).toBe(6);
  [a*b, b*b, c*b, a*a, b*a, c*a].forEach((mass, i) => expect(image[i]).toBeCloseTo(2 * mass, 13));
});

it("keeps the grid fixed, adds repeated bars and skips zero and infinite lifetimes", () => {
  const zero = persistenceImage([], grid);
  expect(zero).toEqual(new Float64Array(6));
  expect(persistenceImage([{ birth: 3, death: 3 }, { birth: 2, death: Infinity }], grid)).toEqual(zero);
  const one = persistenceImage([bar], grid);
  expect(persistenceImage([bar, bar], grid)).toEqual(one.map(v => 2 * v));
  const mass = one.reduce((sum, value) => sum + value, 0);
  expect(mass).toBeCloseTo(0.8185946141203637 * 0.6826894921370859, 13);
  const wide = persistenceImage([bar], { ...grid, sigma: 0.05 });
  expect(wide.reduce((sum, value) => sum + value, 0)).toBeCloseTo(1, 13);
});

it("retains tail mass outside the grid and resolves tiny central pixels", () => {
  const options = { ...grid, width: 1, height: 1 };
  const tail = persistenceImage([bar], { ...options, birthRange: [9, 10] });
  expect(tail[0] / 1.1285122074235991e-19).toBeCloseTo(0.6826894921370859, 11);
  const tiny = persistenceImage([bar], { ...options, birthRange: [-1e-18, 1e-18] });
  expect(tiny[0] / 2e-18).toBeCloseTo(0.6826894921370859 / Math.sqrt(2 * Math.PI), 12);
});

it("weights bars by lifetime, uniformly, by a power or by arctan", () => {
  const long = { birth: 0, death: 2 };
  const base = persistenceImage([long], { ...grid, weight: "uniform" });
  const scaled = (image: Float64Array, of: Float64Array, factor: number) =>
    image.forEach((v, i) => expect(v).toBeCloseTo(factor * of[i], 14));
  scaled(persistenceImage([long], grid), base, 2);
  scaled(persistenceImage([long], { ...grid, weight: "lifetime" }), base, 2);
  scaled(persistenceImage([long], { ...grid, weight: { power: 3 } }), base, 8);
  scaled(persistenceImage([long], { ...grid, weight: { arctan: 0.5 } }), base, Math.atan(1));
  scaled(persistenceImage([long], { ...grid, weight: { arctan: 0.5, power: 2 } }), base, Math.atan(2));
  // arctan levels off: a bar 1000x longer adds far less than 1000x the mass
  const total = (death: number) => persistenceImage([{ birth: 0, death }], { ...grid, sigma: 1e-3, persistenceRange: [0, 5000], weight: { arctan: 1 } })
    .reduce((sum, v) => sum + v, 0);
  expect(total(2000) / total(2)).toBeLessThan(1.5);
  for (const weight of [{ power: 0 }, { power: -1 }, { power: NaN }, { arctan: 0 }, { arctan: 1, power: Infinity }, "square", null])
    expect(() => persistenceImage([], { ...grid, weight: weight as never })).toThrow(/weight/);
});

it("rejects invalid grids and bars before producing features", () => {
  for (const sigma of [0, -1, NaN, Infinity]) expect(() => persistenceImage([], { ...grid, sigma })).toThrow();
  for (const width of [0, -1, 1.5, Infinity, 2 ** 32]) expect(() => persistenceImage([], { ...grid, width })).toThrow();
  for (const birthRange of [[1,1], [2,1], [0,Infinity], [NaN,1]] as const)
    expect(() => persistenceImage([], { ...grid, birthRange })).toThrow();
  for (const [birth, death] of [[0,-1], [NaN,1], [Infinity,Infinity], [0,NaN], [-1e308,1e308]])
    expect(() => persistenceImage([{ birth, death }], grid)).toThrow();
});

it("transfers the pixel buffer to the caller", () => {
  const { response, transfer } = handleRequest({ id: 5, fn: "persistenceImage", args: [[bar], grid] });
  expect(response.ok).toBe(true);
  if (response.ok) expect(transfer[0]).toBe((response.value as Float64Array).buffer);
});

const built = new URL("../dist/worker.js", import.meta.url);
it.skipIf(!existsSync(built))("matches the main thread through the built worker", async () => {
  const worker = wrapWorker(new Worker(built));
  try {
    const image = await worker.persistenceImage([bar], grid);
    expect(image).toBeInstanceOf(Float64Array);
    expect(image).toEqual(persistenceImage([bar], grid));
  } finally { worker.terminate(); }
});
