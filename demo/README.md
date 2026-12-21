# Browser examples

## Volume explorer

Run `pnpm studio` from this checkout and open
[Volume explorer](http://127.0.0.1:4188/volume). The hollow shell encloses one
cavity and the solid torus has one tunnel at their starting cutoffs.
Choose XY, XZ, or YZ, move through slices, and move the cutoff to see when
features appear or disappear. Choose a birth or death in the table to jump
to its voxel and filtration value. Counts describe the whole volume.

Import local JSON with `width`, `height`, `depth`, and flat `data`, indexed
as `(z * height + y) * width + x`. Each axis can contain up to 64 voxels.
Files can be up to 8 MiB. The worker computes 6- or 26-connected cubical
persistence. Export a portable diagram with grid dimensions, connectivity,
and zero-based event coordinates. The data stays in the browser.

## Shape check

Run `pnpm studio` from the repository root and open
[Shape check](http://127.0.0.1:4188/lab). Drop an original and a copy
(compressed, resized, segmented or edited; PNG, JPEG or WebP, analysed at up
to 320 px), or try the two samples: a thin bridge that lossy averaging
breaks, and a ring with noise on thousands of pixels whose shapes survive.
Dark regions and the gaps they enclose are matched across both images with
`compareImages`. Lost features are marked on the original, gained ones on
the copy, moved ones on both; the table says what happened and where.
Brightness reads luminance over white with 4-connectivity; transparency
reads inverse alpha with 8-connectivity. The noise floor defaults to 5% of
the value range. Export the changes as CSV, or both diagrams as JSON for
Python and GUDHI. Nothing is uploaded.

Heavy JPEG compression shows up as many short-lived regions from block
ringing; raise the noise floor to see only the larger changes.

## Collection explorer

Run `pnpm studio` from the repository root and open
[Collection](http://127.0.0.1:4188/collection). Choose up to 1,024 comparable
images. Transparency measures inverse alpha with 8-connectivity. Brightness
measures luminance over white with 4-connectivity. Each image is fitted to
240 px on the long edge without upscaling. A single worker processes the
images in sequence. The page retains thumbnails and two 12 × 12 vectors
per scored image. Comparisons use Dice overlap on the concatenated vectors.

Choose a reference image to rank all other scored images against it.
The overall score uses both channels together. Region and hole scores
show each channel independently. A channel reads **no features** when
both images have zero mass there. The JSON export adds the reference
and its ranked matches alongside the usual nearest neighbors.

Choose **Most unusual first** to see images whose nearest neighbor has
low overlap. The comparison uses finite feature lifetimes, so images with
no finite features have no score. A match cannot establish identity,
authenticity or ownership. Exported JSON contains file names and scores.

### TDA Studio

From this checkout run `pnpm studio` and open [TDA Studio](http://127.0.0.1:4188/).
The app runs the worker from a fresh local tarball install. After the service
worker finishes caching the app, it can run offline on the same origin.
Use the browser's install command where available. Close all Studio windows
and reopen after restarting the server to activate a newly cached version.

Start with Caldera and Open rim at cutoff 85. Purple fills enclosed gaps.
The opening lets the exterior reach one basin, leaving B with two holes
instead of three. Play the sweep or jump to the first maximum absolute
count difference for the selected feature. Switch to Regions to see merging.

Drop two PNG, JPEG or WebP files (8 MiB each) to compare an original and
an edit. One file replaces B. The library keeps grayscale copies locally in
IndexedDB, scaled to fit 320 × 320 without upscaling, with alpha over white.
The × button deletes a stored copy. Browser site-data clearing also removes them.

The score compares finite bars in one dimension using continuous Dice overlap
of two 20 × 20 persistence images (both axes 0–255, sigma 10). The default
weight is lifetime. Uniform gives each bar equal weight, squared emphasizes
long-lived features, and arctan uses atan(lifetime / 32). The selector reuses
the diagrams and the exported comparison records the weight.
Two empty images have no score. Similarity ignores location and can change
with image resolution or contrast. Use comparable inputs. JSON reports include
names, dimensions, curves, fingerprints and bars (infinite death as `"Infinity"`),
without the source pixels.

### Packed worker check

Click a bar in the viewer or choose it from the feature list. White pixels mark
the selected region, gold pixels mark the selected hole, and the pink box
follows its extent. The region grows from its birth pixel. A hole is traced
from its last pixel to fill. Scrub the slider to see the feature evolve or
click the scale above the bars to clear selection. **Preview hole fill**
opens Studio in another tab at the same cutoff, with the original in A and a
temporary edit in B. Only enclosed background pixels are lowered to the cutoff.
This can also fill intentional details such as the center of a letter O.
Use **View barcode** on either side to inspect its feature lifetimes.
Previews use the tab's session storage during navigation and are discarded on
reload. They never enter the saved library. Each port has its own local library.

Run `pnpm demo:packed` for the [image-to-barcode consumer](http://127.0.0.1:4187/).
It builds, packs and installs the tarball in a temporary project, exercises
the installed Node worker, then serves only that installation's modules and
the consumer page. In a browser, look for **PASS · packed module worker**.
The page checks a known hole, typed arrays, invalid input and a subsequent
successful request on the same module worker. Adjust the cutoff or open a
local PNG, JPEG or WebP. Use Ctrl+C to stop the server.

### Interactive field guide

From a source checkout with development dependencies installed, run `pnpm demo`
and open [the local demo](http://127.0.0.1:4179/). Raise the water from 37 to
44 to see four lakes merge into one. Switch to Image to see regions join while
their holes survive. Point cloud and Embeddings explore clustering sensitivity.
Time series compares cycle scores before and after adding noise. Detected
changes mark window starts, so they can precede the injected transition.

Each view starts with synthetic data. Choose **Open local file** to replace
the example. Files stay in browser memory, one per view, until you replace
them, choose **Use example**, or reload. The browser runs TDA in a module
worker and reuses grid barcodes as you move the threshold. The loopback
server only serves static assets. The demo limits files to 8 MiB each.

Below each example, **Persistence image** plots finite bars by birth and
lifetime alongside their Gaussian heatmap. Start with Time series, select H1,
and move the noise control. Compare that to Terrain, where a change in water
level changes the displayed slice but leaves the full elevation diagram intact.
Change the smoothing and resolution to see their effect on the same bars.

**Save feature vector** exports raw row-major pixel masses, dimension, grid,
bandwidth and preprocessing metadata. The color scale is relative to each
image's peak. The demo normalizes distances and levels before building
features. Imported clouds, signals and grids use per-file scales, so use
shared training-set scales instead when absolute differences matter. Time
series use at most 128 four-coordinate delay vectors for this visualization.

| View | Accepted input | What to try |
|---|---|---|
| Terrain | Rectangular CSV of elevations, no header, at least 2 × 2 and up to 262,144 cells | Raise the water level in the original elevation units. The plot marks up to 200 basin minima. |
| Image | PNG, JPEG or WebP, scaled to fit 640 × 640 | Adjust the brightness cutoff. Transparent areas are composited over white. |
| Point cloud | 2–512 CSV rows of `x,y` or `x,y,z` | Adjust the gap factor. The plot shows x and y, while distances use every coordinate. |
| Time series | 128–4096 evenly spaced CSV rows of `value` or `time,value` | Adjust the delay in samples. Times are ignored. Gold markers report zero-based window starts. |
| Embeddings | JSON array of 2–512 equal-length nonzero vectors, up to 4096 dimensions, or the labeled form below | Adjust the gap factor. The canvas previews the first 12 labels. |

Use plain, unquoted CSV with one row per line. Point clouds and time series
allow a single optional header. For labeled embeddings, try this JSON file.

```json
{"labels":["north","up","east","right"],"vectors":[[0,1],[0,2],[1,0],[2,0]]}
```

**Save results** downloads the current analysis as JSON, including the
source filename, control setting and relevant measurements. Cluster exports
include a zero-based group ID for every input row in order, plus any embedding
labels. Review filenames and labels before sharing results.
