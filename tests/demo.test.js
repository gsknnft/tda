import { expect, it } from "vitest";
import { field, cloud, waveform } from "../demo/samples.js";
import { cubicalPersistence, detectRegimeChanges, embeddingDistances, naturalClusters } from "../src/index.js";

it("shows basin merges and ring holes at the guide thresholds", () => {
  const terrain = cubicalPersistence(field(false)).pairs;
  const image = cubicalPersistence(field(true)).pairs;
  const counts = (pairs, level) => [0, 1].map(dim =>
    pairs.filter(p => p.dim === dim && p.birth <= level && level < p.death).length);
  expect([37, 38, 41, 44].map(level => counts(terrain, level)[0])).toEqual([4, 3, 2, 1]);
  expect(counts(image, 22)).toEqual([3, 3]);
  expect(counts(image, 37)).toEqual([1, 3]);
  expect(counts(image, 90)).toEqual([1, 0]);
});

it("shows different groupings and changes across the slider ranges", () => {
  expect([0, 80].map(v => naturalClusters(cloud(false, v)).count)).toEqual([1, 3]);
  const dm = embeddingDistances(cloud(true, 0));
  expect([2, 12].map(f => naturalClusters(dm, f).count)).toEqual([3, 1]);
  const changes = v => detectRegimeChanges(waveform(v), { window: 64, step: 8, tau: 4 }).changeAt;
  expect(changes(0)).toEqual([]);
  expect(changes(85).length).toBeGreaterThan(0);
});
