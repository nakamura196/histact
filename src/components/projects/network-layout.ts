/**
 * Layout of the 「つながり」 drawing: the record in the middle, the records one step away on a ring around it,
 * two steps away on the next ring, and so on. Rings are stretched sideways because the labels are wide.
 *
 * Replaces a force layout (reagraph), where the edge names were drawn along the lines, tilted and on top
 * of each other, and a three-record graph came out as a small knot in the middle of the box.
 */

export type LayoutNode = { id: string };
export type LayoutEdge = { source: string; target: string };
export type Placed = { x: number; y: number; ring: number };

/** Sideways stretch of the rings (labels are wider than tall). */
const STRETCH = 1.7;
/** Least gap between neighbours on a ring, and between rings. */
const MIN_ARC = 130;
const RING_STEP = 170;

export function radialLayout(nodes: LayoutNode[], edges: LayoutEdge[], center: string | null): Map<string, Placed> {
  const ids = nodes.map((n) => n.id);
  const adj = new Map<string, Set<string>>(ids.map((id) => [id, new Set()]));
  for (const e of edges) {
    adj.get(e.source)?.add(e.target);
    adj.get(e.target)?.add(e.source);
  }
  const root = center && adj.has(center) ? center : ids[0];
  // Breadth-first: ring = steps from the centre. Records not reached go on one more ring.
  const ring = new Map<string, number>();
  if (root) ring.set(root, 0);
  let frontier = root ? [root] : [];
  while (frontier.length) {
    const next: string[] = [];
    for (const id of frontier) {
      for (const m of adj.get(id) ?? []) {
        if (!ring.has(m)) {
          ring.set(m, ring.get(id)! + 1);
          next.push(m);
        }
      }
    }
    frontier = next;
  }
  const maxRing = Math.max(0, ...ring.values());
  for (const id of ids) if (!ring.has(id)) ring.set(id, maxRing + 1);

  const rings: string[][] = [];
  for (const id of ids) (rings[ring.get(id)!] ??= []).push(id);

  const out = new Map<string, Placed>();
  const angle = new Map<string, number>();
  if (root) {
    out.set(root, { x: 0, y: 0, ring: 0 });
    angle.set(root, 0);
  }
  let radius = 0;
  for (let r = 1; r < rings.length; r++) {
    const members = rings[r] ?? [];
    if (!members.length) continue;
    // Far enough out that neighbours on the ring keep MIN_ARC apart (measured on the unstretched circle).
    radius = Math.max(radius + RING_STEP, (members.length * MIN_ARC) / (2 * Math.PI));
    // Keep records near the one they hang from: order by the mean angle of their neighbours inside.
    const parentAngle = (id: string) => {
      const a = [...(adj.get(id) ?? [])].filter((m) => (ring.get(m) ?? 0) < r && angle.has(m)).map((m) => angle.get(m)!);
      return a.length ? Math.atan2(a.reduce((s, x) => s + Math.sin(x), 0), a.reduce((s, x) => s + Math.cos(x), 0)) : 0;
    };
    const ordered = r === 1 ? members : [...members].sort((a, b) => norm(parentAngle(a)) - norm(parentAngle(b)));
    const n = ordered.length;
    // Start half a step past the top: two records sit left and right, three make a triangle.
    const start = -Math.PI / 2 + Math.PI / n;
    ordered.forEach((id, i) => {
      const a = start + (2 * Math.PI * i) / n;
      angle.set(id, a);
      out.set(id, { x: Math.cos(a) * radius * STRETCH, y: Math.sin(a) * radius, ring: r });
    });
  }
  return out;
}

const norm = (a: number) => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);

/** Break a label into at most `lines` lines of about `width` columns (CJK characters count as two). */
export function wrapLabel(label: string, width: number, lines: number): string[] {
  const cols = (ch: string) => (/[　-鿿＀-￯]/.test(ch) ? 2 : 1);
  const out: string[] = [];
  let rest = label.trim();
  while (rest && out.length < lines) {
    let used = 0;
    let cut = 0;
    let lastSpace = -1;
    for (const ch of rest) {
      if (used + cols(ch) > width) break;
      used += cols(ch);
      cut += ch.length;
      if (ch === ' ') lastSpace = cut;
    }
    if (cut >= rest.length) {
      out.push(rest);
      rest = '';
      break;
    }
    const at = lastSpace > width / 3 ? lastSpace : cut;
    out.push(rest.slice(0, at).trimEnd());
    rest = rest.slice(at).trimStart();
  }
  if (rest) out[out.length - 1] = `${out[out.length - 1].replace(/.$/u, '')}…`;
  return out;
}
