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
