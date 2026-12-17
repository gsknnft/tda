import { bounds, diagrams, imageOptions } from "./features.js";

const el = id => document.getElementById(id);
const size = 480;
const span = bounds[1] - bounds[0];
const coord = value => size * (value - bounds[0]) / span;

function paint(canvas, bars, pixels, width) {
  const ctx = canvas.getContext("2d");
  ctx.fillStyle = "#0b292a";
  ctx.fillRect(0, 0, size, size);
  if (pixels) {
    const peak = pixels.reduce((m, v) => Math.max(m, v), 0);
    const step = size / width;
    if (peak > 0) pixels.forEach((value, i) => {
      const t = Math.sqrt(value / peak);
      ctx.fillStyle = "rgb(" + (11 + 244 * t ** 2) + "," + (41 + 184 * t) + "," + (42 + 130 * t - 90 * t ** 2) + ")";
      ctx.fillRect(i % width * step, size - (1 + Math.floor(i / width)) * step, step, step);
    });
  } else {
    ctx.fillStyle = "#82f8d6bb";
    for (const { birth, death } of bars) {
      const x = coord(birth), y = size - coord(death - birth);
      ctx.fillRect(x - 3, y - 3, 6, 6);
    }
  }
  ctx.strokeStyle = "#ffffff42";
  ctx.fillStyle = "#ffffffcb";
  ctx.font = "16px monospace";
  for (const v of [0, 0.5, 1]) {
    const p = coord(v);
    ctx.beginPath();
    ctx.moveTo(p, 0); ctx.lineTo(p, size);
    ctx.moveTo(0, size - p); ctx.lineTo(size, size - p);
    ctx.stroke();
    ctx.fillText(String(v), p - 5, size - 10);
    ctx.fillText(String(v), 4, size - p - 5);
  }
}

export function explorer(worker) {
  let ticket = 0, timer, current, download;
  const dimension = el("feature-dim"), resolution = el("resolution"), sigma = el("sigma");
  const status = el("feature-status"), save = el("save-image");
  function invalidate() {
    clearTimeout(timer);
    save.disabled = true;
    download = null;
    el("feature-plots").hidden = true;
    status.textContent = "Computing features…";
    return ++ticket;
  }
  function render() {
    const id = invalidate();
    el("bandwidth").textContent = Number(sigma.value).toFixed(2);
    if (!current) return;
    const state = current;
    timer = setTimeout(async () => {
      try {
        const dim = Number(dimension.value);
        const grid = imageOptions(Number(resolution.value), Number(sigma.value));
        state.pending ??= diagrams(state.source, worker);
        const pairs = await state.pending;
        if (ticket !== id) return;
        const bars = pairs[dim];
        const pixels = await worker.persistenceImage(bars, grid);
        if (ticket !== id) return;
        el("feature-plots").hidden = false;
        paint(el("diagram"), bars);
        paint(el("heatmap"), bars, pixels, grid.width);
        status.textContent = bars.length
          ? bars.length + " finite bars · " + pixels.length + " features · total mass " + pixels.reduce((s, x) => s + x, 0).toPrecision(4)
          : "No positive finite H" + dim + " bars. This vector is all zeros. Try the other dimension.";
        download = { ...state.metadata, transform: state.source.transform, dimension: dim, grid,
          weight: "lifetime", layout: "row-major, low persistence first", pixels: Array.from(pixels) };
        save.disabled = false;
      } catch (error) {
        if (ticket === id) status.textContent = error.message;
      }
    }, 100);
  }
  dimension.onchange = resolution.onchange = sigma.oninput = render;
  save.onclick = () => {
    if (!download) return;
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob([JSON.stringify(download)], { type: "application/json" }));
    link.download = "persistence-h" + download.dimension + ".json";
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  };
  return {
    reset(defaultDim) {
      if (defaultDim !== undefined) dimension.value = String(defaultDim);
      current = undefined;
      invalidate();
      el("transform").textContent = "";
    },
    set(source, { view, source: filename, parameter, value }) {
      current = { source, metadata: { view, filename, parameter, value } };
      el("transform").textContent = source.note;
      render();
    },
    error() {
      invalidate();
      status.textContent = "Features unavailable for this input.";
    },
  };
}
