// Shape check: the page's pure logic (no DOM), tested in tests/lab.test.js.

/** Largest side the page analyses; a larger image is scaled down, never up. */
export const MAX_SIDE = 320;

export function fitSize(width, height, max = MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * RGBA pixels to the grid compareImages filters, dark first.
 * brightness: luminance over white (dark ink is the shape); transparency: inverse alpha
 * (opaque is the shape, so a cutout's silhouette is the dark region).
 */
export function toGrid(rgba, width, height, mode = "brightness") {
  const data = new Uint8Array(width * height);
  for (let i = 0; i < data.length; i++) {
    const r = rgba[4 * i], g = rgba[4 * i + 1], b = rgba[4 * i + 2], a = rgba[4 * i + 3] / 255;
    data[i] = mode === "transparency"
      ? 255 - rgba[4 * i + 3]
      : Math.round((0.2126 * r + 0.7152 * g + 0.0722 * b) * a + 255 * (1 - a));
  }
  return { width, height, data };
}

/** Connectivity per mode: cutouts touch at corners, ink regions through sides. */
export const connectivityFor = (mode) => (mode === "transparency" ? 8 : 4);

const kind = (dim) => (dim === 0 ? "dark region" : "enclosed gap");

/** Status a reader cares about: kept features that moved past the tolerance are "moved". */
export function statusOf(feature, tolerance) {
  // The bar that never dies only tracks the darkest value; it cannot move as a shape.
  const finite = Number.isFinite(feature.a?.death);
  return feature.status === "kept" && finite && feature.shift > tolerance ? "moved" : feature.status;
}

/** The changed features in order, numbered, with what to draw on each side. */
export function changes(comparison) {
  const list = [];
  for (const f of comparison.features) {
    const status = statusOf(f, comparison.tolerance);
    if (status === "kept") continue;
    const side = f.a ?? f.b;
    list.push({
      n: list.length + 1,
      dim: f.dim,
      kind: kind(f.dim),
      status,
      shift: f.shift,
      a: f.a ?? null,
      b: f.b ?? null,
      life: side.death - side.birth,
    });
  }
  return list;
}

/** One sentence for the result. */
export function verdict(comparison) {
  const list = changes(comparison);
  const kept = comparison.features.length - list.length;
  if (!list.length)
    return `Shapes intact: all ${kept} feature${kept === 1 ? "" : "s"} above the noise floor kept.`;
  const count = (s) => list.filter((c) => c.status === s).length;
  const parts = [
    ["lost", count("lost")],
    ["gained", count("gained")],
    ["moved", count("moved")],
  ].filter(([, k]) => k).map(([s, k]) => `${k} ${s}`);
  return `Shapes changed: ${parts.join(", ")}; ${kept} kept.`;
}

/** Plain-language line per change, for the table and for screen readers. */
export function describe(change) {
  const at = (p) => `(${p.deathX >= 0 ? p.deathX : p.birthX}, ${p.deathX >= 0 ? p.deathY : p.birthY})`;
  const span = (p) => `${round(p.birth)}–${p.death === Infinity ? "∞" : round(p.death)}`;
  switch (change.status) {
    case "lost":
      return `A ${change.kind} in the original (${span(change.a)}) is gone in the copy; it sat at ${at(change.a)}.`;
    case "gained":
      return `A new ${change.kind} in the copy (${span(change.b)}) at ${at(change.b)}.`;
    default:
      return `A ${change.kind} moved by ${round(change.shift)}: ${span(change.a)} → ${span(change.b)}, at ${at(change.b)} in the copy.`;
  }
}

const round = (x) => (Math.abs(x - Math.round(x)) < 0.05 ? String(Math.round(x)) : x.toFixed(1));

/** Markers for one side ("a" original, "b" copy) in fractions of the image. */
export function markers(list, side) {
  return list.filter((c) => c[side]).map((c) => ({ n: c.n, status: c.status, u: c[side].u, v: c[side].v }));
}

/** The default noise floor compareImages uses: 5% of the value range of both images. */
export function defaultFloor(a, b) {
  let lo = Infinity, hi = -Infinity;
  for (const g of [a, b]) for (let i = 0; i < g.data.length; i++) {
    const v = g.data[i];
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return hi > lo ? 0.05 * (hi - lo) : 0;
}
