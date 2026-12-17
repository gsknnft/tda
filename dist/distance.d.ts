/** A metric between two points of equal dimension. */
export type Metric = (a: ArrayLike<number>, b: ArrayLike<number>) => number;
export declare const euclidean: Metric;
export declare const manhattan: Metric;
export declare const chebyshev: Metric;
/** Distance between two angles on a circle of the given period (default 2π), in [0, period/2]. */
export declare function circularDistance(a: number, b: number, period?: number): number;
/**
 * Symmetric distance matrix with a zero diagonal, stored as its strict upper triangle.
 * Construction validates every entry: finite, non-negative, symmetric.
 */
export declare class DistanceMatrix {
    readonly size: number;
    private readonly data;
    private constructor();
    private static index;
    /** Pairwise distances of a point cloud. All points must share one dimension. */
    static fromPoints(points: ArrayLike<ArrayLike<number>>, metric?: Metric): DistanceMatrix;
    /** From any distance function d(i, j), evaluated once per pair i < j. */
    static fromFunction(size: number, d: (i: number, j: number) => number): DistanceMatrix;
    /** From a full square matrix. Asymmetry beyond `tolerance` or a non-zero diagonal is an error. */
    static fromSquare(rows: ArrayLike<ArrayLike<number>>, tolerance?: number): DistanceMatrix;
    get(i: number, j: number): number;
    /** Largest pairwise distance (0 for fewer than two points). */
    diameter(): number;
    /**
     * min over points of the distance to the farthest other point. At this scale the
     * Rips complex is a cone (contractible), so no homology in dimension >= 1 survives.
     */
    enclosingRadius(): number;
    /** The full square matrix, for display or export. */
    toSquare(): number[][];
}
/** Arc distances between phases (radians): coupled oscillators that are in phase sit close. */
export declare function phaseDistances(phases: ArrayLike<number>, period?: number): DistanceMatrix;
/**
 * Correlation-style similarity in [-1, 1] to a distance: sqrt(2 (1 - s)), the Euclidean
 * distance between unit vectors whose dot product is s. Values outside [-1, 1] are an error.
 */
export declare function similarityToDistance(rows: ArrayLike<ArrayLike<number>>, tolerance?: number): DistanceMatrix;
