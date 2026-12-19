import type { Bar } from "./diagram.js";

export interface PersistenceImageOptions {
  /** Fixed horizontal birth bounds in the input diagram's units. */
  birthRange: readonly [number, number];
  /** Fixed vertical lifetime bounds in the same units. */
  persistenceRange: readonly [number, number];
  /** Standard deviation of the isotropic Gaussian, in diagram units. */
  sigma: number;
  /** Columns, default 20. */
  width?: number;
  /** Rows, default 20. */
  height?: number;
  /**
   * How much each bar counts, from its lifetime l = death - birth:
   * - "lifetime" (default): l, so short noise bars fade out;
   * - "uniform": 1, every bar counts the same;
   * - { power: p }: l^p, e.g. p = 2 to favour long bars more strongly;
   * - { arctan: c, power?: p }: atan(c * l^p), grows like l for short bars but levels off at
   *   pi/2, so one huge bar cannot drown the rest (the persistence-weighted kernel weighting).
   */
  weight?: PersistenceWeight;
}

export type PersistenceWeight = "lifetime" | "uniform" | { power: number } | { arctan: number; power?: number };

function weighting(weight: PersistenceWeight = "lifetime"): (lifetime: number) => number {
  if (weight === "lifetime") return l => l;
  if (weight === "uniform") return () => 1;
  const positive = (value: unknown, name: string) => {
    if (typeof value !== "number" || !(value > 0) || !Number.isFinite(value))
      throw new Error(`weight ${name} must be finite and positive`);
    return value;
  };
  if (typeof weight === "object" && weight !== null && "arctan" in weight) {
    const c = positive(weight.arctan, "arctan"), p = weight.power === undefined ? 1 : positive(weight.power, "power");
    return l => Math.atan(c * l ** p);
  }
  if (typeof weight === "object" && weight !== null && "power" in weight) {
    const p = positive(weight.power, "power");
    return l => l ** p;
  }
  throw new Error('weight must be "lifetime", "uniform", { power } or { arctan, power? }');
}

function edges(range: readonly [number, number], count: number): Float64Array {
  const [lo, hi] = range;
  const span = hi - lo;
  if (!Number.isFinite(lo) || !Number.isFinite(hi) || !(span > 0) || !Number.isFinite(span))
    throw new Error("image bounds must be finite and increasing with finite span");
  const result = new Float64Array(count + 1);
  result[0] = lo;
  for (let i = 1; i <= count; i++) {
    result[i] = i === count ? hi : lo + span * (i / count);
    if (result[i] <= result[i - 1]) throw new Error("image grid is too fine for the supplied range");
  }
  return result;
}

// Integral of the standard normal density from 0 to z, for |z| <= 2.
// Factoring out the density gives a series with no alternating cancellation.
const invRootTau = 1 / Math.sqrt(2 * Math.PI);
function central(z: number): number {
  const z2 = z * z;
  let term = z, sum = z;
  for (let k = 3; k <= 63; k += 2) {
    term *= z2 / k;
    const next = sum + term;
    if (next === sum) break;
    sum = next;
  }
  return invRootTau * Math.exp(-0.5 * z2) * sum;
}

// Upper tail for positive z. Laplace's continued fraction for the Mills
// ratio avoids subtracting two CDF values rounded to 1 in the far tail.
function tail(z: number): number {
  if (z <= 2) return 0.5 - central(z);
  if (z > 39) return 0;
  // Convergence accelerates as z increases. Conservative depths keep the
  // two adjacent convergents within double precision in the shorter ranges.
  const depth = z >= 15 ? 14 : z >= 10 ? 18 : z >= 8 ? 22 : z >= 6 ? 28 :
    z >= 5 ? 36 : z >= 4 ? 48 : z >= 3 ? 72 : 96;
  let f = 0;
  for (let k = depth; k >= 1; k--) f = k / (z + f);
  return invRootTau * Math.exp(-0.5 * z * z) / (z + f);
}

function standardized(edge: number, center: number, sigma: number) {
  const offset = edge - center;
  return Number.isFinite(offset) ? offset / sigma : edge / sigma - center / sigma;
}

function axisMass(edges: Float64Array, center: number, sigma: number, out: Float64Array) {
  // Evaluate each shared boundary once. Near the mean retain the signed
  // integral from zero. Farther out retain the smaller tail probability.
  let left = standardized(edges[0], center, sigma);
  let a = Math.abs(left) <= 1 ? central(left) : tail(Math.abs(left));
  for (let i = 0; i < out.length; i++) {
    const right = standardized(edges[i + 1], center, sigma);
    const b = Math.abs(right) <= 1 ? central(right) : tail(Math.abs(right));
    let mass: number;
    if (right < -1) mass = b - a;
    else if (left > 1) mass = a - b;
    else mass = (right > 1 ? 0.5 - b : b) - (left < -1 ? a - 0.5 : a);
    out[i] = Math.max(0, mass);
    left = right;
    a = b;
  }
}

// An 8-bit filtration has at most 256 distinct centers per axis. Cache only
// those exact values, per call. Each axis retains at most 256 KiB of doubles.
function axisLookup(edges: Float64Array, sigma: number, count: number) {
  const size = edges.length - 1;
  const scratch = new Float64Array(size);
  const cache = count >= 64 && size <= 128 ? new Array<Float64Array | undefined>(256) : undefined;
  return (center: number) => {
    if (cache && Number.isInteger(center) && center >= 0 && center < 256) {
      const cached = cache[center];
      if (cached) return cached;
      const values = new Float64Array(size);
      axisMass(edges, center, sigma, values);
      cache[center] = values;
      return values;
    }
    axisMass(edges, center, sigma, scratch);
    return scratch;
  };
}

/**
 * Persistence image of a single dimension, lifetime-weighted unless `weight` says otherwise. Pixel (x,y)
 * lives at y * width + x, increasing from low birth and low persistence.
 * Essential and diagonal bars contribute nothing. Gaussian mass outside the
 * bounds is cropped. Use the same grid and sigma for every sample.
 */
export function persistenceImage(items: readonly Bar[], options: PersistenceImageOptions): Float64Array {
  const { width = 20, height = 20, sigma } = options;
  if (!(sigma > 0) || !Number.isFinite(sigma)) throw new Error("sigma must be finite and positive");
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > 2 ** 24)
    throw new Error("image dimensions must be positive integers with at most 2^24 pixels");
  const weigh = weighting(options.weight);
  const xs = edges(options.birthRange, width), ys = edges(options.persistenceRange, height);
  const birthMass = axisLookup(xs, sigma, items.length), lifetimeMass = axisLookup(ys, sigma, items.length);
  const pixels = new Float64Array(width * height);
  for (const { birth, death } of items) {
    if (!Number.isFinite(birth) || typeof death !== "number" || death < birth ||
        (death !== Infinity && !Number.isFinite(death - birth))) throw new Error("invalid persistence bar");
    if (death === Infinity || death === birth) continue;
    const lifetime = death - birth;
    const weight = weigh(lifetime);
    if (!Number.isFinite(weight)) throw new Error("bar weight is not finite");
    const dx = birthMass(birth), dy = lifetimeMass(lifetime);
    for (let y = 0; y < height; y++) {
      const scale = weight * dy[y];
      if (!scale) continue;
      for (let x = 0; x < width; x++) pixels[y * width + x] += scale * dx[x];
    }
  }
  for (const pixel of pixels) if (!Number.isFinite(pixel)) throw new Error("persistence image overflow");
  return pixels;
}
