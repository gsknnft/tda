# Validation and performance

This document covers the source changes after `3ba9499`. It records a local
engineering review. It makes no certification or cross-platform guarantee.

## Reproducing the checks

From a source checkout with development dependencies installed, run
`pnpm run prepublishOnly`. This command runs the local release checks without
publishing. It builds the ESM distribution, runs the tests, creates a
tarball, and installs it in a temporary consumer with install scripts disabled.
The package check restricts tarball contents, checks the dependency list,
compiles a strict DOM TypeScript consumer, runs the README's JavaScript
examples, and exercises the installed worker in Node.

The browser example requires a browser with an import map. A Node worker
round trip does not cover browser URL resolution, rendering, or file pickers.

## Local measurements

Run `node scripts/bench-h0.mjs` and `node scripts/bench-fingerprints.mjs`
after building. Compare separate processes for peak RSS. These are synthetic
workloads on one Windows machine with Node 24.22.1. Wall times vary.

| Workload | Baseline | Revised | Check |
| --- | ---: | ---: | --- |
| 1,800 3D points, H0 only | 618 ms | 32 ms | Median of five after warm-up, matching serialized result digest |
| H0 process peak RSS | 207 MiB | 56 MiB | Includes runtime and repeat runs |
| 12,000 bars, integer coordinates | 202.52 ms | 11.55 ms | Nine alternating runs per implementation, identical output arrays |
| 12,000 bars, continuous coordinates | 217.9 ms | 111.5 ms | Best of seven, 32 × 32 image, identical checksum |
| `naturalClusters`, 2,000 points (8-D) | 155.5 ms | 40.9 ms | Identical count, scale and labels |
| `naturalClusters`, 6,000 points (8-D) | 1,298 ms | 468 ms | Identical labels; no 144 MB distance matrix |

H0 uses Prim's minimum spanning forest with one nearest distance per
unvisited vertex. It still evaluates every unordered pair. The regression
test compares it with the Kruskal pass used for higher dimensions, including
duplicates, disconnected graphs, thresholds, and retained zero-length bars.
H1 and H2 still require quadratic distance storage.

Persistence images reuse one-dimensional Gaussian masses only for exact
integer coordinates from 0 through 255. Each axis can cache at most 256
arrays of 128 doubles. The cache is local to a single call. Continuous
coordinates gain instead from a shorter tail computation: the continued
fraction for the Gaussian tail stops at a depth chosen by z (96 terms near
the centre, 14 far out). That depth schedule returns the same double as the
full 96-term fraction at all 123,334 points sampled from z = 2 to 39,
including every band edge.

`naturalClusters` and `componentsAt` label by cutting the H0 spanning forest
at the chosen scale: its edges no longer than the cut connect exactly the
single-linkage clusters. A brute-force test over integer grids, where many
distances tie the cut exactly, checks the labels for both point clouds and
distance matrices.

## Comparing with other libraries

`scripts/compare.mjs` runs the same inputs through this build, the latest
published `@gsknnft/tda`, `@topolab/tda` and `@manohar_maharshi/topojs`, and
writes each input as a `.bin` file. `scripts/compare-native.py` runs GUDHI and
Ripser on those files, and `scripts/verify-native.mjs` checks this build's
diagrams against theirs. Copy the three scripts into an empty npm project
with those packages installed (and a Python environment with `gudhi`,
`ripser` and `numpy`), then run
`node compare.mjs <path to this build's dist/index.js>`.

One run on 2026-12-19 (Windows, Node 24): `@topolab/tda` (WebAssembly) was
5 to 25 times faster on Vietoris–Rips; this library was faster on 8-bit
persistence images (17 ms against 31 ms). TopoJS returned a different
diagram on one 300-point Rips input, so its timing there is not comparable.
Bar counts alone mislead across libraries: some report zero-length bars and
encode infinity as -1.

## Resource controls and residual risk

- Set `maxPairs` to reject oversized H1/H2 jobs before computing a matrix.
  It counts input pairs regardless of threshold. `maxSimplices` restricts
  coface heap occupancy and H2 triangle enumeration. Neither bounds all
  reduction memory, tied batches, runtime or output size.
- Set `wrapWorker(worker, { maxPending: 4 })` to reject additional calls
  when four requests are outstanding. This limits request count, not bytes.
  For cancellation terminate the wrapper. This rejects every pending job
  on that worker. Use a dedicated worker when jobs need independent deadlines.
- Validate image dimensions before submitting a job. Large volumes and
  dense diagrams can exhaust memory even when their index counts fit.
  Accessing cubical `pairs` allocates objects in addition to the typed arrays.
- The numerical tests cover large and tiny common scales. IEEE-754 still
  limits resolution. Rescale inputs when units span many orders of magnitude.
  Large finite Wasserstein exponents can still lose small contributions.
- Regression tests include stored Ripser diagrams, independent cubical
  rank oracles, and matching comparisons. The library comparison above is a
  single run on one machine, and no pass has tested every supported Node and
  browser version.
