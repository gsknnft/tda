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
| 12,000 bars, continuous coordinates | 201.85 ms | 206.22 ms | Same procedure, identical output arrays |

H0 uses Prim's minimum spanning forest with one nearest distance per
unvisited vertex. It still evaluates every unordered pair. The regression
test compares it with the Kruskal pass used for higher dimensions, including
duplicates, disconnected graphs, thresholds, and retained zero-length bars.
H1 and H2 still require quadratic distance storage.

Persistence images reuse one-dimensional Gaussian masses only for exact
integer coordinates from 0 through 255. Each axis can cache at most 256
arrays of 128 doubles. The cache is local to a single call. Continuous
coordinates showed no speed benefit in this run.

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
  rank oracles, and matching comparisons. This pass did not rerun external
  native libraries or test every supported Node and browser version.
