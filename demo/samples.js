const array = (n, fn) => Array.from({ length: n }, (_, i) => fn(i));
export function field(image) {
  const width = 480, height = 320;
  const data = Float64Array.from({ length: width * height }, (_, i) => {
    const x = i % width, y = Math.floor(i / width);
    if (image) return Math.min(100, ...[128, 240, 352].map((cx, j) =>
      Math.abs(Math.hypot(x - cx, y - (j === 1 ? 123 : 193)) - 48) * 1.8));
    const bowl = (cx, cy, floor) => floor + ((x - cx) / 17) ** 2 + ((y - cy) / 14) ** 2;
    const z = Math.min(bowl(98, 100, 4), bowl(274, 85, 15), bowl(198, 238, 8), bowl(390, 210, 20));
    return Math.max(0, Math.min(100, z + 5 * Math.sin(x / 29 + y / 41) + 3 * Math.cos(y / 17 - x / 32)));
  });
  return { width, height, data };
}

export function cloud(semantic, value) {
  const points = array(semantic ? 12 : 120, i => {
    if (semantic) return array(3, j => j === Math.floor(i / 4) ? 1 : 0.08 * (1 + (i + j) % 4));
    const a = i % 3 * Math.PI * 2 / 3 - Math.PI / 2;
    const r = 90 * Math.sqrt((i * 37 % 119) / 119);
    return [480 + 3.4 * value * Math.cos(a) + r * Math.sin(i * 2.4),
      360 + 2.5 * value * Math.sin(a) + r * Math.cos(i * 2.4)];
  });
  return points;
}

export function waveform(value) {
  let seed = 42;
  const series = array(384, i => {
    seed = seed * 16807 % 2147483647;
    const mix = i < 192 ? 0 : value / 100;
    return (1 - mix) * Math.sin(i * Math.PI / 8) + mix * (seed / 2147483647 * 2 - 1);
  });
  return series;
}
