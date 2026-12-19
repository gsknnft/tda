import { wrapWorker } from "@gsknnft/tda";
import { preview, receive } from "./handoff.js";
import { fillHoles } from "./model.js";
import {
  analyze,
  overlap,
  largestGap,
  specimen,
  enclosed,
  imageOptions,
  weights,
} from "./model.js";

const el = (id) => document.getElementById(id);
const colors = ["#72d9ff", "#ffaf73"];
const library = ["rim", "breach", "filled"].map(specimen);
const selected = library.slice(0, 2);
let previewPair;
const results = new WeakMap();
let dim = 1,
  raw = false,
  timer,
  version = 0,
  db,
  worker;
function error(e) {
  el("error").textContent = e.message;
}
function toggle(id, on) {
  el(id).setAttribute("aria-pressed", String(on));
}

function paint(canvas, grid, level, color) {
  const { width, height, data } = grid;
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d"),
    pixels = ctx.createImageData(width, height);
  const ink = parseInt(color.slice(1), 16);
  const gaps = level !== null && dim === 1 ? enclosed(grid, level).mask : null;
  const highlight = [186, 141, 255];
  for (let i = 0; i < data.length; i++) {
    const value = data[i];
    for (let j = 0; j < 3; j++) {
      const channel = (ink >> (16 - 8 * j)) & 255;
      pixels.data[4 * i + j] =
        level === null
          ? value
          : gaps?.[i] === 2
            ? highlight[j] * (0.54 + (0.28 * value) / 255)
            : value <= level
              ? channel * (1 - (0.38 * value) / (level + 1))
              : 14 + j * 5 + (255 - value) * 0.14 + (value % 32 < 3 ? 24 : 0);
    }
    pixels.data[4 * i + 3] = 255;
  }
  ctx.putImageData(pixels, 0, 0);
}

function draw() {
  const pair = selected.map((grid) => results.get(grid));
  if (pair.some((r) => r?.mode !== el("weight").value)) return;
  const level = Number(el("cut").value);
  el("legend").hidden = raw || dim === 0;
  el("value").textContent = "Cutoff " + level;
  const rows = pair.map((r) => r.counts[dim]);
  const ctx = el("plot").getContext("2d");
  const max = Math.max(1, ...rows[0], ...rows[1]);
  ctx.clearRect(0, 0, 1024, 120);
  ctx.font = "15px monospace";
  ctx.fillStyle = "#acbdc8";
  ctx.fillText(max, 1, 15);
  ctx.fillText(0, 1, 114);
  const x = (i) => 54 + (965 * i) / 255;
  for (const y of [10, 60, 110]) ctx.fillRect(54, y, 965, 0.5);
  rows.forEach((row, k) => {
    const grid = selected[k],
      { counts } = pair[k];
    el("name" + k).textContent = grid.name;
    paint(el("view" + k), grid, raw ? null : level, colors[k]);
    el("stats" + k).textContent =
      counts[0][level] + " regions · " + counts[1][level] + " holes";
    ctx.beginPath();
    row.forEach((n, i) => ctx.lineTo(x(i), 110 - (100 * n) / max));
    ctx.strokeStyle = colors[k];
    ctx.lineWidth = k ? 3 : 5;
    ctx.setLineDash(k ? [8, 4] : []);
    ctx.stroke();
  });
  ctx.fillStyle = "white";
  ctx.fillRect(x(level), 0, 2, 120);
  const jump = largestGap(...rows);
  el("jump").disabled = jump === null;
  const diff = rows[1][level] - rows[0][level],
    feature = dim ? "hole" : "region";
  el("insight").textContent = diff
    ? "B has " +
      Math.abs(diff) +
      (diff > 0 ? " more " : " fewer ") +
      feature +
      (Math.abs(diff) === 1 ? "" : "s") +
      " than A at this cutoff."
    : jump === null
      ? "Both images have the same " + feature + " count at every cutoff."
      : "Counts match here. The largest gap occurs at cutoff " + jump + ".";
  const score = overlap(...pair.map((r) => r.images[dim]));
  el("score").textContent =
    score === null
      ? "No finite " + feature + " bars"
      : (100 * score).toFixed(1) + "% " + feature + " overlap";
}

function stop() {
  clearInterval(timer);
  timer = null;
  el("play").textContent = "▶ Play";
}
function seek(t) {
  stop();
  el("cut").value = t;
  draw();
}
el("cut").oninput = () => seek(el("cut").value);
el("plot").onclick = (e) =>
  seek(
    Math.round(
      (((1024 * e.offsetX) / el("plot").clientWidth - 54) * 255) / 965,
    ),
  );
el("jump").onclick = () =>
  seek(largestGap(...selected.map((g) => results.get(g).counts[dim])));
el("play").onclick = () => {
  if (timer) return stop();
  el("play").textContent = "Ⅱ Pause";
  timer = setInterval(() => {
    el("cut").value = (Number(el("cut").value) + 1) % 256;
    draw();
  }, 60);
};
for (const id of ["holes", "regions", "slice", "original"])
  el(id).onclick = () => {
    if (id === "holes" || id === "regions") dim = Number(id === "holes");
    else raw = id === "original";
    toggle("holes", dim === 1);
    toggle("regions", dim === 0);
    toggle("slice", !raw);
    toggle("original", raw);
    draw();
  };

function renderLibrary() {
  el("library").replaceChildren();
  for (const grid of library) {
    const item = document.createElement("div");
    item.className = "item";
    const thumb = document.createElement("canvas"),
      label = document.createElement("span");
    paint(thumb, grid, null, colors[0]);
    label.textContent = label.title = grid.name;
    item.append(thumb, label);
    function button(text, title, click) {
      const b = document.createElement("button");
      b.textContent = text;
      b.title = title;
      b.setAttribute("aria-label", title);
      b.onclick = () => Promise.resolve(click()).catch(error);
      item.append(b);
      return b;
    }
    ["A", "B"].forEach((side, k) => {
      button(side, "Use " + grid.name + " as " + side, () => {
        selected[k] = grid;
        return refresh();
      }).setAttribute("aria-pressed", String(grid === selected[k]));
    });
    if (grid.imported)
      button("×", "Remove " + grid.name, async () => {
        if (!confirm("Remove " + grid.name + " from this library?")) return;
        if (db) await store("delete", grid.id);
        library.splice(library.indexOf(grid), 1);
        selected.forEach((g, k) => {
          if (g === grid) selected[k] = library[k];
        });
        await refresh();
      });
    el("library").append(item);
  }
}

async function refresh() {
  el("preview").hidden =
    !previewPair || selected.some((g, k) => g !== previewPair[k]);
  const token = ++version;
  stop();
  renderLibrary();
  el("jump").disabled = el("save").disabled = true;
  el("status").textContent = "Analyzing…";
  const mode = el("weight").value;
  el("score").textContent = "Calculating…";
  for (const grid of selected.slice()) {
    const previous = results.get(grid);
    if (previous?.mode !== mode) {
      const result = await analyze(worker, grid, mode, previous);
      if (token !== version) return;
      results.set(grid, result);
    }
  }
  el("status").textContent = "● Local worker" + (db ? "" : " · session only");
  el("save").disabled = false;
  draw();
}

el("weight").onchange = () => refresh().catch(error);
el("save").onclick = () => {
  const report = {
    format: "tda-studio/1",
    cutoff: Number(el("cut").value),
    connectivity: 4,
    imageOptions: { ...imageOptions, weight: weights[el("weight").value] },
    dimension: dim,
    overlap: overlap(...selected.map((g) => results.get(g).images[dim])),
    comparison: selected.map(({ name, width, height }, k) => {
      const { counts, images, pairs } = results.get(selected[k]);
      return {
        name,
        width,
        height,
        counts: counts.map((r) => [...r]),
        images: images.map((r) => [...r]),
        pairs,
      };
    }),
  };
  const url = URL.createObjectURL(
    new Blob(
      [JSON.stringify(report, (_, v) => (v === Infinity ? "Infinity" : v))],
      { type: "application/json" },
    ),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "tda-comparison.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

function store(op, value) {
  return new Promise((resolve, reject) => {
    const tx = db.transaction(
      "images",
      op === "getAll" ? "readonly" : "readwrite",
    );
    const table = tx.objectStore("images");
    const request = op === "getAll" ? table.getAll() : table[op](value);
    tx.oncomplete = () => resolve(request.result);
    tx.onabort = () => reject(tx.error);
  });
}
async function decode(file) {
  if (
    !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
    file.size > 8388608
  )
    throw Error("Choose PNG, JPEG or WebP images up to 8 MiB each.");
  const bitmap = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 320 / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    const width = (canvas.width = Math.max(
      1,
      Math.round(bitmap.width * scale),
    ));
    const height = (canvas.height = Math.max(
      1,
      Math.round(bitmap.height * scale),
    ));
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "white";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(bitmap, 0, 0, width, height);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    const data = Uint8Array.from({ length: width * height }, (_, i) =>
      Math.round(
        0.2126 * rgba[i * 4] +
          0.7152 * rgba[i * 4 + 1] +
          0.0722 * rgba[i * 4 + 2],
      ),
    );
    return {
      width,
      height,
      data,
      id: crypto.randomUUID(),
      name: file.name,
      imported: true,
    };
  } finally {
    bitmap.close();
  }
}
async function ingest(files) {
  el("error").textContent = "";
  const added = [];
  for (const file of files) {
    try {
      const grid = await decode(file);
      if (db) await store("put", grid);
      added.push(grid);
      library.push(grid);
    } catch (e) {
      error(e);
    }
  }
  if (!added.length) return;
  if (added.length > 1) selected[0] = added[0];
  selected[1] = added[1] ?? added[0];
  await refresh();
}

try {
  worker = wrapWorker(
    new Worker(import.meta.resolve("@gsknnft/tda/worker"), { type: "module" }),
  );
  try {
    db = await new Promise((resolve, reject) => {
      const request = indexedDB.open("tda-studio", 1);
      request.onupgradeneeded = () =>
        request.result.createObjectStore("images", { keyPath: "id" });
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    library.push(...(await store("getAll")));
  } catch {
    db = null;
    error(Error("Storage unavailable. Imports last for this session only."));
  }
  const incoming = receive();
  if (incoming) {
    const { grid, level } = incoming;
    const filled = fillHoles(grid, level);
    selected[0] = grid;
    selected[1] = filled.grid;
    library.unshift(...selected);
    el("cut").value = level;
    el("preview").hidden = false;
    el("preview").textContent = filled.count
      ? "Temporary preview at cutoff " +
        level +
        ". B fills " +
        filled.count +
        (filled.count === 1 ? " enclosed hole." : " enclosed holes.") +
        " Move the slider to inspect the edit at other cutoffs."
      : "No holes at cutoff " +
        level +
        ". Both temporary images are identical.";
    previewPair = selected.slice();
  }
  await refresh();
  for (const k of [0, 1])
    el("barcode" + k).onclick = () => {
      stop();
      try {
        preview("/barcode", selected[k], Number(el("cut").value));
      } catch (e) {
        error(e);
      }
    };
  el("add").onclick = () => el("files").click();
  el("files").onchange = (e) => {
    ingest([...e.target.files]).catch(error);
    e.target.value = "";
  };
  window.ondragover = (e) => e.preventDefault();
  window.ondrop = (e) => {
    e.preventDefault();
    ingest([...e.dataTransfer.files]).catch(error);
  };
  if ("serviceWorker" in navigator)
    navigator.serviceWorker.register("/sw.js").catch(error);
} catch (e) {
  el("status").textContent = "Startup failed";
  error(e);
}
