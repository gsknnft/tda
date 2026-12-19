export const labels = new Map([
  ["pending", "Pending"],
  ["repair", "Needs repair"],
  ["intentional", "Intentional"],
  ["accepted", "Accepted"],
]);

// Keep this tuple in sync with art-engine/scripts/find-alpha-defects.ts.
export function decisionKey(d) {
  if (!d.sha256) return null;
  return JSON.stringify([
    d.path,
    d.sha256,
    d.width,
    d.height,
    d.kind,
    d.x,
    d.y,
    d.area,
    d.contrast,
    ...d.bounds,
  ]);
}

export function statusOf(d, decisions) {
  const status = decisions.get(decisionKey(d)) ?? d.decision;
  return labels.has(status) ? status : "pending";
}

export function exportDecisions(rows, decisions) {
  const entries = new Map();
  for (const d of rows) {
    const key = decisionKey(d),
      status = statusOf(d, decisions);
    if (key && status !== "pending") entries.set(key, { key, status });
  }
  return { version: "art-qa.decisions/v1", entries: [...entries.values()] };
}

export async function fileHash(file) {
  const bytes = await crypto.subtle.digest("SHA-256", await file.arrayBuffer());
  return Array.from(new Uint8Array(bytes), (v) =>
    v.toString(16).padStart(2, "0"),
  ).join("");
}
