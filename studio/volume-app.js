import { diagramToJSON, wrapWorker } from "@gsknnft/tda";
import { coordinates, exampleVolume, parseVolume, sliceAxes, sliceValues } from "./volume.js";

const el = id => document.getElementById(id);
const axisNames = ["X", "Y", "Z"];
const numberFormat = new Intl.NumberFormat("en", { maximumSignificantDigits: 5, useGrouping: false });
function format(n) {
  const magnitude = Math.abs(n);
  if (Number.isFinite(n) && (magnitude >= 1e6 || (magnitude > 0 && magnitude < 1e-3)))
    return n.toExponential(4);
  return numberFormat.format(n);
}
let volume, name, low, high, cutoff, selected, result, worker;
let rows = [[], [], []];
let analysisId = 0;
let fileId = 0;

function axis() {
  return Number(el("axis").value);
}

function setSlice(value) {
  el("slice").max = [volume.width, volume.height, volume.depth][axis()] - 1;
  el("slice").value = value ?? Math.floor(Number(el("slice").max) / 2);
}

function draw() {
  const slice = Number(el("slice").value);
  const a = axis();
  const { width, height, values } = sliceValues(volume, a, slice);
  const [u, v] = sliceAxes(a);
  const canvas = el("image");
  const scale = Math.max(1, Math.floor(384 / Math.max(width, height)));
  canvas.width = width * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext("2d");
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      ctx.fillStyle = values[y * width + x] <= cutoff ? "#86d9cd" : "#253642";
      ctx.fillRect(x * scale, y * scale, scale, scale);
    }
  }
  if (selected?.point[a] === slice) {
    const [x, y] = [selected.point[u] * scale, selected.point[v] * scale];
    ctx.strokeStyle = "#ffd166";
    ctx.lineWidth = 2;
    ctx.strokeRect(x + 1, y + 1, scale - 2, scale - 2);
  }
  el("slice-value").textContent = `${axisNames[a]} = ${slice} / ${el("slice").max}`;
  el("plane-note").textContent = `${axisNames[u]} runs left to right. ${axisNames[v]} runs top to bottom.`;
  el("cutoff-value").textContent = format(cutoff);
  if (result) {
    const counts = [0, 0, 0];
    const { dim, birth, death, length } = result.bars;
    for (let i = 0; i < length; i++) {
      if (birth[i] <= cutoff && cutoff < death[i]) counts[dim[i]]++;
    }
    const [components, tunnels, cavities] = counts;
    el("counts").textContent = [
      `${components} ${components === 1 ? "component" : "components"}`,
      `${tunnels} ${tunnels === 1 ? "tunnel" : "tunnels"}`,
      `${cavities} ${cavities === 1 ? "cavity" : "cavities"} at this cutoff`,
    ].join(" · ");
  }
}

function eventCell(row, value, index, label) {
  const cell = row.insertCell();
  const point = coordinates(index, volume);
  if (!point) {
    cell.textContent = format(value);
    return;
  }
  const button = document.createElement("button");
  button.textContent = format(value);
  button.setAttribute("aria-label", `${label} ${format(value)} at voxel (${point.join(", ")})`);
  button.setAttribute("aria-pressed", "false");
  button.addEventListener("click", () => {
    selected?.button.setAttribute("aria-pressed", "false");
    selected = { point, button };
    button.setAttribute("aria-pressed", "true");
    cutoff = value;
    const span = high / 2 - low / 2;
    el("cutoff").value = span ? 1000 * ((value / 2 - low / 2) / span) : 0;
    setSlice(point[axis()]);
    el("event-note").textContent = `${label} at voxel (${point.join(", ")}), cutoff ${format(value)}.`;
    draw();
  });
  cell.append(button);
}

function showBars() {
  selected = null;
  el("event-note").textContent = "Choose a birth or death to jump to its voxel and cutoff. Each marker shows a filtration event.";
  const body = el("bars");
  body.replaceChildren();
  const bars = rows[Number(el("dimension").value)];
  for (const bar of bars.slice(0, 40)) {
    const row = body.insertRow();
    eventCell(row, bar.birth, bar.birthAt, "Birth");
    eventCell(row, bar.death, bar.deathAt, "Death");
    row.insertCell().textContent = format(bar.death - bar.birth);
  }
  el("bar-note").textContent = bars.length > 40
    ? `Showing the 40 longest of ${bars.length} bars. The export includes every bar.`
    : result ? `${bars.length} bars in this dimension.` : "";
}

async function analyze() {
  const id = ++analysisId;
  worker?.terminate();
  const connectivity = Number(el("connectivity").value);
  result = null;
  rows = [[], [], []];
  showBars();
  el("counts").textContent = "";
  el("save").disabled = true;
  el("status").textContent = "Computing…";
  el("error").textContent = "";
  draw();
  try {
    worker = wrapWorker(new Worker(import.meta.resolve("@gsknnft/tda/worker"), { type: "module" }));
    const output = await worker.cubicalPersistence3d(volume, { connectivity });
    if (id !== analysisId) return;
    result = output;
    for (const bar of output.pairs) rows[bar.dim].push(bar);
    for (const bars of rows) bars.sort((a, b) =>
      Number(b.death === Infinity) - Number(a.death === Infinity)
      || (b.death / 2 - b.birth / 2) - (a.death / 2 - a.birth / 2)
      || a.birth - b.birth);
    el("status").textContent = "Analysis ready";
    el("save").disabled = false;
    showBars();
    draw();
  } catch (error) {
    if (id !== analysisId) return;
    el("status").textContent = "Analysis failed";
    el("error").textContent = error.message;
  } finally {
    if (id === analysisId) {
      worker?.terminate();
      worker = null;
    }
  }
}

function loadVolume(data, label, dimension, initialCutoff) {
  volume = data;
  name = label;
  low = Infinity;
  high = -Infinity;
  for (const value of data.data) {
    low = Math.min(low, value);
    high = Math.max(high, value);
  }
  const position = initialCutoff === undefined ? 250 : Math.round(1000 * (initialCutoff - low) / (high - low));
  el("cutoff").disabled = low === high;
  el("cutoff").value = position;
  cutoff = initialCutoff ?? low * (1 - position / 1000) + high * (position / 1000);
  el("source").textContent = `${label} · ${data.width} × ${data.height} × ${data.depth}`;
  el("dimension").value = dimension;
  setSlice();
  void analyze();
}

function useExample(kind) {
  fileId++;
  const cavity = kind === "cavity";
  loadVolume(exampleVolume(kind), cavity ? "Hollow shell" : "Solid torus", cavity ? "2" : "1", 2);
}

for (const button of document.querySelectorAll("[data-example]")) {
  button.addEventListener("click", () => useExample(button.dataset.example));
}
el("axis").addEventListener("change", () => { setSlice(selected?.point[axis()]); draw(); });
el("slice").addEventListener("input", draw);
el("cutoff").addEventListener("input", () => {
  const t = Number(el("cutoff").value) / 1000;
  cutoff = low * (1 - t) + high * t;
  draw();
});
el("dimension").addEventListener("change", () => { showBars(); draw(); });
el("connectivity").addEventListener("change", analyze);
el("open").addEventListener("click", () => el("file").click());
el("file").addEventListener("change", async () => {
  const file = el("file").files[0];
  el("file").value = "";
  if (!file) return;
  const id = ++fileId;
  try {
    if (file.size > 8 * 1024 * 1024) throw new Error("The volume file is over 8 MiB.");
    const data = parseVolume(await file.text());
    if (id === fileId) loadVolume(data, file.name, "2");
  } catch (error) {
    if (id === fileId) el("error").textContent = error.message;
  }
});
el("save").addEventListener("click", () => {
  if (!result) return;
  const { width, height, depth } = volume;
  const doc = {
    ...diagramToJSON(result.pairs),
    volume: { name, width, height, depth, order: "x-fastest", connectivity: Number(el("connectivity").value) },
    events: result.pairs.map(bar => ({
      birth: coordinates(bar.birthAt, volume),
      death: coordinates(bar.deathAt, volume),
    })),
  };
  const url = URL.createObjectURL(new Blob([JSON.stringify(doc)], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "volume-diagram.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
useExample("cavity");
