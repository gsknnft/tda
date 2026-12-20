import { expect, test } from "vitest";
import { cubicalPersistence3d } from "../src/index.js";
import { coordinates, exampleVolume, parseVolume, sliceValues } from "../studio/volume.js";

test("non-square volumes slice along each axis in x-fastest order", () => {
  const volume = parseVolume(JSON.stringify({ width: 2, height: 3, depth: 4, data: Array.from({ length: 24 }, (_, i) => i) }));
  expect([...sliceValues(volume, 0, 1).values]).toEqual([1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 21, 23]);
  expect([...sliceValues(volume, 1, 1).values]).toEqual([2, 3, 8, 9, 14, 15, 20, 21]);
  expect([...sliceValues(volume, 2, 1).values]).toEqual([6, 7, 8, 9, 10, 11]);
  expect(coordinates(21, volume)).toEqual([1, 1, 3]);
  expect(coordinates(-1, volume)).toBeNull();
});

test("volume imports reject invalid data before submitting it to the worker", () => {
  expect(() => parseVolume('{"width":65,"height":1,"depth":1,"data":[]}')).toThrow("dimension");
  expect(() => parseVolume('{"width":1,"height":1,"depth":1,"data":[null]}')).toThrow("finite");
});

test.each([["cavity", 2], ["tunnel", 1]])("the %s sample has one expected feature at cutoff 2", (kind, dim) => {
  const volume = exampleVolume(kind);
  for (const connectivity of [6, 26]) {
    const { pairs } = cubicalPersistence3d(volume, { connectivity });
    expect(pairs.filter(p => p.birth <= 2 && p.death > 2).map(p => p.dim).sort()).toEqual([0, dim]);
    const bar = pairs.find(p => p.dim === dim && p.birth <= 2 && p.death > 2);
    expect(volume.data[bar.birthAt]).toBe(bar.birth);
    expect(volume.data[bar.deathAt]).toBe(bar.death);
  }
});
