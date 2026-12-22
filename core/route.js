// Walking routes, worked out on the phone from the same map tiles. No address leaves the device.
import { M_LAT, mLng, dist, tileOf } from './geo.js';
import { waysInTile } from './tiles.js';
import { Matcher } from './match.js';

const LNG0 = 11.57, LAT0 = 48.14, KX = mLng(LAT0), CELL = 40, JOIN = 1.2;
const xy = ([lng, lat]) => [(lng - LNG0) * KX, (lat - LAT0) * M_LAT];
const ll = ([x, y]) => [+(LNG0 + x / KX).toFixed(6), +(LAT0 + y / M_LAT).toFixed(6)];
const gap = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

// How pleasant and legal a way is on foot: 1 is best, 0 means never.
const SCORE = { path: 1, track: 1.1, minor: 1, service: 1.15, tertiary: 1.05, secondary: 1.1, primary: 1.2, trunk: 1.5, pedestrian: 1 };
export function score(p) {
  const yes = /^(yes|designated|permissive)$/.test(p.foot || '');
  if (!SCORE[p.class] || p.foot === 'no' || p.foot === 'private' || (/^(no|private)$/.test(p.access || '') && !yes)) return 0;
  if (p.brunnel === 'tunnel' && /^(trunk|primary|secondary)$/.test(p.class)) return 0;
  if (p.class === 'trunk' && p.ramp) return 0;
  let s = SCORE[p.class];
  if (p.foot === 'use_sidepath') s *= 1.4; // a pavement runs beside it
  if (p.subclass === 'steps') s *= 1.2;
  if (p.subclass === 'cycleway' && !yes) s *= 1.15;
  if (p.indoor || (p.class === 'path' && p.brunnel === 'tunnel')) s *= 1.3;
  if (/driveway|parking_aisle/.test(p.service || '')) s *= 1.3;
  return s;
}

const near = (p, a, b) => {
  const vx = b[0] - a[0], vy = b[1] - a[1], q = vx * vx + vy * vy;
  const t = q ? Math.max(0, Math.min(1, ((p[0] - a[0]) * vx + (p[1] - a[1]) * vy) / q)) : 0;
  const at = [a[0] + t * vx, a[1] + t * vy];
  return { t, at, d: gap(p, at) };
};
const cross = (a, b, c, d) => {
  const rx = b[0] - a[0], ry = b[1] - a[1], sx = d[0] - c[0], sy = d[1] - c[1], k = rx * sy - ry * sx;
  if (Math.abs(k) < 1e-9) return null;
  const t = ((c[0] - a[0]) * sy - (c[1] - a[1]) * sx) / k, u = ((c[0] - a[0]) * ry - (c[1] - a[1]) * rx) / k;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? [t, u] : null;
};

// Tiles cut and simplify streets, so junctions are found again by geometry.
// Bridges and tunnels only connect at their ends, not where they cross other streets.
export function network(ways) {
  const segs = [], ends = [], grid = new Map();
  const cells = (a, b, f) => {
    for (let i = Math.floor((Math.min(a[0], b[0]) - JOIN) / CELL); i <= Math.floor((Math.max(a[0], b[0]) + JOIN) / CELL); i++)
      for (let j = Math.floor((Math.min(a[1], b[1]) - JOIN) / CELL); j <= Math.floor((Math.max(a[1], b[1]) + JOIN) / CELL); j++) f(i * 100003 + j);
  };
  for (const w of ways) {
    const f = score(w);
    if (!f) continue;
    const pts = w.line.map(xy), lk = `${w.brunnel || ''}${w.layer || 0}`;
    for (let i = 1; i < pts.length; i++) {
      if (gap(pts[i - 1], pts[i]) < 0.05) continue;
      const s = { a: pts[i - 1], b: pts[i], f, lk, cuts: [0, 1] }, id = segs.push(s) - 1;
      cells(s.a, s.b, (k) => { const g = grid.get(k); g ? g.push(id) : grid.set(k, [id]); });
      ends.push([s.a, lk, i === 1], [s.b, lk, i === pts.length - 1]);
    }
  }
  for (const [p, lk, end] of ends) for (const id of grid.get(Math.floor(p[0] / CELL) * 100003 + Math.floor(p[1] / CELL)) || []) {
    const s = segs[id];
    if (!end && s.lk !== lk) continue;
    const h = near(p, s.a, s.b);
    if (h.d <= JOIN && h.t > 0 && h.t < 1) s.cuts.push(h.t);
  }
  for (const g of grid.values()) for (let i = 0; i < g.length; i++) for (let j = i + 1; j < g.length; j++) {
    const s = segs[g[i]], o = segs[g[j]];
    if (s.lk !== o.lk) continue;
    const c = cross(s.a, s.b, o.a, o.b);
    if (c) { s.cuts.push(c[0]); o.cuts.push(c[1]); }
  }
  // Points closer than about a metre become one junction.
  const nodes = [], adj = [], hash = new Map();
  const isEnd = new Set(ends.filter((e) => e[2]).map(([p]) => `${Math.round(p[0])},${Math.round(p[1])}`));
  const node = (p, lk) => {
    const cx = Math.floor(p[0] / 2), cy = Math.floor(p[1] / 2);
    const end = isEnd.has(`${Math.round(p[0])},${Math.round(p[1])}`);
    for (let i = cx - 1; i <= cx + 1; i++) for (let j = cy - 1; j <= cy + 1; j++) for (const n of hash.get(i * 200003 + j) || [])
      if (gap(nodes[n].p, p) <= JOIN && (nodes[n].lk === lk || end || nodes[n].end)) { nodes[n].end ||= end; return n; }
    const n = nodes.push({ p, lk, end }) - 1; adj.push([]);
    const k = cx * 200003 + cy, h = hash.get(k); h ? h.push(n) : hash.set(k, [n]);
    return n;
  };
  const link = (a, b, f) => { const len = gap(nodes[a].p, nodes[b].p); adj[a].push({ to: b, len, f }); adj[b].push({ to: a, len, f }); };
  for (const s of segs) {
    s.cuts.sort((a, b) => a - b);
    let last = -1;
    for (const t of s.cuts) {
      const n = node([s.a[0] + t * (s.b[0] - s.a[0]), s.a[1] + t * (s.b[1] - s.a[1])], s.lk);
      if (last >= 0 && last !== n) link(last, n, s.f);
      last = n;
    }
  }
  // Keep the largest connected part: fenced yards and station platforms would be dead ends.
  const part = new Int32Array(nodes.length).fill(-1);
  let best = -1, most = 0;
  for (let i = 0; i < nodes.length; i++) if (part[i] < 0) {
    const q = [i]; part[i] = i; let n = 0;
    while (q.length) { const x = q.pop(); n++; for (const e of adj[x]) if (part[e.to] < 0) { part[e.to] = i; q.push(e.to); } }
    if (n > most) { most = n; best = i; }
  }
  // Puts a place on the nearest street.
  const attach = (c) => {
    const p = xy(c); let hit = null;
    for (let a = 0; a < nodes.length; a++) if (a >= part.length || part[a] === best) for (const e of adj[a]) if (e.to > a) {
      const h = near(p, nodes[a].p, nodes[e.to].p);
      if (!hit || h.d < hit.d) hit = { ...h, a, e };
    }
    if (!hit || hit.d > 300) return -1;
    const { a, e } = hit, b = e.to, n = nodes.push({ p: hit.at, lk: '', end: false }) - 1;
    adj.push([]); link(a, n, e.f); link(n, b, e.f);
    adj[a].splice(adj[a].indexOf(e), 1); adj[b].splice(adj[b].findIndex((x) => x.to === a && x.len === e.len && x.f === e.f), 1);
    return n;
  };
  return { nodes, adj, attach };
}

// Shortest ways from one junction to all others.
function reach(net, from) {
  const cost = new Float64Array(net.nodes.length).fill(Infinity), prev = new Int32Array(net.nodes.length).fill(-1);
  const heap = [[0, from]];
  cost[from] = 0;
  while (heap.length) {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      let i = 0; heap[0] = last;
      for (;;) { let c = 2 * i + 1; if (c >= heap.length) break; if (c + 1 < heap.length && heap[c + 1][0] < heap[c][0]) c++; if (heap[c][0] >= heap[i][0]) break; [heap[c], heap[i]] = [heap[i], heap[c]]; i = c; }
    }
    const [d, n] = top;
    if (d > cost[n]) continue;
    for (const e of net.adj[n]) {
      const v = d + e.len * e.f;
      if (v < cost[e.to]) {
        cost[e.to] = v; prev[e.to] = n;
        let i = heap.push([v, e.to]) - 1;
        while (i) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
      }
    }
  }
  return { cost, prev };
}
const orders = (l) => (l.length < 2 ? [l] : l.flatMap((x, i) => orders([...l.slice(0, i), ...l.slice(i + 1)]).map((r) => [x, ...r])));

// Best order for the stops between a fixed start and end, by any distance function on indexes.
export function bestOrder(n, d) {
  let best = null;
  for (const o of orders([...Array(n).keys()].map((i) => i + 1))) {
    const all = [0, ...o, n + 1], sum = all.slice(1).reduce((s, x, i) => s + d(all[i], x), 0);
    if (!best || sum < best.sum - 1) best = { sum, o };
  }
  return best.o;
}

async function corridor(pts) { // every tile within 400 m of a straight line between two points
  const want = new Map(), z = 14, r = 400;
  const add = (p) => { for (const dx of [-r, 0, r]) for (const dy of [-r, 0, r]) { const [x, y] = tileOf([p[0] + dx / KX, p[1] + dy / M_LAT], z).map(Math.floor); want.set(`${x}/${y}`, [x, y]); } };
  for (let i = 0; i < pts.length; i++) for (let j = i; j < pts.length; j++) {
    const n = Math.max(1, Math.ceil(dist(pts[i], pts[j]) / 400));
    for (let k = 0; k <= n; k++) add([pts[i][0] + ((pts[j][0] - pts[i][0]) * k) / n, pts[i][1] + ((pts[j][1] - pts[i][1]) * k) / n]);
  }
  return (await Promise.all([...want.values()].map(([x, y]) => waysInTile(x, y)))).flat();
}

// pts: start, stops…, end. gates: where the way comes closest to each point. Returns { order, line, metres, gates, streets }, or a straight-line estimate without map data.
export async function plan(pts, free) {
  const n = pts.length - 2;
  try {
    const net = network(await corridor(pts)), at = pts.map(net.attach);
    if (at.includes(-1)) throw new Error('no street');
    const from = at.map((x) => reach(net, x)), d = (i, j) => from[i].cost[at[j]];
    const order = free ? bestOrder(n, d) : [...Array(n).keys()].map((i) => i + 1);
    const all = [0, ...order, n + 1], line = [pts[0]];
    for (let k = 1; k < all.length; k++) {
      const leg = [];
      for (let x = at[all[k]]; x !== -1; x = from[all[k - 1]].prev[x]) leg.push(ll(net.nodes[x].p));
      if (d(all[k - 1], all[k]) === Infinity) throw new Error('no way');
      line.push(...leg.reverse());
    }
    line.push(pts[n + 1]);
    const m = new Matcher();
    let metres = 0;
    for (let i = 1; i < line.length; i++) {
      const len = dist(line[i - 1], line[i]), k = Math.ceil(len / 12);
      metres += len;
      for (let j = 1; j <= k; j++) await m.add([line[i - 1][0] + ((line[i][0] - line[i - 1][0]) * j) / k, line[i - 1][1] + ((line[i][1] - line[i - 1][1]) * j) / k]);
    }
    const far = new Map(); // metres walked along each street, in walking order
    for (const s of m.streets()) far.set(s.name, (far.get(s.name) || 0) + s.lines.reduce((t, l) => t + l.slice(1).reduce((u, p, i) => u + dist(l[i], p), 0), 0));
    return { order, line, metres, gates: at.map((x) => ll(net.nodes[x].p)), streets: [...far.keys()], main: [...far].filter(([, v]) => v >= 200).map(([k]) => k) };
  } catch (e) {
    console.info('Route estimate only:', e.message);
    const d = (i, j) => dist(pts[i], pts[j]), order = free ? bestOrder(n, d) : [...Array(n).keys()].map((i) => i + 1);
    const all = [0, ...order, n + 1];
    return { order, line: null, metres: all.slice(1).reduce((s, x, i) => s + d(all[i], x), 0) * 1.3, streets: [] };
  }
}
