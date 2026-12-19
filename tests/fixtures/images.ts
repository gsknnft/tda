// The image fixtures are Studio's Shape check samples, so the page and the tests use the same pairs.
import type { Grid } from "../../src/index.js";
import * as samples from "../../studio/lab-samples.js";

export const dumbbell: (size?: number) => Grid = samples.dumbbell;
export const blockAverage: (grid: Grid, k?: number) => Grid = samples.blockAverage;
export const ring: (size?: number) => Grid = samples.ring;
export const withNoise: (grid: Grid, amplitude: number, seed?: number) => Grid = samples.withNoise;
