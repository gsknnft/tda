// Build first; run each build/case in a fresh Node process for peak RSS.
// Usage: node scripts/bench-wasserstein-memory.mjs [dist/index.js] [size] [dense|spread]
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const [, , entry = "dist/index.js", count = "750", kind = "dense"] = process.argv;
const n = Number(count);
if (!Number.isSafeInteger(n) || n < 1 || !["dense", "spread"].includes(kind)) {
  throw new Error("Expected a positive bar count and dense or spread");
}
const { wasserstein } = await import(pathToFileURL(resolve(entry)));
let seed = 36901;
const random = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const diagram = () => Array.from({ length: n }, () => {
  const birth = random() * (kind === "dense" ? 0.025 : 1);
  return { birth, death: birth + (kind === "dense" ? 1 + random() * 0.025 : random() * 0.3) };
});
const a = diagram(), b = diagram();
const start = performance.now();
const distance = wasserstein(a, b, 2);
console.log(JSON.stringify({ n, kind, distance, ms: performance.now() - start,
  peakRssMiB: process.resourceUsage().maxRSS / 1024, node: process.version }));
