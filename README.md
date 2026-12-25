# @gsknnft/tda

[![npm version](https://img.shields.io/npm/v/@gsknnft/tda.svg?style=flat-square)](https://www.npmjs.com/package/@gsknnft/tda)
[![Node Version](https://img.shields.io/node/v/@gsknnft/tda.svg?style=flat-square)](https://nodejs.org)
[![License](https://img.shields.io/badge/license-MIT-blue.svg?style=flat-square)](https://github.com/gsknnft/tda/blob/main/LICENSE)
[![Socket Badge](https://badge.socket.dev/npm/package/@gsknnft/tda/0.3.0)](https://socket.dev/npm/package/@gsknnft/tda)

Find clusters in point clouds, holes in images, cavities in volumes, and
recurring patterns in time series. `@gsknnft/tda` computes persistent homology
in JavaScript and TypeScript, with zero runtime dependencies.

## Try Shape Check

Can compression break a one-pixel connection? Two dark disks start as one
connected shape. After block averaging, Shape Check finds a second component
and locates the faded bridge on row 16.

Run the [thin-bridge example](#compare-two-images) with the npm package.
In the [interactive Shape Check demo](https://github.com/gsknnft/tda/blob/main/demo/README.md#shape-check),
compare the bridge and the noisy ring side by side with their edited copies.

![compareImages finds the gained component and the bridge pixel where it used to merge](https://raw.githubusercontent.com/gsknnft/tda/main/docs/figures/shape-check.svg?sanitize=true)

For graphs and meshes, every loop can come with a representative cycle:
the edges of an actual loop, not only its birth and death values.

![lowerStarPersistence draws the representative cycle of a valley around a hill on a terrain mesh](https://raw.githubusercontent.com/gsknnft/tda/main/docs/figures/mesh-cycle.svg?sanitize=true)

Both figures are drawn from the library's own output by
[scripts/figures.mjs](https://github.com/gsknnft/tda/blob/main/scripts/figures.mjs).

## When to use it

- **You need to know where a feature is.** Image and volume bars carry the
  pixel or voxel where they are born and die (the events), graph and mesh
  loops can carry a representative cycle (the loop itself), Mapper nodes
  list their original rows, and clusters come back as labels per point.
- **You cannot ship WebAssembly easily.** Plain ESM: no `.wasm` asset to
  bundle, no `wasm-unsafe-eval` in a strict Content Security Policy, no async
  initialization. Works the same in Node, browsers and Electron.
- **You want to use the results in an analysis pipeline.** Periodicity scores and regime
  changes for signals, natural cluster counts for embeddings, persistence
  images for machine learning, and a worker wrapper with queue limits.

Compare image revisions, explore clusters in embeddings, or turn diagrams
into fixed-length features for a classifier. The [benchmark report](https://github.com/gsknnft/tda/blob/main/VALIDATION.md)
shows per-workload timings and checks against independent implementations.
The [public roadmap](https://github.com/gsknnft/tda/blob/main/ROADMAP.md)
tracks upcoming workflows and algorithms.

## Install

```sh
npm install @gsknnft/tda
```

Pure ESM with TypeScript declarations. Requires Node.js 22.12+ or a modern
browser with an ESM bundler or import map. No native build or WebAssembly
initialization is required.

## Quick start

Four points at the corners of a square form a loop when the side edges
appear. The loop disappears when the diagonals complete the triangles.

```js
import { bars, ripsPersistence } from "@gsknnft/tda";

const square = [[0, 0], [1, 0], [1, 1], [0, 1]];
const { pairs } = ripsPersistence(square);

console.log(bars(pairs, 1));
// [{ birth: 1, death: 1.4142135623730951 }]
```

Save the example as `square.mjs` and run `node square.mjs`. Every JavaScript
example below is self-contained.

A **bar** records the interval during which a feature exists. It is present
at scale `t` when `birth <= t && t < death`. Its lifetime is `death - birth`.
A death of `Infinity` means the feature survives the last scale examined.
JSON converts infinity to `null` unless you supply a custom serializer.

| Dimension | What it counts | Example |
| --- | --- | --- |
| H0 | Connected components | Groups of nearby points |
| H1 | Loops or tunnels | A hole in a pixel mask |
| H2 | Enclosed voids | A cavity in a volume |

## Choose an input

| Data | Start with | Output |
| --- | --- | --- |
| Points or pairwise distances | [Vietoris–Rips](#point-clouds-and-distances) | H0, H1, optional H2 |
| Grayscale images or heightmaps | [Cubical persistence](#images-and-heightmaps) | H0 and H1 with pixel indices |
| Regular voxel grids | [3D cubical persistence](#volumes) | H0, H1 and H2 with voxel indices |
| Embeddings | [Clustering](#clustering-and-embeddings) | Labels and a distance scale |
| Sampled signals | [Time series](#time-series) | Periodicity and change locations |
| Persistence diagrams | [Distances](#compare-diagrams) or [feature vectors](#persistence-images) | Scalar distances or fixed-size arrays |

## Point clouds and distances

`ripsPersistence(points, options)` uses Euclidean distances between equal-length
vectors. To supply pairwise distances, construct a `DistanceMatrix`. A nested
array passed directly to `ripsPersistence` is always a point cloud.

```js
import { DistanceMatrix, bars, ripsPersistence } from "@gsknnft/tda";

const distances = DistanceMatrix.fromSquare([
  [0, 1, 4],
  [1, 0, 3],
  [4, 3, 0],
]);
const result = ripsPersistence(distances, { maxDim: 0, threshold: 2 });
console.log(bars(result.pairs, 0));
// One merge at distance 1. Two components remain at the cutoff.
```

| Option | Meaning |
| --- | --- |
| `maxDim` | `0` for components, `1` for components and loops (default), `2` to include voids |
| `threshold` | Maximum edge length. Defaults to the diameter for H0 alone and the enclosing radius otherwise. |
| `keepZeroPersistence` | Include intervals of zero length. Defaults to `false`. |
| `maxSimplices` | Budget for H2 triangle enumeration and coface heap entries. Defaults to 20,000,000. |
| `maxPairs` | Refuse H1 and H2 above this many unordered input pairs, before allocating the distance matrix. |
| `collapse` | Edge collapse before the reduction. Defaults to on for `maxDim: 2`, off otherwise. |

At the enclosing radius, one vertex connects to every other vertex, so
no higher-dimensional features survive. A smaller threshold can reduce
work but may leave finite features with an unknown death time.

For voids (`maxDim: 2`), the edge collapse of Boissonnat and Pritam runs
first. An edge whose shared neighbours are all adjacent to one other vertex
can be removed or delayed without changing any diagram. On samples that fill
a volume or a thick shape (a cube, a torus, a noisy circle) this removes
80-95% of the edges and 3-6x of the time. On points spread evenly over a
sphere almost nothing collapses, so the default stops after a sample of edges
and costs a few percent. `collapse: true` forces the full pass. Collapse
changes how many zero-length bars there are, so it is off by default when
`keepZeroPersistence` is set. `result.stats.removedEdges` reports what it
removed.

Other input helpers include `DistanceMatrix.fromPoints(points, metric)`,
`DistanceMatrix.fromFunction(size, distance)`, `phaseDistances` for circular
data and `similarityToDistance` for correlation matrices. Square distance
matrices must be finite, symmetric and nonnegative with zeros on the diagonal.

For large clouds, `landmarks` selects representative points by farthest-point
sampling without building the full distance matrix.

```js
import { landmarks, ripsPersistence } from "@gsknnft/tda";

const points = Array.from({ length: 1000 }, (_, i) => [
  Math.cos(i / 100), Math.sin(i / 100),
]);
const { indices, radius } = landmarks(points, 64);
const sample = indices.map(i => points[i]);
console.log(radius, ripsPersistence(sample).pairs.length);
```

The radius is the greatest distance from a point to its nearest landmark.
For metric data, twice the radius bounds the bottleneck error of the full
Vietoris–Rips diagrams.

### Planar alpha complexes

`alphaPersistence2d` follows the union of growing disks around 2-D points
using a Delaunay triangulation. The returned H0 and H1 endpoints are
**squared radii**.

```js
import { alphaPersistence2d, bars } from "@gsknnft/tda";

const points = [[0, 0], [1, 0], [1, 1], [0, 1]];
console.log(bars(alphaPersistence2d(points).pairs, 1));
// [{ birth: 0.25, death: 0.5 }]
```

The implementation uses exact predicates on the supplied binary64 values
and rounds the filtration endpoints to binary64. Duplicate points are
merged and zero-length bars are omitted. The same function is available
through `wrapWorker`. The triangulation inserts points along a Hilbert
curve, walks to each one and rebuilds only its cavity; geometric tests run
in floating point and fall back to exact arithmetic when a result is too
close to call. 1,024 random points take tens of milliseconds and 16,384
about 0.4 s (see [Limits and performance](#limits-and-performance)). Rescale coordinates if squared radii overflow or round to zero.

## Images and heightmaps

Pixels enter in order of increasing value. A dark ring around a bright
center produces one hole until the center joins the image.

```js
import { cubicalPersistence } from "@gsknnft/tda";

const image = {
  width: 3, height: 3,
  data: Uint8Array.of(0, 0, 0, 0, 255, 0, 0, 0, 0),
};
const result = cubicalPersistence(image);
const hole = result.pairs.find(p => p.dim === 1);
console.log(hole.birth, hole.death, hole.deathAt); // 0 255 4
```

Input can also be a rectangular array of rows. For flat arrays, pixel
`(x, y)` has index `y * width + x`. Use `connectivity: 4` (default) for
edge neighbors or `8` to connect diagonal neighbors too. Negate values to
study peaks instead of basins.

- `birthAt` and `deathAt` identify the events that create and destroy a
  feature. A surviving component has `deathAt: -1`.
- `minPersistence` retains bars whose lifetime strictly exceeds the cutoff.
- For large images, use the parallel typed arrays in `result.bars`. Reading
  `result.pairs` materializes one object per bar.

## Graphs and meshes

`graphPersistence(nodes, edges, options?)` takes a weighted network: nodes enter
at their value (default 0) and each edge at its weight, so H0 shows how
components merge and H1 when cycles close. With `triangles: "flag"` every
triangle of the graph fills in when its last edge appears (Vietoris–Rips on
the graph's own edges), so cycles can die. `lowerStarPersistence(values,
triangles, options?)` takes a function on the vertices of a triangle mesh
(terrain, a simulated surface, a sensor layout); every edge and triangle
enters at its highest vertex, and a closed surface reports its void.

With `representatives: true` every loop carries a `cycle`: the edges of a
cycle that represents it, so you can draw the loop, not only its interval.
Every bar also names the simplices that create and destroy it.

A representative is one valid choice, not the only one: any cycle that
differs from it by filled-in triangles (or, for essential loops, by other
loops born earlier) represents the same bar, and a small change in the
input or in tied values can change which edges are chosen while the
diagram stays the same. To track a network or surface over time, compare
what is invariant (loop counts, birth and death values, diagram distances,
how much of the graph the loops cover) and use the cycles to show where to
look, not as evidence on their own that something changed.

```js
import { graphPersistence, lowerStarPersistence } from "@gsknnft/tda";

const edges = [[0, 1, 1], [1, 2, 1], [2, 3, 1], [3, 0, 2], [0, 2, 3]];
const { pairs } = graphPersistence(4, edges, { triangles: "flag", representatives: true });
const loop = pairs.find(p => p.dim === 1);
console.log(loop.birth, loop.death, loop.cycle.length); // 2 3 4

// A crater on a 5 x 5 mesh: the rim closes at 4 and the center fills at 7.
const height = [9, 9, 9, 9, 9, 9, 2, 2, 2, 9, 9, 2, 7, 4, 9, 9, 2, 2, 2, 9, 9, 9, 9, 9, 9];
const triangles = [];
for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const a = i * 5 + j; triangles.push([a, a + 1, a + 6], [a, a + 6, a + 5]); }
const crater = lowerStarPersistence(height, triangles).pairs.find(p => p.dim === 1);
console.log(crater.birth, crater.death); // 4 7
```

Both match GUDHI's simplex tree bar for bar (meshes with ties, closed tori,
graphs with node values, with and without flag triangles). A 256 x 256 mesh
(131,000 triangles) takes about half a second; a graph with 200,000 edges
about the same. Both run on the worker.

### Uncertain edge weights and incomplete observations

Use `[u, v, lower, upper]` for each candidate link. The optimistic graph
uses the lower endpoints and the pessimistic graph uses the upper ones.
An upper endpoint of `Infinity` allows a link to be absent. Omitted links
are absent in both scenarios. Include every plausible link when drawing
conclusions about connectivity.

```js
import { graphPersistenceBounds, bettiAt, persistenceMask } from "@gsknnft/tda";

const bounds = graphPersistenceBounds(3, [[0, 1, 2, 3], [1, 2, 4, Infinity]]);
console.log(bettiAt(bounds.optimistic.pairs, 0, 4));  // 1 component
console.log(bettiAt(bounds.pessimistic.pairs, 0, 4)); // 2 components
console.log(persistenceMask([{ birth: 2, death: 6 }, { birth: 2, death: 7 }], 2));
// [false, true]
```

At a fixed cutoff, component counts are bounded by these scenarios.
Disagreement leaves connectivity unresolved. Loop counts in flag complexes
can move either way as triangles fill. Compare diagrams by dimension.
Individual bars and representative cycles can change order or identity.

With fixed nodes and finite edge intervals, `maxWeightSpan` is the largest
interval width and bounds bottleneck distance from either endpoint diagram
to any admissible diagram. A null value indicates no finite bound supplied.
For a measured diagram with a simultaneous error bound ε, `persistenceMask`
marks bars of lifetime strictly greater than 2ε. These cannot match the
diagonal within ε. Shorter bars remain uncertain. Essential bars pass every
finite bound, even when the observed graph is a tree with no loops.
Jitter alone does not establish simultaneous coverage. See
[Stability of Persistence Diagrams](https://pub.ista.ac.at/~edels/Papers/2007-01-StabilityPersistenceDiagrams.pdf).

## Volumes

A hollow 3 × 3 × 3 shell encloses one cavity.

```js
import { bars, cubicalPersistence3d } from "@gsknnft/tda";

const data = new Uint8Array(27);
data[13] = 1;
const volume = { width: 3, height: 3, depth: 3, data };
const { pairs } = cubicalPersistence3d(volume, { connectivity: 6 });
console.log(bars(pairs, 2)); // [{ birth: 0, death: 1 }]
```

Voxel `(x, y, z)` is at `(z * height + y) * width + x`. Choose `6` for
face connectivity or `26` to include shared edges and corners.
Explore the samples or your own voxel grid in the
[Studio volume explorer](https://github.com/gsknnft/tda/blob/main/demo/README.md#volume-explorer).

## Compare diagrams

Compare bars from the same dimension in matching units. Both distances
use the maximum coordinate difference as the point metric. Features can
match the diagonal at a cost of half their lifetime.

```js
import { bottleneck, wasserstein } from "@gsknnft/tda";

const a = [{ birth: 0, death: 4 }, { birth: 1, death: 3 }];
const b = [{ birth: 0, death: 5 }];
console.log(bottleneck(a, b));      // 1
console.log(wasserstein(a, b, 2));  // 1.4142135623730951
```

Bottleneck measures the largest displacement in an optimal matching.
Wasserstein aggregates displacement with exponent `p >= 1` (default 2).
Unequal counts of essential bars give `Infinity`. At extreme scales or large
finite `p`, Wasserstein throws a `RangeError` if rounding would otherwise
report zero for unequal diagrams. This does not guarantee accuracy across
arbitrary numerical ranges. Other summaries include
`bettiAt`, `bettiCurve`, `landscape`, `persistentEntropy` and `totalPersistence`.

`wassersteinMatching(a, b, p)` returns the distance with a matching that
attains it: which bar became which, and which were lost or gained (matched
to the diagonal), by index into the arrays given.

## Compare two images

`compareImages(original, copy)` asks whether a compressed, resized,
segmented or edited copy kept the image's shapes, not just its pixels. Both
images are filtered dark first, bars above a noise floor (default 5% of the
value range) are matched optimally, and every feature comes back as `kept`,
`lost` or `gained`, with the pixel where it sits in each image. The images
may differ in size: places are also given as fractions of the width and
height, for overlays.

```js
import { compareImages } from "@gsknnft/tda";

// Two dark disks joined by a one-pixel bridge, and a copy where every 4 x 4
// block is averaged (as heavy compression or a downscale does).
const size = 32, original = { width: size, height: size, data: new Float64Array(size * size) };
for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
  const disk = Math.hypot(x - 8, y - 16) <= 4 || Math.hypot(x - 24, y - 16) <= 4;
  original.data[y * size + x] = disk || (y === 16 && x > 8 && x < 24) ? 20 : 255;
}
const copy = { ...original, data: original.data.map((_, i) => {
  const bx = (i % size) & ~3, by = Math.floor(i / size) & ~3;
  let sum = 0;
  for (let y = by; y < by + 4; y++) for (let x = bx; x < bx + 4; x++) sum += original.data[y * size + x];
  return sum / 16;
}) };

const result = compareImages(original, copy);
const broken = result.features.find(f => f.status !== "kept");
console.log(result.topologyChanged, broken.status, broken.b.deathY);
// true gained 16
```

The bridge washed out, so one disk now stands apart until the faded bridge
enters: a gained component whose merge point lies on the bridge (row 16).
Where pixels change but shapes survive (noise, a slight brightness shift),
every feature is `kept` and `topologyChanged` is false. Raise `noiseFloor`
to ignore smaller features. `minPersistence` is an alias for `noiseFloor`.
If you supply both, their values must agree. `tolerance` sets how far a kept feature may move
before it counts as a change. `compareImages` also runs on a worker.

### Export for Python and spreadsheets

Use positive `Infinity` for an essential bar in JavaScript. The JSON encoder
writes it as `null`, and the decoder restores it. Missing endpoints, `NaN`,
and reversed intervals raise an error during export and feature extraction.

`diagramToJSON` and `diagramToCSV` write any diagram (Rips or cubical, with
pixel indices when present); `comparisonToCSV` writes one row per compared
feature. `diagramFromJSON` reads the JSON back.

```js
import { cubicalPersistence, diagramFromJSON, diagramToCSV, diagramToJSON } from "@gsknnft/tda";

const { pairs } = cubicalPersistence([[9, 9, 9], [9, 0, 9], [9, 9, 9]]);
const text = JSON.stringify(diagramToJSON(pairs));
console.log(diagramFromJSON(JSON.parse(text)).length, diagramToCSV(pairs).split("\n")[0]);
// 1 dim,birth,death,birth_at,death_at
```

JSON has no infinity, so an essential bar's death is `null`; CSV writes
`inf`, which pandas, NumPy and spreadsheets read as infinity. In Python:

```python
import json, math
pairs = [(r[0], (r[1], math.inf if r[2] is None else r[2])) for r in json.load(open("d.json"))["pairs"]]
# GUDHI's format; or: pandas.read_csv("d.csv")
```

## Persistence images

Convert a variable-length diagram into a fixed-length vector for a model.

```js
import { persistenceImage } from "@gsknnft/tda";

const vector = persistenceImage([{ birth: 1, death: 1.4 }], {
  birthRange: [0, 2], persistenceRange: [0, 1],
  width: 32, height: 16, sigma: 0.08,
});
console.log(vector.length); // 512
```

Each finite bar contributes a Gaussian centered at (birth, lifetime).
Pixels integrate the mass inside their boundaries. Mass outside the grid
is discarded. Essential and zero-length bars contribute nothing.
The result is a row-major `Float64Array` with birth along x and lifetime
along y. Width and height default to 20.

Use the same bounds, resolution, bandwidth and weighting for every sample.
Fit those choices on training data. Compute one vector per dimension and
concatenate them in a consistent order. Lifetime weighting is the default.
Version 0.1.1 adds `weight: "uniform"`, `weight: { power: 2 }` and
`weight: { arctan: 0.1 }` for alternative emphasis.

## Feature vectors

`diagramFeatures` turns a diagram into one named, fixed-length row: for each
dimension, the bar count, essential count, total, longest and mean lifetime
and normalized entropy, then the Betti curve and the first landscapes on a
grid over `range`. Every row made with the same options has the same columns,
so rows go straight into a dataframe, scikit-learn or a JS model.

```js
import { diagramFeatures, featuresToCSV, ripsPersistence } from "@gsknnft/tda";

const options = { range: [0, 2], dims: [0, 1], bins: 16, levels: 2 };
const square = [[0, 0], [1, 0], [1, 1], [0, 1]];
const { values, names } = diagramFeatures(ripsPersistence(square).pairs, options);
console.log(values.length, names.slice(0, 3).join(" "));
// 108 h0.count h0.essential h0.total_persistence
const csv = featuresToCSV([values], names, ["square"]); // header, then one labelled row
```

Pick `range` once for the whole dataset (`[0, 255]` for 8-bit images, or
the largest scale you care about for point clouds): it fixes what each
column means. Statistics use every finite bar; the curves see only the
range, with essential bars running to its top. `featureNames(options)`
gives the columns without computing anything.

Fit settings on training diagrams, then use the same grid and column order
on validation or production data. The settings object is JSON-serializable.

```js
import { fitDiagramFeatures, transformDiagramFeatures } from "@gsknnft/tda";

const training = [[{ dim: 1, birth: 0.25, death: 0.5 }]];
const settings = fitDiagramFeatures(training, { dims: [1], bins: 8 });
const restored = JSON.parse(JSON.stringify(settings));
const observation = [{ dim: 1, birth: 0.35, death: 0.8 }];
const { values, names } = transformDiagramFeatures(observation, restored);
console.log(values.length, names[0]); // 30 h1.count
```

The fitter uses finite endpoints from the selected dimensions, including
the births of essential bars. Supply `range: [low, high]` if the training
diagrams span only one scale or if the domain has known bounds. During
transformation, bars outside the range still contribute to summary
statistics. Betti curves and landscapes are sampled on the fitted grid.

## Clustering and embeddings

```js
import { embeddingDistances, naturalClusters } from "@gsknnft/tda";

const vectors = [[1, 0], [1, 0.01], [0, 1], [0.01, 1]];
const distances = embeddingDistances(vectors);
const { count, labels } = naturalClusters(distances, 2);
console.log(count, labels); // Two groups
```

`embeddingDistances` normalizes nonzero vectors and measures chord distance
on the unit sphere. `naturalClusters` looks for a gap in the H0 merge scales.
The second argument is the required gap factor (default 3). Single linkage
can connect groups through a chain of intermediate points. Use
`componentsAt` when you already know the distance cutoff. Both work from a
minimum spanning forest, so raw point clouds need no n × n distance matrix.

## Mapper graphs

```js
import { mapperGraph } from "@gsknnft/tda";

// A loop, read left to right by its x coordinate.
const points = Array.from({ length: 60 }, (_, i) => {
  const t = (2 * Math.PI * i) / 60;
  return [Math.cos(t), Math.sin(t)];
});
const lens = points.map(([x]) => x);
const graph = mapperGraph(points, lens, { epsilon: 0.3, intervals: 5, overlap: 0.3 });
console.log(graph.nodes.length, graph.edges.length); // 8 8: the loop, as a cycle of clusters
```

Mapper summarizes data as a graph. The lens assigns one number per point,
such as a coordinate, a density estimate or a model score. Its range is
covered by overlapping intervals; the points in each interval are split
into single-linkage clusters at `epsilon`; clusters that share points are
joined. Each node lists the original row indices in `members`, so branches
and loops in the graph lead straight back to the rows that form them.
Edges carry the number of shared rows. `maxPairs` caps the total work.

## Time series

```js
import { periodicity, detectRegimeChanges } from "@gsknnft/tda";

const signal = Array.from({ length: 480 }, (_, i) =>
  Math.sin(2 * Math.PI * i / (i < 240 ? 20 : 10))
);
console.log(periodicity(signal.slice(0, 240), { period: 20 }).score);
console.log(detectRegimeChanges(signal, {
  window: 80, step: 20, dim: 3, tau: 5,
}).changeAt);
```

Period and window sizes are in samples. `periodicity` scores the strongest
loop in a normalized delay embedding. `detectRegimeChanges` compares
diagrams across sliding windows. Reported indices identify window starts,
so they can precede a transition. Calibrate thresholds on representative
signals. `topologicalChanges` takes diagrams directly and ignores essential bars.

## Workers

Move expensive computations off the main thread. In Node.js, resolve the
package's worker entry from an ES module.

```js
import { Worker } from "node:worker_threads";
import { wrapWorker } from "@gsknnft/tda";

const url = new URL(import.meta.resolve("@gsknnft/tda/worker"));
const tda = wrapWorker(new Worker(url));
try {
  const result = await tda.cubicalPersistence([[0, 1], [1, 0]]);
  console.log(result.bars.length);
} finally {
  tda.terminate();
}
```

With a bundler, add a one-line worker file to your app and start it with
`new URL(..., import.meta.url)`, which Vite and webpack both understand:

```text
// src/tda.worker.js
import "@gsknnft/tda/worker";

// src/main.js
import { wrapWorker } from "@gsknnft/tda";
const tda = wrapWorker(new Worker(new URL("./tda.worker.js", import.meta.url), { type: "module" }));
```

`new URL("@gsknnft/tda/worker", import.meta.url)` also works in both. Each
pattern is checked by building a real app with Vite 7 and webpack 5 and
running the worker in headless Chrome
([scripts/test-bundlers.mjs](https://github.com/gsknnft/tda/blob/main/scripts/test-bundlers.mjs)).

Without a bundler, pass a module worker to `wrapWorker`. This example
assumes an import map that resolves both package entry points to
browser-accessible ES modules.

```html
<script type="module">
  import { wrapWorker } from "@gsknnft/tda";
  const url = import.meta.resolve("@gsknnft/tda/worker");
  const tda = wrapWorker(new Worker(url, { type: "module" }));
  try {
    console.log(await tda.periodicity([0, 1, 0, -1, 0, 1, 0, -1], { dim: 3 }));
  } finally {
    tda.terminate();
  }
</script>
```

Ordinary inputs are copied. Cubical bar buffers and persistence image
results are transferred back to the caller. As of 0.1.1, workers also
accept a `DistanceMatrix` for Rips and clustering by transferring a packed
copy. The original remains usable.

A computation error rejects that call. Worker failure, message decoding
failure or Node worker exit rejects outstanding calls. Create a new worker
after failure. In browsers, terminate through the wrapper so pending
promises are rejected.

For many independent jobs (point clouds, windows of a series, image tiles,
the pairwise distances of a diagram collection), `workerPool` puts several
workers behind the same API and sends each call to the least busy one. One
diagram is still computed by one worker, because the reduction is
sequential; the gain is in running jobs side by side. On a 15 W laptop
(Core Ultra 7 155U), 48 Rips jobs ran 3x faster on 4 workers and 4x on 8.

```js
import { Worker } from "node:worker_threads";
import { availableParallelism } from "node:os";
import { workerPool } from "@gsknnft/tda";

const url = new URL(import.meta.resolve("@gsknnft/tda/worker"));
const size = Math.max(1, Math.min(8, availableParallelism() - 1));
const pool = workerPool(Array.from({ length: size }, () => new Worker(url)));
const clouds = Array.from({ length: 6 }, (_, k) =>
  Array.from({ length: 24 }, (_, i) => [Math.cos(i / 3.82) * (1 + k), Math.sin(i / 3.82) * (1 + k)]));
try {
  const results = await Promise.all(clouds.map(c => pool.ripsPersistence(c)));
  console.log(results.map(r => r.pairs.filter(p => p.dim === 1).length));
} finally {
  pool.terminate();
}
// [ 1, 1, 1, 1, 1, 1 ]
```

`maxPending` caps the calls in flight across the pool; `pool.busy` shows
the calls each worker holds. In a browser, size the pool from
`navigator.hardwareConcurrency`.

## Limits and performance

Median of five runs after a warm-up, each workload in its own process, on a
15 W laptop (Core Ultra 7 155U, Node 24, Windows). Peak memory is the whole
process, including about 45 MB for Node itself. Reproduce with
[scripts/readme-bench.mjs](https://github.com/gsknnft/tda/blob/main/scripts/readme-bench.mjs);
[VALIDATION.md](https://github.com/gsknnft/tda/blob/main/VALIDATION.md) has
the comparisons with other libraries and the correctness checks.

| Workload | Median | Peak memory |
| --- | ---: | ---: |
| Rips H1, 1,000 points in 2-D | 208 ms | 121 MB |
| Rips H2, 400 points in a cube (edge collapse) | 191 ms | 77 MB |
| Planar alpha, 1,024 points | 36 ms | 90 MB |
| Planar alpha, 16,384 points | 351 ms | 365 MB |
| Image, 512 × 512 noise | 86 ms | 115 MB |
| Volume, 64³ noise | 1,157 ms | 321 MB |
| Mesh, 256 × 256 vertices, lower star | 298 ms | 309 MB |
| Graph, 10,000 nodes, 200,000 edges, flag triangles | 532 ms | 418 MB |
| Persistence image, 12,000 bars, 8-bit | 52 ms | 51 MB |
| Wasserstein, two 660-bar diagrams | 61 ms | 61 MB |

For a memory-sensitive cloud, opt in to `compactCofaceKeys: true` to
reduce coface heap storage where ranks fit in 32 bits. This can slow the
reduction and does not bound the rest of its memory.

- Homology is computed over Z/2 through H2. The alpha API is planar.
- H0 alone computes a minimum spanning forest in quadratic time with linear
  working memory for raw points. Higher-dimensional Rips requires quadratic distance storage. Dense
  filtrations can use substantially more memory for reduction. H2 accepts
  at most 15,000 points. Sample large clouds before increasing budgets.
- Cubical persistence uses radix sorting and union-find. The 3D algorithm
  also reduces square boundaries. Volumes must contain fewer than 2²⁶
  voxels. Memory use can reach hundreds of megabytes for a 128³ volume.
- Exact diagram matching can be expensive for dense diagrams. Filter short
  bars only when their removal is appropriate for your analysis.

[Source and tests](https://github.com/gsknnft/tda) · [Release notes](https://github.com/gsknnft/tda/blob/main/CHANGELOG.md) · [Roadmap](https://github.com/gsknnft/tda/blob/main/ROADMAP.md)

## License

MIT
