// Timing on random points in the unit square / cube. Run after building: node scripts/bench.mjs
import { ripsPersistence } from "../dist/index.js";

let seed = 12345;
const r = () => {
  seed |= 0; seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

const cases = [
  { n: 300, dims: 2, maxDim: 1 },
  { n: 1000, dims: 2, maxDim: 1 },
  { n: 2000, dims: 3, maxDim: 1 },
  { n: 100, dims: 3, maxDim: 2 },
  { n: 200, dims: 3, maxDim: 2 },
];
for (const c of cases) {
  const pts = Array.from({ length: c.n }, () => Array.from({ length: c.dims }, r));
  const t0 = performance.now();
  const res = ripsPersistence(pts, { maxDim: c.maxDim });
  const ms = performance.now() - t0;
  const by = [0, 1, 2].map((d) => res.pairs.filter((p) => p.dim === d).length);
  const apparent = res.stats.columns.map((col, i) => `${Math.round((100 * res.stats.apparentPairs[i]) / Math.max(1, col))}%`);
  console.log(`n=${c.n} ${c.dims}-D H0..H${c.maxDim}: ${ms.toFixed(0)} ms | bars ${by.join("/")} | edges ${res.stats.edges} | columns ${res.stats.columns.join("/")} (apparent ${apparent.join("/")})`);
}
