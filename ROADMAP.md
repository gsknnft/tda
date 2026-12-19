# Roadmap

`@gsknnft/tda` aims to be the applied topological data analysis toolkit for
JavaScript: no dependencies, no WebAssembly to load, worker-ready, and
explainable, so every result can be traced back to the rows, pixels or voxels
that produced it. Research-grade breadth (multiparameter and zigzag
persistence, exotic complexes) is well served by
[`@topolab/tda`](https://www.npmjs.com/package/@topolab/tda); this library
goes after the workflows JavaScript developers actually run.

Items are ordered by how many users they help per unit of work. Nothing here
is a promise of a date.

## Next

1. **Representative cycles.** For each H1 bar of a point cloud, return the
   points that form the loop, and the voxels around each 3-D tunnel. Images
   already report the pixel where each bar is born and dies; this brings the
   same "show me where" to point clouds and volumes.
2. **Graph and mesh filtrations.** Persistence of a function on the vertices
   of a graph or a triangle mesh (lower-star filtration), and of weighted
   graphs such as correlation or similarity networks. Covers 3-D meshes from
   three.js or glTF, road and social networks, and graph features for ML.
3. **One-call ML features.** A fixed-length vector per diagram (statistics,
   Betti curves, landscapes, images) with bounds fitted on training data, so a
   diagram drops straight into any classifier or regression model.
4. **Interoperability.** Read and write diagrams in the formats GUDHI, Ripser
   and giotto-tda use, so results can be checked against or moved to Python.
5. **Plots without a plotting library.** SVG strings for barcodes, persistence
   diagrams and Mapper graphs, usable in Node reports and in the browser.

## Larger

6. **Alpha complexes in 2-D and 3-D.** For low-dimensional clouds the alpha
   complex has linear size where Rips is quadratic, so 100,000-point clouds
   become practical. Needs a robust Delaunay triangulation written here, which
   is the main cost.
7. **Faster distances between large collections of diagrams.** An auction
   algorithm for Wasserstein, approximate distances with error bounds, and
   nearest-diagram search for retrieval.
8. **Sparse Rips with guarantees.** An approximation that bounds the change
   in the diagram, for clouds beyond the dense limit.

## Measured gaps

`VALIDATION.md` keeps the latest comparison with other libraries. The open
performance gaps are listed there next to the numbers, rather than here, so
they stay current.

Suggestions and use cases are welcome as GitHub issues.
