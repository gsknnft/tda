const linf = (a, b) => Math.max(Math.abs(a.birth - b.birth), Math.abs(a.death - b.death));
const toDiagonal = (a) => (a.death - a.birth) / 2;
function split(items) {
    const finite = [], essential = [];
    for (const b of items) {
        if (!Number.isFinite(b.birth) || Number.isNaN(b.death) || b.death < b.birth)
            throw new Error(`invalid bar [${b.birth}, ${b.death})`);
        if (Number.isFinite(b.death))
            finite.push(b);
        else
            essential.push(b.birth);
    }
    return { finite, essential: essential.sort((x, y) => x - y) };
}
/** Minimum-cost perfect assignment on an n x n cost matrix (Kuhn-Munkres with potentials). */
function assignmentCost(cost, n) {
    const u = new Float64Array(n + 1), v = new Float64Array(n + 1);
    const p = new Int32Array(n + 1), way = new Int32Array(n + 1);
    for (let i = 1; i <= n; i++) {
        p[0] = i;
        let j0 = 0;
        const minv = new Float64Array(n + 1).fill(Infinity);
        const used = new Uint8Array(n + 1);
        do {
            used[j0] = 1;
            const i0 = p[j0];
            let delta = Infinity, j1 = 0;
            for (let j = 1; j <= n; j++) {
                if (used[j])
                    continue;
                const cur = cost[(i0 - 1) * n + (j - 1)] - u[i0] - v[j];
                if (cur < minv[j]) {
                    minv[j] = cur;
                    way[j] = j0;
                }
                if (minv[j] < delta) {
                    delta = minv[j];
                    j1 = j;
                }
            }
            for (let j = 0; j <= n; j++) {
                if (used[j]) {
                    u[p[j]] += delta;
                    v[j] -= delta;
                }
                else
                    minv[j] -= delta;
            }
            j0 = j1;
        } while (p[j0] !== 0);
        do {
            const j1 = way[j0];
            p[j0] = p[j1];
            j0 = j1;
        } while (j0);
    }
    let total = 0;
    for (let j = 1; j <= n; j++)
        total += cost[(p[j] - 1) * n + (j - 1)];
    return total;
}
/**
 * p-Wasserstein distance between two diagrams of one dimension (L-infinity ground metric,
 * the usual convention). Unmatched bars go to the diagonal. Essential bars are matched to
 * each other by birth; different counts of essential bars give Infinity.
 */
export function wasserstein(a, b, p = 2) {
    if (p === Infinity)
        return bottleneck(a, b);
    if (!(p >= 1))
        throw new Error("p must be >= 1");
    const A = split(a), B = split(b);
    if (A.essential.length !== B.essential.length)
        return Infinity;
    let total = 0;
    for (let i = 0; i < A.essential.length; i++)
        total += Math.abs(A.essential[i] - B.essential[i]) ** p;
    const m = A.finite.length, k = B.finite.length, n = m + k;
    if (n > 0) {
        // Rows: A's bars, then k diagonal slots; columns: B's bars, then m diagonal slots.
        const cost = new Float64Array(n * n);
        for (let i = 0; i < n; i++) {
            for (let j = 0; j < n; j++) {
                let c = 0;
                if (i < m && j < k)
                    c = linf(A.finite[i], B.finite[j]) ** p;
                else if (i < m)
                    c = toDiagonal(A.finite[i]) ** p;
                else if (j < k)
                    c = toDiagonal(B.finite[j]) ** p;
                cost[i * n + j] = c;
            }
        }
        total += assignmentCost(cost, n);
    }
    return total ** (1 / p);
}
/** Is there a perfect matching using only pairs at cost <= delta? (Kuhn's augmenting paths.) */
function matchable(A, B, delta) {
    const m = A.length, k = B.length, n = m + k;
    const adj = Array.from({ length: n }, () => []);
    for (let i = 0; i < m; i++) {
        for (let j = 0; j < k; j++)
            if (linf(A[i], B[j]) <= delta)
                adj[i].push(j);
        if (toDiagonal(A[i]) <= delta)
            for (let l = 0; l < m; l++)
                adj[i].push(k + l);
    }
    for (let r = 0; r < k; r++) {
        for (let j = 0; j < k; j++)
            if (toDiagonal(B[j]) <= delta)
                adj[m + r].push(j);
        for (let l = 0; l < m; l++)
            adj[m + r].push(k + l);
    }
    const matchCol = new Int32Array(n).fill(-1);
    for (let row = 0; row < n; row++) {
        const seen = new Uint8Array(n);
        const augment = (r) => {
            for (const c of adj[r]) {
                if (seen[c])
                    continue;
                seen[c] = 1;
                if (matchCol[c] === -1 || augment(matchCol[c])) {
                    matchCol[c] = r;
                    return true;
                }
            }
            return false;
        };
        if (!augment(row))
            return false;
    }
    return true;
}
/**
 * Bottleneck distance between two diagrams of one dimension: the smallest delta such that
 * every bar can be matched within delta (L-infinity) to a bar of the other diagram or to
 * the diagonal. The stability theorem bounds it by the sup-norm change of the input.
 */
export function bottleneck(a, b) {
    const A = split(a), B = split(b);
    if (A.essential.length !== B.essential.length)
        return Infinity;
    let floor = 0;
    for (let i = 0; i < A.essential.length; i++)
        floor = Math.max(floor, Math.abs(A.essential[i] - B.essential[i]));
    const candidates = new Set([0]);
    for (const x of A.finite) {
        candidates.add(toDiagonal(x));
        for (const y of B.finite)
            candidates.add(linf(x, y));
    }
    for (const y of B.finite)
        candidates.add(toDiagonal(y));
    const sorted = [...candidates].sort((x, y) => x - y);
    let lo = 0, hi = sorted.length - 1;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (matchable(A.finite, B.finite, sorted[mid]))
            hi = mid;
        else
            lo = mid + 1;
    }
    return Math.max(floor, sorted[lo]);
}
