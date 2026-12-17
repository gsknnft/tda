import { existsSync } from "node:fs";
import { Worker } from "node:worker_threads";
import { expect, it, vi } from "vitest";
import { cloudFeatures, diagrams, gridFeatures, imageOptions, signalFeatures } from "../demo/features.js";
import { explorer } from "../demo/explorer.js";
import { cloud, field, waveform } from "../demo/samples.js";
import { persistenceImage, wrapWorker } from "../src/index.js";

const built = new URL("../dist/worker.js", import.meta.url);
it.skipIf(!existsSync(built))("renders five nonempty demo vectors with the packaged worker", async () => {
  const worker = wrapWorker(new Worker(built));
  try {
    const sources = [
      gridFeatures((await worker.cubicalPersistence(field(false))).bars, 0, 100),
      gridFeatures((await worker.cubicalPersistence(field(true))).bars, 0, 100),
      cloudFeatures(cloud(false, 80), false, true),
      signalFeatures(waveform(85), 4),
      cloudFeatures(cloud(true, 2), true, true),
    ];
    for (const [index, source] of sources.entries()) {
      const pairs = await diagrams(source, worker);
      const bars = pairs[index === 1 || index === 3 ? 1 : 0];
      expect(bars.length).toBeGreaterThan(0);
      const grid = imageOptions(24, 0.05);
      const pixels = await worker.persistenceImage(bars, grid);
      expect(pixels.length).toBe(576);
      expect(pixels.every(x => Number.isFinite(x) && x >= 0)).toBe(true);
      expect(pixels.some(x => x > 0)).toBe(true);
      expect(pixels).toEqual(persistenceImage(bars, grid));
    }
  } finally {
    worker.terminate();
  }
});

it("keeps degenerate and extreme inputs finite", () => {
  const vectors = cloudFeatures([[Number.MIN_VALUE, 0], [Number.MAX_VALUE, 0]], true, false);
  expect(vectors.points).toEqual([[0.5, 0], [0.5, 0]]);
  expect(cloudFeatures([[1, 1], [1, 1]], false, false).points).toEqual([[0, 0], [0, 0]]);
  const flat = signalFeatures(Array(4096).fill(7), 12);
  expect(flat.points.length).toBeLessThanOrEqual(128);
  expect(flat.points[0]).toEqual([0, 0, 0, 0]);
});

it("discards stale worker replies and exports raw pixels and their transform", async () => {
  vi.useFakeTimers();
  const context = { fillRect() {}, fillText() {}, moveTo() {}, lineTo() {}, beginPath() {}, stroke() {} };
  const nodes = new Map();
  function el(id) {
    if (!nodes.has(id)) nodes.set(id, { getContext: () => context });
    return nodes.get(id);
  }
  const click = vi.fn();
  vi.stubGlobal("document", { getElementById: el, createElement: () => ({ click }) });
  const create = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
  try {
    el("resolution").value = "12";
    el("sigma").value = "0.05";
    let stale;
    const worker = { persistenceImage: vi.fn(persistenceImage).mockImplementationOnce(() => new Promise(resolve => { stale = resolve; })) };
    const view = explorer(worker);
    const source = { pairs: [[{ birth: 0, death: 0.6 }], []], transform: { method: "grid" } };
    view.reset(0);
    view.set(source, { view: "Terrain", source: "example" });
    await vi.advanceTimersByTimeAsync(101);
    el("sigma").value = "0.12";
    el("sigma").oninput();
    await vi.advanceTimersByTimeAsync(101);
    stale(new Float64Array(144));
    await Promise.resolve();
    el("save-image").onclick();
    expect(click).toHaveBeenCalledOnce();
    const json = JSON.parse(await create.mock.calls[0][0].text());
    expect(json.transform).toEqual(source.transform);
    expect(json.grid.sigma).toBe(0.12);
    expect(json.pixels).toEqual([...persistenceImage(source.pairs[0], json.grid)]);
    view.reset(1);
    expect(el("save-image").disabled).toBe(true);
  } finally {
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  }
});
