# @gsknnft/tda

Topological data analysis for TypeScript and JavaScript. Zero dependencies.

- **Exact Vietoris–Rips persistent homology** in dimensions 0, 1 and 2 (components, loops, voids), over Z/2, for point clouds or any distance matrix. It uses the Ripser algorithm: cohomology, implicit cofaces, apparent pairs and clearing.
- **Exact cubical persistent homology of images and heightmaps** (basins and enclosed holes), near-linear time, with the pixel where every bar is born and dies.
- **Diagram distances:** bottleneck and p-Wasserstein.
- **Diagram summaries:** Betti curves, persistent entropy, persistence landscapes, total persistence.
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

## Comparing and summarising diagrams

```ts
import { bottleneck, wasserstein, bettiCurve, landscape, persistentEntropy, linspace } from "@gsknnft/tda";

bottleneck(bars(a, 1), bars(b, 1));       // stable: moving every point by d moves this by <= 2d
wasserstein(bars(a, 1), bars(b, 1), 2);
bettiCurve(pairs, 1, linspace(0, 1, 50));
landscape(bars(pairs, 1), 3, linspace(0, 1, 100)); // vectors for ML
persistentEntropy(bars(pairs, 0));          // { entropy, normalized, count }
```

## Time series

```ts
import { periodicity, detectRegimeChanges } from "@gsknnft/tda";

periodicity(signal, { period: 25 }).score; // 0..1, independent of amplitude, offset and waveform
detectRegimeChanges(signal, { window: 60, step: 15, dim: 3, tau: 5 }).changeAt; // sample indices
```

- **`periodicity`** follows Perea & Harer (SW1PerS). Each window is centred and scaled to unit length. A periodic signal then traces a circle, and the score is its loop's lifetime over the maximum possible, √3.
- **`detectRegimeChanges`** computes a persistence diagram per sliding window. At every split it compares the windows across the split with the windows within each side (a two-sample energy statistic), scaled by how much structure there is.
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

The worker can run these functions: `ripsPersistence`, `cubicalPersistence`, `naturalClusters`, `periodicity`, `detectRegimeChanges`, `wasserstein` and `bottleneck`.
- **Inputs** are copied into the worker. For a distance matrix, pass point clouds or a plain `number[][]`, not a `DistanceMatrix` instance.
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

Measured on random points in the unit square or cube, Node 24, a single thread on a laptop. Run `pnpm bench` after building.

| Points | Dimensions | Homology | Time |
|---|---|---|---|
| 300 | 2-D | H0, H1 | 80 ms |
| 1,000 | 2-D | H0, H1 | 0.8 s |
| 2,000 | 3-D | H0, H1 | 4 s |
| 200 | 3-D | H0–H2 | 1.1 s |

Memory is O(n²) for the distance matrix.

## Correctness

- The tests check exact diagrams: a square, a hexagon (loop, then void), a figure eight and a noisy circle.
- On 22 random spaces, Euclidean and arbitrary metrics alike, the Betti numbers implied by the barcode must equal Betti numbers computed by brute force from boundary-matrix ranks, at every scale.
- Properties are checked too: the enclosing-radius cutoff changes nothing, both distances satisfy the metric axioms, Wasserstein ≥ bottleneck, and the stability bound holds under perturbation.

## Limits

- Homology is computed up to dimension 2, with coefficients in Z/2.
- Filtrations: Vietoris–Rips for point clouds and metrics, and cubical for 2-D grids. There are no alpha, Čech or 3-D cubical (volume) complexes yet.
- The bottleneck matcher is O(n³ log n) in the number of bars. That's fine for hundreds of bars, not for hundreds of thousands.

## License

MIT
