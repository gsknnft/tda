import { DistanceMatrix } from "./distance.js";
/** One bar of a persistence diagram. An essential class has death = Infinity. */
export interface PersistencePair {
    dim: number;
    birth: number;
    death: number;
}
export interface RipsOptions {
    /** Highest homology dimension: 0 (components), 1 (loops, default) or 2 (voids). */
    maxDim?: number;
    /**
     * Largest edge length in the filtration. Defaults to the enclosing radius for maxDim >= 1
     * (exact: past it the complex is a cone, so every loop and void has already died) and to
     * the diameter for maxDim 0.
     */
    threshold?: number;
    /** Keep bars with birth === death (default false: they carry no topology). */
    keepZeroPersistence?: boolean;
    /** Refuse to enumerate more than this many triangles (maxDim 2) or heap entries (default 20,000,000). */
    maxSimplices?: number;
}
export interface RipsResult {
    /** Bars sorted by dimension, then birth, then death. */
    pairs: PersistencePair[];
    threshold: number;
    maxDim: number;
    /** Work done: edges in the filtration, columns reduced per dimension, and how many paired instantly. */
    stats: {
        vertices: number;
        edges: number;
        columns: number[];
        apparentPairs: number[];
    };
}
/**
 * Vietoris-Rips persistent homology over Z/2 in dimensions 0..maxDim (at most 2).
 *
 * The Ripser algorithm (Bauer 2021): H0 by union-find over the sorted edges; higher
 * dimensions by reducing the coboundary matrix in reverse filtration order, with cofaces
 * enumerated implicitly from vertex indices, apparent pairs taken without any reduction,
 * clearing of columns already known to vanish, and only the reduction matrix stored. Exact
 * for any finite metric: input is a point cloud (Euclidean) or a DistanceMatrix.
 */
export declare function ripsPersistence(input: DistanceMatrix | ArrayLike<ArrayLike<number>>, options?: RipsOptions): RipsResult;
