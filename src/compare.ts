import { validatePair } from "./diagram.js";
import { cubicalPersistence, type CubicalOptions, type CubicalPair, type Grid } from "./cubical.js";
import { wassersteinMatching } from "./matching.js";
import type { PersistencePair } from "./rips.js";

/** Where a feature sits: pixel coordinates, and the same point as a fraction of the image size. */
export interface FeaturePlace {
  birth: number;
  death: number;
  /** Pixel whose value is the birth (an H0 minimum; for H1, the pixel that closes the loop). */
  birthX: number;
  birthY: number;
  /** Pixel whose value is the death (an H0 merge saddle; for H1, the last pixel to fill the hole); -1 if it never dies. */
  deathX: number;
  deathY: number;
  /** The marker for the feature, as fractions of width and height: the death pixel, or the birth pixel if it never dies. */
  u: number;
  v: number;
}

export interface FeatureChange {
  /** 0: a dark region (component of the sublevel set); 1: an enclosed brighter gap (hole). */
  dim: number;
  /** kept: present in both; lost: only in the original; gained: only in the copy. */
  status: "kept" | "lost" | "gained";
  /** The feature in the original (absent when gained). */
  a?: FeaturePlace;
  /** The feature in the copy (absent when lost). */
  b?: FeaturePlace;
  /** L-infinity change of (birth, death); for lost or gained, its distance to the diagonal (half its lifetime). */
  shift: number;
}

export interface ImageComparisonOptions extends Pick<CubicalOptions, "connectivity"> {
  /** Alias for noiseFloor. If both are supplied they must agree. */
  minPersistence?: number;
  /**
   * Features living this long or less are ignored as noise, in the images' value units.
   * Default: 5% of the combined value range of both images.
   */
  noiseFloor?: number;
  /**
   * A kept feature whose birth or death moved by more than this counts as moved. Default: the noise floor.
   * The bar that never dies (the darkest value) is never counted as moved: it marks a pixel value, not a shape.
   */
  tolerance?: number;
  /** Wasserstein order for the matching. Default 2. */
  p?: number;
}

export interface ImageComparison {
  /** Every feature above the noise floor, matched across the two images, longest-lived first. */
  features: FeatureChange[];
  /** Per dimension: p-Wasserstein distance of the floored diagrams, and the counts. */
  summary: { dim: number; distance: number; kept: number; lost: number; gained: number; moved: number }[];
  /** True when a feature was lost or gained, or a kept one moved beyond the tolerance. */
  topologyChanged: boolean;
  noiseFloor: number;
  tolerance: number;
  a: { width: number; height: number };
  b: { width: number; height: number };
}

const toGrid = (input: Grid | ArrayLike<ArrayLike<number>>): Grid => {
  if ("width" in input && "height" in input && "data" in input) return input as Grid;
  const rows = input as ArrayLike<ArrayLike<number>>;
  const height = rows.length, width = height ? rows[0].length : 0;
  const data = new Float64Array(width * height);
  for (let y = 0; y < height; y++) {
    if (rows[y].length !== width) throw new Error("rows must all have the same length");
    for (let x = 0; x < width; x++) data[y * width + x] = rows[y][x];
  }
  return { width, height, data };
};

const range = (g: Grid) => {
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < g.data.length; i++) {
    const v = g.data[i];
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  return [lo, hi] as const;
};

const place = (p: CubicalPair, width: number, height: number): FeaturePlace => {
  const bx = p.birthAt % width, by = Math.floor(p.birthAt / width);
  const dx = p.deathAt < 0 ? -1 : p.deathAt % width, dy = p.deathAt < 0 ? -1 : Math.floor(p.deathAt / width);
  const [mx, my] = p.deathAt < 0 ? [bx, by] : [dx, dy];
  return {
    birth: p.birth, death: p.death, birthX: bx, birthY: by, deathX: dx, deathY: dy,
    u: (mx + 0.5) / width, v: (my + 0.5) / height,
  };
};

/**
 * Compare the topology of two images: an original and a compressed, resized, segmented or
 * edited copy. Both are filtered by value (dark first, as in cubicalPersistence), the bars
 * above the noise floor are matched by an optimal Wasserstein matching, and each feature is
 * reported as kept, lost or gained, with where it sits in each image. The images may differ in
 * size; places are also given as fractions of the image so they can be overlaid.
 *
 * A lost H0 feature is a dark region that no longer stands apart (a gap closed, or the region
 * faded into its surroundings); a gained one is a region split off (a thin dark connection
 * broken). A lost H1 feature is an enclosure that opened or disappeared.
 */
export function compareImages(
  original: Grid | ArrayLike<ArrayLike<number>>,
  copy: Grid | ArrayLike<ArrayLike<number>>,
  options: ImageComparisonOptions = {},
): ImageComparison {
  const A = toGrid(original), B = toGrid(copy);
  const [loA, hiA] = range(A), [loB, hiB] = range(B);
  const span = Math.max(hiA, hiB) - Math.min(loA, loB);
  if (options.noiseFloor !== undefined && options.minPersistence !== undefined && options.noiseFloor !== options.minPersistence)
    throw new Error("noiseFloor and minPersistence must agree");
  const noiseFloor = options.noiseFloor ?? options.minPersistence ?? (Number.isFinite(span) ? 0.05 * span : 0);
  if (typeof noiseFloor !== "number" || !(noiseFloor >= 0)) throw new Error("noiseFloor or minPersistence must be a non-negative number");
  const tolerance = options.tolerance ?? noiseFloor;
  if (!(tolerance >= 0)) throw new Error("tolerance must be a non-negative number");
  const p = options.p ?? 2;
  const cubical: CubicalOptions = { connectivity: options.connectivity, minPersistence: noiseFloor };
  const pa = cubicalPersistence(A, cubical).pairs, pb = cubicalPersistence(B, cubical).pairs;

  const features: FeatureChange[] = [];
  const summary: ImageComparison["summary"] = [];
  for (const dim of [0, 1]) {
    const da = pa.filter(x => x.dim === dim), db = pb.filter(x => x.dim === dim);
    const { distance, matches } = wassersteinMatching(da, db, p);
    let kept = 0, lost = 0, gained = 0, moved = 0;
    for (const m of matches) {
      if (m.a >= 0 && m.b >= 0) {
        kept++;
        if (m.cost > tolerance && Number.isFinite(da[m.a].death)) moved++;
        features.push({ dim, status: "kept", a: place(da[m.a], A.width, A.height), b: place(db[m.b], B.width, B.height), shift: m.cost });
      } else if (m.a >= 0) {
        lost++;
        features.push({ dim, status: "lost", a: place(da[m.a], A.width, A.height), shift: m.cost });
      } else {
        gained++;
        features.push({ dim, status: "gained", b: place(db[m.b], B.width, B.height), shift: m.cost });
      }
    }
    summary.push({ dim, distance, kept, lost, gained, moved });
  }
  const life = (f: FeatureChange) => Math.max(...[f.a, f.b].filter(Boolean).map(x => x!.death - x!.birth));
  features.sort((x, y) => life(y) - life(x) || x.dim - y.dim);
  return {
    features, summary, noiseFloor, tolerance,
    topologyChanged: summary.some(s => s.lost || s.gained || s.moved),
    a: { width: A.width, height: A.height }, b: { width: B.width, height: B.height },
  };
}

// ---- Portable export. Python reads both without this package:
//   pandas.read_csv(path)            "inf" parses as float infinity
//   json.load(f)["pairs"]            death null means infinity

/** A diagram as JSON-safe data: death null for an essential bar (JSON has no Infinity). */
export interface PortableDiagram {
  format: "tda-diagram";
  version: 1;
  /** [dim, birth, death | null], plus [birthAt, deathAt] pixel indices when the bars carry them. */
  pairs: (readonly [number, number, number | null] | readonly [number, number, number | null, number, number])[];
}

/** Encode a diagram (Rips or cubical pairs) for JSON.stringify, Python or storage. */
export function diagramToJSON(pairs: readonly PersistencePair[]): PortableDiagram {
  return {
    format: "tda-diagram",
    version: 1,
    pairs: pairs.map(p => {
      validatePair(p);
      const death = p.death === Infinity ? null : p.death;
      const c = p as Partial<CubicalPair>;
      return c.birthAt !== undefined && c.deathAt !== undefined
        ? [p.dim, p.birth, death, c.birthAt, c.deathAt] as const
        : [p.dim, p.birth, death] as const;
    }),
  };
}

/** Decode diagramToJSON's output (also after a JSON round trip). */
export function diagramFromJSON(value: unknown): PersistencePair[] {
  const doc = value as Partial<PortableDiagram>;
  if (!doc || doc.format !== "tda-diagram" || doc.version !== 1 || !Array.isArray(doc.pairs))
    throw new Error("not a tda-diagram version 1 document");
  return doc.pairs.map((row, i) => {
    const [dim, birth, death] = row;
    if (!Number.isInteger(dim) || dim < 0 || typeof birth !== "number" || !Number.isFinite(birth) ||
        (death !== null && (typeof death !== "number" || !(death >= birth))))
      throw new Error(`invalid pair at ${i}`);
    const pair: PersistencePair = { dim, birth, death: death ?? Infinity };
    if (row.length === 5) Object.assign(pair, { birthAt: row[3], deathAt: row[4] });
    return pair;
  });
}

const num = (x: number) => (x === Infinity ? "inf" : x === -Infinity ? "-inf" : String(x));

/** One bar per row: dim,birth,death (and birth_at,death_at for cubical bars). Infinity is "inf". */
export function diagramToCSV(pairs: readonly PersistencePair[]): string {
  const located = pairs.length > 0 && pairs.every(p => (p as Partial<CubicalPair>).birthAt !== undefined);
  const lines = [located ? "dim,birth,death,birth_at,death_at" : "dim,birth,death"];
  for (const p of pairs) {
    validatePair(p);
    const c = p as CubicalPair;
    lines.push(located ? `${p.dim},${num(p.birth)},${num(p.death)},${c.birthAt},${c.deathAt}` : `${p.dim},${num(p.birth)},${num(p.death)}`);
  }
  return lines.join("\n") + "\n";
}

/** One feature per row, for a spreadsheet or pandas; empty cells where a side is absent. */
export function comparisonToCSV(comparison: ImageComparison): string {
  const side = (f?: FeaturePlace) => f
    ? [num(f.birth), num(f.death), f.birthX, f.birthY, f.deathX, f.deathY, f.u.toFixed(6), f.v.toFixed(6)].join(",")
    : ",,,,,,,";
  const lines = ["dim,status,shift," +
    "a_birth,a_death,a_birth_x,a_birth_y,a_death_x,a_death_y,a_u,a_v," +
    "b_birth,b_death,b_birth_x,b_birth_y,b_death_x,b_death_y,b_u,b_v"];
  for (const f of comparison.features) lines.push(`${f.dim},${f.status},${num(f.shift)},${side(f.a)},${side(f.b)}`);
  return lines.join("\n") + "\n";
}
