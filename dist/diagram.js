/** Bars of one dimension. */
export function bars(pairs, dim) {
    return pairs.filter((p) => p.dim === dim).map(({ birth, death }) => ({ birth, death }));
}
export const lifetime = (b) => b.death - b.birth;
/** Betti number at scale t: bars alive on [birth, death). */
export function bettiAt(pairs, dim, t) {
    let count = 0;
    for (const p of pairs)
        if (p.dim === dim && p.birth <= t && t < p.death)
            count++;
    return count;
}
/** Betti numbers sampled on a grid of scales. */
export function bettiCurve(pairs, dim, grid) {
    return grid.map((t) => bettiAt(pairs, dim, t));
}
/** `steps` evenly spaced scales over [from, to], inclusive. */
export function linspace(from, to, steps) {
    if (!Number.isInteger(steps) || steps < 2)
        throw new Error("steps must be an integer >= 2");
    return Array.from({ length: steps }, (_, i) => from + ((to - from) * i) / (steps - 1));
}
/** Longest finite bar, or null when there is none. */
export function mostPersistent(items) {
    let best = null;
    for (const b of items)
        if (Number.isFinite(b.death) && (!best || lifetime(b) > lifetime(best)))
            best = b;
    return best;
}
/** Sum of finite lifetimes raised to p. */
export function totalPersistence(items, p = 1) {
    let s = 0;
    for (const b of items)
        if (Number.isFinite(b.death))
            s += lifetime(b) ** p;
    return s;
}
/**
 * Persistent entropy of the finite bars: Shannon entropy (bits) of lifetimes as a
 * distribution. `normalized` divides by log2(count), so 1 means all bars equally long
 * (no dominant feature) and values near 0 mean one feature dominates.
 */
export function persistentEntropy(items) {
    const lifetimes = items.filter((b) => Number.isFinite(b.death) && b.death > b.birth).map(lifetime);
    const total = lifetimes.reduce((a, b) => a + b, 0);
    if (lifetimes.length === 0 || total === 0)
        return { entropy: 0, normalized: 0, count: lifetimes.length };
    let h = 0;
    for (const l of lifetimes) {
        const p = l / total;
        h -= p * Math.log2(p);
    }
    return { entropy: h, normalized: lifetimes.length > 1 ? h / Math.log2(lifetimes.length) : 0, count: lifetimes.length };
}
/**
 * Persistence landscape (Bubenik): level k at scale t is the k-th largest tent value
 * max(0, min(t - birth, death - t)) over the finite bars. A stable, vector-valued summary
 * that averages and feeds straight into ML. Returns `levels` rows sampled on `grid`.
 */
export function landscape(items, levels, grid) {
    if (!Number.isInteger(levels) || levels < 1)
        throw new Error("levels must be a positive integer");
    const finite = items.filter((b) => Number.isFinite(b.death));
    const out = Array.from({ length: levels }, () => new Array(grid.length).fill(0));
    const tents = new Array(finite.length);
    grid.forEach((t, g) => {
        let m = 0;
        for (const b of finite) {
            const v = Math.min(t - b.birth, b.death - t);
            if (v > 0)
                tents[m++] = v;
        }
        const top = tents.slice(0, m).sort((a, b) => b - a);
        for (let k = 0; k < levels && k < top.length; k++)
            out[k][g] = top[k];
    });
    return out;
}
/**
 * Bars that stand out from the rest: lifetime above `factor` x the median finite lifetime
 * of the dimension. A simple, scale-free significance cut for "real" features vs. noise.
 */
export function significant(items, factor = 3) {
    const finite = items.filter((b) => Number.isFinite(b.death));
    if (finite.length === 0)
        return [];
    const sorted = finite.map(lifetime).sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    const median = sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
    return finite.filter((b) => lifetime(b) > factor * median).sort((a, b) => lifetime(b) - lifetime(a));
}
