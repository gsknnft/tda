import { ripsPersistence } from "../dist/index.js";
import { createHash } from "node:crypto";
const pts = Array.from({ length: 1800 }, (_, i) => [
  Math.sin(i * 7),
  Math.cos(i * 3),
  i / 1800,
]);
const times = [];
let result;
for (let k = 0; k < 6; k++) {
  const start = performance.now();
  result = ripsPersistence(pts, { maxDim: 0 });
  if (k) times.push(performance.now() - start);
}
console.log(
  times.sort((a, b) => a - b)[2].toFixed(2),
  "ms median",
  process.resourceUsage().maxRSS,
  "KiB peak RSS",
  createHash("sha256")
    .update(JSON.stringify(result))
    .digest("hex")
    .slice(0, 16),
);
