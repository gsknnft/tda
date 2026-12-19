// Collapse-resistant H2 lane. Build first and run each build in a fresh process.
// Usage: node scripts/bench-rips-sphere.mjs [dist/index.js] [point count] [--compact]
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
const [, , entry = "dist/index.js", count = "250"] = process.argv;
const n = Number(count);
if (!Number.isSafeInteger(n) || n < 4) throw new Error("Expected at least four points");
const { ripsPersistence } = await import(pathToFileURL(resolve(entry)));
const angle = Math.PI * (3 - Math.sqrt(5));
const points = Array.from({ length: n }, (_, i) => {
  const z = 1 - 2 * (i + 0.5) / n, r = Math.sqrt(1-z*z);
  return [r*Math.cos(i*angle), r*Math.sin(i*angle), z];
});
const start = performance.now();
const compactCofaceKeys = process.argv.includes("--compact");
const result = ripsPersistence(points, { maxDim: 2, compactCofaceKeys });
console.log(JSON.stringify({ n, compactCofaceKeys, ms: performance.now()-start, peakRssMiB: process.resourceUsage().maxRSS / 1024,
  columns: result.stats.columns, apparentPairs: result.stats.apparentPairs,
  digest: createHash("sha256").update(JSON.stringify(result)).digest("hex").slice(0, 16) }));
