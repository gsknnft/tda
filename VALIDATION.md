# Validation and performance

The [0.2.0 benchmark report](benchmarks/2026-12-20-windows.md) compares the
published release with npm 0.1.1, Topolab, Ripser, and GUDHI. It includes
per-workload timings, full-diagram checks, and the raw measurements. The
earlier Windows and Linux runs below document changes that led to the release.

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

## Planar alpha and volume explorer

The alpha suite checks 24 complete diagrams against stored GUDHI 3.13.0
results from the exact planar Delaunay alpha filtration over Z/2. Cases
include cocircular, collinear, nearly collinear, duplicated, and tied
coordinates. An expanded local comparison matched 200 diagrams with
8,314 bars, using relative endpoint tolerance `2e-14`.

The filtered triangulation (2026-12-24) was checked three ways: 120 random
cases against GUDHI 3.13.0 (uniform, integer lattices with duplicates and
cocircular points, noisy circles, collinear sets, coordinates offset by
1e6, tight clusters), worst relative endpoint difference 2.2e-16; 600
further cases, including 1e-150 coordinates and 1e8 offsets, bit-identical
to the previous all-BigInt implementation; and a 3,000-point test whose H0
deaths must equal the squared minimum-spanning-tree half-lengths from Rips.
On a Core Ultra 7 155U laptop (Node 24), uniform points: 256 in 4 ms,
1,024 in 16 ms (previously 714 ms), 4,096 in 69 ms, 16,384 in 379 ms.
Rips H1 on the same 1,024 points takes 156 ms.

The Studio volume tests verify all three slice orientations on a
non-cubic grid and check the hollow shell and solid torus at their
starting cutoff with both connectivity options. The installed-package
probe checks that the 3-D worker preserves the closing voxel of a cavity
and returns the expected H1 interval for the planar alpha square.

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

`scripts/compare.mjs` runs the same inputs through the build you pass in
and the versions of `@gsknnft/tda`, `@topolab/tda` and
`@manohar_maharshi/topojs` installed alongside the script. It
writes each input as a `.bin` file. `scripts/compare-native.py` runs GUDHI and
Ripser on those files, and `scripts/verify-native.mjs` checks this build's
diagrams against theirs. Copy the three scripts into an empty npm project
and install the versions named in the report you want to reproduce. Run
`node compare.mjs <absolute path to the target dist/index.js>` from the
isolated project. With `gudhi`, `ripser` and `numpy` installed in a
Python environment, run `python compare-native.py` in the same directory,
then `node verify-native.mjs <absolute path to the target dist/index.js>`.

### Earlier Windows run

2026-12-19, Intel Core Ultra 7 155U laptop, 32 GB, Windows 11, Node 24.22.1,
nothing else running. Each workload runs four times per library, rotating
which library goes first; the first run is a warm-up that also checks the
diagram against this build's, and the table shows the median of the other
three, in milliseconds. `@topolab/tda` 0.6.0 is timed after its one-time
`await load()`, on a point cloud prepared outside the timer. Inputs are
seeded uniform noise. "This build" is the source with edge collapse (after
`b8a7ea1`). Timings move with the laptop's power state between sessions
(`@gsknnft/tda` 0.1.1 ran 2.5x faster on the 256² image than in the previous
session), so compare columns within a row, not against older runs. Below about
2 ms the differences are noise.

| Workload | This build | `@gsknnft/tda` 0.1.1 | `@topolab/tda` 0.6.0 |
| --- | ---: | ---: | ---: |
| Rips H0, 1,800 points in 3-D | 28.6 | 246.2 | 11.6 |
| Rips H1, 300 points in 2-D | 28.1 | 36.3 | 3.6 |
| Rips H1, 1,000 points in 2-D | 129.4 | 275.5 | 33.2 |
| Rips H1, 2,000 points in 3-D | 969.9 | 2,047.6 | 250.6 |
| Rips H2, 100 points in 3-D | 7.0 | 17.3 | 1.0 |
| Rips H2, 200 points in 3-D | 18.0 | 67.1 | 2.7 |
| Image, 256² | 15.1 | 19.5 | 6.4 |
| Image, 512² | 68.7 | 67.7 | 24.0 |
| Image, 1024² | 300.0 | 302.2 | 157.5 |
| Volume, 48³ | 311.6 | 308.6 | 86.3 |
| Volume, 128³ | 10,298 | 10,560 | not run |
| Bottleneck, 90 bars | 1.2 | 1.3 | 0.3 |
| Bottleneck, 1,650 bars | 113.1 | 121.2 | 32.6 |
| Wasserstein, 90 bars | 1.5 | 1.1 | 0.6 |
| Wasserstein, 1,650 bars | 433.4 | 432.0 | 100.6 |
| Persistence image, 8-bit coordinates | **8.3** | 153.3 | 28.8 |
| Persistence image, continuous | 55.9 | 149.7 | 27.4 |

Where this library stands: 3.5x faster on persistence images of 8-bit data;
within 2-4x on images and diagram distances; 4-7x behind on Vietoris–Rips.
Edge collapse cut the H2 gap from about 20x to 7x: at 200 points it removes
91% of the edges, and the triangle columns go from 484,011 to 1,970. Edge
counts after one collapse pass match GUDHI's `collapse_edges` on the same
input (1,293 of 15,221 for 200 points in a cube; 19,307 of 19,490 on a
sphere). On points spread evenly over a sphere almost nothing collapses, and
H2 there remains the slowest case (250 points: about 2.8 s, nearly all of it
2.3 million triangles that pair immediately). Collapse is checked by
comparing diagrams with and without it on 402 random, tied, thresholded and
non-Euclidean inputs, also with the pass stopped at random points.

`@manohar_maharshi/topojs` 1.2 returned a different diagram from the other
libraries on the 300-point Rips input and the 256² image, so its timings are
not listed. Bar counts alone mislead across libraries: some report
zero-length bars and some encode infinity as -1; the check compares sorted
(dim, birth, death) rows of positive length.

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

## Public release audit: Linux, Node 24.24.0 (2026-12-19)

The comparison baseline is source revision `45c5d32` versus npm `0.1.1`.
This is a separate Linux x64 run on an AMD EPYC 9V74 cloud host, not a trend
against the Windows laptop table above. Compare within a row. JavaScript timing
excludes one-time WASM load and the competitor's prepared point-cloud creation;
these are steady-state library calls, not browser first-paint measurements.
Finite vs. essential endpoints must match before a speed result is comparable.
The comparison script now explicitly refuses to equate a finite birth/death
with infinity, even within the numerical tolerance.

### Hardening and known limits

- Production build, strict consumer check, 168 tests, and 12 runnable README
  examples passed. The packed ESM root and worker loaded in a fresh test
  consumer on Node 24.24.0 and the declared minimum Node 22.12.0. This is not
  a real browser/WebGL test or an npm release.
- A repeated Worker reference formerly reused pending-message IDs across
  wrappers and could resolve two calls with the same result. The pool now
  rejects it before connecting listeners. It also restores its submission
  budget if matrix packing fails; one bad buffer cannot block later jobs.
  Use distinct Workers and bound in-flight submissions. Count limits are
  not byte budgets and work already queued on a worker cannot be cancelled
  independently without a protocol change.
- Wasserstein already uses sparse shortest augmenting paths, not dense
  Hungarian matching. The review version counts qualifying edges and
  fills compressed rows directly, avoiding three growable arrays. It
  scans twice; this is a memory optimization, not a guaranteed speedup.
- The previous Wasserstein implementation returned zero instead of 0.01
  for `[[0, 4]]` vs. `[[0.01, 4]]` at p=2000, and zero instead of 5e-21 for
  `[[0, 1e150], [0, 1e-20]]` vs. `[[0, 1e150]]` at p=2. The review build
  now rejects both inputs with a RangeError rather than reporting identity.
  The guard does not bound error in nonzero results; a more stable numerical
  strategy still needs independent validation.
- For Rips memory, record owner-map size, retained reduction columns,
  peak coface heap, and tie-batch high-water separately from the input
  matrix. For the next exact performance lane, profile heap work on
  collapse-resistant spheres, then compare against grid/tie fixtures
  and ordinary H1; do not assume integer ranks or more workers reduce
  the cost of a single diagram.

### Benchmark results

Raw samples are in [the Linux benchmark record](benchmarks/2026-12-19-linux.json).
All 21 JavaScript rows ran. Topolab matched on all comparable rows; the two
TopoJS cases failed the normalized diagram comparison and are not leaderboard
entries. A dash means this lane did not run for that method.

| Workload | Baseline source (ms) | TDA 0.1.1 npm (ms) | Topolab 0.6.0 (ms) |
| --- | ---: | ---: | ---: |
| rips-1800-3-0 | 25.25 | 247.14 | 9.70 |
| rips-300-2-1 | 24.08 | 29.73 | 3.43 |
| rips-1000-2-1 | 167.72 | 244.30 | 29.50 |
| rips-2000-3-1 | 1355.10 | 2371.61 | 294.16 |
| rips-100-3-2 | 6.78 | 17.39 | 0.88 |
| rips-200-3-2 | 18.47 | 111.40 | 2.54 |
| noise-256-2 | 22.16 | 23.99 | 6.50 |
| noise-512-2 | 67.09 | 70.61 | 24.14 |
| noise-1024-2 | 428.44 | 533.88 | 132.06 |
| noise-48-3 | 399.47 | 389.06 | 123.74 |
| noise-128-3 | 20722.85 | 19193.61 | — |
| bottleneck-90 | 1.01 | 1.03 | 0.30 |
| wasserstein-90 | 1.50 | 1.00 | 0.51 |
| bottleneck-270 | 15.89 | 16.74 | 2.01 |
| wasserstein-270 | 6.77 | 6.67 | 2.47 |
| bottleneck-660 | 18.93 | 19.50 | 8.27 |
| wasserstein-660 | 54.86 | 49.45 | 12.40 |
| bottleneck-1650 | 134.14 | 132.87 | 39.45 |
| wasserstein-1650 | 596.21 | 543.50 | 124.23 |
| pixels-integer | 12.21 | 216.13 | 47.03 |
| pixels-continuous | 73.73 | 195.40 | 37.97 |

The strongest measured result against Topolab here is the 8-bit-coordinate
persistence image (about 3.9× faster). Topolab remained faster on continuous
images, representative Rips rows, and distance rows. No overall speed ranking
can be inferred. The filtered rerun in the raw data checks the revised
Wasserstein, bottleneck, and image paths separately. The 128³ volume was run
against the published JS package, not Topolab. The independent native checks
matched all 11 datasets: exact endpoints on five GUDHI cubical cases (including
762,650 positive-length bars at 128³), and at most 1.49e-8 endpoint error on
six Ripser Rips cases.

### Memory and read experiments

- Dense Wasserstein (750 bars per side, p=2): median whole-process peak RSS
  **259 → 163 MiB**, equal distance `0.026926500664361395`. Three separate
  processes per build, alternating order. Median time was roughly unchanged;
  the spread-out fixture saved little memory and was timing-noisy.
- Fibonacci-sphere H2: the review build lazily queues only the diameter
  bands that can contain the next pivot, now for triangle cofaces as well as
  edge cofaces. The 180/250-point process checks produced identical full-result
  digests and column counts. In a separate four-sample alternating comparison,
  the 180-point sphere was 956 → 568 ms, the 250-point sphere 8.11 → 7.23 s;
  the cube was approximately unchanged. No general Rips or heap-memory win is
  claimed. A 250-point profile had about 2.49 million H2 columns, yet most
  CPU samples were in the heap and coface code rather than the outer scan.
  Instrumentation showed an H2 high-water mark of about 15.9 million heap
  entries with or without diameter bands (256 MiB across two Float64 arrays).
  Storing coface keys in uint32 when the combinadic bound permits leaves
  diameters at full precision and reduces that heap capacity to 192 MiB.
  A fresh 250-point run reduced total peak RSS from 406 to 345 MiB
  against the banded build, with the same result digest and counts.
  Repeated timings were mixed and sometimes slower, so this is opt-in via
  `compactCofaceKeys: true`. Wider keys fall back to Float64; no input
  distance matrix is re-encoded.
- Reproduce with `bench-rips-sphere.mjs` and `bench-wasserstein-memory.mjs`
  after building. Pass the prior dist file to run it against the same fixture.
  Use `TDA_COMPARE_ONLY` in a fresh comparison directory to select named rows.

### Pool throughput

`bench-worker-pool.mjs` tested 48 independent 360-point H1 jobs, three
rotating repetitions after warm-up. Every result matched the sequential
result. Median wall times were 546 ms sequential, 588 ms with one worker,
345 ms with two, 237 ms with four, and 222 ms with eight. Four workers
captured most of the improvement here; this is not intra-diagram speedup.
