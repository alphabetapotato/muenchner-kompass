// Distances, tile maths and district lookup. Everything here works offline.
export const M_LAT = 111320;
export const mLng = (lat) => M_LAT * Math.cos((lat * Math.PI) / 180);

export function dist(a, b) { // metres, points are [lng, lat]; accurate at city scale
  const kx = mLng((a[1] + b[1]) / 2);
  return Math.hypot((b[0] - a[0]) * kx, (b[1] - a[1]) * M_LAT);
}

export function bearing(a, b) { // degrees, 0 = north
  return (Math.atan2((b[0] - a[0]) * mLng(a[1]), (b[1] - a[1]) * M_LAT) * 180) / Math.PI;
}

const WINDS = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'];
export const wind = (a, b) => WINDS[Math.round(((bearing(a, b) + 360) % 360) / 45) % 8];

// Nearest point on segment a-b.
export function snap(p, a, b) {
  const kx = mLng(p[1]);
  const vx = (b[0] - a[0]) * kx, vy = (b[1] - a[1]) * M_LAT;
  const px = (p[0] - a[0]) * kx, py = (p[1] - a[1]) * M_LAT;
  const len = vx * vx + vy * vy;
  const t = len ? Math.max(0, Math.min(1, (px * vx + py * vy) / len)) : 0;
  return { d: Math.hypot(px - t * vx, py - t * vy), at: [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])] };
}

function inRing(p, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > p[1] !== yj > p[1] && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
const polys = (g) => (g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
export const inside = (p, g) => polys(g).some((r) => inRing(p, r[0]) && !r.slice(1).some((h) => inRing(p, h)));

export function distToPolygon(p, g) {
  if (inside(p, g)) return 0;
  let best = Infinity;
  for (const poly of polys(g)) for (const r of poly) for (let i = 1; i < r.length; i++) best = Math.min(best, snap(p, r[i - 1], r[i]).d);
  return best;
}

export function bounds(g) {
  const b = [[Infinity, Infinity], [-Infinity, -Infinity]];
  for (const poly of polys(g)) for (const [x, y] of poly[0]) {
    b[0][0] = Math.min(b[0][0], x); b[0][1] = Math.min(b[0][1], y);
    b[1][0] = Math.max(b[1][0], x); b[1][1] = Math.max(b[1][1], y);
  }
  return b;
}

export const tileOf = ([lng, lat], z) => {
  const n = 2 ** z, r = (lat * Math.PI) / 180;
  return [((lng + 180) / 360) * n, ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n];
};
export const lngLatOf = (x, y, z) => {
  const n = 2 ** z;
  return [(x / n) * 360 - 180, (Math.atan(Math.sinh(Math.PI * (1 - (2 * y) / n))) * 180) / Math.PI];
};

let data = null;
export async function loadData() {
  const [d, t, p, i] = await Promise.all(['districts', 'transit', 'places', 'pics'].map((f) => fetch(`./core/${f}.json`).then((r) => r.json())));
  data = { districts: d.districts, hoods: d.hoods, lines: t.lines, stops: t.stops, ...p, ...i };
  data.placeById = Object.fromEntries(p.places.map((x) => [x.id, x]));
  data.walkById = Object.fromEntries(p.walks.map((x) => [x.id, x]));
  data.byN = Object.fromEntries(d.districts.features.map((f) => [f.properties.n, f]));
  data.hoodById = Object.fromEntries(d.hoods.features.map((f) => [f.id, f]));
  data.got = new Set(); // packs of "Later" districts that are on this phone
  return data;
}
// Places and walks of "Later" districts come only when asked for. They are kept in their own cache, so they survive updates.
export async function getPack(n) {
  if (!data.packs[n] || data.got.has(n)) return;
  const url = new URL(`./core/packs/${n}.json`, location.href).href, box = await caches.open('mkpacks-1');
  let r = await box.match(url);
  if (!r) { r = await fetch(url); if (!r.ok) throw new Error('Not found'); await box.put(url, r.clone()); }
  const p = await r.json();
  if (data.got.has(n)) return;
  data.got.add(n);
  data.places.push(...p.places); p.places.forEach((x) => (data.placeById[x.id] = x));
  data.walks.push(...p.walks); p.walks.forEach((x) => (data.walkById[x.id] = x));
  Object.assign(data.pics, p.pics);
}
export const missing = (n) => !!data.packs[n] && !data.got.has(n);
export function station(p) { // nearest U-Bahn or S-Bahn stop, in a straight line
  const best = data.stops.features.reduce((b, f) => { const d = dist(p, f.geometry.coordinates); return d < b.d ? { d, f } : b; }, { d: Infinity });
  return { name: best.f.properties.name, lines: best.f.properties.lines, d: best.d };
}
// The plan: which district belongs to which week. The district you live in (or null) comes first and counts as must-see.
export function planFor(own) {
  const all = data.districts.features.map((f) => f.properties);
  data.plan ||= all.map((p) => ({ n: p.n, week: p.week, tier: p.tier })).sort((a, b) => a.week - b.week || a.n - b.n);
  const slots = data.plan.map((x) => x.week), order = data.plan.map((x) => x.n).sort((a, b) => (b === own) - (a === own));
  for (const p of all) { p.own = p.n === own; p.week = slots[order.indexOf(p.n)]; p.tier = p.own ? 1 : data.plan.find((x) => x.n === p.n).tier; }
}
export const D = () => data;
let lastHit = null;
export function districtAt(p) {
  if (lastHit && inside(p, lastHit.geometry)) return lastHit.properties.n;
  lastHit = data.districts.features.find((f) => inside(p, f.geometry)) || null;
  return lastHit ? lastHit.properties.n : null;
}
