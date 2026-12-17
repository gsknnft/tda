# @gsknnft/tda

Topological data analysis for TypeScript and JavaScript. Zero dependencies.

- **Exact Vietoris–Rips persistent homology** in dimensions 0, 1 and 2 (components, loops, voids), over Z/2, for point clouds or any distance matrix. It uses the Ripser algorithm: cohomology, implicit cofaces, apparent pairs and clearing.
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
- Only Vietoris–Rips filtrations are supported. There are no alpha, Čech or cubical complexes yet.
- The bottleneck matcher is O(n³ log n) in the number of bars. That's fine for hundreds of bars, not for hundreds of thousands.

## License

MIT
