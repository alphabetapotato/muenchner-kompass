// Decides which streets were really walked.
import { dist, bearing, snap, districtAt } from './geo.js';
import { streetsNear } from './tiles.js';

export const MAX_ACC = 25;      // metres
export const MAX_SPEED = 4.17;  // 15 km/h
const REACH = 18;               // metres from the street line
const NEED_LEN = 40;            // metres along the street
const NEED_PTS = 3;

export class Matcher {
  constructor() { this.runs = new Map(); this.done = new Map(); this.trail = []; this.missing = 0; }

  // A gap, a train ride or a pause: do not join what comes before and after.
  breakTrail() { this.trail = []; this.runs.clear(); this.now = null; }

  async add(p) { // p = [lng, lat]
    const last = this.trail[this.trail.length - 1];
    if (last && dist(last, p) < 4) return;
    this.trail.push(p);
    if (this.trail.length > 12) this.trail.shift();
    const from = [...this.trail].reverse().find((q) => dist(q, p) >= 12);
    if (!from) return;
    const heading = bearing(from, p);
    let streets;
    try { streets = await streetsNear(p); } catch { this.missing++; return; }

    let best = null;
    for (const s of streets) for (let i = 1; i < s.line.length; i++) {
      const hit = snap(p, s.line[i - 1], s.line[i]);
      if (hit.d > REACH) continue;
      let turn = Math.abs(bearing(s.line[i - 1], s.line[i]) - heading) % 180;
      if (turn > 90) turn = 180 - turn;
      if (turn > 35) continue; // crossing it, not walking along it
      // Stay on the current street unless another one is clearly closer.
      const cost = hit.d + turn * 0.15 - (s.name === this.now ? 6 : 0);
      if (!best || cost < best.cost) best = { cost, name: s.name, at: hit.at };
    }
    if (!best) return;
    this.now = best.name;
    const d = districtAt(best.at);
    if (!d) return;
    const key = `${d}|${best.name}`;
    const at = best.at.map((v) => +v.toFixed(5));
    let run = this.runs.get(key);
    if (run && dist(run.line[run.line.length - 1], at) > 90) run = null;
    if (!run) this.runs.set(key, (run = { n: 0, len: 0, line: [at], counted: false }));
    // Real progress from where the street was joined; adding up steps would count GPS jitter.
    else { run.len = Math.max(run.len, dist(run.line[0], at)); run.line.push(at); }
    run.n++;
    if (!run.counted && run.n >= NEED_PTS && run.len >= NEED_LEN) {
      run.counted = true;
      const s = this.done.get(key) || { k: key, d, name: best.name, lines: [] };
      s.lines.push(run.line); // same array, so it keeps growing
      this.done.set(key, s);
    }
  }
  streets() { return [...this.done.values()]; }
}

// Splits a recorded track into walked parts. A bad point or a gap starts a new part
// instead of spoiling everything after it.
export function walkedParts(points) {
  const hasAcc = points.some((p) => p.acc != null);
  let rejected = 0;
  points = points.filter((p) => { const ok = !hasAcc || (p.acc != null && p.acc <= MAX_ACC); if (!ok) rejected++; return ok; });
  const joined = (a, b) => a.seg === b.seg && b.t - a.t <= 5000 && dist(a.p, b.p) <= 60;
  points.forEach((p, i) => { // speed over about 10 s; point-to-point speed is mostly noise
    let a = i, b = i;
    while (a > 0 && p.t - points[a - 1].t <= 5000 && joined(points[a - 1], points[a])) a--;
    while (b < points.length - 1 && points[b + 1].t - p.t <= 5000 && joined(points[b], points[b + 1])) b++;
    const dt = (points[b].t - points[a].t) / 1000;
    p.fast = dt >= 4 && dist(points[a].p, points[b].p) / dt > MAX_SPEED;
  });
  const breaks = (a, b) => {
    const d = dist(a.p, b.p), dt = (b.t - a.t) / 1000;
    return a.seg !== b.seg || (dt > 0 && dt <= 5 && d > 60) || (dt > 0 && d > 25 && d / dt > MAX_SPEED) || d > 120;
  };
  const parts = [];
  let run = [], held = null;
  const close = () => { if (run.length) parts.push(run); run = []; };
  for (const p of points) {
    if (p.fast) { rejected++; held = null; close(); continue; }
    if (!run.length) { run.push(p); continue; }
    if (!breaks(run[run.length - 1], p)) { held = null; run.push(p); continue; }
    if (!held) { held = p; continue; }
    const h = held; held = null; close();
    run = breaks(h, p) ? [p] : [h, p];
  }
  close();
  const good = parts.filter((x) => x.length >= 3);
  const kept = good.reduce((n, x) => n + x.length, 0);
  return { parts: good, kept, rejected: rejected + parts.reduce((n, x) => n + x.length, 0) - kept, hasAcc };
}

export function lengthOf(part) { // 20 m steps keep GPS noise out of the distance
  let a = part[0].p, sum = 0;
  for (const { p } of part) { const d = dist(a, p); if (d >= 20) { sum += d; a = p; } }
  return sum;
}

export function parseGpx(text) {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) throw new Error('This file is not valid GPX.');
  const pts = [...doc.getElementsByTagName('*')].filter((e) => e.localName === 'trkpt');
  const segs = new Map();
  const out = [];
  for (const e of pts) {
    const p = [parseFloat(e.getAttribute('lon')), parseFloat(e.getAttribute('lat'))];
    if (p.some(Number.isNaN)) continue;
    let t = NaN, acc = null;
    for (const c of e.getElementsByTagName('*')) {
      const n = (c.localName || '').toLowerCase();
      if (n === 'time') t = Date.parse(c.textContent);
      else if (/^(accuracy|acc|hacc|accuracy_horizontal|horizontal_accuracy)$/.test(n) && c.textContent.trim() && !Number.isNaN(+c.textContent)) acc = +c.textContent;
    }
    if (Number.isNaN(t)) continue;
    if (!segs.has(e.parentNode)) segs.set(e.parentNode, segs.size);
    out.push({ p, t, acc, seg: segs.get(e.parentNode) });
  }
  if (out.length < 3) throw new Error('This file has no usable track points with times.');
  return out;
}
