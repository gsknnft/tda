import { find } from "./cubical.js";
import type { PersistencePair } from "./rips.js";

type Point = readonly [bigint, bigint];
type Triangle = readonly [number, number, number];
type Fraction = { numerator: bigint; denominator: bigint };
type Edge = {
  vertices: readonly [number, number];
  faces: number[];
  radius: Fraction;
  value: number;
};

/**
 * Compute H0 and H1 of the planar alpha filtration over Z/2. Filtration
 * values are squared radii. Repeated points are collapsed and zero-length
 * bars are omitted. The incremental triangulation takes quadratic time.
 */
export function alphaPersistence2d(input: readonly ArrayLike<number>[]): { pairs: PersistencePair[] } {
  if (input.length > 1024) throw new RangeError("alphaPersistence2d supports at most 1024 input points");
  const unique = new Map<string, readonly [number, number]>();
  for (const p of input) {
    if (p.length !== 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1]))
      throw new Error("alphaPersistence2d requires finite two-dimensional points");
    unique.set(`${p[0]},${p[1]}`, [p[0], p[1]]);
  }
  if (!unique.size) return { pairs: [] };
  const sorted = [...unique.values()].sort(([ax, ay], [bx, by]) => ax - bx || ay - by);
  const { points, exponent } = integerGrid(sorted);
  const triangles = triangulate(points);
  const faces = triangles.map(([a, b, c]) => circumradius(points[a], points[b], points[c]));
  const edges = new Map<number, Edge>();
  const addEdge = (a: number, b: number, face?: number) => {
    const key = Math.min(a, b) * points.length + Math.max(a, b);
    let edge = edges.get(key);
    if (!edge) {
      edge = { vertices: [a, b], faces: [], radius: { numerator: distanceSquared(points[a], points[b]), denominator: 4n }, value: 0 };
      edges.set(key, edge);
    }
    if (face !== undefined) edge.faces.push(face);
  };
  if (!triangles.length) {
    for (let i = 1; i < points.length; i++) addEdge(i - 1, i);
  } else {
    triangles.forEach(([a, b, c], i) => {
      addEdge(a, b, i);
      addEdge(b, c, i);
      addEdge(c, a, i);
    });
  }
  const ordered = [...edges.values()];
  for (const edge of ordered) {
    const [u, v] = edge.vertices;
    const [a, b] = [points[u], points[v]];
    // A negative dot product puts a point inside the open diameter disk. In a
    // Delaunay triangulation some point lies there exactly when the opposite
    // vertex of an adjacent triangle does, so only those need checking.
    const opposite = (face: number) => triangles[face].find(i => i !== u && i !== v)!;
    if (edge.faces.some(face => {
      const [x, y] = points[opposite(face)];
      return (x - a[0]) * (x - b[0]) + (y - a[1]) * (y - b[1]) < 0n;
    })) {
      edge.radius = edge.faces.map(i => faces[i]).reduce((a, b) => compare(a, b) <= 0 ? a : b);
    }
    edge.value = toNumber(edge.radius, exponent * 2);
  }
  ordered.sort((a, b) => compare(a.radius, b.radius));
  const pairs: PersistencePair[] = [{ dim: 0, birth: 0, death: Infinity }];
  const vertices = Int32Array.from(points, (_, i) => i);
  for (const edge of ordered) {
    const a = find(vertices, edge.vertices[0]);
    const b = find(vertices, edge.vertices[1]);
    if (a === b) continue;
    vertices[b] = a;
    pairs.push({ dim: 0, birth: 0, death: edge.value });
  }

  // Reverse the filtration in the planar dual. A merging complement
  // component runs from its youngest triangle to the connecting edge.
  // The exterior is older than every bounded component.
  const outside = triangles.length;
  const dual = Int32Array.from({ length: outside + 1 }, (_, i) => i);
  for (let i = ordered.length - 1; i >= 0; i--) {
    const edge = ordered[i];
    if (!edge.faces.length) continue;
    let a = find(dual, edge.faces[0]);
    let b = find(dual, edge.faces[1] ?? outside);
    if (a === b) continue;
    if (b === outside || (a !== outside && (compare(faces[a], faces[b]) || a - b) < 0)) [a, b] = [b, a];
    dual[b] = a;
    const death = toNumber(faces[b], exponent * 2);
    if (death > edge.value) pairs.push({ dim: 1, birth: edge.value, death });
  }
  pairs.sort((a, b) => a.dim - b.dim || a.birth - b.birth || a.death - b.death);
  return { pairs };
}

// Every finite binary64 is an integer times a power of two. Lift all
// coordinates to one integer grid for exact orientation and in-circle signs.
function integerGrid(points: readonly (readonly [number, number])[]) {
  const view = new DataView(new ArrayBuffer(8));
  const decode = (value: number) => {
    view.setFloat64(0, value);
    const bits = view.getBigUint64(0);
    const field = Number((bits >> 52n) & 2047n);
    let power = (field || 1) - 1075;
    let coefficient = (bits & ((1n << 52n) - 1n)) | (field ? 1n << 52n : 0n);
    if (coefficient !== 0n) {
      while (!(coefficient & 1n)) {
        coefficient >>= 1n;
        power++;
      }
    }
    return { coefficient: bits >> 63n ? -coefficient : coefficient, power };
  };
  let exponent = Infinity;
  const decoded = points.map(point => point.map(value => {
    const decoded = decode(value);
    if (decoded.coefficient) exponent = Math.min(exponent, decoded.power);
    return decoded;
  }));
  if (exponent === Infinity) exponent = 0;
  const grid = decoded.map(point => point.map(({ coefficient, power }) =>
    coefficient === 0n ? 0n : coefficient << BigInt(power - exponent)));
  const [x0, y0] = grid[0];
  return { exponent, points: grid.map(([x, y]): Point => [x - x0, y - y0]) };
}

function orientation([ax, ay]: Point, [bx, by]: Point, [cx, cy]: Point) {
  return (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
}

function inCircle(a: Point, b: Point, c: Point, [x, y]: Point) {
  const [ax, ay] = [a[0] - x, a[1] - y];
  const [bx, by] = [b[0] - x, b[1] - y];
  const [cx, cy] = [c[0] - x, c[1] - y];
  return (ax * ax + ay * ay) * (bx * cy - by * cx)
    - (bx * bx + by * by) * (ax * cy - ay * cx)
    + (cx * cx + cy * cy) * (ax * by - ay * bx);
}

function triangulate(input: readonly Point[]): Triangle[] {
  const n = input.length;
  if (n < 3 || input.every(point => orientation(input[0], input[n - 1], point) === 0n)) return [];
  let bound = 1n;
  for (const point of input) {
    for (const value of point) {
      if (value > bound) bound = value;
      if (-value > bound) bound = -value;
    }
  }
  // The input is on an integer grid. The circumcenter formula has a
  // denominator of at least 2, so every real triangle's circumcircle is
  // contained within ±16 B³ when its coordinates are bounded by B.
  const m = 16n * bound ** 3n + 1n;
  const points: Point[] = [...input, [-m, -m], [3n * m, -m], [-m, 3n * m]];
  let triangles: Triangle[] = [[n, n + 1, n + 2]];
  for (let i = 0; i < n; i++) {
    const kept: Triangle[] = [];
    const boundary = new Map<number, readonly [number, number]>();
    for (const triangle of triangles) {
      const [a, b, c] = triangle;
      if (inCircle(points[a], points[b], points[c], points[i]) <= 0n) {
        kept.push(triangle);
        continue;
      }
      for (const [s, t] of [[a, b], [b, c], [c, a]] as const) {
        const key = Math.min(s, t) * points.length + Math.max(s, t);
        if (!boundary.delete(key)) boundary.set(key, [s, t]);
      }
    }
    for (const [a, b] of boundary.values()) {
      const side = orientation(points[a], points[b], points[i]);
      if (side > 0n) kept.push([a, b, i]);
      if (side < 0n) kept.push([b, a, i]);
    }
    triangles = kept;
  }
  return triangles.filter(triangle => triangle.every(i => i < n));
}

function distanceSquared([ax, ay]: Point, [bx, by]: Point) {
  return (ax - bx) ** 2n + (ay - by) ** 2n;
}

function circumradius(a: Point, b: Point, c: Point): Fraction {
  return {
    numerator: distanceSquared(a, b) * distanceSquared(b, c) * distanceSquared(c, a),
    denominator: 4n * orientation(a, b, c) ** 2n,
  };
}

function compare(a: Fraction, b: Fraction) {
  const delta = a.numerator * b.denominator - b.numerator * a.denominator;
  return delta < 0n ? -1 : delta > 0n ? 1 : 0;
}

// Round the exact squared radius to binary64 with a single division.
function toNumber({ numerator, denominator }: Fraction, scale: number) {
  const shift = numerator.toString(2).length - denominator.toString(2).length;
  const below = shift >= 0 ? numerator < (denominator << BigInt(shift)) : (numerator << BigInt(-shift)) < denominator;
  const exponent = scale + shift - Number(below);
  const unit = Math.max(-1074, exponent - 52);
  if (exponent > 1023) throw new RangeError("alpha squared radius overflows; rescale the points");
  const adjust = scale - unit;
  if (adjust >= 0) numerator <<= BigInt(adjust);
  else denominator <<= BigInt(-adjust);
  let quotient = numerator / denominator;
  const twiceRemainder = 2n * (numerator % denominator);
  if (twiceRemainder > denominator || (twiceRemainder === denominator && (quotient & 1n))) quotient++;
  const value = Number(quotient) * 2 ** unit;
  if (!Number.isFinite(value) || value === 0) throw new RangeError("alpha squared radius is outside the numeric range; rescale the points");
  return value;
}
