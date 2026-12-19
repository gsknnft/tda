// Build first. Worker creation and warm-up are outside the timers.
import { availableParallelism } from "node:os";
import { Worker } from "node:worker_threads";
import assert from "node:assert/strict";
import { ripsPersistence, workerPool } from "../dist/index.js";
let seed = 47249;
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const clouds = Array.from({ length: 48 }, () =>
  Array.from({ length: 360 }, () => [random(), random()]));
const options = { maxDim: 1 };
const counts = [0, 1, 2, 4, 8].filter(n => n <= availableParallelism());
const results = Object.fromEntries(counts.map(n => [n || "main", []]));
const sequential = cs => cs.map(c => ripsPersistence(c, options));
const expected = sequential(clouds);
for (let rep = 0; rep < 3; rep++) {
  for (const n of [...counts.slice(rep), ...counts.slice(0, rep)]) {
    const pool = n ? workerPool(Array.from({ length: n }, () =>
      new Worker(new URL("../dist/worker.js", import.meta.url))), { maxPending: n }) : null;
    const run = async cs => {
      if (!pool) return sequential(cs);
      const computed = [];
      for (let i = 0; i < cs.length; i += n) {
        computed.push(...await Promise.all(cs.slice(i, i+n).map(c => pool.ripsPersistence(c, options))));
      }
      return computed;
    };
    try {
      await run(clouds.slice(0,24));
      const start = performance.now();
      const diagrams = await run(clouds);
      const ms = performance.now()-start;
      assert.deepEqual(diagrams, expected);
      results[n || "main"].push(ms);
    } finally {
      pool?.terminate();
    }
  }
}
console.log(JSON.stringify({ workers: counts, availableParallelism: availableParallelism(),
  jobs: clouds.length, pointsPerJob: clouds[0].length, ms: results }, null, 2));
