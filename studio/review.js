import { wrapWorker } from "@gsknnft/tda";
import { findings, matchFinding } from "./features.js";
import {
  decisionKey,
  exportDecisions,
  fileHash,
  labels,
  statusOf,
} from "./decisions.js";

const el = (id) => document.getElementById(id);
const decisions = new Map();
const prefix = "tda:review:v1:";
const hashes = new WeakMap();
function digest(file) {
  if (!hashes.has(file)) hashes.set(file, fileHash(file));
  return hashes.get(file);
}
let volatile = false;
function recall(d) {
  const key = decisionKey(d);
  if (!key || demoMode) return;
  try {
    const saved = localStorage.getItem(prefix + key);
    if (labels.has(saved)) decisions.set(key, saved);
  } catch {
    volatile = true;
  }
}
function actions(d, ready = false) {
  for (const button of el("actions").children) {
    button.disabled = !ready;
    button.setAttribute(
      "aria-pressed",
      String(!!d && button.dataset.status === statusOf(d, decisions)),
    );
  }
  el("memory").textContent = demoMode
    ? "Practice decisions last for this session."
    : volatile
      ? "Browser storage unavailable. Export decisions before closing."
      : "Decisions apply to this exact PNG and feature.";
}
for (const [status, label] of labels) {
  el("queue").add(new Option(label, status));
  const b = document.createElement("button");
  b.dataset.status = status;
  b.textContent = label;
  b.onclick = () => {
    const index = el("list").selectedIndex,
      d = items[index],
      key = decisionKey(d);
    if (!key) return;
    decisions.set(key, status);
    if (!demoMode)
      try {
        localStorage.setItem(prefix + key, status);
      } catch {
        volatile = true;
      }
    filter(d, index);
  };
  el("actions").append(b);
}
el("export").onclick = () => {
  const data = exportDecisions(all, decisions);
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = "defect-decisions.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};
const worker = wrapWorker(
  new Worker(import.meta.resolve("@gsknnft/tda/worker"), { type: "module" }),
);
const sample = document.createElement("canvas");
sample.width = sample.height = 128;
const ctx = sample.getContext("2d");
ctx.fillStyle = "#72d9ff";
ctx.beginPath();
ctx.arc(64, 64, 40, 0, Math.PI * 2);
ctx.fill();
ctx.clearRect(71, 49, 3, 3);
ctx.fillRect(12, 20, 2, 2);
const demo = {
  path: "Example · blue disc",
  width: 128,
  height: 128,
  sha256: "sample",
};
let all = [
  {
    ...demo,
    kind: "pinhole",
    x: 73,
    y: 51,
    area: 9,
    contrast: 255,
    bounds: [71, 49, 74, 52],
  },
  {
    ...demo,
    kind: "speck",
    x: 12,
    y: 20,
    area: 4,
    contrast: 255,
    bounds: [12, 20, 14, 22],
  },
];
let demoMode = true,
  items = [],
  files = new Map(),
  cache,
  revision = 0;
function error(e) {
  el("error").textContent = e.message;
}
function indexFiles(list) {
  const next = new Map();
  for (const file of list) {
    if (!file.name.toLowerCase().endsWith(".png")) continue;
    const path = file.webkitRelativePath || file.name;
    next.set(path, file);
  }
  files = next;
  cache = null;
  prepare();
}
let generation = 0;
async function prepare() {
  const run = ++generation;
  // Older reports lack hashes. Resolve them before applying the pending filter.
  for (const d of all) recall(d);
  filter();
  if (demoMode) return;
  try {
    const legacy = all.filter((d) => d.legacy);
    for (const d of legacy) {
      const file = resolve(d.path);
      const hash = file ? await digest(file) : undefined;
      if (run !== generation) return;
      d.sha256 = hash;
      recall(d);
    }
    if (legacy.length) filter(items[el("list").selectedIndex]);
  } catch (e) {
    if (run === generation) error(e);
  }
}
function resolve(path) {
  if (demoMode) return sample;
  const parts = path.split("/");
  for (let i = 0; i < parts.length; i++) {
    const file = files.get(parts.slice(i).join("/"));
    if (file) return file;
  }
  return null;
}
async function inspect(file, d) {
  const canvas = document.createElement("canvas");
  const image = file === sample ? sample : await createImageBitmap(file);
  try {
    if (image.width !== d.width || image.height !== d.height)
      throw Error("Layer dimensions differ from the report.");
    if (d.width * d.height > 4096 ** 2)
      throw Error("This preview supports up to 16 megapixels.");
    canvas.width = d.width;
    canvas.height = d.height;
    const c = canvas.getContext("2d");
    c.drawImage(image, 0, 0);
    const rgba = c.getImageData(0, 0, d.width, d.height).data;
    const grid = {
      width: d.width,
      height: d.height,
      data: Uint8Array.from(
        { length: d.width * d.height },
        (_, i) => 255 - rgba[i * 4 + 3],
      ),
    };
    const { bars } = await worker.cubicalPersistence(grid, { connectivity: 8 });
    return { grid, bars, canvas };
  } finally {
    if (image !== sample) image.close();
  }
}

function paint(canvas, d, feature) {
  const color = d.kind === "speck" ? "#ff54bd" : "#62ffff";
  const [x0, y0, x1, y1] = feature.bounds;
  const side = Math.max(32, x1 - x0 + 12, y1 - y0 + 12);
  for (const id of ["overview", "zoom"]) {
    const c = el(id).getContext("2d"),
      zoom = id === "zoom";
    const scale = 480 / (zoom ? side : Math.max(d.width, d.height));
    const x = 240 - scale * (zoom ? (x0 + x1) / 2 : d.width / 2),
      y = 240 - scale * (zoom ? (y0 + y1) / 2 : d.height / 2);
    c.imageSmoothingEnabled = !zoom;
    c.drawImage(canvas, x, y, d.width * scale, d.height * scale);
    if (!el("markers").checked) continue;
    c.fillStyle = color;
    c.strokeStyle = color;
    c.lineWidth = 2;
    if (zoom) {
      c.globalAlpha = 0.75;
      for (const p of feature.pixels)
        c.fillRect(
          x + (p % d.width) * scale,
          y + Math.floor(p / d.width) * scale,
          scale,
          scale,
        );
      c.globalAlpha = 1;
    } else
      c.strokeRect(
        x + x0 * scale - 6,
        y + y0 * scale - 6,
        (x1 - x0) * scale + 12,
        (y1 - y0) * scale + 12,
      );
  }
}
async function show() {
  const token = ++revision;
  const i = el("list").selectedIndex,
    d = items[i];
  actions(d);
  el("prev").disabled = i <= 0;
  el("next").disabled = i < 0 || i >= items.length - 1;
  for (const id of ["overview", "zoom"])
    el(id).getContext("2d").clearRect(0, 0, 480, 480);
  el("error").textContent =
    el("metrics").textContent =
    el("result").textContent =
      "";
  el("status").textContent = demoMode ? "Example" : "Local review";
  el("path").textContent = d?.path ?? "No matching findings.";
  if (!d) return;
  el("metrics").textContent =
    d.kind +
    " · (" +
    d.x +
    ", " +
    d.y +
    ") · " +
    d.area +
    " pixels · contrast " +
    d.contrast;
  const file = resolve(d.path);
  if (!file) {
    el("result").textContent =
      "Choose the scanned folder or " +
      d.path.split("/").pop() +
      " to verify these coordinates.";
    return;
  }
  try {
    if (!demoMode) {
      const hash = await digest(file);
      if (token !== revision) return;
      if (d.legacy) d.sha256 = hash;
      if (hash !== d.sha256)
        throw Error("PNG changed since this scan. Rescan before reviewing.");
    }
    if (cache?.file !== file) cache = { file, promise: inspect(file, d) };
    const { grid, bars, canvas } = await cache.promise;
    if (token !== revision) return;
    const hit = matchFinding(grid, bars, d);
    if (!hit)
      throw Error(
        "This PNG does not reproduce the reported feature. Check the file version.",
      );
    paint(canvas, d, hit.feature);
    actions(d, true);
    el("result").textContent =
      "Matched H" +
      bars.dim[hit.index] +
      " · inverse alpha " +
      bars.birth[hit.index] +
      " → " +
      (bars.death[hit.index] === Infinity ? "∞" : bars.death[hit.index]) +
      " · inspected at " +
      hit.level;
  } catch (e) {
    if (token === revision) {
      cache = null;
      error(e);
    }
  }
}
function filter(previous, index = 0) {
  const kind = el("filter").value;
  const queue = el("queue").value;
  items = all.filter(
    (d) =>
      (!kind || d.kind === kind) &&
      (!queue || statusOf(d, decisions) === queue),
  );
  const pending = all.filter(
    (d) => statusOf(d, decisions) === "pending",
  ).length;
  el("total").textContent =
    items.length + " of " + all.length + " findings · " + pending + " pending";
  el("export").disabled = demoMode;
  el("list").replaceChildren(
    ...items.map(
      (d, i) =>
        new Option(
          labels.get(statusOf(d, decisions)) +
            " · " +
            (i +
              1 +
              " · " +
              d.path.split("/").pop() +
              " (" +
              d.x +
              ", " +
              d.y +
              ")"),
          i,
        ),
    ),
  );
  el("list").selectedIndex = items.includes(previous)
    ? items.indexOf(previous)
    : Math.min(index, items.length - 1);
  show();
}
for (const [button, input] of [
  ["load", "report"],
  ["folder", "layers"],
  ["one", "png"],
])
  el(button).onclick = () => el(input).click();
el("report").onchange = async (e) => {
  const file = e.target.files[0];
  e.target.value = "";
  if (!file) return;
  try {
    all = findings(JSON.parse(await file.text())).map((d) => ({
      ...d,
      legacy: !d.sha256,
    }));
    demoMode = false;
    cache = null;
    el("filter").value = "";
    el("queue").value = "";
    prepare();
  } catch (err) {
    error(err);
  }
};
for (const id of ["layers", "png"])
  el(id).onchange = (e) => {
    if (e.target.files.length) indexFiles(e.target.files);
    e.target.value = "";
  };
el("filter").onchange = el("queue").onchange = () => filter();
el("list").onchange = el("markers").onchange = show;
for (const [id, delta] of [
  ["prev", -1],
  ["next", 1],
])
  el(id).onclick = () => {
    el("list").selectedIndex += delta;
    show();
  };
filter();
