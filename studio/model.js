// Integer luminance grids make all 256 slices exact, including the final one.
export function curves(pairs) {
  const counts = [new Int32Array(256), new Int32Array(256)];
  for (const { dim, birth, death } of pairs) {
    counts[dim][birth]++;
    if (death !== Infinity) counts[dim][death]--;
  }
  for (const row of counts) for (let i = 1; i < 256; i++) row[i] += row[i - 1];
  return counts;
}

export function largestGap(a, b) {
  let gap = 0,
    level = null;
  for (let i = 0; i < 256; i++) {
    const diff = Math.abs(a[i] - b[i]);
    if (diff > gap) {
      gap = diff;
      level = i;
    }
  }
  return level;
}

export function overlap(a, b) {
  let dot = 0,
    mass = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    mass += a[i] ** 2 + b[i] ** 2;
  }
  return mass ? (2 * dot) / mass : null;
}

// Lower only enclosed background pixels to the current cutoff. At that
// level all bounded gaps disappear, while exterior pixels stay untouched.
export function fillHoles(grid, level) {
  const { mask, count } = enclosed(grid, level);
  const data = grid.data.map((v, i) => (mask[i] === 2 ? level : v));
  const { width, height } = grid;
  return { count, grid: { width, height, data, name: "Filled at " + level } };
}

export const imageOptions = {
  birthRange: [0, 255],
  persistenceRange: [0, 255],
  sigma: 10,
};

// The complement of a four-connected foreground has eight-connected gaps.
// Flood the exterior first. Each remaining gap is one enclosed component.
export function enclosed({ width: w, height: h, data }, level) {
  const mask = new Uint8Array(data.length);
  const queue = new Int32Array(data.length);
  let tail = 0,
    count = 0;
  function visit(i, mark) {
    if (!mask[i] && data[i] > level) {
      mask[i] = mark;
      queue[tail++] = i;
    }
  }
  function flood(mark) {
    for (let head = 0; head < tail; head++) {
      const i = queue[head],
        x = i % w;
      for (let row = i - w; row <= i + w; row += w) {
        if (row < 0 || row >= data.length) continue;
        if (x > 0) visit(row - 1, mark);
        visit(row, mark);
        if (x < w - 1) visit(row + 1, mark);
      }
    }
    tail = 0;
  }
  for (let i = 0; i < w; i++) {
    visit(i, 1);
    visit(data.length - 1 - i, 1);
  }
  for (let i = 0; i < data.length; i += w) {
    visit(i, 1);
    visit(i + w - 1, 1);
  }
  flood(1);
  for (let i = 0; i < data.length; i++) {
    if (!mask[i] && data[i] > level) {
      count++;
      visit(i, 2);
      flood(2);
    }
  }
  return { mask, count };
}
export const weights = {
  lifetime: "lifetime",
  uniform: "uniform",
  power: { power: 2 },
  arctan: { arctan: 1 / 32 },
};

export async function analyze(client, grid, mode = "lifetime", previous) {
  const { width, height, data } = grid;
  const { pairs } =
    previous ??
    (await client.cubicalPersistence(
      { width, height, data },
      { connectivity: 4 },
    ));
  const images = await Promise.all(
    [0, 1].map((dim) =>
      client.persistenceImage(
        pairs.filter((p) => p.dim === dim && Number.isFinite(p.death)),
        { ...imageOptions, weight: weights[mode] },
      ),
    ),
  );
  return { counts: previous?.counts ?? curves(pairs), images, pairs, mode };
}

// An eroded rim opens a path from the inner basin to the exterior.
export function specimen(id) {
  const width = 320,
    height = 220;
  const data = Uint8Array.from({ length: width * height }, (_, i) => {
    const x = (i % width) - 160,
      y = Math.floor(i / width) - 110;
    const u = x + 8 * Math.sin(y / 22) + 4 * Math.cos(x / 13 + y / 16);
    const v = y + 9 * Math.cos(x / 26) + 3 * Math.sin(y / 8);
    const ring = (cx, cy, r) => Math.abs(Math.hypot(u - cx, v - cy) - r);
    let d = ring(-43, 0, 70);
    if (id === "breach" && v < 0) d = Math.max(d, 25 - Math.abs(u + 43));
    if (id === "filled") d = Math.max(0, Math.hypot(u + 43, v) - 70);
    return Math.min(
      255,
      Math.round(12 + 5 * Math.min(d, ring(72, 16, 43), ring(84, -59, 18))),
    );
  });
  return {
    id,
    width,
    height,
    data,
    name: { rim: "Caldera", breach: "Open rim", filled: "Filled basin" }[id],
  };
}
