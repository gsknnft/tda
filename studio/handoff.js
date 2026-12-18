// Pass one grayscale snapshot through the destination tab only. No image URLs,
// uploads or persistent library writes are needed for a preview.
const key = "tda:snapshot";

export function snapshot(grid, level) {
  const { width, height, data, name } = grid;
  return JSON.stringify({ width, height, data: Array.from(data), name, level });
}

export function restore(text) {
  const { width, height, data, name, level } = JSON.parse(text);
  const byte = (n) => Number.isInteger(n) && n >= 0 && n <= 255;
  if (
    ![width, height].every((n) => Number.isInteger(n) && n > 0 && n <= 320) ||
    !Array.isArray(data) ||
    data.length !== width * height ||
    !data.every(byte) ||
    typeof name !== "string" ||
    !byte(level)
  )
    throw Error("Invalid image preview.");
  return { grid: { width, height, data: Uint8Array.from(data), name }, level };
}

export function preview(path, grid, level) {
  const tab = window.open("about:blank", "_blank");
  if (!tab) throw Error("Allow a new tab for the image preview.");
  try {
    tab.opener = null;
    tab.sessionStorage.setItem(key, snapshot(grid, level));
    tab.location.replace(path);
  } catch (e) {
    tab.close();
    throw e;
  }
}

export function receive() {
  let text;
  try {
    text = sessionStorage.getItem(key);
    sessionStorage.removeItem(key);
  } catch {
    return null;
  }
  return text ? restore(text) : null;
}
