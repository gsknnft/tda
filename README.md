# @gsknnft/tda

Topological data analysis for TypeScript and JavaScript. Zero dependencies.

### Interactive field guide

### TDA Studio

From this checkout run `pnpm studio` and open [TDA Studio](http://127.0.0.1:4188/).
The app runs the worker from a fresh local tarball install. After the service
worker finishes caching the app, it can run offline on the same origin.
Use the browser's install command where available. Close all Studio windows
and reopen after restarting the server to activate a newly cached version.

Start with Caldera and Open rim at cutoff 85. Purple fills enclosed gaps.
The opening lets the exterior reach one basin, leaving B with two holes
instead of three. Play the sweep or jump to the first maximum absolute
count difference for the selected feature. Switch to Regions to see merging.

Drop two PNG, JPEG or WebP files (8 MiB each) to compare an original and
an edit. One file replaces B. The library keeps grayscale copies locally in
IndexedDB, scaled to fit 320 × 320 without upscaling, with alpha over white.
The × button deletes a stored copy. Browser site-data clearing also removes them.

The score compares finite bars in one dimension using continuous Dice overlap
of two 20 × 20 persistence images (both axes 0–255, sigma 10). The default
weight is lifetime. Uniform gives each bar equal weight, squared emphasizes
long-lived features, and arctan uses atan(lifetime / 32). The selector reuses
the diagrams and the exported comparison records the weight.
Two empty images have no score. Similarity ignores location and can change
with image resolution or contrast. Use comparable inputs. JSON reports include
names, dimensions, curves, fingerprints and bars (infinite death as `"Infinity"`),
without the source pixels.

### Packed worker check

Click a bar in the viewer or choose it from the feature list. White pixels mark
the selected region, gold pixels mark the selected hole, and the pink box
follows its extent. The region grows from its birth pixel. A hole is traced
from its last pixel to fill. Scrub the slider to see the feature evolve or
click the scale above the bars to clear selection. **Preview hole fill**
opens Studio in another tab at the same cutoff, with the original in A and a
temporary edit in B. Only enclosed background pixels are lowered to the cutoff.
This can also fill intentional details such as the center of a letter O.
Use **View barcode** on either side to inspect its feature lifetimes.
Previews use the tab's session storage during navigation and are discarded on
reload. They never enter the saved library. Each port has its own local library.

### Review transparent layers

Open [Defect review](http://127.0.0.1:4187/review) from the packed viewer
or use the same link in Studio on port 4188. Start with the example disc,
then open an art-engine `art-qa.alpha-defects/v2` or v3 report.json and select the
original scanned folder or one matching PNG. Marked checkerboard copies
cannot reproduce the alpha channel. The file picker reads files locally.

The review computes persistence on full-size inverse alpha with 8-connected
paint and 4-connected gaps. A speck is inspected just before it merges, a
pinhole at the cutoff where it opens. The overlay requires a matching seed,
area, contrast, dimensions and bounds. A match confirms the geometry only.
Use the highlight toggle to judge whether the detail belongs in the artwork.

Filter to **Pending** to advance through the queue as you mark findings.
**Intentional** records a design choice, **Accepted** leaves a known issue
as-is and **Needs repair** flags follow-up. Select Pending to reopen a finding.
Decisions stay in local storage on this origin. The sample uses session memory.
The key includes the path, PNG byte hash and feature measurements. Older
reports without hashes need the original folder to recall decisions.

**Export decisions** includes reviewed findings in this report across all
filters. Pass the resulting JSON to `art:defects --decisions <file>` on the
next scan. All findings remain visible. Local decisions take precedence over
those in the report. The file contains paths and measurements, no PNG bytes.

Run `pnpm demo:packed` for the [image-to-barcode consumer](http://127.0.0.1:4187/).
It builds, packs and installs the tarball in a temporary project, exercises
the installed Node worker, then serves only that installation's modules and
the consumer page. In a browser, look for **PASS · packed module worker**.
The page checks a known hole, typed arrays, invalid input and a subsequent
successful request on the same module worker. Adjust the cutoff or open a
local PNG, JPEG or WebP. Use Ctrl+C to stop the server.

From a source checkout with development dependencies installed, run `pnpm demo`
and open [the local demo](http://127.0.0.1:4179/). Raise the water from 37 to
44 to see four lakes merge into one. Switch to Image to see regions join while
their holes survive. Point cloud and Embeddings explore clustering sensitivity.
Time series compares cycle scores before and after adding noise. Detected
changes mark window starts, so they can precede the injected transition.

Each view starts with synthetic data. Choose **Open local file** to replace
the example. Files stay in browser memory, one per view, until you replace
them, choose **Use example**, or reload. The browser runs TDA in a module
worker and reuses grid barcodes as you move the threshold. The loopback
server only serves static assets. The demo limits files to 8 MiB each.

Below each example, **Persistence image** plots finite bars by birth and
lifetime alongside their Gaussian heatmap. Start with Time series, select H1,
and move the noise control. Compare that to Terrain, where a change in water
level changes the displayed slice but leaves the full elevation diagram intact.
Change the smoothing and resolution to see their effect on the same bars.

**Save feature vector** exports raw row-major pixel masses, dimension, grid,
bandwidth and preprocessing metadata. The color scale is relative to each
image's peak. The demo normalizes distances and levels before building
features. Imported clouds, signals and grids use per-file scales, so use
shared training-set scales instead when absolute differences matter. Time
series use at most 128 four-coordinate delay vectors for this visualization.

| View | Accepted input | What to try |
|---|---|---|
| Terrain | Rectangular CSV of elevations, no header, at least 2 × 2 and up to 262,144 cells | Raise the water level in the original elevation units. The plot marks up to 200 basin minima. |
| Image | PNG, JPEG or WebP, scaled to fit 640 × 640 | Adjust the brightness cutoff. Transparent areas are composited over white. |
| Point cloud | 2–512 CSV rows of `x,y` or `x,y,z` | Adjust the gap factor. The plot shows x and y, while distances use every coordinate. |
| Time series | 128–4096 evenly spaced CSV rows of `value` or `time,value` | Adjust the delay in samples. Times are ignored. Gold markers report zero-based window starts. |
| Embeddings | JSON array of 2–512 equal-length nonzero vectors, up to 4096 dimensions, or the labeled form below | Adjust the gap factor. The canvas previews the first 12 labels. |

Use plain, unquoted CSV with one row per line. Point clouds and time series
allow a single optional header. For labeled embeddings, try this JSON file.

```json
{"labels":["north","up","east","right"],"vectors":[[0,1],[0,2],[1,0],[2,0]]}
```

**Save results** downloads the current analysis as JSON, including the
source filename, control setting and relevant measurements. Cluster exports
include a zero-based group ID for every input row in order, plus any embedding
labels. Review filenames and labels before sharing results.

## Features

- **Exact Vietoris–Rips persistent homology** in dimensions 0, 1 and 2 (components, loops, voids), over Z/2, for point clouds or any distance matrix. It uses the Ripser algorithm: cohomology, implicit cofaces, apparent pairs and clearing.
- **Exact cubical persistent homology of images and heightmaps** (basins and enclosed holes), near-linear time, with the pixel where every bar is born and dies.
- **Exact cubical persistent homology of 3-D volumes** (basins, tunnels and voids), about twice as fast as GUDHI on the measured volumes.
- **Diagram distances:** bottleneck (exact, near-linear per decision, tens of thousands of bars) and p-Wasserstein.
- **Diagram summaries:** Betti curves, persistent entropy, persistence landscapes, persistence images, total persistence.
- **Time series:** delay embedding, a periodicity score and regime-change detection.
- **Clustering:** single-linkage components at a given scale, and "natural" clusters where the barcode picks the count.

```sh
npm install @gsknnft/tda
```

Node >= 22.12 or any modern browser. The package is pure ESM.

## Persistent homology

```ts
import { ripsPersistence, bars } from "@gsknnft/tda";

const hexagon = Array.from({ length: 6 }, (_, k) => [Math.cos((k * Math.PI) / 3), Math.sin((k * Math.PI) / 3)]);
const { pairs } = ripsPersistence(hexagon, { maxDim: 2 });

bars(pairs, 1); // [{ birth: 1, death: 1.732 }]  a loop, born at the side length
bars(pairs, 2); // [{ birth: 1.732, death: 2 }]  ...that becomes a void (the octahedron)
```

The input can be a point cloud, which uses Euclidean distance, or a `DistanceMatrix` built from any metric:

```ts
import { DistanceMatrix, manhattan, phaseDistances, similarityToDistance } from "@gsknnft/tda";

DistanceMatrix.fromPoints(points, manhattan);
DistanceMatrix.fromSquare(myMatrix);          // validated: symmetric, zero diagonal, finite
DistanceMatrix.fromFunction(n, (i, j) => d(i, j));
DistanceMatrix.fromPacked({ size: n, distances }); // Float64Array: strict upper triangle, row by row
phaseDistances(phases);                       // arc distance between angles
similarityToDistance(correlations);           // correlation in [-1, 1] to chord distance
```

`threshold` defaults to the enclosing radius. Past that scale the complex is a cone, so the result is still exact, and it often saves a lot of work. A smaller threshold reports any loop still open as essential (`death: Infinity`).

## Images and heightmaps

```ts
import { cubicalPersistence, bars } from "@gsknnft/tda";

const ring = [
  [9, 9, 9, 9, 9],
  [9, 0, 0, 0, 9],
  [9, 0, 9, 0, 9],
  [9, 0, 0, 0, 9],
  [9, 9, 9, 9, 9],
];
cubicalPersistence(ring).pairs;
// [{ dim: 0, birth: 0, death: Infinity, birthAt: 6, deathAt: -1 },
//  { dim: 1, birth: 0, death: 9, birthAt: 18, deathAt: 12 }]   the hole, filled at pixel 12

cubicalPersistence({ width, height, data: float32Pixels }, { connectivity: 8 });
```

This is the sublevel filtration: the pixels with value ≤ t, as t rises.
- **H0 bars are basins.** Each is born at a local minimum (`birthAt`) and dies at the saddle where it spills into an older basin (`deathAt`). Lifetime is the basin's depth.
- **H1 bars are enclosed holes.** Each is born when a ring closes and dies when the highest pixel inside fills it.
- **For peaks and ridges, pass the negated values.**

Large or noisy images produce a lot of tiny bars:
- `minPersistence: 0.1` keeps only the bars that matter. A 2048² heightmap goes from 784,000 bars to 219.
- `result.bars` holds the same bars as typed arrays (`dim`, `birth`, `death`, `birthAt`, `deathAt`), with no object per bar. `result.pairs` is built from it the first time you read it.

`connectivity: 4` (the default) treats pixels as grid points, so diagonal neighbours don't touch. `8` treats them as closed squares that touch at corners.

It runs one sort, a radix sort on the float bits, then union-find. H1 comes by duality, from the complement merged in falling order. Measured on a single thread on a laptop:

| Image | Time |
|---|---|
| 1024 × 1024 heightmap | 0.25 s |
| 1024 × 1024 white noise, the worst case | 0.5–0.6 s |
| 2048 × 2048 heightmap / white noise | 1.9 s / 3.8–4.6 s |

Correctness is checked against a brute-force oracle. It builds both cubical complexes explicitly and compares the rank of H_k(X_s) → H_k(X_t), for every pair of levels s ≤ t, on 576 random images with heavy ties, signed values and -0. That pins down the whole diagram, not just the Betti numbers.

## Volumes

```ts
import { cubicalPersistence3d } from "@gsknnft/tda";

// voxel (x, y, z) is data[(z * height + y) * width + x]
const { pairs } = cubicalPersistence3d({ width, height, depth, data }, { minPersistence: 0.05 });
```

The same sublevel filtration, one dimension up: CT and MRI scans, density fields, voxel terrain, simulation output.
- **H0 bars are basins**, as in 2-D.
- **H1 bars are tunnels**: loops that can't be shrunk, like the hole through a ring or a handle. Born when the loop closes, dead when it's filled across.
- **H2 bars are voids**: cavities sealed off from the outside. Born when the last face of the shell closes, dead when the highest voxel inside fills it (`deathAt`).

`connectivity: 6` (the default) joins voxels through faces only; `26` treats them as closed cubes that also touch along edges and at corners. Options and the typed-array `bars` work as in 2-D.

H0 is union-find, and H2 is union-find on the complement by duality. H1 needs real matrix reduction, but only for the squares the H2 pass didn't claim, with the edges H0 already paired removed from each column ("clear and compress"). Memory is about 100–150 bytes per voxel; 128³ takes 4–9 s on one thread (see Performance).

Checked three ways:
- against a brute-force rank-invariant oracle on 152 random volumes, both constructions, with ties, signed values and -0;
- against the 2-D implementation on volumes one voxel deep;
- against GUDHI, full diagrams bar for bar on 48³ noise and smooth fields (about 90,000 bars, no mismatches), and bar counts per dimension at 128³.

## Comparing and summarising diagrams

```ts
import { bars, bottleneck, wasserstein, bettiCurve, landscape, persistentEntropy, linspace } from "@gsknnft/tda";

bottleneck(bars(a, 1), bars(b, 1));       // stable: moving every point by d moves this by <= 2d
wasserstein(bars(a, 1), bars(b, 1), 2);
bettiCurve(pairs, 1, linspace(0, 1, 50));
landscape(bars(pairs, 1), 3, linspace(0, 1, 100)); // vectors for ML
persistentEntropy(bars(pairs, 0));          // { entropy, normalized, count }
```

### Persistence images for machine learning

Convert a variable number of bars to a fixed-length feature vector. Choose
bounds and bandwidth using the training set, then reuse them for every sample.

```ts
import { bars, persistenceImage, ripsPersistence } from "@gsknnft/tda";

const grid = {
  birthRange: [0, 2], persistenceRange: [0, 1],
  width: 32, height: 16, sigma: 0.08,
} as const;
const { pairs } = ripsPersistence([[0, 0], [1, 0], [1, 1], [0, 1]]);
const features = persistenceImage(bars(pairs, 1), grid); // Float64Array(512)
```

Following [Adams et al. (2017)](https://jmlr.org/papers/v18/16-337.html),
each finite bar contributes a Gaussian at (birth, death − birth), weighted
by its lifetime. `weight` changes that: `"uniform"` counts every bar the same,
`{ power: p }` uses lifetime^p, and `{ arctan: c, power?: p }` uses
atan(c · lifetime^p), which levels off so one very long bar cannot drown the
rest. Pick it once and keep it in the saved `grid` like the bounds. `sigma` is
the standard deviation in diagram units. Pixels
integrate Gaussian mass over rectangles. Mass beyond the bounds is cropped
without renormalizing. Essential and zero-length bars contribute nothing.

Index `y * width + x` increases with birth along x and persistence along y.
Both dimensions default to 20. The limit is 2²⁴ pixels. Use a separate vector
per homology dimension and concatenate them in a consistent order.

**Keeping feature vectors comparable across datasets.** A persistence image is
only comparable with another if both were made with exactly the same grid and
weighting. Save one `grid` object with the model and pass that same object for
training, validation, test and later inference data:

- `birthRange` and `persistenceRange`: fixed, explicit bounds. Do not fit the
  ranges to each sample or each dataset separately. Pick them once from the
  training data (for example, covering the training bars with a margin of a few
  `sigma`), store them, and reuse them. A bar outside the bounds is not an
  error; its Gaussian is cropped, so ranges that are too tight quietly lose mass.
- `width` and `height`: the same resolution, since the vector length is
  `width * height` and pixel `y * width + x` must mean the same rectangle.
- `sigma`: the same bandwidth in the same diagram units. Rescaling the input
  (for example, normalising point clouds differently) changes what `sigma` and
  the ranges mean, so apply the same preprocessing to every dataset.
- Weighting: fixed to the bar's lifetime (`death - birth`) in this
  implementation; it cannot be changed per call, so it matches as long as the
  package version's definition is the same.
- Homology dimensions: one image per dimension, concatenated in the same order.

## Time series

```ts
import { periodicity, detectRegimeChanges } from "@gsknnft/tda";

periodicity(signal, { period: 25 }).score; // 0..1, independent of amplitude, offset and waveform
detectRegimeChanges(signal, { window: 60, step: 15, dim: 3, tau: 5 }).changeAt; // sample indices
```

- **`periodicity`** follows Perea & Harer (SW1PerS). Each window is centred and scaled to unit length. A periodic signal then traces a circle, and the score is its loop's lifetime over the maximum possible, √3.
- **`detectRegimeChanges`** computes a persistence diagram per sliding window. At every split it compares the windows across the split with the windows within each side (a two-sample energy statistic), scaled by how much structure there is.
- **`topologicalChanges`** accepts diagrams directly. It excludes essential bars from both comparison and normalization because their distance to the empty diagram is infinite. This lets you pass raw H0 diagrams. Changes confined to essential bars are invisible to this score. Only diagrams less than `2 * side` indices apart are compared, using O(L × side) cached distances for L diagrams.
  - Measured over 30 seeds: steady noise peaked at 0.50 and a steady noisy sine at 0.02, while real switches scored 0.83–1.4. The default threshold is 0.7.
  - A non-stationary signal such as a random walk does change shape, and it can trigger.

## Clusters

```ts
import { naturalClusters, componentsAt, persistenceGap } from "@gsknnft/tda";

naturalClusters(points); // { count, scale, labels }: the number of clusters comes from the H0 barcode
componentsAt(points, 0.5); // single-linkage labels at a fixed scale
persistenceGap(h0Bars); // { count, scale }: the cut naturalClusters uses, for barcodes you built yourself
```

`naturalClusters` sorts the scales at which components merge and finds the biggest drop between neighbours. If the scale above the drop is at least 3× the one below it (`factor`), the components above it are separate clusters. Otherwise the data is one cluster. Uniform noise stays one cluster at any density: the tests check 200 random points in the square and on the circle, over 6 seeds each.

## Off the main thread

Big jobs block whatever thread they run on. To keep a page or server responsive, run them in a worker: a Web Worker or Node `worker_threads`, with the same API.

```ts
import { wrapWorker } from "@gsknnft/tda";
import TdaWorker from "@gsknnft/tda/worker?worker"; // Vite; or new Worker(new URL(...), { type: "module" })

const tda = wrapWorker(new TdaWorker());
const { bars } = await tda.cubicalPersistence({ width, height, data }, { minPersistence: 0.05 });
tda.terminate();
```

```ts
// Node
import { Worker } from "node:worker_threads";
import { createRequire } from "node:module";
const tda = wrapWorker(new Worker(createRequire(import.meta.url).resolve("@gsknnft/tda/worker")));
```

The worker can run these functions: `ripsPersistence`, `cubicalPersistence`, `cubicalPersistence3d`, `naturalClusters`, `embeddingClusters`, `periodicity`, `detectRegimeChanges`, `persistenceImage`, `wasserstein` and `bottleneck`.
- `persistenceImage(items, grid)` transfers its result buffer back to the caller.
- `embeddingClusters(vectors, factor)` runs `naturalClusters(embeddingDistances(vectors), factor)` inside the worker.
- Worker errors, message decoding failures and Node exits reject pending and future calls. Create a fresh worker and wrapper to restart. In browsers call the wrapper's `terminate()` because direct termination has no exit event.
- **Inputs** are copied into the worker. `ripsPersistence` and `naturalClusters` also take a `DistanceMatrix`: the wrapper sends one packed copy of it and transfers that copy's buffer, so your matrix stays usable. A plain `number[][]` is always read as a point cloud, never as a distance matrix.
- **Cubical results** come back as transferred typed arrays, so there's no copy.
- **Errors** reject the promise.
- **On a main thread,** importing `@gsknnft/tda/worker` does nothing.

## Embeddings

```ts
import { embeddingDistances, naturalClusters, ripsPersistence } from "@gsknnft/tda";

const dm = embeddingDistances(vectors); // direction only: sqrt(2 (1 - cosine)), a true metric
naturalClusters(dm, 2).count;           // how many separate topics, without choosing k
ripsPersistence(dm);                    // or the full shape: loops in embedding space
```

**Use `factor: 2` for embeddings.** In high dimensions distances concentrate. Topics can be at most √2 apart (orthogonal), while the loosest link inside a topic sits near the typical pairwise distance. So the gap ratio rarely reaches the default 3.

Measured on random directions, i.e. no topics at all, at 4 to 384 dimensions: factor 2 split them **0 times in 150 trials**.

The rule is that topics are found when the loosest link inside each one is less than half the distance between them. Overlapping topics read as one group, which is the honest answer for single-linkage.

All the tests here use synthetic topics. Real embedding sets can chain topics together through bridging documents. If they do, look at `ripsPersistence` or `landmarks` rather than trusting a count of 1.

## Large clouds: landmarks

Full Rips is O(n²) in memory and often worse in time. For big clouds, compute the diagram on a farthest-point sample:

```ts
import { DistanceMatrix, landmarks, ripsPersistence } from "@gsknnft/tda";

const { indices, radius } = landmarks(points, 200); // no n × n matrix needed
const sample = DistanceMatrix.fromPoints(indices.map((i) => points[i]));
const { pairs } = ripsPersistence(sample);
// Every point is within `radius` of a landmark, so the sampled diagram is within
// 2 × radius of the full one in bottleneck distance (Rips stability).
```

The tests compare full and sampled diagrams on noisy circles and check that the 2 × radius bound holds.

## Performance

Best of three runs per case on one laptop with matching inputs. These figures
describe the tested workloads. Hardware, data distribution and library settings
can change the comparison.

| Rips input | @gsknnft/tda | C++ Ripser via ripser.py 0.7.0 |
|---|---:|---:|
| 300 points, H1 | 45 ms | 20 ms |
| 1,000 points, H1 | 457 ms | 272–319 ms |
| 2,000 points in 3-D, H1 | 3.8 s | 1.9 s |
| 200 points in 3-D, H2 | 110 ms | 148 ms |

| Cubical input | @gsknnft/tda | GUDHI |
|---|---:|---:|
| 1024² heightmap | 0.33 s | 2.1 s |
| 1024² noise | 0.43 s | 3.9 s |
| 2048² noise | 2.7 s | 15.7 s |
| 128³ smooth volume, 6 / 26-connected | 4.2 / 4.0 s | 10.1 / 11.5 s |
| 128³ noise volume, 6 / 26-connected | 7.2 / 8.8 s | 18.1 / 21.0 s |

The GUDHI runs matched bar counts in each dimension. The comparison did
not check individual cubical endpoints. After building, run `pnpm bench` for
JavaScript timings or `node scripts/bench.mjs --h2` for three seeded H2 runs.
These scripts do not run the native libraries.

Run `node scripts/bench.mjs --rips` for all five seeded Rips cases, three
runs each, including cumulative peak process RSS. The current engine stores
retained edges in typed arrays and reconstructs apparent H1 pairs on demand
when H2 is not requested. In a separate local comparison against `d3c09de`,
the 2,000-point H1 case fell from 6.70 s to 2.52 s best of three. Peak RSS
across the run fell from 769 to 251 MiB. The 200-point H2 case went from
90 to 99 ms. The native comparison above predates this change.

Triangles stream in diameter order. Only unresolved triangles at the current
diameter need sorting. Apparent pairs are reconstructed if reduction needs them.
The distance matrix takes O(n²) memory. Large tied batches, reduction state and
retained zero-length bars can require additional memory.

## Correctness

- An independent comparison against C++ Ripser covered 44 inputs. The test
  suite retains 20 fixed inputs and reference diagrams in
  `tests/fixtures/ripser-reference.json`. It checks counts and endpoints through
  H2 with float32 tolerance, excluding bars of lifetime at most 1e-6. Essential
  bars must match exactly on infinite death. No Python installation is needed.
- The tests check exact diagrams: a square, a hexagon (loop, then void), a figure eight and a noisy circle.
- On 32 random spaces, including tied dissimilarities, the Betti numbers implied by the barcode must equal Betti numbers computed by brute force from boundary-matrix ranks, at every scale.
- Properties are checked too: the enclosing-radius cutoff changes nothing, both distances satisfy the metric axioms, Wasserstein ≥ bottleneck, and the stability bound holds under perturbation.

## Limits

- Homology is computed up to dimension 2, with coefficients in Z/2.
- Filtrations: Vietoris–Rips for point clouds and metrics, and cubical for 2-D images and 3-D volumes. There are no alpha or Čech complexes yet.
- Volumes are capped at 2^26 voxels (about 400³), and memory runs 100–150 bytes per voxel.
- Wasserstein is exact but grows faster than linearly: about 0.3 s for 650 bars a side and 2 s for 1,600 on image diagrams with many long bars (the candidate graph gets dense there). Bottleneck scales much further: 60,000 bars a side take about 2 s.

## License

MIT
