# Changelog

## 0.1.0

First release.

- Vietoris–Rips persistent homology for H0, H1 and H2 over Z/2. It uses the Ripser algorithm: cohomology, implicit cofaces, zero-apparent pairs and clearing. The default threshold is the enclosing radius.
- `DistanceMatrix`, built from points (Euclidean, Manhattan, Chebyshev or a custom metric), a square matrix, a function, phases or a correlation matrix.
- Diagram distances: bottleneck and p-Wasserstein, with exact handling of essential bars.
- Diagram summaries: Betti numbers and curves, persistent entropy, landscapes, total persistence, and significant bars.
- Time series: delay embedding, `periodicity` (after SW1PerS), and `detectRegimeChanges` and `topologicalChanges` (a two-sample energy statistic scaled by structure size), plus `topologicalDrift`.
- Clustering: `componentsAt` and `naturalClusters`.
