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
 * bars are omitted. The Delaunay triangulation is built incrementally with
 * filtered exact predicates (a few milliseconds per thousand points); all
 * radii are compared exactly, so the diagram matches an exact computation.
 */
export function alphaPersistence2d(input: readonly ArrayLike<number>[]): { pairs: PersistencePair[] } {
  if (input.length > 1 << 24) throw new RangeError("alphaPersistence2d supports at most 16,777,216 input points");
  const unique = new Map<string, readonly [number, number]>();
  for (const p of input) {
    if (p.length !== 2 || !Number.isFinite(p[0]) || !Number.isFinite(p[1]))
      throw new Error("alphaPersistence2d requires finite two-dimensional points");
    unique.set(`${p[0]},${p[1]}`, [p[0], p[1]]);
  }
  if (!unique.size) return { pairs: [] };
  const sorted = [...unique.values()].sort(([ax, ay], [bx, by]) => ax - bx || ay - by);
  const { points, exponent } = integerGrid(sorted);
  const triangles = triangulate(points, Float64Array.from(sorted, p => p[0]), Float64Array.from(sorted, p => p[1]));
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
  // Rounding to binary64 is monotone, so float order is exact order except
  // between equal floats, where the exact fractions decide.
  ordered.sort((a, b) => a.value - b.value || compare(a.radius, b.radius));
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

// Shewchuk's static error bounds for orient2d and incircle on exactly
// representable inputs: when the floating-point determinant exceeds them its
// sign is the exact sign. Anything closer, or out of the safe exponent range
// (overflow, or products small enough to lose bits as subnormals), is
// decided by the exact BigInt predicate instead.
const EPS = 2 ** -53;
const ORIENT_BOUND = (3 + 16 * EPS) * EPS;
const CIRCLE_BOUND = (10 + 96 * EPS) * EPS;
const TINY = 2 ** -900;

/**
 * Bowyer–Watson Delaunay triangulation of distinct points, inserted in a
 * spatially coherent order. Each point is located by a visibility walk from
 * the last new triangle and only its cavity is rebuilt, through neighbour
 * links. Predicates are filtered in binary64 (on the original coordinates,
 * which are exact) with an exact BigInt fallback, so the triangulation is
 * the same as with exact arithmetic throughout.
 */
function triangulate(input: readonly Point[], fx: Float64Array, fy: Float64Array): Triangle[] {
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

  const orient = (a: number, b: number, c: number): number => {
    if (a < n && b < n && c < n) {
      const left = (fx[a] - fx[c]) * (fy[b] - fy[c]);
      const right = (fy[a] - fy[c]) * (fx[b] - fx[c]);
      const det = left - right, sum = Math.abs(left) + Math.abs(right);
      const err = ORIENT_BOUND * sum;
      if (sum > TINY && (det > err || -det > err)) return det > 0 ? 1 : -1;
    }
    const exact = orientation(points[a], points[b], points[c]);
    return exact > 0n ? 1 : exact < 0n ? -1 : 0;
  };
  const circle = (a: number, b: number, c: number, d: number): number => {
    if (a < n && b < n && c < n) {
      const adx = fx[a] - fx[d], ady = fy[a] - fy[d];
      const bdx = fx[b] - fx[d], bdy = fy[b] - fy[d];
      const cdx = fx[c] - fx[d], cdy = fy[c] - fy[d];
      const bc = bdx * cdy, cb = cdx * bdy, ca = cdx * ady, ac = adx * cdy, ab = adx * bdy, ba = bdx * ady;
      const al = adx * adx + ady * ady, bl = bdx * bdx + bdy * bdy, cl = cdx * cdx + cdy * cdy;
      const det = al * (bc - cb) + bl * (ca - ac) + cl * (ab - ba);
      const permanent = (Math.abs(bc) + Math.abs(cb)) * al + (Math.abs(ca) + Math.abs(ac)) * bl + (Math.abs(ab) + Math.abs(ba)) * cl;
      const err = CIRCLE_BOUND * permanent;
      if (permanent > TINY && (det > err || -det > err)) return det > 0 ? 1 : -1;
    }
    const exact = inCircle(points[a], points[b], points[c], points[d]);
    return exact > 0n ? 1 : exact < 0n ? -1 : 0;
  };

  // Triangle t has counter-clockwise vertices tv[3t..3t+2]; tn[3t+k] is the
  // neighbour across the edge opposite vertex k, or -1 on the outer hull.
  let capacity = 2 * n + 16;
  let tv = new Int32Array(capacity * 3), tn = new Int32Array(capacity * 3), dead = new Uint8Array(capacity);
  let count = 0;
  const grow = () => {
    capacity *= 2;
    const v = new Int32Array(capacity * 3), nb = new Int32Array(capacity * 3), d = new Uint8Array(capacity);
    v.set(tv); nb.set(tn); d.set(dead);
    tv = v; tn = nb; dead = d;
  };
  const make = (a: number, b: number, c: number) => {
    if (count === capacity) grow();
    const t = count++;
    tv[3 * t] = a; tv[3 * t + 1] = b; tv[3 * t + 2] = c;
    tn[3 * t] = tn[3 * t + 1] = tn[3 * t + 2] = -1;
    return t;
  };
  make(n, n + 1, n + 2);

  const order = insertionOrder(fx, fy);
  const seen = new Map<number, boolean>();
  const stack: number[] = [], cavity: number[] = [];
  const boundary: number[] = []; // triples: a, b, outer neighbour
  const fresh: number[] = [];
  const startsAt = new Map<number, number>(), endsAt = new Map<number, number>();
  let last = 0;
  for (const p of order) {
    // Visibility walk: cross any edge that has p strictly on its outer side.
    let t = last, steps = 0, moved = true;
    while (moved) {
      moved = false;
      if (++steps > 4 * count + 16) throw new Error("alpha triangulation walk did not terminate");
      const s = steps % 3; // rotate the first edge tried, which rules out cycles in practice
      for (let j = 0; j < 3; j++) {
        const k = (s + j) % 3;
        const a = tv[3 * t + (k + 1) % 3], b = tv[3 * t + (k + 2) % 3];
        if (orient(a, b, p) < 0) {
          t = tn[3 * t + k];
          moved = true;
          break;
        }
      }
    }
    // Cavity: triangles whose circumcircle strictly contains p, grown from
    // the one containing it (p is no vertex of it, so p is strictly inside).
    seen.clear(); cavity.length = 0; boundary.length = 0;
    seen.set(t, true); stack.push(t);
    while (stack.length) {
      const u = stack.pop()!;
      cavity.push(u);
      for (let k = 0; k < 3; k++) {
        const w = tn[3 * u + k];
        let inside = false;
        if (w >= 0) {
          const known = seen.get(w);
          if (known === undefined) {
            inside = circle(tv[3 * w], tv[3 * w + 1], tv[3 * w + 2], p) > 0;
            seen.set(w, inside);
            if (inside) stack.push(w);
          } else inside = known;
        }
        if (!inside) boundary.push(tv[3 * u + (k + 1) % 3], tv[3 * u + (k + 2) % 3], w);
      }
    }
    for (const u of cavity) dead[u] = 1;
    // Fan the cavity boundary to p and stitch the neighbour links.
    fresh.length = 0; startsAt.clear(); endsAt.clear();
    for (let e = 0; e < boundary.length; e += 3) {
      const a = boundary[e], b = boundary[e + 1], w = boundary[e + 2];
      const f = make(a, b, p);
      tn[3 * f + 2] = w;
      if (w >= 0) {
        for (let k = 0; k < 3; k++) {
          const x = tv[3 * w + (k + 1) % 3], y = tv[3 * w + (k + 2) % 3];
          if (x === b && y === a) { tn[3 * w + k] = f; break; }
        }
      }
      startsAt.set(a, f);
      endsAt.set(b, f);
      fresh.push(f);
    }
    for (const f of fresh) {
      const a = tv[3 * f], b = tv[3 * f + 1];
      tn[3 * f] = startsAt.get(b)!;  // across b→p
      tn[3 * f + 1] = endsAt.get(a)!; // across p→a
    }
    last = fresh[0];
  }
  const out: Triangle[] = [];
  for (let t = 0; t < count; t++) {
    if (dead[t]) continue;
    const a = tv[3 * t], b = tv[3 * t + 1], c = tv[3 * t + 2];
    if (a < n && b < n && c < n) out.push([a, b, c]);
  }
  return out;
}

// Insert along a Hilbert curve over the bounding box, so consecutive points
// are close and each walk is short.
function insertionOrder(fx: Float64Array, fy: Float64Array): Int32Array {
  const n = fx.length;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (let i = 0; i < n; i++) {
    x0 = Math.min(x0, fx[i]); x1 = Math.max(x1, fx[i]);
    y0 = Math.min(y0, fy[i]); y1 = Math.max(y1, fy[i]);
  }
  const side = 1 << 16;
  const sx = x1 > x0 ? (side - 1) / (x1 - x0) : 0, sy = y1 > y0 ? (side - 1) / (y1 - y0) : 0;
  const keys = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let x = Number.isFinite(sx) ? Math.floor((fx[i] - x0) * sx) : 0;
    let y = Number.isFinite(sy) ? Math.floor((fy[i] - y0) * sy) : 0;
    x = Math.min(side - 1, Math.max(0, x || 0)); y = Math.min(side - 1, Math.max(0, y || 0));
    let d = 0;
    for (let s = side >> 1; s > 0; s >>= 1) {
      const rx = (x & s) > 0 ? 1 : 0, ry = (y & s) > 0 ? 1 : 0;
      d += s * s * ((3 * rx) ^ ry);
      if (ry === 0) {
        if (rx === 1) { x = side - 1 - x; y = side - 1 - y; }
        const t = x; x = y; y = t;
      }
    }
    keys[i] = d;
  }
  return Int32Array.from({ length: n }, (_, i) => i).sort((a, b) => keys[a] - keys[b] || a - b);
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
