# Roadmap

`@gsknnft/tda` aims to be the applied topological data analysis toolkit for
JavaScript: no dependencies, no WebAssembly to load, worker-ready, and
with traceable results where the engine can identify rows, pixels or voxels. Research-grade breadth (multiparameter and zigzag
persistence, exotic complexes) is well served by
[`@topolab/tda`](https://www.npmjs.com/package/@topolab/tda); this library
goes after the workflows JavaScript developers actually run.

Items are ordered by how many users they help per unit of work. Nothing here
is a promise of a date.

## Next: reusable public workflows

1. **Image comparison in Studio.** Compare a source with a compressed, resized,
   or segmented copy. Show which topological features survive, which change,
   and where the changed features occur. Export scores and overlays. Existing
   pixel tracing, local collection comparison, and alpha-report review are
   building blocks, not prerequisites still to be built.
2. **3-D volume explorer.** Slice a voxel stack, inspect cavities and tunnels,
   and export labeled results. Use synthetic volumes with known features before
   trying microscopy and CT examples. Keep volume budgets visible; do not present
   this as a medical diagnostic.
3. **Portable analysis results.** Add documented diagram JSON/CSV with explicit
   essential-bar encoding, filtration units, and metadata. Provide example
   imports/exports for GUDHI and Ripser, fixed-length feature vectors with
   train-only bounds, and standalone SVG plots.
4. **Locations on more inputs.** Add representative loop support in point
   clouds and volume features where the algorithm can justify the result;
   distinguish a birth/death coordinate from a full representative cycle.
   Add graph and mesh lower-star filtrations for networks and 3-D surfaces.

## Larger

5. **Scalable comparisons.** Measure candidate count and peak memory for dense
   Wasserstein diagrams before choosing a solver. Keep exact and error-bounded
   approximate methods distinct. Prioritize compressed candidate storage and
   spatial pruning for the current exact path.
6. **2-D alpha complexes.** Validate robust Delaunay predicates and filtration
   radii with GUDHI and degenerate/tied fixtures. Treat 3-D as separate work:
   Delaunay triangulations can be quadratic there. Evaluate Čech after the
   planar alpha result is independently validated.
7. **Sparse Rips with guarantees.** Offer documented approximation bounds
   for clouds beyond the dense limit. Keep exact edge collapse as the default
   benchmark path; report preprocessing costs and retained geometry.

## Measured gaps

`VALIDATION.md` keeps the latest comparison with other libraries. The open
performance gaps are listed there next to the numbers, rather than here, so
they stay current.

Suggestions and use cases are welcome as GitHub issues.
