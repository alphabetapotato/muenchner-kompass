// How much of each district is explored, the 25 stamps and the walk of the day.
import * as db from './store.js';
import { S, save } from './store.js';
import { D, missing } from './geo.js';
import { counts } from './walk.js';
import { dice } from './kindl.js';
import { today } from './learn.js';

// ---------- explored ----------
// Places visited plus guided walks completed. Memorials are never counted. Streets are shown on their own.
export function progress(n) {
  const pack = missing(n) && D().packs[n]; // not on this phone yet: the list of names is enough to count
  const places = D().places.filter((p) => p.n === n && !p.memorial).map((p) => p.id), walks = D().walks.filter((w) => w.n === n && counts(w)).map((w) => w.id);
  const allP = places.length + (pack ? pack.places.length - pack.memorials : 0), allW = walks.length + (pack ? pack.walks.length : 0);
  const p = [...places, ...(pack ? pack.places : [])].filter((id) => S.visited[id]).length, w = [...walks, ...(pack ? pack.walks : [])].filter((id) => S.done[id]).length;
  return { p, w, allP, allW, pct: share(p + w, allP + allW) };
}
const share = (a, b) => (!a ? 0 : a === b ? 100 : Math.min(99, Math.max(1, Math.round((a / b) * 100)))); // 100 only when everything is done
export function city() {
  const all = D().districts.features.map((f) => progress(f.properties.n)), sum = (k) => all.reduce((s, x) => s + x[k], 0);
  return { p: sum('p'), w: sum('w'), allP: sum('allP'), allW: sum('allW'), pct: share(sum('p') + sum('w'), sum('allP') + sum('allW')) };
}

// ---------- stamps ----------
// Two things earn a stamp: one guided walk in the district, and finding the district on the map without names.
export async function steps(n) { return { walk: progress(n).w > 0, map: ((await db.get('cards', `d${n}`))?.ok || 0) > 0 }; }
export async function newStamps() {
  const got = [];
  for (const f of D().districts.features) {
    const n = f.properties.n;
    if (S.stamps[n]) continue;
    const s = await steps(n);
    if (s.walk && s.map) { S.stamps[n] = Date.now(); got.push(n); }
  }
  if (got.length) await save();
  return got;
}
export const stamp = (n) => `<span class="stamp big${S.stamps[n] ? ' on' : ''}" aria-hidden="true">${n}</span>`;
export const bar = (pct) => `<span class="bar" role="img" aria-label="${pct}% explored"><span style="width:${pct}%"></span></span>`;

// ---------- walk of the day ----------
const HOUR = 36e5, DAY = 24 * HOUR;
export const clock = (t) => new Date(t).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' });
// Sunrise and sunset in the city centre, accurate to a few minutes. Worked out on the phone.
export function sun(t) {
  const rad = Math.PI / 180, lat = 48.137, lng = 11.575, j = Math.round(t / DAY + 2440587.5 - 2451545 - 0.0009 + lng / 360) + 0.0009 - lng / 360;
  const m = (357.5291 + 0.98560028 * j) % 360, c = 1.9148 * Math.sin(m * rad) + 0.02 * Math.sin(2 * m * rad) + 0.0003 * Math.sin(3 * m * rad), l = (m + c + 180 + 102.9372) % 360;
  const noon = 2451545 + j + 0.0053 * Math.sin(m * rad) - 0.0069 * Math.sin(2 * l * rad), dec = Math.asin(Math.sin(l * rad) * Math.sin(23.44 * rad));
  const h = Math.acos((Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(dec)) / (Math.cos(lat * rad) * Math.cos(dec))) / rad / 360;
  const ms = (x) => (x - 2440587.5) * DAY;
  return { rise: ms(noon - h), set: ms(noon + h) };
}
const local = (t) => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', hour: '2-digit', minute: '2-digit', weekday: 'short', month: 'numeric', hourCycle: 'h23' }).formatToParts(t).map((x) => [x.type, x.value])); return { h: +p.hour + p.minute / 60, weekend: ['Sat', 'Sun'].includes(p.weekday), cold: [11, 12, 1, 2, 3].includes(+p.month) }; };

// The next walk of the plan that fits the light, the season and the day of the week. After dark only walks with the tag After dark.
export function walkOfDay(now = Date.now()) {
  const open = D().walks.filter((w) => counts(w) && !S.done[w.id]);
  const choose = (t, dark, set) => {
    const { weekend, cold } = local(t);
    const fits = open.filter((w) => (dark ? w.tags.includes('After dark') : !w.tags.includes('After dark') && t + (w.min + 15) * 6e4 <= set)).map((w) => {
      let score = D().byN[w.n].properties.week * 10;
      if (!dark) score += (weekend ? (w.tags.includes('Daylight') ? -8 : 0) : w.min > 60 ? 15 : 0) + (w.tags.includes('Winter') ? (cold ? -8 : 8) : 0);
      return [score, w];
    }).sort((a, b) => a[0] - b[0] || a[1].id.localeCompare(b[1].id));
    const top = fits.filter(([s]) => s <= fits[0][0] + 10).slice(0, 3); // a little variety, still in the order of the plan
    return top.length ? top[Math.floor(dice(`walk ${new Date(t).toISOString().slice(0, 10)}`)() * top.length)][1] : null;
  };
  const { rise, set } = sun(now), doneToday = Object.values(S.done).some((t) => today(0, new Date(t)) === today());
  if (!doneToday) {
    const start = Math.max(now, rise), day = start < set && choose(start, false, set);
    if (day) return { w: day, why: `Light until ${clock(set)}` };
    if (now < set + 0.5 * HOUR || local(now).h < 21.5) { const w = now > rise && choose(now, true, set); if (w) return { w, why: now < set ? `From ${clock(set)}, after dark` : 'Good after dark' }; }
  }
  const next = sun(now + DAY), w = choose(Math.max(next.rise, now + 4 * HOUR), false, next.set);
  return w && { w, why: `Tomorrow · Light until ${clock(next.set)}` };
}
