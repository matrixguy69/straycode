/** Higher is better; null means no match. Every query letter must appear in order. */
export function score(query: string, target: string): number | null {
  const q = query.toLowerCase().replace(/\\/g, "/").replace(/\s+/g, "");
  if (!q) return 0;
  const t = target.toLowerCase();
  const nameStart = t.lastIndexOf("/") + 1;

  const whole = t.indexOf(q, nameStart);
  if (whole >= 0) return 1000 - (whole - nameStart) * 5 - t.length * 0.1;

  let total = 0;
  let at = -1;
  for (const c of q) {
    const next = t.indexOf(c, at + 1);
    if (next < 0) return null;
    if (next === at + 1) total += 8;
    if (next === 0 || "/._- ".includes(t[next - 1]!)) total += 10;
    if (next >= nameStart) total += 4;
    at = next;
  }
  return total - t.length * 0.1;
}

export function search<T>(
  query: string,
  items: T[],
  text: (item: T) => string,
  limit: number,
): T[] {
  if (!query.trim()) return items.slice(0, limit);
  const hits: { item: T; s: number }[] = [];
  for (const item of items) {
    const s = score(query, text(item));
    if (s !== null) hits.push({ item, s });
  }
  return hits
    .sort((a, b) => b.s - a.s)
    .slice(0, limit)
    .map((h) => h.item);
}
