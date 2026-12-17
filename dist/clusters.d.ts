import { DistanceMatrix } from "./distance.js";
/**
 * Connected components of the Rips complex at scale eps (single-linkage clusters).
 * Returns a label per point, numbered 0.. in order of each cluster's first point.
 */
export declare function componentsAt(input: DistanceMatrix | ArrayLike<ArrayLike<number>>, eps: number): number[];
export interface NaturalClusters {
    /** Number of clusters the H0 barcode supports. */
    count: number;
    /** Scale at which the labels were cut: halfway into the persistent gap. */
    scale: number;
    labels: number[];
}
/**
 * Let the data choose the number of clusters: components whose H0 bars stand out from the
 * rest (lifetime > factor x median) are real; cut just below the scale where the first of
 * them would merge. With no stand-out bar, everything is one cluster.
 */
export declare function naturalClusters(input: DistanceMatrix | ArrayLike<ArrayLike<number>>, factor?: number): NaturalClusters;
