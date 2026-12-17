import { bars, mostPersistent } from "./diagram.js";
import { bottleneck, wasserstein } from "./matching.js";
import { ripsPersistence } from "./rips.js";
function checkInt(name, v, min) {
    if (!Number.isInteger(v) || v < min)
        throw new Error(`${name} must be an integer >= ${min}`);
}
function checkSeries(series) {
    for (let i = 0; i < series.length; i++)
        if (!Number.isFinite(series[i]))
            throw new Error(`series[${i}] is not finite`);
}
/**
 * Takens delay embedding: point t is (x[t], x[t + tau], ..., x[t + (dim - 1) tau]), for
 * t = 0, stride, 2 stride, ... A periodic signal traces a closed loop in this space; that
 * loop is what H1 detects.
 */
export function delayEmbedding(series, dim, tau = 1, stride = 1) {
    checkInt("dim", dim, 1);
    checkInt("tau", tau, 1);
    checkInt("stride", stride, 1);
    checkSeries(series);
    const span = (dim - 1) * tau;
    if (series.length <= span)
        throw new Error(`series of ${series.length} samples is too short for dim ${dim}, tau ${tau}`);
    const out = [];
    for (let t = 0; t + span < series.length; t += stride) {
        const p = new Array(dim);
        for (let k = 0; k < dim; k++)
            p[k] = series[t + k * tau];
        out.push(p);
    }
    return out;
}
/**
 * How periodic a signal is, independent of amplitude, offset and waveform shape
 * (after Perea & Harer, SW1PerS). Each window is centred and scaled to unit length, so the
 * points sit on the unit sphere; a perfectly periodic signal traces a circle, whose H1 bar
 * lives for up to sqrt(3). Noise gives short bars and a low score.
 */
export function periodicity(series, options = {}) {
    const dim = options.dim ?? 16;
    const tau = options.tau ?? (options.period ? Math.max(1, Math.round(options.period / dim)) : 1);
    const maxPoints = options.maxPoints ?? 250;
    checkInt("maxPoints", maxPoints, 4);
    const span = (dim - 1) * tau;
    const windows = Math.max(0, series.length - span);
    const stride = Math.max(1, Math.ceil(windows / maxPoints));
    const raw = delayEmbedding(series, dim, tau, stride);
    const points = [];
    for (const w of raw) {
        const mean = w.reduce((a, b) => a + b, 0) / w.length;
        const c = w.map((x) => x - mean);
        const norm = Math.sqrt(c.reduce((a, b) => a + b * b, 0));
        if (norm > 1e-12)
            points.push(c.map((x) => x / norm));
    }
    if (points.length < 4)
        return { score: 0, loop: null, points: points.length };
    const loop = mostPersistent(bars(ripsPersistence(points, { maxDim: 1 }).pairs, 1));
    const score = loop ? Math.min(1, (loop.death - loop.birth) / Math.sqrt(3)) : 0;
    return { score, loop, points: points.length };
}
const median = (xs) => {
    const s = [...xs].sort((a, b) => a - b);
    const m = s.length >> 1;
    return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};
/**
 * How much the shape of the data moves from one diagram to the next, and where it jumps.
 * Stability makes this robust: small perturbations of the data move a diagram only a
 * little, so a large step means the structure itself changed.
 */
export function topologicalDrift(diagrams, options = {}) {
    const p = options.p ?? 2;
    const zMax = options.z ?? 3.5;
    const distances = [];
    for (let i = 1; i < diagrams.length; i++) {
        distances.push(p === Infinity ? bottleneck(diagrams[i - 1], diagrams[i]) : wasserstein(diagrams[i - 1], diagrams[i], p));
    }
    if (distances.length === 0)
        return { distances, scores: [], changes: [] };
    const finite = distances.filter(Number.isFinite);
    const med = finite.length ? median(finite) : 0;
    const mad = finite.length ? median(finite.map((d) => Math.abs(d - med))) * 1.4826 : 0;
    const scores = distances.map((d) => (!Number.isFinite(d) ? Infinity : mad > 0 ? (d - med) / mad : d > med ? Infinity : 0));
    const changes = scores.flatMap((s, i) => (s > zMax ? [i + 1] : []));
    return { distances, scores, changes };
}
/**
 * Change points in a sequence of diagrams, by a two-sample energy statistic. For a split at
 * i, with `side` diagrams before and after:
 *
 *   score = (between - within) / size
 *
 * where between is the mean distance across the split, within the mean distance inside each
 * side, and size the mean distance of those diagrams to the empty diagram (how much
 * structure there is). Scale-free: ~0 when both sides look alike (steady noise, a jittering
 * loop), around 1 when the structure itself changes. Local maxima above the threshold are
 * reported. A non-stationary signal (a random walk) genuinely changes shape and can score high.
 */
export function topologicalChanges(diagrams, options = {}) {
    const side = options.side ?? 4;
    checkInt("side", side, 1);
    const threshold = options.threshold ?? 0.7;
    const p = options.p ?? 2;
    const L = diagrams.length;
    const D = Array.from({ length: L }, () => new Float64Array(L));
    for (let a = 0; a < L; a++) {
        for (let b = a + 1; b < L; b++) {
            D[a][b] = D[b][a] = p === Infinity ? bottleneck(diagrams[a], diagrams[b]) : wasserstein(diagrams[a], diagrams[b], p);
        }
    }
    const meanWithin = (from, to) => {
        let s = 0, c = 0;
        for (let a = from; a < to; a++)
            for (let b = a + 1; b < to; b++) {
                s += D[a][b];
                c++;
            }
        return c ? s / c : 0;
    };
    // How much structure each diagram holds: its distance to the empty diagram.
    const size = diagrams.map((d) => (p === Infinity ? bottleneck(d, []) : wasserstein(d, [], p)));
    const scores = new Array(L).fill(NaN);
    for (let i = side; i + side <= L; i++) {
        let between = 0, scale = 0;
        for (let a = i - side; a < i; a++)
            for (let b = i; b < i + side; b++)
                between += D[a][b];
        between /= side * side;
        for (let a = i - side; a < i + side; a++)
            scale += size[a];
        scale /= 2 * side;
        const within = (meanWithin(i - side, i) + meanWithin(i, i + side)) / 2;
        scores[i] = scale > 0 ? (between - within) / scale : 0;
    }
    const changes = [];
    for (let i = 0; i < L; i++) {
        const s = scores[i];
        if (!(s > threshold))
            continue;
        let peak = true;
        for (let j = Math.max(0, i - side); j <= Math.min(L - 1, i + side) && peak; j++) {
            if (j !== i && (scores[j] > s || (scores[j] === s && j < i)))
                peak = false;
        }
        if (peak)
            changes.push(i);
    }
    return { scores, changes };
}
/**
 * Regime-change detection for any 1-D signal: embed sliding windows, take each window's
 * persistence diagram, and find where the shape of the signal changes (topologicalChanges).
 */
export function detectRegimeChanges(series, options) {
    const { window } = options;
    checkInt("window", window, 4);
    const step = options.step ?? Math.max(1, Math.floor(window / 4));
    checkInt("step", step, 1);
    const dim = options.dim ?? 3, tau = options.tau ?? 1, h = options.homology ?? 1;
    checkSeries(series);
    const starts = [];
    const diagrams = [];
    for (let s = 0; s + window <= series.length; s += step) {
        const slice = Array.prototype.slice.call(series, s, s + window);
        const pts = delayEmbedding(slice, dim, tau);
        diagrams.push(bars(ripsPersistence(pts, { maxDim: h }).pairs, h).filter((b) => Number.isFinite(b.death)));
        starts.push(s);
    }
    // Drop sampling dust: when the real structure is perfectly steady, the ratio statistic
    // would otherwise be decided by bars a thousandth the size of the features.
    let longest = 0;
    for (const d of diagrams)
        for (const b of d)
            longest = Math.max(longest, b.death - b.birth);
    const minLifetime = options.minLifetime ?? 0.05 * longest;
    const cleaned = diagrams.map((d) => d.filter((b) => b.death - b.birth >= minLifetime));
    const found = topologicalChanges(cleaned, options);
    return { ...found, starts, changeAt: found.changes.map((i) => starts[i]) };
}
