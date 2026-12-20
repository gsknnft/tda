# Public roadmap

`@gsknnft/tda` brings persistent homology and related analysis tools to
JavaScript and TypeScript. It runs in Node.js and browsers with zero runtime
dependencies. Where the input supports it, results link back to points,
rows, pixels, or voxels.

## Available in 0.2.0

- Compare holes and connected regions in two images and inspect
  where features were born or died. Export the results for further analysis.
- Extract fixed-length diagram features and export JSON or CSV for
  notebooks and machine learning pipelines.
- Explore embedding neighborhoods with Mapper and locate source rows in
  each node. Run independent analyses concurrently in a worker pool.

## Added since 0.2.0

- Inspect voxels in Studio across XY, XZ, and YZ. Jump to the birth and
  death voxels of tunnels and cavities and export the diagram with coordinates.
- Compute planar alpha persistence and compare the squared-radius diagrams
  with GUDHI.
- Fit diagram feature settings on training data, serialize them, and apply
  the same grid and column order to new observations.

## Next

| Who it helps | Expansion | First deliverable |
| --- | --- | --- |
| Analysts moving between JavaScript and Python | Diagram interoperability | A documented GUDHI and Ripser round trip that preserves dimensions, essential bars, and filtration metadata where available |
| People exploring embeddings and survey data | Two-dimensional Mapper lenses | Overlapping rectangular covers, source-row selection, and fixtures with branches and loops |
| People working with networks and surfaces | Graph and mesh filtrations | Lower-star persistence on indexed vertices, edges, and triangles with source indices for filtration events |

## Larger algorithm work

- **Sparse Rips.** Support larger point clouds with an explicitly documented
  approximation bound. Measure memory, error, and runtime against exact Rips.
- **Representative loops.** Return a justified cycle or cocycle on supported
  inputs and label it separately from the simplex or pixel where a bar begins.
- **Additional geometric complexes.** Evaluate Čech and three-dimensional
  alpha complexes separately, with independent reference diagrams and
  explicit resource budgets.
- **Large diagram comparisons.** Profile candidate counts and peak memory on
  overlapping diagrams. Compare exact spatial pruning with error-bounded
  approximation so callers can choose appropriate error and resource budgets.

For performance priorities, see [Validation and performance](VALIDATION.md).
Use cases and contributions are welcome through GitHub issues.
