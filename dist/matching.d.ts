import type { Bar } from "./diagram.js";
/**
 * p-Wasserstein distance between two diagrams of one dimension (L-infinity ground metric,
 * the usual convention). Unmatched bars go to the diagonal. Essential bars are matched to
 * each other by birth; different counts of essential bars give Infinity.
 */
export declare function wasserstein(a: readonly Bar[], b: readonly Bar[], p?: number): number;
/**
 * Bottleneck distance between two diagrams of one dimension: the smallest delta such that
 * every bar can be matched within delta (L-infinity) to a bar of the other diagram or to
 * the diagonal. The stability theorem bounds it by the sup-norm change of the input.
 */
export declare function bottleneck(a: readonly Bar[], b: readonly Bar[]): number;
