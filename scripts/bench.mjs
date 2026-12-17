// Timing on random points in the unit square / cube. Run after building: node scripts/bench.mjs
import { cubicalPersistence, ripsPersistence } from "../dist/index.js";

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
const h2Only = process.argv.includes("--h2");
const ripsOnly = process.argv.includes("--rips");
for (const c of cases) {
  const pts = Array.from({ length: c.n }, () => Array.from({ length: c.dims }, r));
  // Draw all preceding inputs so this case uses the full benchmark's seed sequence.
  if (h2Only || ripsOnly) {
    if (h2Only && c.maxDim !== 2) continue;
    const times = [];
    for (let run = 0; run < 3; run++) {
      const start = performance.now();
      ripsPersistence(pts, { maxDim: c.maxDim });
      times.push(performance.now() - start);
    }
    console.log(`H${c.maxDim} n=${c.n}: ${times.map(Math.round).join(", ")} ms | best ${Math.min(...times).toFixed(0)} ms | process peak RSS ${Math.round(process.resourceUsage().maxRSS / 1024)} MiB`);
    continue;
  }
  const t0 = performance.now();
  const res = ripsPersistence(pts, { maxDim: c.maxDim });
  const ms = performance.now() - t0;
  const by = [0, 1, 2].map((d) => res.pairs.filter((p) => p.dim === d).length);
  const apparent = res.stats.columns.map((col, i) => `${Math.round((100 * res.stats.apparentPairs[i]) / Math.max(1, col))}%`);
  console.log(`n=${c.n} ${c.dims}-D H0..H${c.maxDim}: ${ms.toFixed(0)} ms | bars ${by.join("/")} | edges ${res.stats.edges} | columns ${res.stats.columns.join("/")} (apparent ${apparent.join("/")})`);
}

// Cubical: white noise (worst case, most bars) and a smooth heightmap with a little noise.
for (const size of h2Only || ripsOnly ? [] : [256, 512, 1024, 2048]) {
  for (const kind of ["noise", "terrain"]) {
    const data = new Float64Array(size * size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      data[y * size + x] = kind === "noise" ? r() : Math.sin(x / 37) * Math.cos(y / 53) + 0.05 * r();
    }
    for (const connectivity of [4, 8]) {
      const t0 = performance.now();
      const res = cubicalPersistence({ width: size, height: size, data }, { connectivity });
      const ms = performance.now() - t0;
      const h1 = res.bars.dim.reduce((a, d) => a + d, 0);
      const t1 = performance.now();
      const big = cubicalPersistence({ width: size, height: size, data }, { connectivity, minPersistence: 0.1 });
      const ms2 = performance.now() - t1;
      console.log(`cubical ${size}x${size} ${kind} c${connectivity}: ${ms.toFixed(0)} ms | bars ${res.bars.length - h1}/${h1} | minPersistence 0.1: ${ms2.toFixed(0)} ms, ${big.bars.length} bars`);
    }
  }
}
