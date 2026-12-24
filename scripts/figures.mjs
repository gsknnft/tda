// Regenerates the README figures from real library output: `pnpm run build && node scripts/figures.mjs`.
// Writes docs/figures/shape-check.svg and docs/figures/mesh-cycle.svg (self-contained, no external refs).
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { compareImages, lowerStarPersistence } from "../dist/index.js";
import { blockAverage, dumbbell } from "../studio/lab-samples.js";

const out = new URL("../docs/figures/", import.meta.url);
mkdirSync(out, { recursive: true });

// ---- minimal grayscale PNG ----
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => { let c = ~0; for (const b of buf) c = crcTable[(c ^ b) & 255] ^ (c >>> 8); return ~c >>> 0; };
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const sum = Buffer.alloc(4); sum.writeUInt32BE(crc(body));
  return Buffer.concat([len, body, sum]);
}
function png({ width, height, data }) {
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++)
    raw[y * (width + 1) + 1 + x] = Math.max(0, Math.min(255, Math.round(data[y * width + x])));
  const head = Buffer.alloc(13);
  head.writeUInt32BE(width, 0); head.writeUInt32BE(height, 4); head[8] = 8; head[9] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]).toString("base64");
}
const font = `font-family="ui-sans-serif,system-ui,Segoe UI,Helvetica,Arial,sans-serif"`;

// ---- Shape Check: the thin bridge ----
{
  const original = dumbbell(32), copy = blockAverage(original, 4);
  const result = compareImages(original, copy);
  const gained = result.features.find(f => f.status === "gained");
  if (!gained) throw new Error("the bridge example no longer gains a component");
  const scale = 8, side = 32 * scale, gap = 48, top = 64, left = 24;
  const x0 = left, x1 = left + side + gap;
  const mx = x1 + (gained.b.deathX + 0.5) * scale, my = top + (gained.b.deathY + 0.5) * scale;
  const img = (x, grid) => `<image x="${x}" y="${top}" width="${side}" height="${side}" style="image-rendering:pixelated" href="data:image/png;base64,${png(grid)}"/>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${x1 + side + left} ${top + side + 78}" width="${x1 + side + left}" ${font}>
<rect width="100%" height="100%" fill="#fff"/>
<text x="${left}" y="28" font-size="17" font-weight="600" fill="#111">compareImages: did the copy keep the shapes?</text>
<text x="${x0}" y="${top - 10}" font-size="13" fill="#333">Original: one shape (a 1-pixel bridge)</text>
<text x="${x1}" y="${top - 10}" font-size="13" fill="#333">Copy after 4 × 4 block averaging</text>
${img(x0, original)}${img(x1, copy)}
<rect x="${x0}" y="${top}" width="${side}" height="${side}" fill="none" stroke="#bbb"/>
<rect x="${x1}" y="${top}" width="${side}" height="${side}" fill="none" stroke="#bbb"/>
<circle cx="${mx}" cy="${my}" r="15" fill="none" stroke="#e0115f" stroke-width="3"/>
<text x="${left}" y="${top + side + 40}" font-size="14" fill="#111"><tspan font-weight="600" fill="#e0115f">1 gained component</tspan>, kept apart until it merges at pixel (${gained.b.deathX}, ${gained.b.deathY}):</text>
<text x="${left}" y="${top + side + 62}" font-size="14" fill="#111">the faded bridge, so one disk now stands alone. Distance ${result.summary.find(s => s.dim === 0).distance.toFixed(1)}; topologyChanged: ${result.topologyChanged}.</text>
</svg>
`;
  writeFileSync(new URL("shape-check.svg", out), svg);
  console.log("shape-check.svg", gained.b);
}

// ---- A terrain mesh and the representative cycle of its moat ----
{
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const N = 34, xs = [], ys = [], h = [];
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    const jitter = i === 0 || j === 0 || i === N - 1 || j === N - 1 ? 0 : 0.32;
    const x = (j + (rand() - 0.5) * jitter) / (N - 1), y = (i + (rand() - 0.5) * jitter) / (N - 1);
    const r = Math.hypot(x - 0.5, y - 0.52), a = Math.atan2(y - 0.52, x - 0.5);
    // A central hill inside a ring-shaped valley on a plateau; the valley is shallowest at one pass.
    const hill = 1.3 * Math.exp(-((r / 0.11) ** 2));
    const da = Math.atan2(Math.sin(a - 2.2), Math.cos(a - 2.2));
    const valley = -(0.75 - 0.35 * Math.exp(-(da * da) / 0.25)) * Math.exp(-(((r - 0.3) / 0.07) ** 2));
    xs.push(x); ys.push(y); h.push(1 + hill + valley + 0.06 * Math.sin(17 * x + 3) * Math.cos(13 * y) + 0.03 * rand());
  }
  const tris = [];
  for (let i = 0; i < N - 1; i++) for (let j = 0; j < N - 1; j++) {
    const a = i * N + j;
    if ((i + j) % 2) tris.push([a, a + 1, a + N + 1], [a, a + N + 1, a + N]);
    else tris.push([a, a + 1, a + N], [a + 1, a + N + 1, a + N]);
  }
  const { pairs } = lowerStarPersistence(h, tris, { representatives: true });
  const loop = pairs.filter(p => p.dim === 1 && p.death < Infinity).sort((p, q) => (q.death - q.birth) - (p.death - p.birth))[0];
  const minH = Math.min(...h), maxH = Math.max(...h);
  const stops = [[0, [32, 54, 112]], [0.3, [33, 145, 140]], [0.55, [148, 201, 90]], [0.8, [233, 196, 106]], [1, [250, 244, 232]]];
  const color = (t) => {
    for (let k = 1; k < stops.length; k++) if (t <= stops[k][0]) {
      const [t0, c0] = stops[k - 1], [t1, c1] = stops[k], f = (t - t0) / (t1 - t0);
      return `rgb(${c0.map((c, i) => Math.round(c + f * (c1[i] - c))).join(",")})`;
    }
    return "rgb(250,244,232)";
  };
  const S = 420, left = 24, top = 58, P = (i) => [left + xs[i] * S, top + ys[i] * S];
  // One path per color band keeps the file small.
  const bands = new Map();
  for (const t of tris) {
    const mean = (h[t[0]] + h[t[1]] + h[t[2]]) / 3, band = Math.round(((mean - minH) / (maxH - minH)) * 40);
    const d = "M" + t.map(i => P(i).map(v => v.toFixed(1)).join(",")).join("L") + "Z";
    bands.set(band, (bands.get(band) ?? "") + d);
  }
  const poly = [...bands].map(([band, d]) => { const c = color(band / 40); return `<path d="${d}" fill="${c}" stroke="${c}" stroke-width="0.6" stroke-linejoin="round"/>`; }).join("");
  const wire = "";
  const cycle = loop.cycle.map(([u, v]) => { const [a, b] = [P(u), P(v)]; return `<line x1="${a[0].toFixed(1)}" y1="${a[1].toFixed(1)}" x2="${b[0].toFixed(1)}" y2="${b[1].toFixed(1)}"/>`; }).join("");
  const [bu, bv] = loop.birthSimplex.map(P);
  const pass = [(bu[0] + bv[0]) / 2, (bu[1] + bv[1]) / 2];
  const summit = loop.deathSimplex.map(P).reduce((s, p) => [s[0] + p[0] / 3, s[1] + p[1] / 3], [0, 0]);
  const tx = left + S + 28;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${tx + 300} ${top + S + 30}" width="${tx + 300}" ${font}>
<rect width="100%" height="100%" fill="#fff"/>
<text x="${left}" y="30" font-size="17" font-weight="600" fill="#111">lowerStarPersistence: the loop, not just its interval</text>
${poly}${wire}
<g stroke="#e0115f" stroke-width="3.2" stroke-linecap="round">${cycle}</g>
<circle cx="${pass[0].toFixed(1)}" cy="${pass[1].toFixed(1)}" r="9" fill="#fff" stroke="#111" stroke-width="2.5"/>
<path d="M${summit[0].toFixed(1)},${(summit[1] - 10).toFixed(1)} l9,15 h-18 z" fill="#fff" stroke="#111" stroke-width="2.5"/>
<text x="${tx}" y="${top + 16}" font-size="14" fill="#111">A synthetic terrain mesh: ${xs.length.toLocaleString("en")} vertices,</text>
<text x="${tx}" y="${top + 36}" font-size="14" fill="#111">${tris.length.toLocaleString("en")} triangles, height as color.</text>
<line x1="${tx}" y1="${top + 72}" x2="${tx + 26}" y2="${top + 72}" stroke="#e0115f" stroke-width="3.2"/>
<text x="${tx + 36}" y="${top + 77}" font-size="14" fill="#111">representative cycle (${loop.cycle.length} edges):</text>
<text x="${tx + 36}" y="${top + 97}" font-size="14" fill="#111">a loop through the valley</text>
<circle cx="${tx + 13}" cy="${top + 128}" r="8" fill="#fff" stroke="#111" stroke-width="2.5"/>
<text x="${tx + 36}" y="${top + 133}" font-size="14" fill="#111">birth edge: the ring closes at the</text>
<text x="${tx + 36}" y="${top + 153}" font-size="14" fill="#111">valley's highest pass, height ${loop.birth.toFixed(2)}</text>
<path d="M${tx + 13},${top + 176} l9,15 h-18 z" fill="#fff" stroke="#111" stroke-width="2.5"/>
<text x="${tx + 36}" y="${top + 189}" font-size="14" fill="#111">death triangle: the summit fills</text>
<text x="${tx + 36}" y="${top + 209}" font-size="14" fill="#111">the loop at height ${loop.death.toFixed(2)}</text>
<text x="${tx}" y="${top + 252}" font-size="13" fill="#555">Every edge of the cycle is at or below</text>
<text x="${tx}" y="${top + 270}" font-size="13" fill="#555">the pass height; ${pairs.filter(p => p.dim === 1).length - 1} shorter loops from</text>
<text x="${tx}" y="${top + 288}" font-size="13" fill="#555">surface noise are not drawn.</text>
</svg>
`;
  writeFileSync(new URL("mesh-cycle.svg", out), svg);
  console.log("mesh-cycle.svg", { birth: loop.birth, death: loop.death, edges: loop.cycle.length, loops: pairs.filter(p => p.dim === 1).length, bytes: svg.length });
}
