// The demo deliberately caps work before constructing pairwise distance matrices.
export const formats = [
  [".csv", "Numeric elevation grid, one row per line, up to 262,144 cells. No header."],
  [".png,.jpg,.jpeg,.webp", "PNG, JPEG or WebP. Large images fit within 640 × 640. Transparency becomes white."],
  [".csv", "2–512 rows of x,y or x,y,z. Optional header."],
  [".csv", "128–4096 evenly spaced rows of value or time,value. Optional header. Times are ignored."],
  [".json", '2–512 vectors. Use [[1,0],[0,1]] or {"labels":["a","b"],"vectors":[[1,0],[0,1]]}.'],
];

const decimal = /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i;
function number(cell, row) {
  if (!decimal.test(cell) || Math.abs(Number(cell)) > 1e100)
    throw Error("Expected a finite decimal number on row " + row + ".");
  return Number(cell);
}

function csv(text, mode) {
  if (!text.trim()) throw Error("The file contains no rows.");
  const lines = text.trim().split(/\r\n?|\n/);
  const first = lines[0].split(",").map(s => s.trim());
  const width = first.length;
  const header = mode !== 0 && first.every(s => /^[a-z_][\w .()-]*$/i.test(s)) &&
    !first.some(s => /^(nan|infinity|null|undefined)$/i.test(s));
  const start = Number(header);
  const height = lines.length - start;
  if (mode === 0 && (width * height > 262144 || width < 2 || height < 2))
    throw Error("Use a rectangular grid of at least 2 × 2 and at most 262,144 cells.");
  if (mode === 2 && (width < 2 || width > 3 || height < 2 || height > 512))
    throw Error(formats[mode][1]);
  if (mode === 3 && (width > 2 || height < 128 || height > 4096))
    throw Error(formats[mode][1]);

  const rows = lines.slice(start).map((line, i) => {
    const row = i + start + 1;
    const cells = line.split(",").map(s => s.trim());
    if (cells.length !== width || cells.some(s => !s)) throw Error("Missing or extra value on row " + row + ".");
    if (mode === 3) return number(cells[width - 1], row);
    return cells.map(s => number(s, row));
  });
  if (mode === 3) return { series: rows, summary: height + " samples" };
  if (mode === 2) return { points: rows, summary: height + " points in " + width + "D" };
  return grid(width, height, Float64Array.from(rows.flat()));
}

function grid(width, height, data) {
  let low = Infinity, high = -Infinity;
  for (const value of data) {
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  // Normalize for rendering and the slider. Preserve the conversion to input units.
  for (let i = 0; i < data.length; i++) data[i] = high === low ? 0 : 100 * ((data[i] - low) / (high - low));
  return { grid: { width, height, data }, low, high, summary: width + " × " + height };
}

export function intensityGrid(width, height, pixels) {
  const values = new Float64Array(width * height);
  for (let i = 0; i < values.length; i++) {
    const p = 4 * i;
    const gray = (2126 * pixels[p] + 7152 * pixels[p + 1] + 722 * pixels[p + 2]) / 10000;
    values[i] = 255 + (gray - 255) * (pixels[p + 3] / 255);
  }
  return grid(width, height, values);
}

async function imageGrid(file) {
  if (!/\.(png|jpe?g|webp)$/i.test(file.name)) throw Error(formats[1][1]);
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 640 / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const brush = new OffscreenCanvas(w, h).getContext("2d");
    brush.drawImage(bitmap, 0, 0, w, h);
    return intensityGrid(w, h, brush.getImageData(0, 0, w, h).data);
  } finally {
    bitmap.close();
  }
}

function embeddings(text) {
  const parsed = JSON.parse(text);
  const vectors = Array.isArray(parsed) ? parsed : parsed?.vectors;
  const labels = parsed?.labels;
  if (!Array.isArray(vectors) || vectors.length < 2 || vectors.length > 512) throw Error(formats[4][1]);
  if (labels !== undefined && (!Array.isArray(labels) || labels.length !== vectors.length ||
    labels.some(label => typeof label !== "string" || !label.trim()))) throw Error("Provide one text label per vector.");
  const dims = vectors[0]?.length;
  vectors.forEach((v, i) => {
    if (!Array.isArray(v) || !dims || dims > 4096 || v.length !== dims ||
        v.some(x => !Number.isFinite(x) || Math.abs(x) > 1e100) || !v.some(x => Math.abs(x) >= 1e-100))
      throw Error("Check vector " + (i + 1) + ". Use nonzero vectors of equal length with 1–4096 numeric components.");
  });
  return { points: vectors, labels: labels ?? vectors.map((_, i) => "#" + (i + 1)),
    summary: vectors.length + " vectors in " + dims + "D" };
}

export async function readData(file, mode) {
  if (!file.size || file.size > 8 * 1024 * 1024) throw Error("Select a nonempty file up to 8 MiB.");
  if (mode === 1) return imageGrid(file);
  const text = (await file.text()).replace(/^\uFEFF/, "");
  return mode === 4 ? embeddings(text) : csv(text, mode);
}
