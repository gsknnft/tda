// Follow the surviving minimum of a foreground component or the surviving
// maximum of a complementary component, only while its bar is alive.
export function locate(grid, bars, i, t, connectivity = 4) {
  if (!(bars.birth[i] <= t && t < bars.death[i])) return null;
  const { width: w, height: h, data } = grid;
  const hole = bars.dim[i] === 1;
  const seed = hole ? bars.deathAt[i] : bars.birthAt[i];
  const diagonal = hole ? connectivity === 4 : connectivity === 8;
  const seen = new Uint8Array(data.length),
    queue = new Int32Array(data.length);
  let end = 1,
    x0 = w,
    y0 = h,
    x1 = 0,
    y1 = 0;
  seen[seed] = 1;
  queue[0] = seed;
  for (let head = 0; head < end; head++) {
    const p = queue[head],
      x = p % w,
      y = (p - x) / w;
    x0 = Math.min(x, x0);
    y0 = Math.min(y, y0);
    x1 = Math.max(x + 1, x1);
    y1 = Math.max(y + 1, y1);
    for (let yy = Math.max(0, y - 1); yy <= Math.min(h - 1, y + 1); yy++) {
      for (let xx = Math.max(0, x - 1); xx <= Math.min(w - 1, x + 1); xx++) {
        if (!diagonal && xx !== x && yy !== y) continue;
        const q = yy * w + xx;
        if (!seen[q] && data[q] > t === hole) {
          seen[q] = 1;
          queue[end++] = q;
        }
      }
    }
  }
  return { pixels: queue.subarray(0, end), bounds: [x0, y0, x1, y1], seed };
}

export function findings(report) {
  if (
    !["art-qa.alpha-defects/v2", "art-qa.alpha-defects/v3"].includes(
      report?.version,
    ) ||
    !Array.isArray(report.rows)
  )
    throw Error("Choose an art-engine alpha defects v2 or v3 report.json.");
  return report.rows.flatMap((row) => {
    const [w, h] = row.size;
    if (
      typeof row.path !== "string" ||
      (row.sha256 !== undefined && !/^[0-9a-f]{64}$/.test(row.sha256)) ||
      ![w, h].every((n) => Number.isSafeInteger(n) && n > 0)
    )
      throw Error("Invalid layer metadata.");
    return [...row.specks, ...row.pinholes].map((d) => {
      if (
        !["speck", "pinhole"].includes(d.kind) ||
        ![d.x, d.y, d.area, d.contrast].every(Number.isInteger) ||
        d.x < 0 ||
        d.x >= w ||
        d.y < 0 ||
        d.y >= h ||
        !Array.isArray(d.bounds) ||
        d.bounds.length !== 4
      )
        throw Error("Invalid defect coordinates.");
      return {
        path: row.path,
        sha256: row.sha256,
        decision: row.sha256 ? d.decision : undefined,
        width: w,
        height: h,
        kind: d.kind,
        x: d.x,
        y: d.y,
        area: d.area,
        contrast: d.contrast,
        bounds: d.bounds,
      };
    });
  });
}

export function matchFinding(grid, bars, d) {
  if (grid.width !== d.width || grid.height !== d.height) return null;
  const hole = d.kind === "pinhole",
    seed = d.y * d.width + d.x;
  for (let i = 0; i < bars.length; i++) {
    if (
      bars.dim[i] !== Number(hole) ||
      (hole ? bars.deathAt[i] : bars.birthAt[i]) !== seed
    )
      continue;
    let death = bars.death[i];
    if (death === Infinity) {
      death = 0;
      for (const v of grid.data) death = Math.max(death, v);
    }
    if (death - bars.birth[i] !== d.contrast) continue;
    const level = hole ? bars.birth[i] : death - 1;
    const feature = locate(grid, bars, i, level, 8);
    if (
      feature?.pixels.length === d.area &&
      feature.bounds.every((v, k) => v === d.bounds[k])
    )
      return { feature, level, index: i };
  }
  return null;
}
