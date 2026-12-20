export const maxSide = 64;

export function parseVolume(json) {
  const { width, height, depth, data } = JSON.parse(json) ?? {};
  if (![width, height, depth].every(n => Number.isInteger(n) && n >= 1 && n <= maxSide))
    throw new Error("Each volume dimension must be an integer from 1 to 64.");
  if (!Array.isArray(data) || data.length !== width * height * depth || !data.every(Number.isFinite))
    throw new Error("Data must contain one finite number per voxel.");
  return { width, height, depth, data: Float64Array.from(data) };
}

export function exampleVolume(kind) {
  const side = 31;
  const middle = (side - 1) / 2;
  const data = new Float64Array(side ** 3);
  for (let z = 0; z < side; z++) {
    for (let y = 0; y < side; y++) {
      for (let x = 0; x < side; x++) {
        const radial = Math.hypot(x - middle, y - middle);
        const height = z - middle;
        const distance = kind === "cavity"
          ? Math.abs(Math.hypot(radial, height) - 9)
          : Math.hypot(radial - 8, height);
        data[(z * side + y) * side + x] = distance;
      }
    }
  }
  return { width: side, height: side, depth: side, data };
}

export function coordinates(index, { width, height }) {
  if (index == null || index < 0) return null;
  return [index % width, Math.floor(index / width) % height, Math.floor(index / (width * height))];
}

export function sliceAxes(axis) {
  return axis === 0 ? [1, 2] : axis === 1 ? [0, 2] : [0, 1];
}

export function sliceValues({ width, height, depth, data }, axis, slice) {
  const dims = [width, height, depth];
  const step = [1, width, width * height];
  const [u, v] = sliceAxes(axis);
  const values = new Float64Array(dims[u] * dims[v]);
  for (let y = 0; y < dims[v]; y++)
    for (let x = 0; x < dims[u]; x++)
      values[y * dims[u] + x] = data[slice * step[axis] + x * step[u] + y * step[v]];
  return { width: dims[u], height: dims[v], values };
}
