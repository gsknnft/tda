import type { Grid } from "../../src/index.js";
import { rng } from "../helpers.js";

/** Two dark disks (value 20) on white (255), joined by a horizontal bridge one pixel thick. */
export function dumbbell(size = 64): Grid {
  const data = new Float64Array(size * size).fill(255);
  const r = size / 8, cy = size / 2, left = size / 4, right = (3 * size) / 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const inDisk = Math.hypot(x + 0.5 - left, y + 0.5 - cy) <= r || Math.hypot(x + 0.5 - right, y + 0.5 - cy) <= r;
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
export function blockAverage(grid: Grid, k = 4): Grid {
  const { width, height } = grid;
  const data = new Float64Array(width * height);
  for (let by = 0; by < height; by += k) {
    for (let bx = 0; bx < width; bx += k) {
      let sum = 0, count = 0;
      for (let y = by; y < Math.min(by + k, height); y++) for (let x = bx; x < Math.min(bx + k, width); x++) { sum += grid.data[y * width + x]; count++; }
      for (let y = by; y < Math.min(by + k, height); y++) for (let x = bx; x < Math.min(bx + k, width); x++) data[y * width + x] = sum / count;
    }
  }
  return { width, height, data };
}

/** A dark ring (value 20, four pixels thick) on white: one enclosed gap. */
export function ring(size = 64): Grid {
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

/** Independent uniform noise of the given amplitude on every pixel. */
export function withNoise(grid: Grid, amplitude: number, seed = 1): Grid {
  const r = rng(seed);
  return { ...grid, data: Float64Array.from(grid.data, v => v + amplitude * (2 * r() - 1)) };
}
