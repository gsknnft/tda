import { expect, test } from "vitest";
import { cubicalPersistence } from "../src/index.ts";
import { findings, locate, matchFinding } from "../studio/features.js";

test.each([4, 8])(
  "each active bar traces a distinct component at tied cutoffs with connectivity %i",
  (connectivity) => {
    let state = 123;
    for (let k = 0; k < 20; k++) {
      const grid = {
        width: 9,
        height: 7,
        data: Uint8Array.from(
          { length: 63 },
          () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) >>> 29,
        ),
      };
      const { bars } = cubicalPersistence(grid, { connectivity });
      for (let t = 0; t < 8; t++) {
        const covered = new Set();
        for (let i = 0; i < bars.length; i++) {
          const result = locate(grid, bars, i, t, connectivity);
          if (bars.birth[i] > t || bars.death[i] <= t) {
            expect(result).toBeNull();
            continue;
          }
          for (const p of result.pixels) {
            expect(covered.has(p)).toBe(false);
            covered.add(p);
            expect(grid.data[p] > t).toBe(Boolean(bars.dim[i]));
            if (bars.dim[i])
              expect(p % 9 === 0 || p % 9 === 8 || p < 9 || p >= 54).toBe(
                false,
              );
          }
        }
        expect(grid.data.every((v, i) => v > t || covered.has(i))).toBe(true);
      }
    }
  },
);

test("trace a hole until its death and refuse a stale report", () => {
  const grid = {
    width: 3,
    height: 3,
    data: Uint8Array.of(0, 0, 0, 0, 190, 0, 0, 0, 0),
  };
  const { bars } = cubicalPersistence(grid, { connectivity: 8 });
  const report = {
    version: "art-qa.alpha-defects/v2",
    rows: [
      {
        path: "a.png",
        size: [3, 3],
        specks: [],
        pinholes: [
          {
            kind: "pinhole",
            x: 1,
            y: 1,
            area: 1,
            bounds: [1, 1, 2, 2],
            contrast: 190,
          },
        ],
      },
    ],
  };
  const [d] = findings(report);
  const hit = matchFinding(grid, bars, d);
  expect([...hit.feature.pixels]).toEqual([4]);
  expect(locate(grid, bars, hit.index, 190, 8)).toBeNull();
  for (const change of [
    { contrast: 191 },
    { width: 2 },
    { area: 2 },
    { bounds: [1, 1, 3, 2] },
    { x: 0 },
  ])
    expect(matchFinding(grid, bars, { ...d, ...change })).toBeNull();
  expect(() => findings({ rows: [] })).toThrow();
  report.rows[0].pinholes[0].x = 3;
  expect(() => findings(report)).toThrow();
});

test("a speck can own the surviving bar when it comes first", () => {
  const grid = { width: 5, height: 1, data: Uint8Array.of(0, 200, 0, 0, 0) };
  const { bars } = cubicalPersistence(grid, { connectivity: 8 });
  const d = {
    width: 5,
    height: 1,
    kind: "speck",
    x: 0,
    y: 0,
    area: 1,
    bounds: [0, 0, 1, 1],
    contrast: 200,
  };
  const hit = matchFinding(grid, bars, d);
  expect(hit.level).toBe(199);
  expect(bars.death[hit.index]).toBe(Infinity);
  expect(locate(grid, bars, hit.index, 200, 8).pixels.length).toBe(5);
});
