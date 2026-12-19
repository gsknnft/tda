// Build first. Deterministic integer and continuous diagrams exercise both paths.
import { persistenceImage } from "../dist/index.js";
import { createHash } from "node:crypto";
const options = { birthRange: [0, 255], persistenceRange: [0, 255], sigma: 10 };
for (const integer of [true, false]) {
  let seed = 843;
  const rand = () =>
    (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 2 ** 32;
  const bars = Array.from({ length: 12000 }, () => {
    const b = rand() * 254,
      d = 1 + b + rand() * (254 - b);
    return {
      birth: integer ? Math.floor(b) : b,
      death: integer ? Math.floor(d) : d,
    };
  });
  const pixels = persistenceImage(bars, options);
  const timings = [];
  for (let k = 0; k < 9; k++) {
    const start = performance.now();
    persistenceImage(bars, options);
    timings.push(performance.now() - start);
  }
  console.log(
    integer ? "integer" : "continuous",
    timings.sort((a, b) => a - b)[4].toFixed(2),
    "ms median",
    createHash("sha256").update(pixels).digest("hex").slice(0, 16),
  );
}
