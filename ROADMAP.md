# Public roadmap

`@gsknnft/tda` brings persistent homology and related analysis tools to
JavaScript and TypeScript. It runs in Node.js and browsers with zero runtime
dependencies. Where the input supports it, results link back to points,
rows, pixels, voxels, edges, or cycles.

## Available in 0.3.0

- **Graphs and meshes.** `graphPersistence` for weighted networks (optionally
  with flag triangles, so cycles die) and `lowerStarPersistence` for
  functions on triangle meshes. Every bar names the simplices that create
  and destroy it, and `representatives: true` returns a cycle for every
  loop. Checked against GUDHI's simplex tree.
- **Planar alpha complexes.** `alphaPersistence2d` with exact predicates,
  checked against GUDHI; tens of milliseconds for a thousand points.
- **Volumes in Studio.** Inspect XY, XZ, and YZ slices, jump to the birth and
  death voxels of tunnels and cavities, and export the diagram with coordinates.
- **Fitted features.** Fit diagram feature settings on training data,
  serialize them, and apply the same grid and column order to new observations.

## Available in 0.2.0

- Compare holes and connected regions in two images and see where features
  were born or died. Export the results for further analysis.
- Extract fixed-length diagram features and export JSON or CSV for
  notebooks and machine learning pipelines.
- Explore embedding neighborhoods with Mapper and locate source rows in
  each node. Run independent analyses concurrently in a worker pool.

## Next

| Who it helps | Expansion | First deliverable |
| --- | --- | --- |
| People clustering noisy embeddings | Density-aware clustering | Mutual-reachability distances (core-distance weighting) on the existing spanning forest, measured against single linkage on bridged and variable-density fixtures. Not called HDBSCAN until hierarchical condensation and cluster selection exist |
| People comparing many diagrams | Sliced Wasserstein | A seeded `slicedWasserstein(a, b, { directions })` with its accuracy and runtime published as the number of directions varies, beside the exact sparse solver |
| Analysts moving between JavaScript and Python | Diagram interoperability | A documented GUDHI and Ripser round trip that preserves dimensions, essential bars, and filtration metadata where available |
| People exploring embeddings and survey data | Two-dimensional Mapper lenses | Overlapping rectangular covers, source-row selection, and fixtures with branches and loops |

## Larger algorithm work

- **Sparse Rips.** Support larger point clouds with an explicitly documented
  approximation bound. Measure memory, error, and runtime against exact Rips.
- **Representative cycles for Rips and images.** Graphs and meshes have them;
  extend them to point clouds and pixel grids where a cycle can be justified,
  labelled separately from the simplex or pixel where a bar begins.
- **Three-dimensional alpha complexes.** Useful on well-behaved 3-D clouds,
  but a 3-D Delaunay triangulation can have quadratically many simplices in
  the worst case, so it would complement Rips with edge collapse, not replace
  it. Evaluate against independent reference diagrams with explicit budgets.
- **Large diagram comparisons.** Profile candidate counts and peak memory on
  overlapping diagrams. Compare exact spatial pruning with error-bounded
  approximation so callers can choose appropriate error and resource budgets.

For performance priorities, see [Validation and performance](VALIDATION.md).
Use cases and contributions are welcome through GitHub issues.
