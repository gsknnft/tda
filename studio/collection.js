import { overlap } from "./model.js";

// Reuse one worker and retain only two 12x12 channels per item.
export async function fingerprint(client, grid, alpha) {
  const { bars } = await client.cubicalPersistence(grid, {
    connectivity: alpha ? 8 : 4,
  });
  const channels = [[], []];
  for (let i = 0; i < bars.length; i++) {
    const birth = bars.birth[i],
      death = bars.death[i];
    if (Number.isFinite(death)) channels[bars.dim[i]].push({ birth, death });
  }
  const vector = new Float64Array(288);
  for (const dim of [0, 1]) {
    if (!channels[dim].length) continue;
    vector.set(
      await client.persistenceImage(channels[dim], {
        width: 12,
        height: 12,
        sigma: 10,
        birthRange: [0, 255],
        persistenceRange: [0, 255],
      }),
      144 * dim,
    );
  }
  return vector.some(Boolean) ? vector : null;
}

// Visit each pair once. Exclude empty fingerprints from both sides.
export function neighbors(rows) {
  const best = rows.map(() => ({ index: -1, score: null }));
  for (let i = 0; i < rows.length; i++) {
    if (!rows[i].vector) continue;
    for (let j = i + 1; j < rows.length; j++) {
      if (!rows[j].vector) continue;
      const score = overlap(rows[i].vector, rows[j].vector);
      if (score === null) continue;
      if (best[i].score === null || score > best[i].score)
        best[i] = { index: j, score };
      if (best[j].score === null || score > best[j].score)
        best[j] = { index: i, score };
    }
  }
  return best;
}
