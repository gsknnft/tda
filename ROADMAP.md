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

## Next

| Who it helps | Expansion | First deliverable |
| --- | --- | --- |
| Analysts moving between JavaScript and Python | Diagram interoperability | A documented GUDHI and Ripser round trip that preserves dimensions, essential bars, and filtration metadata where available |
| Teams training models on diagrams | Reusable vectorization | Fit common bounds on training diagrams and serialize settings so inference uses the same grid, weights, and feature order |
| People exploring embeddings and survey data | Two-dimensional Mapper lenses | Overlapping rectangular covers, source-row selection, and fixtures with branches and loops |
| People inspecting segmented volumes or voxel models | Volume exploration in Studio | Interactive slice controls, known cavity and tunnel examples, and export of the persistence diagram and event coordinates |
| People working with networks and surfaces | Graph and mesh filtrations | Lower-star persistence on indexed vertices, edges, and triangles with source indices for filtration events |

## Larger algorithm work

- **Sparse Rips.** Support larger point clouds with an explicitly documented
  approximation bound. Measure memory, error, and runtime against exact Rips.
- **Representative loops.** Return a justified cycle or cocycle on supported
  inputs and label it separately from the simplex or pixel where a bar begins.
- **2-D alpha complexes.** Validate Delaunay predicates and filtration radii
  against GUDHI, including duplicate and cocircular data. Evaluate Čech and
  three-dimensional alpha complexes separately.
- **Large diagram comparisons.** Profile candidate counts and peak memory on
  overlapping diagrams. Compare exact spatial pruning with error-bounded
  approximation so callers can choose appropriate error and resource budgets.

For performance priorities, see [Validation and performance](VALIDATION.md).
Use cases and contributions are welcome through GitHub issues.
