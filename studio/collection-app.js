import { wrapWorker } from "@gsknnft/tda";
import { collectionLimit, compareTo, fingerprint } from "./collection.js";

const el = (id) => document.getElementById(id);
let active,
  ranking,
  rows = [],
  best = [],
  mode;

// All-pairs ranking is quadratic; run it in a worker so reference mode and the
// page stay responsive. `best` stays empty until the worker answers.
function rankAll() {
  ranking?.terminate();
  const worker = new Worker(new URL("./collection-worker.js", import.meta.url), { type: "module" });
  ranking = worker;
  worker.onmessage = ({ data }) => {
    if (ranking !== worker) return;
    best = data;
    ranking = null;
    worker.terminate();
    el("export").disabled = !rows.length;
    render();
  };
  worker.onerror = (e) => {
    if (ranking !== worker) return;
    ranking = null;
    worker.terminate();
    el("error").textContent = "All-pairs ranking failed: " + (e.message || "worker error");
    render();
  };
  worker.postMessage(rows.map(({ vector }) => ({ vector: vector ?? null })));
}
async function read(file, client) {
  if (file.size > 16 * 1024 * 1024) throw Error("Over 16 MiB");
  const bitmap = await createImageBitmap(file);
  try {
    const c = document.createElement("canvas");
    const scale = Math.min(1, 240 / Math.max(bitmap.width, bitmap.height));
    const width = (c.width = Math.max(1, Math.round(bitmap.width * scale)));
    const height = (c.height = Math.max(1, Math.round(bitmap.height * scale)));
    const ctx = c.getContext("2d");
    if (mode === "light") {
      ctx.fillStyle = "white";
      ctx.fillRect(0, 0, width, height);
    }
    ctx.drawImage(bitmap, 0, 0, width, height);
    const rgba = ctx.getImageData(0, 0, width, height).data;
    const data = Uint8Array.from({ length: width * height }, (_, i) =>
      mode === "alpha"
        ? 255 - rgba[4 * i + 3]
        : Math.round(
            0.2126 * rgba[4 * i] +
              0.7152 * rgba[4 * i + 1] +
              0.0722 * rgba[4 * i + 2],
          ),
    );
    const vector = await fingerprint(
      client,
      { width, height, data },
      mode === "alpha",
    );
    const thumb = document.createElement("canvas");
    thumb.width = Math.max(
      1,
      Math.round((width * 76) / Math.max(width, height)),
    );
    thumb.height = Math.max(
      1,
      Math.round((height * 76) / Math.max(width, height)),
    );
    thumb.getContext("2d").drawImage(c, 0, 0, thumb.width, thumb.height);
    return {
      vector,
      src: thumb.toDataURL(),
      reason: vector ? "" : "No finite features",
    };
  } finally {
    bitmap.close();
  }
}
function referenceIndex() {
  return el("reference").value === "" ? -1 : Number(el("reference").value);
}
function percent(score) {
  return score === null ? "no features" : (100 * score).toFixed(1) + "%";
}
function render() {
  const reference = referenceIndex();
  const focused = reference >= 0;
  const matches = focused ? compareTo(rows, reference) : [];
  const scores = new Map(matches.map(match => [match.index, match]));
  const pending = !focused && best.length !== rows.length;
  el("summary").textContent = focused
    ? matches.length + " comparable images. Region and hole scores use separate channels."
    : pending
      ? (ranking ? "Ranking all pairs… " : "") + "Choose an image above to compare it with every other scored image now."
      : "Choose an image above to compare it with every other scored image.";
  el("order").options[1].textContent = focused ? "Least similar first" : "Most unusual first";
  const indices = rows.map((_, i) => i);
  const direction = el("order").value === "far" ? 1 : -1;
  if (!focused && !pending) indices.sort(
    (a, b) =>
      Number(best[a].score === null) - Number(best[b].score === null) ||
      direction * (best[a].score - best[b].score),
  );
  el("rows").replaceChildren();
  const ranked = focused ? matches.map(match => match.index) : indices;
  if (focused && direction === 1) ranked.reverse();
  for (const i of ranked) {
    const div = document.createElement("div");
    div.className = "match";
    const item = (r) => {
      if (r.src) {
        const img = new Image();
        img.src = r.src;
        img.alt = "";
        img.loading = "lazy";
        div.append(img);
      }
      const name = document.createElement("span");
      name.textContent = r.name;
      div.append(name);
    };
    item(rows[focused ? reference : i]);
    const score = document.createElement("strong");
    div.append(score);
    const match = focused ? scores.get(i) : best[i];
    if (!match)
      score.textContent = rows[i].reason || (ranking ? "Ranking…" : "Not ranked");
    else if (match.index < 0)
      score.textContent = rows[i].reason || "No comparable partner";
    else {
      score.textContent = percent(match.score);
      if (focused) {
        const detail = document.createElement("small");
        detail.textContent = "Regions " + percent(match.regions) + " · Holes " + percent(match.holes);
        score.append(detail);
      }
      item(rows[match.index]);
    }
    el("rows").append(div);
  }
}
async function scan(files) {
  if (active) return;
  const list = files
    .filter((f) => /\.(png|jpe?g|webp)$/i.test(f.name))
    .sort((a, b) =>
      (a.webkitRelativePath || a.name).localeCompare(
        b.webkitRelativePath || b.name,
      ),
    );
  if (!list.length || list.length > collectionLimit)
    throw Error("Select 1–" + collectionLimit + " PNG, JPEG or WebP files.");
  const client = wrapWorker(
    new Worker(import.meta.resolve("@gsknnft/tda/worker"), { type: "module" }),
  );
  active = client;
  ranking?.terminate();
  ranking = null;
  rows = [];
  best = [];
  el("reference").options.length = 1;
  el("reference").value = "";
  el("reference").disabled = true;
  el("summary").textContent = "";
  mode = el("mode").value;
  el("error").textContent = "";
  el("rows").replaceChildren();
  el("meter").max = list.length;
  el("meter").value = 0;
  for (const id of ["open", "mode", "folder", "export", "order"])
    el(id).disabled = true;
  el("cancel").disabled = false;
  try {
    for (const file of list) {
      el("state").textContent =
        "Scanning " +
        (rows.length + 1) +
        " / " +
        list.length +
        " · " +
        file.name;
      const name = file.webkitRelativePath || file.name;
      try {
        rows.push({ name, ...(await read(file, client)) });
      } catch (err) {
        if (active) rows.push({ name, reason: err.message });
      }
      if (!active) break;
      el("meter").value = rows.length;
    }
    rows.forEach((row, index) => {
      if (row.vector) el("reference").add(new Option(row.name, String(index)));
    });
    el("reference").disabled = el("reference").options.length < 3;
    if (rows.length) rankAll();
    render();
    el("state").textContent =
      (active ? "Completed" : "Stopped") +
      " · " +
      (mode === "alpha" ? "Transparency" : "Brightness") +
      " · " +
      rows.length +
      " images · " +
      rows.filter((r) => !r.vector).length +
      " unscored";
  } finally {
    if (active) client.terminate();
    active = null;
    for (const id of ["open", "mode", "folder", "order"])
      el(id).disabled = false;
    el("cancel").disabled = true;
    // The report includes each image's nearest partner, so wait for all pairs.
    el("export").disabled = !rows.length || best.length !== rows.length;
  }
}
el("cancel").onclick = () => {
  active?.terminate();
  active = null;
};
el("order").onchange = render;
el("reference").onchange = render;
for (const [button, input] of [
  ["open", "images"],
  ["folder", "directory"],
]) {
  el(button).onclick = () => el(input).click();
  el(input).onchange = (e) => {
    const list = [...e.target.files];
    e.target.value = "";
    scan(list).catch((err) => (el("error").textContent = err.message));
  };
}
el("export").onclick = () => {
  const report = {
    version: "tda.collection/v1",
    mode,
    rows: rows.map(({ name, reason }, i) => ({
      name,
      reason,
      nearest: rows[best[i].index]?.name ?? null,
      score: best[i].score,
    })),
  };
  const reference = referenceIndex();
  if (reference >= 0) {
    report.reference = { index: reference, name: rows[reference].name };
    report.matches = compareTo(rows, reference).map(match => ({
      ...match, name: rows[match.index].name,
    }));
  }
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }),
  );
  link.download = "collection-matches.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
};
