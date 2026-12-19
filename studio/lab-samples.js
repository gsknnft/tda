// Generated sample pairs for Shape check, also the library's test fixtures
// (tests/fixtures/images.ts re-exports these).

/** A seeded uniform generator in [0, 1). */
export function rng(seed = 1) {
  let s = seed >>> 0 || 1;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32;
}

/** Two dark disks (value 20) on white (255), joined by a horizontal bridge one pixel thick. */
export function dumbbell(size = 64) {
  const data = new Float64Array(size * size).fill(255);
  const r = size / 8, cy = size / 2, left = size / 4, right = (3 * size) / 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const inDisk =
        Math.hypot(x + 0.5 - left, y + 0.5 - cy) <= r ||
        Math.hypot(x + 0.5 - right, y + 0.5 - cy) <= r;
      const onBridge = y === cy && x >= left && x <= right;
      if (inDisk || onBridge) data[y * size + x] = 20;
    }
  }
  return { width: size, height: size, data };
}

/**
 * A lossy copy: every k x k block replaced by its mean, as heavy compression or a downscale
 * and upscale does. A line one pixel thick becomes a faint band, (k - 1) / k white.
 */
export function blockAverage(grid, k = 4) {
  const { width, height } = grid;
  const data = new Float64Array(width * height);
  for (let by = 0; by < height; by += k) {
    for (let bx = 0; bx < width; bx += k) {
      const ys = Math.min(by + k, height), xs = Math.min(bx + k, width);
      let sum = 0, count = 0;
      for (let y = by; y < ys; y++) for (let x = bx; x < xs; x++) { sum += grid.data[y * width + x]; count++; }
      for (let y = by; y < ys; y++) for (let x = bx; x < xs; x++) data[y * width + x] = sum / count;
    }
  }
  return { width, height, data };
}

/** A dark ring (value 20, four pixels thick) on white: one enclosed gap. */
export function ring(size = 64) {
  const data = new Float64Array(size * size).fill(255);
  const c = size / 2, outer = size * 0.35, inner = outer - 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const d = Math.hypot(x + 0.5 - c, y + 0.5 - c);
      if (d <= outer && d > inner) data[y * size + x] = 20;
    }
  }
  return { width: size, height: size, data };
}

/** Independent uniform noise of the given amplitude on every pixel, clamped to 0-255. */
export function withNoise(grid, amplitude, seed = 1) {
  const r = rng(seed);
  return {
    ...grid,
    data: Float64Array.from(grid.data, (v) => Math.min(255, Math.max(0, v + amplitude * (2 * r() - 1)))),
  };
}

/** The two built-in pairs: one where the shapes change, one where only the pixels do. */
export const labSamples = {
  bridge: {
    title: "Thin bridge, lossy copy",
    note: "Two dark disks joined by a one-pixel bridge; the copy averages every 4 × 4 block, as heavy compression or a downscale does. The bridge washes out, so one disk stands apart.",
    make: () => { const original = dumbbell(96); return { original, copy: blockAverage(original, 4) }; },
  },
  ring: {
    title: "Ring with noise",
    note: "A dark ring, and a copy with ±6 of noise on every pixel (clamped at white). Thousands of pixels differ; the shapes do not.",
    make: () => { const original = ring(96); return { original, copy: withNoise(original, 6, 7) }; },
  },
};
