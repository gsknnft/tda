// Timings for the README table: `pnpm run build && node scripts/readme-bench.mjs`. Each workload
// runs in its own process (one warm-up, then the median of five) and reports that process's peak
// resident memory, which includes the Node runtime (about 45 MB on its own).
import { execFileSync } from "node:child_process";

const dist = new URL("../dist/index.js", import.meta.url).href;
const prelude = `let s = 7; const r = () => ((s = (s * 16807) % 2147483647) / 2147483647);`;
const grid = (side) => `const tris = []; for (let i = 0; i < ${side} - 1; i++) for (let j = 0; j < ${side} - 1; j++) { const a = i * ${side} + j; tris.push([a, a + 1, a + ${side} + 1], [a, a + ${side} + 1, a + ${side}]); }`;
const workloads = [
  ["Rips H1, 1,000 points in 2-D", `const x = Array.from({ length: 1000 }, () => [r(), r()]);`, `t.ripsPersistence(x, { maxDim: 1 })`],
  ["Rips H2, 400 points in a cube (edge collapse)", `const x = Array.from({ length: 400 }, () => [r(), r(), r()]);`, `t.ripsPersistence(x, { maxDim: 2 })`],
  ["Planar alpha, 1,024 points", `const x = Array.from({ length: 1024 }, () => [r(), r()]);`, `t.alphaPersistence2d(x)`],
  ["Planar alpha, 16,384 points", `const x = Array.from({ length: 16384 }, () => [r(), r()]);`, `t.alphaPersistence2d(x)`],
  ["Image, 512 × 512 noise", `const x = Array.from({ length: 512 }, () => Array.from({ length: 512 }, () => Math.floor(256 * r())));`, `t.cubicalPersistence(x)`],
  ["Volume, 64³ noise", `const x = { width: 64, height: 64, depth: 64, data: Float64Array.from({ length: 64 ** 3 }, () => Math.floor(256 * r())) };`, `t.cubicalPersistence3d(x)`],
  ["Mesh, 256 × 256 vertices, lower star", `${grid(256)} const v = Float64Array.from({ length: 256 * 256 }, () => r());`, `t.lowerStarPersistence(v, tris)`],
  ["Graph, 10,000 nodes, 200,000 edges, flag", `const e = []; for (let u = 0; u < 10000; u++) for (let k = 0; k < 20; k++) { const v = Math.floor(r() * 10000); if (v !== u) e.push([u, v, r()]); }`, `t.graphPersistence(10000, e, { triangles: "flag" })`],
  ["Persistence image, 12,000 bars, 8-bit", `const b = Array.from({ length: 12000 }, () => { const birth = Math.floor(200 * r()); return { birth, death: birth + 1 + Math.floor(55 * r()) }; });`, `t.persistenceImage(b, { birthRange: [0, 255], persistenceRange: [0, 255], width: 32, height: 32, sigma: 4 })`],
  ["Wasserstein, two 660-bar diagrams", `const d = () => Array.from({ length: 660 }, () => { const birth = r(); return { dim: 1, birth, death: birth + r() * 0.3 }; }); const a = d(), b = d();`, `t.wasserstein(a, b)`],
];
const rows = [];
for (const [name, setup, call] of workloads) {
  const code = `import * as t from ${JSON.stringify(dist)}; ${prelude} ${setup}
${call}; const times = []; for (let i = 0; i < 5; i++) { const t0 = performance.now(); ${call}; times.push(performance.now() - t0); }
times.sort((a, b) => a - b); console.log(JSON.stringify({ ms: times[2], rss: process.resourceUsage().maxRSS / 1024 }));`;
  const out = JSON.parse(execFileSync(process.execPath, ["--input-type=module", "-e", code], { encoding: "utf8", maxBuffer: 1 << 24 }).trim().split("\n").pop());
  rows.push([name, out.ms, out.rss]);
  console.error(`${name}: ${out.ms.toFixed(1)} ms, ${out.rss.toFixed(0)} MB`);
}
const ms = (v) => (v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString("en"));
console.log("| Workload | Median | Peak memory |\n| --- | ---: | ---: |");
for (const [name, t, m] of rows) console.log(`| ${name} | ${ms(t)} ms | ${Math.round(m)} MB |`);
console.log(`\nNode ${process.version}, ${process.platform}; median of five after one warm-up.`);
