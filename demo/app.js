import { field, cloud, waveform } from "/demo/samples.js";
import { formats, readData } from "/demo/imports.js";
import { wrapWorker } from "/dist/index.js";
import { explorer } from "./explorer.js";
import { gridFeatures, signalFeatures, cloudFeatures } from "./features.js";

const $ = selector => document.querySelector(selector);
const canvas = $("canvas"), ctx = canvas.getContext("2d");
const worker = wrapWorker(new Worker("/dist/worker.js", { type: "module" }));
const features = explorer(worker);
const slider = $("#control");
const colors = ["#88e7c1", "#ffba73", "#c7afff", "#8ad9ff"];
const examples = [
  ["Terrain", "Cubical · H₀", "When lakes meet", "Raise the water until two blue lakes join. Each dot marks the lowest point of a surviving basin.", "Water level", 0, 100, 1, 37],
  ["Image", "Cubical · H₀ + H₁", "Inside the rings", "Increase the threshold to select brighter pixels. Watch the rings touch, then fill their holes.", "Brightness cutoff", 0, 100, 1, 22],
  ["Point cloud", "Rips · H₀", "Separate the clouds", "Move the three clouds together. Colors show groups separated by a large gap in connection distances.", "Separation", 0, 100, 1, 80],
  ["Time series", "Delay embedding · H₁", "Break the rhythm", "Replace the second half of a sine wave with noise. Gold lines show detected changes. The dotted line marks the midpoint.", "Noise mix", 0, 100, 1, 85],
  ["Embeddings", "Cosine direction · H₀", "Find topic groups", "These words have hand-built vectors. Increase the required distance gap to make a split harder. Colors show the result.", "Gap factor", 1.1, 12, 0.1, 2],
];
let mode, version = 0;
const imports = new Map();
let pendingRead = 0, report;
const controls = [
  ["Flood the landscape", "Move the water level through the elevation range. White dots mark surviving basin minima.", "Water level", 0, 100, 0.1, 37],
  ["Trace the dark regions", "Mint pixels are at or below the brightness cutoff. Regions connect along shared sides. Enclosed gaps count as holes.", "Brightness cutoff", 0, 100, 0.1, 50],
  ["Find spatial groups", "Colors show groups in the input coordinates. The plot shows x and y. Clustering includes z when provided.", "Gap factor", 1.1, 12, 0.1, 3],
  ["Compare both halves", "Adjust the delay between embedded samples. Cycle scores compare the halves. Gold lines mark detected window starts.", "Delay in samples", 1, 12, 1, 1],
  ["Explore vector groups", "The first 12 labels appear in input order. Color shows group membership. Save results for every label and group.", "Gap factor", 1.1, 12, 0.1, 2],
];
const grids = new Map();
function units(value) {
  const input = imports.get(mode);
  return input?.grid ? input.low + (input.high - input.low) * (value / 100) : value;
}
const display = value => String(Number(value.toPrecision(6)));
function dot(x, y, size, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(x, y, size, 0, 2 * Math.PI);
  ctx.fill();
}
function show(title, detail, result) {
  const heading = document.createElement("strong");
  heading.textContent = title;
  $("#result").replaceChildren(heading, detail);
  report = { view: examples[mode][0], source: imports.get(mode)?.name ?? "example",
    parameter: $("label span").textContent, value: units(Number(slider.value)), result };
  $("#save").disabled = false;
  canvas.ariaLabel = examples[mode][0] + ": " + title + ". " + detail;
}

async function drawGrid(level, token) {
  const image = mode === 1;
  if (!grids.has(mode)) {
    const grid = imports.get(mode)?.grid ?? field(image);
    const pending = worker.cubicalPersistence(grid);
    grids.set(mode, { ...grid, pending });
  }
  const { width, height, data, pending } = grids.get(mode);
  const { bars } = await pending;
  if (token !== version) return;
  const source = grids.get(mode);
  source.features ??= gridFeatures(bars, units(0), units(100));
  let next = Infinity, holes = 0, count = 0;
  const minima = [];
  for (let i = 0; i < bars.length; i++) {
    if (bars.death[i] <= level) continue;
    if (!bars.dim[i]) next = Math.min(next, bars.death[i]);
    if (bars.birth[i] > level) continue;
    if (bars.dim[i]) holes++;
    else {
      count++;
      if (!image && count <= 200) minima.push(bars.birthAt[i]);
    }
  }
  const tile = new OffscreenCanvas(width, height);
  const brush = tile.getContext("2d"), pixels = brush.createImageData(width, height);
  data.forEach((z, i) => {
    const edge = Math.max(i % width ? Math.abs(z - data[i - 1]) : 0, i >= width ? Math.abs(z - data[i - width]) : 0);
    const shade = z % 6 < edge ? -30 : 0;
    const gray = 24 + z * 0.4;
    const rgb = image ? (z <= level ? [121, 238, 193] : [gray, gray + 15, gray + 14])
      : z <= level ? (level - z < 1.2 ? [177, 244, 240] : [19, 78 + z, 137 + z])
      : [45 + z * 1.94 + shade, 100 + z * 1.2 + shade, 78 + z * 0.92 + shade];
    pixels.data.set([...rgb, 255], i * 4);
  });
  brush.putImageData(pixels, 0, 0);
  const scale = Math.min(960 / width, 640 / height);
  const left = (960 - width * scale) / 2, top = (640 - height * scale) / 2;
  ctx.clearRect(0, 0, 960, 640);
  ctx.imageSmoothingEnabled = false;
  ctx.drawImage(tile, left, top, width * scale, height * scale);
  const stats = { width, height, regions: count, holes };
  if (image) show(count + " connected regions", holes + " holes · side-connected pixels", stats);
  else {
    for (const i of minima) dot(left + (i % width + 0.5) * scale, top + (Math.floor(i / width) + 0.5) * scale, 6, "#fff");
    stats.nextMerge = Number.isFinite(next) ? units(next) : null;
    const message = stats.nextMerge === null ? "No further merges." : "Next merge at level " + display(stats.nextMerge);
    show(count + (count === 1 ? " lake" : " lakes"), message + (count > 200 ? " Showing 200 minima." : ""), stats);
  }
  features.set(source.features, report);
}

async function clusters(value, token) {
  const words = ["river", "lake", "tide", "ocean", "violin", "drum", "chord", "flute", "cedar", "pine", "oak", "birch"];
  const semantic = mode === 4;
  const input = imports.get(mode);
  const points = input?.points ?? cloud(semantic, value);
  const result = await (semantic ? worker.embeddingClusters(points, value) : worker.naturalClusters(points, input ? value : 3));
  if (token !== version) return;
  ctx.clearRect(0, 0, 960, 640);
  ctx.font = "32px system-ui";
  const names = input?.labels ?? words;
  const xs = points.map(p => p[0]), ys = points.map(p => p[1] ?? 0);
  const midX = (Math.max(...xs) + Math.min(...xs)) / 2, midY = (Math.max(...ys) + Math.min(...ys)) / 2;
  const span = Math.max((Math.max(...xs) - Math.min(...xs)) / 880, (Math.max(...ys) - Math.min(...ys)) / 560);
  const scale = span && Number.isFinite(1 / span) ? 1 / span : 1;
  points.forEach(([x, y], i) => {
    const group = result.labels[i];
    const color = colors[group] ?? "hsl(" + group * 137.51 + " 80% 75%)";
    if (!semantic) return input ? dot(480 + (x - midX) * scale, 320 - (y - midY) * scale, 7, color) : dot(x, y, 8, color);
    if (i >= 12) return;
    const n = input ? i : i * 5 % 12;
    ctx.fillStyle = color;
    ctx.fillText(names[i].slice(0, 32), 55 + n % 3 * 300, 142 + Math.floor(n / 3) * 128, 260);
  });
  show(result.count + (result.count === 1 ? " group" : " groups"), "Connection distance " + display(result.scale),
    { ...result, names: semantic ? names : undefined });
  features.set(cloudFeatures(points, semantic, !input), report);
}

async function signal(value, token) {
  const input = imports.get(mode);
  const series = input?.series ?? waveform(value);
  const middle = Math.floor(series.length / 2);
  const delay = input ? value : 4;
  const options = input ? { dim: 4, tau: delay } : { period: 16 };
  const scores = await Promise.all([series.slice(0, middle), series.slice(middle)].map(half =>
    worker.periodicity(half, { ...options, maxPoints: 96 })));
  if (token !== version) return;
  const step = Math.max(8, Math.ceil(series.length / 128));
  const { changeAt } = await worker.detectRegimeChanges(series, { window: 64, step, tau: delay });
  if (token !== version) return;
  ctx.clearRect(0, 0, 960, 640);
  const x = i => 40 + 880 * i / (series.length - 1);
  ctx.lineWidth = 3;
  for (const [index, i] of [middle, ...changeAt].entries()) {
    ctx.strokeStyle = index ? colors[1] : "#aac5ba";
    ctx.setLineDash(index ? [] : [8, 10]);
    ctx.beginPath(); ctx.moveTo(x(i), 48); ctx.lineTo(x(i), 592); ctx.stroke();
  }
  ctx.setLineDash([]);
  ctx.strokeStyle = colors[0];
  ctx.beginPath();
  const min = Math.min(...series), max = Math.max(...series);
  series.forEach((v, i) => ctx.lineTo(x(i), max === min ? 320 : 550 - (v - min) / (max - min) * 460));
  ctx.stroke();
  show("Cycle score " + scores.map(s => s.score.toFixed(2)).join(" → "),
    changeAt.length ? "Change window starts (zero-based) " + changeAt.join(", ") : "No changes detected.",
    { scores: scores.map(s => s.score), middle, changeAt, window: 64, step, delay });
  features.set(signalFeatures(series, delay), report);
}

let timer;
function update(defaultDim) {
  features.reset(defaultDim);
  const value = Number(slider.value), token = ++version;
  $("output").textContent = display(units(value));
  $("#save").disabled = true;
  clearTimeout(timer);
  timer = setTimeout(async () => {
    try {
      await (mode < 2 ? drawGrid : mode === 3 ? signal : clusters)(value, token);
    } catch (error) {
      if (token === version) {
        features.error();
        $("#result").textContent = error.message + ". Reload to restart.";
      }
    }
  }, mode === 3 || (mode >= 2 && imports.has(mode)) ? 120 : 0);
}
function select(index) {
  pendingRead++;
  mode = index;
  const input = imports.get(index);
  const method = examples[index][1];
  const [title, guide, control, min, max, step, value] = input ? controls[index] : examples[index].slice(2);
  $("#file").accept = formats[index][0];
  $("#format").textContent = formats[index][1] + " Up to 8 MiB.";
  $("#notice").textContent = "";
  $("#filename").textContent = input ? input.name + " · " + input.summary : "Files stay in this tab";
  $("#source").textContent = input ? "LOCAL FILE" : "SYNTHETIC DATA";
  $("#sample").hidden = !input;
  $("#reset").textContent = input ? "Reset control" : "Reset example ↺";
  buttons.forEach((b, i) => b.setAttribute("aria-pressed", String(i === index)));
  $("#method").textContent = method;
  $("h2").textContent = title;
  $("#guide").textContent = guide;
  $("label span").textContent = control;
  slider.disabled = Boolean(input?.grid && input.low === input.high);
  Object.assign(slider, { min, max, step, value });
  ctx.clearRect(0, 0, 960, 640);
  $("#result").textContent = "Computing…";
  update(index === 1 || index === 3 ? 1 : 0);
}
const buttons = examples.map(([name], i) => {
  const button = document.createElement("button");
  button.textContent = name;
  button.onclick = () => select(i);
  $("nav").append(button);
  return button;
});
slider.oninput = () => update();
$("#open").onclick = () => $("#file").click();
$("#file").onchange = async event => {
  const file = event.target.files[0];
  if (!file) return;
  event.target.value = "";
  const id = ++pendingRead;
  $("#notice").textContent = "Reading local file…";
  try {
    const data = await readData(file, mode);
    if (id !== pendingRead) return;
    imports.set(mode, { ...data, name: file.name });
    grids.delete(mode);
    select(mode);
  } catch (error) {
    if (id === pendingRead) $("#notice").textContent = "Could not load file. " + error.message;
  }
};
$("#sample").onclick = () => {
  imports.delete(mode);
  grids.delete(mode);
  select(mode);
};
$("#save").onclick = () => {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }));
  link.download = "tda-" + examples[mode][0].toLowerCase().replace(" ", "-") + ".json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
};
$("#reset").onclick = () => select(mode);
select(0);
