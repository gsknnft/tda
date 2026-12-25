# Changelog

## Unreleased

- Add `graphPersistenceBounds` for interval weights and optional edges,
  and `persistenceMask` for checking a supplied bottleneck error bound.
  Worker pools now expose graph, interval graph and lower-star persistence.

- README: figures drawn from the library's own output (Shape Check on the thin bridge; a terrain mesh with its representative cycle), a benchmark table with peak memory, and a bundler worker pattern. Scripts: `figures`, `bench:readme`, and `test:bundlers`, which builds real Vite 7 and webpack 5 apps from the packed tarball and checks in headless Chrome that both documented worker patterns compute a diagram.
- Package description and keywords cover alpha complexes, graph and mesh persistence, and representative cycles. The roadmap lists what 0.3.0 shipped.

## 0.3.0 (2026-12-24)

- `graphPersistence(nodes, edges, options?)` and `lowerStarPersistence(values, triangles, options?)`: H0, H1 and H2 over Z/2 for weighted networks (optionally with flag triangles, so cycles die) and for functions on triangle meshes (terrain, simulated surfaces; closed surfaces report their void). Every bar names the simplices that create and destroy it, and `representatives: true` attaches a cycle to every loop. Matches GUDHI 3.13.0 bar for bar on 120 random meshes and graphs, with all 1,481 representative cycles checked; 15 stored as a fixture. Also on the worker.
- `alphaPersistence2d` is about 45x faster at 1,024 points (714 to 16 ms)
  and no longer limited to 1,024 points: 16,384 take 0.4 s. Points are
  inserted along a Hilbert curve, located by a walk, and only their cavity
  is rebuilt; orientation and in-circle tests use Shewchuk's error bounds
  in binary64 with the exact BigInt test as fallback. Diagrams are
  bit-identical to the previous version (600 cases) and match GUDHI.
- `compareImages` honors `minPersistence` as an alias for `noiseFloor` and
  rejects conflicting thresholds. Its options no longer advertise
  `keepZeroPersistence`.
- Diagram JSON and CSV exports, feature extraction, and fitting reject
  malformed bars. Only positive infinity represents an essential death.

- TDA Studio includes a volume explorer with XY, XZ, and YZ slices, a cutoff
  slider, cavity and tunnel examples, local JSON import, and diagram export
  with birth and death voxels.
- `alphaPersistence2d` computes planar H0 and H1 in squared-radius units,
  with exact predicates and worker support. Reference tests use GUDHI.
- `fitDiagramFeatures` and `transformDiagramFeatures` share a fixed grid and
  column order through versioned JSON settings.
- `alphaPersistence2d` decides whether an edge is attached from the opposite
  vertices of its adjacent Delaunay triangles instead of scanning every
  point. Output is unchanged; 1,024 points run about a third faster.
- The Collection Explorer offers reference ranking as soon as scanning ends
  and runs all-pairs ranking in a worker. Export waits for all pairs.

## 0.2.0 (2026-12-19)

- `diagramFeatures(pairs, { range, dims?, bins?, levels? })`: one named, fixed-length row per diagram for models and tables. Per dimension: count, essential count, total/max/mean lifetime, normalized entropy, the Betti curve and landscapes on a grid over a shared range. `featureNames(options)` lists the columns; `featuresToCSV(rows, names, labels?)` writes them. A test separates noisy circles from uniform blobs with a nearest-centroid rule on these vectors.
- Studio: Shape check (`/lab`). Drop an original and a copy, or use the two samples (the test fixtures); lost, gained and moved features are marked where they sit, with a plain-language table and CSV/JSON export. Checked in headless Chrome with real PNG and JPEG files: at JPEG quality 0.9 it finds the weak point where the one-pixel bridge broke.
- `compareImages` never counts the bar that never dies as moved: it tracks the darkest value, not a shape.
- `compareImages(original, copy, options?)`: does a compressed, resized, segmented or edited copy keep the image's shapes? Bars above a noise floor are matched optimally and reported as kept, lost or gained, with pixel and fractional places in each image (sizes may differ). `topologyChanged` summarises it. Also on the worker. Two test fixtures: lossy averaging that breaks a one-pixel bridge (one gained component, located on the bridge), and per-pixel noise that leaves the topology intact.
- `wassersteinMatching(a, b, p)`: the Wasserstein distance with an optimal matching (which bar became which; which were lost or gained). `wasserstein` and `bottleneck` return the same values as before (checked bit for bit on 6,000 random comparisons).
- Portable diagrams: `diagramToJSON` / `diagramFromJSON` (death `null` for infinity), `diagramToCSV` (`inf`), `comparisonToCSV`. Checked loading in Python with NumPy and GUDHI.
- Worker pools reject repeated Worker objects. Failed matrix packing rejects the request without consuming an in-flight slot.
- Wasserstein rejects a zero caused by floating-point underflow when the input diagrams are not equal.
- Wasserstein counts candidates, then fills compressed rows directly: no intermediate growable edge arrays. Matching order and the metric are unchanged.
- Rips H2 budgets tetrahedral cofaces in diameter bands, extending the H1 reduction optimization. This improves the measured sphere workloads without changing their diagrams. Opt-in `compactCofaceKeys` uses uint32 storage where representable and retains Float64 for wider ranks.

- `workerPool(workers, { maxPending? })`: several workers behind the `wrapWorker` API; each call goes to the worker with the fewest calls in flight, so independent jobs run in parallel (48 Rips jobs: 3x on 4 workers, 4x on 8, on a 15 W laptop). `pool.size` and `pool.busy` report the spread.
- Rips H2 runs an edge collapse first (Boissonnat and Pritam; the single backward pass of Glisse and Pritam that GUDHI's `collapse_edges` uses, and it keeps the same number of edges as GUDHI on the same input). Diagrams are unchanged; on volume-filling and thick samples 80-95% of edges and over 95% of triangle columns go, and H2 is 2-6x faster (200 points in a cube: 79 to 22 ms; 400: 707 to 126 ms). The default stops early where little collapses. New option `collapse` and `stats.removedEdges`.
- Rips H1 is about 2-3.4x faster: an edge's cofaces are pushed in lazy diameter bands, so the heap holds only those up to the current band, and point clouds up to 4,000 points are measured straight into the dense matrix.
- H0-only Rips computes a minimum spanning forest in linear working memory for raw point clouds.
- `mapperGraph(points or DistanceMatrix, lens, { epsilon, intervals?, overlap?, maxPairs? })`: scalar Mapper. Overlapping intervals of the lens, single-linkage clusters inside each, edges between clusters that share rows, and every node's original row indices. Also on the worker.
- Persistence images with continuous (non-integer) coordinates are about 2x faster: the Gaussian tail's continued fraction stops at a depth chosen by z. Output is bit-identical (checked against the full depth at 123,334 points across the range).
- `naturalClusters` and `componentsAt` cut that spanning forest instead of building an n x n distance matrix and scanning every pair a second time. Labels are identical; memory is linear in the number of points; `naturalClusters` is 2.8-3.8x faster at 2,000-6,000 points. H0-only Rips is about 20% faster from choosing the distance function once per row.
- Rips accepts `maxPairs` to limit the number of unordered input pairs for H1 and H2 before allocating the distance matrix. The coface heap enforces `maxSimplices` on each insertion.
- `wrapWorker(worker, { maxPending: 4 })` rejects excess calls before copying inputs. The default has no practical queue limit.
- Persistence images reuse Gaussian masses for 8-bit coordinates. Non-finite accumulated pixels now raise an error.
- Improved numerical handling for distances, entropy, delay-window normalization, and evenly spaced grids. Invalid diagram endpoints and non-numeric image samples are rejected.

## 0.1.1

- `wrapWorker`: `ripsPersistence` and `naturalClusters` take a `DistanceMatrix`. The wrapper sends one packed copy and transfers its buffer; the worker re-validates it. Before this, a distance matrix could not reach the worker: a plain `number[][]` (which the README suggested) is read as a point cloud.
- `persistenceImage` takes `weight`: `"lifetime"` (default, unchanged), `"uniform"`, `{ power }` or `{ arctan, power? }`.
- `DistanceMatrix.toPacked()` and `DistanceMatrix.fromPacked({ size, distances })`: the strict upper triangle as one `Float64Array`, for storage or transfer.
- `WorkerLike.postMessage` takes its transfer list as required. A DOM `Worker` did not type-check as a `WorkerLike` under strict mode, because its transfer-list overload requires the argument. `wrapWorker` already passed one on every call, so behaviour is unchanged.

## 0.1.0

First release.

- Vietoris–Rips persistent homology for H0, H1 and H2 over Z/2. It uses the Ripser algorithm: cohomology, implicit cofaces, zero-apparent pairs and clearing. The default threshold is the enclosing radius.
- `cubicalPersistence`: exact H0 and H1 of 2-D images and heightmaps under the sublevel filtration, with 4- or 8-connectivity. Every bar reports the pixels where it is born and dies. It runs a radix sort, then union-find, and gets H1 by duality.
- `cubicalPersistence3d`: exact H0, H1 and H2 of 3-D volumes (basins, tunnels, voids) with 6- or 26-connectivity. Union-find for H0, duality for H2, and a cleared, compressed reduction for H1. Matches GUDHI bar for bar; about twice as fast at 128³. Runs in the worker too.
- Cubical results also come as typed arrays (`bars`), with `pairs` built lazily. `minPersistence` drops short bars at the source.
- `@gsknnft/tda/worker` with `wrapWorker`: run the heavy functions in a Web Worker or a Node worker_threads Worker, with the same API as promises. Cubical buffers are transferred.
- `embeddingDistances`: compares embedding vectors by direction using chord distance, sqrt(2 (1 - cosine)), which is a true metric. With `naturalClusters(dm, 2)` it gives a topic count; the README covers why embeddings use factor 2 and the measured false-split rate.
- `DistanceMatrix`, built from points (Euclidean, Manhattan, Chebyshev or a custom metric), a square matrix, a function, phases or a correlation matrix.
- Diagram distances: bottleneck and p-Wasserstein, with exact handling of essential bars.
- p-Wasserstein is exact on a sparse graph: "everything to the diagonal" is paid up front, which removes the dense diagonal-to-diagonal block, and only pairs that could beat the diagonal are kept. Rows are added by shortest augmenting paths (Dijkstra on reduced costs), shortest bars first. Matches the dense Hungarian oracle; about 8x faster than it at 650 bars and with no dense n x n matrix, so no size cap.
- Bottleneck is exact and scales to large diagrams: Hopcroft–Karp with geometric neighbour search (Efrat–Itai–Katz), a nearest-neighbour lower bound, and a bisection over float bit patterns instead of listing all pair distances. Two image diagrams of 60,000 bars each compare in about 2 s.
- Diagram summaries: Betti numbers and curves, persistent entropy, landscapes, total persistence, and significant bars.
- Lifetime-weighted persistence images with integrated Gaussian pixels, fixed feature grids and transferable worker output.
- Time series: delay embedding, `periodicity` (after SW1PerS), and `detectRegimeChanges` and `topologicalChanges` (a two-sample energy statistic scaled by structure size), plus `topologicalDrift`.
- Clustering: `componentsAt`, `naturalClusters` and `persistenceGap`. The number of clusters is read from the largest clear drop in the H0 merge scales, so uniform noise stays one cluster.
- `landmarks`: farthest-point sampling with a covering radius. The radius bounds the sampled diagram's bottleneck error.
- `DistanceMatrix.subset`.
