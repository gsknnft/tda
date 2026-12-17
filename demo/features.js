// Fixed coordinates across views. The margin makes bars born at zero visible.
export const bounds = [-0.1, 1.1];

export function gridFeatures(bars, low, high) {
  const pairs = [[], []];
  for (let i = 0; i < bars.length; i++) {
    const birth = bars.birth[i], death = bars.death[i];
    if (Number.isFinite(death) && death > birth)
      pairs[bars.dim[i]].push({ birth: birth / 100, death: death / 100 });
  }
  return { pairs, transform: { method: "grid", low, high },
    note: "Full grid · levels scaled to 0–1. Moving the cutoff changes the slice above, not this diagram." };
}

export function signalFeatures(series, delay) {
  const min = Math.min(...series), max = Math.max(...series);
  const count = series.length - 3 * delay;
  const stride = Math.ceil(count / 128);
  const points = [];
  for (let i = 0; i < count; i += stride) {
    // Four coordinates in [0, 1/2] give a maximum Euclidean distance of 1.
    points.push(Array.from({ length: 4 }, (_, k) =>
      max === min ? 0 : (series[i + k * delay] - min) / (max - min) / 2));
  }
  return { points, transform: { method: "delay", min, max, stride, delay, dimension: 4 },
    note: points.length + " delay vectors · four samples per vector, delay " + delay + ", stride " + stride + ". Full series normalized by its range." };
}

export function cloudFeatures(points, semantic, synthetic) {
  if (semantic) {
    // Chord distance on the unit sphere, divided by its diameter.
    const normalized = points.map(row => {
      const max = row.reduce((m, x) => Math.max(m, Math.abs(x)), 0);
      const scaled = row.map(x => x / max);
      const norm = Math.sqrt(scaled.reduce((s, x) => s + x * x, 0));
      return scaled.map(x => x / norm / 2);
    });
    return { points: normalized, transform: { method: "half-chord" },
      note: "Unit-vector chord distances divided by two. Changing the cluster cut leaves the geometry unchanged." };
  }
  const axes = points[0].map((_, i) => points.map(p => p[i]));
  const origin = axes.map(a => Math.min(...a));
  const spans = axes.map((a, i) => Math.max(...a) - origin[i]);
  const divisor = synthetic ? Math.hypot(960, 640) : Math.hypot(...spans) || 1;
  return { points: points.map(p => p.map((v, i) => (v - origin[i]) / divisor)),
    transform: { method: "euclidean", divisor, origin },
    note: synthetic ? "Distances scaled by the canvas diagonal." : "Distances scaled by the bounding-box diagonal. Cluster cuts leave the diagram unchanged." };
}

export async function diagrams(source, worker) {
  if (source.pairs) return source.pairs;
  const result = await worker.ripsPersistence(source.points, { maxDim: 1 });
  const pairs = [[], []];
  for (const { dim, birth, death } of result.pairs)
    if (Number.isFinite(death) && death > birth) pairs[dim].push({ birth, death });
  return pairs;
}

export function imageOptions(size, sigma) {
  return { width: size, height: size, birthRange: bounds, persistenceRange: bounds, sigma };
}
