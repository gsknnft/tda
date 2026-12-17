/** A metric between two points of equal dimension. */
export type Metric = (a: ArrayLike<number>, b: ArrayLike<number>) => number;

export const euclidean: Metric = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) {
    const d = a[i] - b[i];
    s += d * d;
  }
  return Math.sqrt(s);
};

export const manhattan: Metric = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]);
  return s;
};

export const chebyshev: Metric = (a, b) => {
  let s = 0;
  for (let i = 0; i < a.length; i++) s = Math.max(s, Math.abs(a[i] - b[i]));
  return s;
};

/** Distance between two angles on a circle of the given period (default 2π), in [0, period/2]. */
export function circularDistance(a: number, b: number, period = 2 * Math.PI): number {
  const d = Math.abs(a - b) % period;
  return Math.min(d, period - d);
}

/**
 * Symmetric distance matrix with a zero diagonal, stored as its strict upper triangle.
 * Construction validates every entry: finite, non-negative, symmetric.
 */
export class DistanceMatrix {
  readonly size: number;
  private readonly data: Float64Array;

  private constructor(size: number, data: Float64Array) {
    this.size = size;
    this.data = data;
  }

  private static index(n: number, i: number, j: number): number {
    return i * n - (i * (i + 1)) / 2 + (j - i - 1);
  }

  /** Pairwise distances of a point cloud. All points must share one dimension. */
  static fromPoints(points: ArrayLike<ArrayLike<number>>, metric: Metric = euclidean): DistanceMatrix {
    const n = points.length;
    if (n > 0) {
      const dim = points[0].length;
      if (dim === 0) throw new Error("points must have at least one coordinate");
      for (let i = 0; i < n; i++) {
        const p = points[i];
        if (p.length !== dim) throw new Error(`point ${i} has ${p.length} coordinates, expected ${dim}`);
        for (let k = 0; k < dim; k++) if (!Number.isFinite(p[k])) throw new Error(`point ${i} has a non-finite coordinate`);
      }
    }
    return DistanceMatrix.fromFunction(n, (i, j) => metric(points[i], points[j]));
  }

  /** From any distance function d(i, j), evaluated once per pair i < j. */
  static fromFunction(size: number, d: (i: number, j: number) => number): DistanceMatrix {
    if (!Number.isInteger(size) || size < 0) throw new Error("size must be a non-negative integer");
    const data = new Float64Array((size * (size - 1)) / 2);
    let k = 0;
    for (let i = 0; i < size; i++) {
      for (let j = i + 1; j < size; j++) {
        const v = d(i, j);
        if (!Number.isFinite(v) || v < 0) throw new Error(`distance(${i}, ${j}) = ${v} must be finite and non-negative`);
        data[k++] = v;
      }
    }
    return new DistanceMatrix(size, data);
  }

  /** From a full square matrix. Asymmetry beyond `tolerance` or a non-zero diagonal is an error. */
  static fromSquare(rows: ArrayLike<ArrayLike<number>>, tolerance = 1e-9): DistanceMatrix {
    const n = rows.length;
    for (let i = 0; i < n; i++) {
      if (rows[i].length !== n) throw new Error(`row ${i} has ${rows[i].length} entries, expected ${n}`);
      if (Math.abs(rows[i][i]) > tolerance) throw new Error(`diagonal entry ${i} is ${rows[i][i]}, expected 0`);
      for (let j = i + 1; j < n; j++) {
        if (Math.abs(rows[i][j] - rows[j][i]) > tolerance) throw new Error(`matrix is not symmetric at (${i}, ${j})`);
      }
    }
    return DistanceMatrix.fromFunction(n, (i, j) => rows[i][j]);
  }

  get(i: number, j: number): number {
    if (i === j) return 0;
    return i < j ? this.data[DistanceMatrix.index(this.size, i, j)] : this.data[DistanceMatrix.index(this.size, j, i)];
  }

  /** Largest pairwise distance (0 for fewer than two points). */
  diameter(): number {
    let m = 0;
    for (const v of this.data) if (v > m) m = v;
    return m;
  }

  /**
   * min over points of the distance to the farthest other point. At this scale the
   * Rips complex is a cone (contractible), so no homology in dimension >= 1 survives.
   */
  enclosingRadius(): number {
    const n = this.size;
    if (n < 2) return 0;
    let best = Infinity;
    for (let i = 0; i < n; i++) {
      let far = 0;
      for (let j = 0; j < n; j++) if (j !== i) far = Math.max(far, this.get(i, j));
      best = Math.min(best, far);
    }
    return best;
  }

  /** Distances among the given points only, in the given order. */
  subset(indices: ArrayLike<number>): DistanceMatrix {
    for (let k = 0; k < indices.length; k++) {
      const i = indices[k];
      if (!Number.isInteger(i) || i < 0 || i >= this.size) throw new Error(`index ${i} is out of range`);
    }
    return DistanceMatrix.fromFunction(indices.length, (a, b) => this.get(indices[a], indices[b]));
  }

  /** The full square matrix, for display or export. */
  toSquare(): number[][] {
    return Array.from({ length: this.size }, (_, i) => Array.from({ length: this.size }, (_, j) => this.get(i, j)));
  }
}

/** Arc distances between phases (radians): coupled oscillators that are in phase sit close. */
export function phaseDistances(phases: ArrayLike<number>, period = 2 * Math.PI): DistanceMatrix {
  for (let i = 0; i < phases.length; i++) if (!Number.isFinite(phases[i])) throw new Error(`phase ${i} is not finite`);
  return DistanceMatrix.fromFunction(phases.length, (i, j) => circularDistance(phases[i], phases[j], period));
}

/**
 * Correlation-style similarity in [-1, 1] to a distance: sqrt(2 (1 - s)), the Euclidean
 * distance between unit vectors whose dot product is s. Values outside [-1, 1] are an error.
 */
export function similarityToDistance(rows: ArrayLike<ArrayLike<number>>, tolerance = 1e-9): DistanceMatrix {
  const n = rows.length;
  return DistanceMatrix.fromFunction(n, (i, j) => {
    const s = rows[i][j];
    if (!(s >= -1 - tolerance && s <= 1 + tolerance)) throw new Error(`similarity(${i}, ${j}) = ${s} is outside [-1, 1]`);
    if (Math.abs(s - rows[j][i]) > tolerance) throw new Error(`similarity matrix is not symmetric at (${i}, ${j})`);
    return Math.sqrt(Math.max(0, 2 * (1 - Math.min(1, s))));
  });
}

/**
 * Distances between embedding vectors (text, image or any model embeddings), by direction
 * only: each vector is scaled to unit length, then compared by Euclidean (chord) distance,
 * sqrt(2 (1 - cosine similarity)). Unlike 1 - cosine, this is a true metric, so the Rips
 * stability guarantees apply. Zero vectors have no direction and are an error.
 */
export function embeddingDistances(vectors: ArrayLike<ArrayLike<number>>): DistanceMatrix {
  const n = vectors.length;
  if (n === 0) return DistanceMatrix.fromFunction(0, () => 0);
  const dim = vectors[0].length;
  if (dim === 0) throw new Error("embeddings must have at least one dimension");
  const unit = new Float64Array(n * dim);
  for (let i = 0; i < n; i++) {
    const v = vectors[i];
    if (v.length !== dim) throw new Error(`embedding ${i} has ${v.length} dimensions, expected ${dim}`);
    let norm = 0;
    for (let k = 0; k < dim; k++) {
      const x = v[k];
      if (!Number.isFinite(x)) throw new Error(`embedding ${i} has a non-finite value`);
      norm += x * x;
    }
    if (norm === 0) throw new Error(`embedding ${i} is the zero vector`);
    const scale = 1 / Math.sqrt(norm);
    for (let k = 0; k < dim; k++) unit[i * dim + k] = v[k] * scale;
  }
  return DistanceMatrix.fromFunction(n, (i, j) => {
    let dot = 0;
    const a = i * dim;
    const b = j * dim;
    for (let k = 0; k < dim; k++) dot += unit[a + k] * unit[b + k];
    return Math.sqrt(Math.max(0, 2 * (1 - Math.min(1, dot))));
  });
}
