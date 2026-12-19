import { comparisonToCSV, diagramToJSON, wrapWorker } from "@gsknnft/tda";
import { changes, connectivityFor, defaultFloor, describe, fitSize, markers, toGrid, verdict } from "./lab.js";
import { labSamples } from "./lab-samples.js";

const el = (id) => document.getElementById(id);
const client = wrapWorker(new Worker(import.meta.resolve("@gsknnft/tda/worker"), { type: "module" }));
const state = { a: null, b: null, names: { a: "", b: "" }, comparison: null, manualFloor: false, run: 0 };
const colors = { lost: "#ffaf73", gained: "#72d9ff", moved: "#ffd166" };

el("status").textContent = "Ready";

async function readImage(file) {
  if (file.size > 16 * 1024 * 1024) throw Error(file.name + " is over 16 MiB");
  const bitmap = await createImageBitmap(file);
  try {
    const { width, height } = fitSize(bitmap.width, bitmap.height);
    const canvas = new OffscreenCanvas(width, height);
    const ctx = canvas.getContext("2d");
    ctx.drawImage(bitmap, 0, 0, width, height);
    return { width, height, rgba: ctx.getImageData(0, 0, width, height).data };
  } finally {
    bitmap.close();
  }
}

/** Keep the decoded pixels so switching the mode needs no re-read. */
const fromPixels = (image) => ({ ...image, kind: "pixels" });
const fromGrid = (grid) => ({ kind: "grid", grid });
const gridOf = (input, mode) =>
  input.kind === "grid" ? input.grid : toGrid(input.rgba, input.width, input.height, mode);

function draw(side, grid, marks) {
  const canvas = el(side === "a" ? "canvasA" : "canvasB");
  canvas.width = grid.width;
  canvas.height = grid.height;
  const ctx = canvas.getContext("2d");
  const pixels = ctx.createImageData(grid.width, grid.height);
  for (let i = 0; i < grid.data.length; i++) {
    const v = Math.max(0, Math.min(255, grid.data[i]));
    pixels.data.set([v, v, v, 255], 4 * i);
  }
  ctx.putImageData(pixels, 0, 0);
  const r = Math.max(4, Math.min(grid.width, grid.height) / 14);
  ctx.lineWidth = Math.max(1.5, r / 4);
  ctx.font = `bold ${Math.round(r * 1.1)}px system-ui`;
  for (const m of marks) {
    const x = m.u * grid.width, y = m.v * grid.height;
    ctx.strokeStyle = ctx.fillStyle = colors[m.status];
    ctx.beginPath();
    ctx.arc(x, y, r, 0, 2 * Math.PI);
    ctx.stroke();
    ctx.fillText(String(m.n), x + r + 2, y - r / 2);
  }
}

function render() {
  const mode = el("mode").value;
  for (const side of ["a", "b"]) {
    if (state[side]) draw(side, gridOf(state[side], mode), state.comparison ? markers(changes(state.comparison), side) : []);
  }
  const c = state.comparison;
  el("verdict").textContent = c ? verdict(c) : "";
  el("verdict").className = c && c.topologyChanged ? "changed" : "";
  const list = c ? changes(c) : [];
  const shown = list.slice(0, 50);
  el("rows").replaceChildren(
    ...shown.map((change) => {
      const tr = document.createElement("tr");
      const cells = [String(change.n), change.status + " " + change.kind, describe(change)];
      cells.forEach((text, i) => {
        const td = document.createElement("td");
        if (i === 1) {
          const tag = document.createElement("span");
          tag.className = "tag " + change.status;
          tag.textContent = text;
          td.append(tag);
        } else td.textContent = text;
        tr.append(td);
      });
      return tr;
    }),
    ...(list.length > shown.length ? [Object.assign(document.createElement("tr"), {
      innerHTML: `<td></td><td colspan="2">and ${list.length - shown.length} more, in the CSV</td>`,
    })] : []),
  );
  el("csv").disabled = el("json").disabled = !c;
}

async function analyse() {
  state.comparison = null;
  render();
  if (!state.a || !state.b) return;
  const run = ++state.run;
  const mode = el("mode").value;
  const a = gridOf(state.a, mode), b = gridOf(state.b, mode);
  if (!state.manualFloor) {
    const floor = defaultFloor(a, b);
    el("floor").value = String(Math.round(floor));
    el("floorValue").textContent = "auto " + floor.toFixed(1);
  }
  el("status").textContent = "Comparing…";
  el("error").textContent = "";
  try {
    const options = { connectivity: connectivityFor(mode) };
    if (state.manualFloor) options.noiseFloor = Number(el("floor").value);
    const comparison = await client.compareImages(a, b, options);
    if (run !== state.run) return; // a newer request superseded this one
    state.comparison = comparison;
    el("status").textContent = "Ready";
    render();
  } catch (err) {
    if (run === state.run) {
      el("error").textContent = err.message;
      el("status").textContent = "Error";
    }
  }
}

function load(side, input, name) {
  state[side] = input;
  state.names[side] = name;
  el(side === "a" ? "nameA" : "nameB").textContent = name;
  analyse();
}

async function loadFile(side, file) {
  try {
    load(side, fromPixels(await readImage(file)), file.name);
  } catch (err) {
    el("error").textContent = err.message;
  }
}

for (const button of document.querySelectorAll("[data-sample]")) {
  button.onclick = () => {
    const sample = labSamples[button.dataset.sample];
    const { original, copy } = sample.make();
    el("note").textContent = sample.note;
    state.manualFloor = false;
    state.a = fromGrid(original);
    state.names.a = "sample-original";
    load("b", fromGrid(copy), "sample-copy");
    el("nameA").textContent = sample.title + " · original";
    el("nameB").textContent = sample.title + " · copy";
  };
}

let picking = "a";
for (const button of document.querySelectorAll("[data-pick]")) {
  button.onclick = () => { picking = button.dataset.pick; el("file").click(); };
}
el("file").onchange = (e) => {
  const [file] = e.target.files;
  e.target.value = "";
  if (file) loadFile(picking, file);
};
for (const zone of document.querySelectorAll(".side")) {
  zone.ondragover = (e) => { e.preventDefault(); zone.classList.add("over"); };
  zone.ondragleave = () => zone.classList.remove("over");
  zone.ondrop = (e) => {
    e.preventDefault();
    zone.classList.remove("over");
    const files = [...e.dataTransfer.files].filter((f) => /^image\/(png|jpeg|webp)$/.test(f.type));
    if (files.length >= 2) { loadFile("a", files[0]); loadFile("b", files[1]); }
    else if (files.length === 1) loadFile(zone.dataset.side, files[0]);
  };
}
el("mode").onchange = analyse;
el("floor").oninput = () => {
  state.manualFloor = true;
  el("floorValue").textContent = el("floor").value;
};
el("floor").onchange = analyse;

function download(name, text, type) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([text], { type }));
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
el("csv").onclick = () => download("shape-check.csv", comparisonToCSV(state.comparison), "text/csv");
el("json").onclick = async () => {
  const mode = el("mode").value;
  const options = { connectivity: connectivityFor(mode) };
  const [a, b] = await Promise.all(["a", "b"].map((s) => client.cubicalPersistence(gridOf(state[s], mode), options)));
  const doc = {
    original: { name: state.names.a, ...diagramToJSON(a.pairs) },
    copy: { name: state.names.b, ...diagramToJSON(b.pairs) },
    mode,
    noiseFloor: state.comparison.noiseFloor,
  };
  download("shape-check-diagrams.json", JSON.stringify(doc), "application/json");
};
