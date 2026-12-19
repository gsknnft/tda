import { wrapWorker } from "@gsknnft/tda";
import { fingerprint, neighbors } from "./collection.js";

const el = (id) => document.getElementById(id);
let active,
  rows = [],
  best = [],
  mode;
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
function render() {
  const indices = rows.map((_, i) => i);
  const direction = el("order").value === "far" ? 1 : -1;
  indices.sort(
    (a, b) =>
      Number(best[a].score === null) - Number(best[b].score === null) ||
      direction * (best[a].score - best[b].score),
  );
  el("rows").replaceChildren();
  for (const i of indices) {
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
    item(rows[i]);
    const score = document.createElement("strong");
    div.append(score);
    const match = best[i];
    if (match.index < 0)
      score.textContent = rows[i].reason || "No comparable partner";
    else {
      score.textContent = (100 * match.score).toFixed(1) + "%";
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
  if (!list.length || list.length > 512)
    throw Error("Select 1–512 PNG, JPEG or WebP files.");
  const client = wrapWorker(
    new Worker(import.meta.resolve("@gsknnft/tda/worker"), { type: "module" }),
  );
  active = client;
  rows = [];
  best = [];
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
    best = neighbors(rows);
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
    el("export").disabled = !rows.length;
  }
}
el("cancel").onclick = () => {
  active?.terminate();
  active = null;
};
el("order").onchange = render;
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
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }),
  );
  link.download = "collection-matches.json";
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
};
