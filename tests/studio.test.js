import { expect, test } from "vitest";
import * as tda from "../src/index.ts";
import {
  analyze,
  curves,
  largestGap,
  overlap,
  specimen,
  enclosed,
} from "../studio/model.js";

test("highlighted holes agree with persistence across all cutoffs including diagonal escapes", () => {
  for (const width of [1, 3, 11, 19]) {
    const height = 13;
    const grid = {
      width,
      height,
      data: Uint8Array.from(
        { length: width * height },
        (_, i) => (i * i * 17 + 7 * i) % 256,
      ),
    };
    const holes = curves(
      tda.cubicalPersistence(grid, { connectivity: 4 }).pairs,
    )[1];
    expect(Array.from(holes, (_, t) => enclosed(grid, t).count)).toEqual([
      ...holes,
    ]);
  }
  const grid = {
    width: 3,
    height: 3,
    data: Uint8Array.of(2, 0, 0, 0, 1, 0, 0, 0, 0),
  };
  expect(enclosed(grid, 0).mask[4]).toBe(1);
  grid.data[0] = 0;
  expect(enclosed(grid, 0).mask[4]).toBe(2);
});

test("slice counts include surviving components and exclude deaths", () => {
  const [regions, holes] = curves([
    { dim: 0, birth: 0, death: Infinity },
    { dim: 1, birth: 13, death: 255 },
  ]);
  expect(regions[255]).toBe(1);
  expect([holes[12], holes[13], holes[254], holes[255]]).toEqual([0, 1, 1, 0]);
  expect(largestGap(holes, holes)).toBeNull();
  expect(overlap([0], [0])).toBeNull();
  expect(overlap([1], [0])).toBe(0);
});

test("the damaged rim loses a hole and changes the finite fingerprints", async () => {
  const a = await analyze(tda, specimen("rim")),
    b = await analyze(tda, specimen("breach"));
  expect(a.counts[1][85] - b.counts[1][85]).toBe(1);
  const level = largestGap(a.counts[1], b.counts[1]);
  expect(a.counts[1][level]).not.toBe(b.counts[1][level]);
  expect(overlap(a.images[1], a.images[1])).toBe(1);
  expect(overlap(a.images[1], b.images[1])).toBeLessThan(1);
});
