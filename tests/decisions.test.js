import { expect, test } from "vitest";
import { findings } from "../studio/features.js";
import {
  decisionKey,
  exportDecisions,
  fileHash,
  statusOf,
} from "../studio/decisions.js";

const row = {
  path: "project/female/layer.png",
  size: [20, 20],
  sha256: "a".repeat(64),
  specks: [
    {
      kind: "speck",
      x: 3,
      y: 5,
      bounds: [3, 5, 4, 6],
      area: 1,
      contrast: 180,
      decision: "repair",
    },
  ],
  pinholes: [],
};
const read = (r, v = 3) =>
  findings({ version: "art-qa.alpha-defects/v" + v, rows: [r] })[0];

test("review v1 matches exact PNG bytes, path and feature across scans", async () => {
  const d = read(row),
    key = decisionKey(d);
  expect(JSON.parse(key)).toEqual([
    row.path,
    row.sha256,
    20,
    20,
    "speck",
    3,
    5,
    1,
    180,
    3,
    5,
    4,
    6,
  ]);
  const choices = new Map([[key, "intentional"]]);
  expect(statusOf(d, new Map())).toBe("repair");
  expect(statusOf(d, choices)).toBe("intentional");
  expect(exportDecisions([d, d], choices)).toEqual({
    version: "art-qa.decisions/v1",
    entries: [{ key, status: "intentional" }],
  });
  for (const change of [
    { path: "other.png" },
    { sha256: "b".repeat(64) },
    { area: 2 },
    { kind: "pinhole" },
    { bounds: [3, 4, 4, 6] },
  ])
    expect(statusOf({ ...d, decision: undefined, ...change }, choices)).toBe(
      "pending",
    );
  choices.set(key, "pending");
  expect(exportDecisions([d], choices).entries).toEqual([]);
  expect(await fileHash(new Blob(["abc"]))).toBe(
    "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
  );
});

test("older reports remain unreviewed until their PNGs are supplied", () => {
  for (const v of [2, 3]) {
    const d = read({ ...row, sha256: undefined }, v);
    expect(decisionKey(d)).toBeNull();
    expect(statusOf(d, new Map())).toBe("pending");
    expect(exportDecisions([d], new Map()).entries).toEqual([]);
  }
  expect(() => read(row, 4)).toThrow();
  expect(() => read({ ...row, sha256: "bad" })).toThrow();
});
