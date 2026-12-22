// Live walks and GPX imports.
import * as db from './store.js';
import { S, save } from './store.js';
import { dist, wind, D } from './geo.js';
import { Matcher, walkedParts, lengthOf, parseGpx, MAX_ACC, MAX_SPEED } from './match.js';
import { unlock, learnStory } from './learn.js';
import { $, km } from './ui.js';
import { kindl } from './kindl.js';

const cell = ([x, y]) => `${Math.round(x * 6700)},${Math.round(y * 10000)}`; // about 11 m

// Places within 45 m, or inside the radius of a lake or park. The smallest area comes last, so its story is shown. On a guided walk the nearest point of the way counts too, because large buildings and parks have their middle far from the street.
export const placesNear = (p, gates) => D().places.filter((x) => dist(p, x.c) <= (x.r || 45) || (gates?.[x.id] && dist(p, gates[x.id]) <= 30)).sort((a, b) => (b.r || 45) - (a.r || 45)).map((x) => x.id);

// Stores the result and returns what was new. Memorials are never counted, listed or rewarded.
export const counts = (w) => w.stops.some((id) => !D().placeById[id].memorial);
export async function record({ matcher, distance, start, end, source, near = [] }) {
  const met = [...new Set(near)].filter((id) => D().placeById[id] && !D().placeById[id].memorial);
  const places = met.filter((id) => !S.visited[id]);
  for (const id of places) { S.visited[id] = start; await learnStory(id); }
  // A walk that leads only to memorials is never counted as done.
  const guided = D().walks.filter((w) => !S.done[w.id] && counts(w) && w.stops.every((id) => D().placeById[id].memorial || met.includes(id)));
  guided.forEach((w) => (S.done[w.id] = start));
  const found = matcher.streets(), fresh = [];
  for (const s of found) {
    const old = await db.get('streets', s.k);
    const rec = old || { k: s.k, d: s.d, name: s.name, first: start, walks: 0, lines: [] };
    if (!old) fresh.push(s);
    rec.walks++;
    const known = new Set(rec.lines.flat().map(cell));
    for (const line of s.lines) { // keep only the parts not stored before
      let run = [];
      const flush = () => { if (run.length > 1) rec.lines.push(run); run = []; };
      line.forEach((p) => { if (known.has(cell(p))) { if (run.length) { run.push(p); flush(); } } else run.push(p); });
      flush();
    }
    await db.put('streets', s.k, rec);
  }
  const districts = [...new Set(found.map((s) => s.d))];
  const opened = [];
  for (const d of districts) if (await unlock(d)) opened.push(d);
  const xp = (distance >= 300 ? 30 + fresh.length * 5 : 0) + guided.length * 50;
  S.xp += xp; S.walksSinceBackup++;
  await db.put('walks', String(start), { start, end, source, distance: Math.round(distance), streets: found.map((s) => s.k), fresh: fresh.length, districts, xp });
  await save();
  return { places, guided, found, fresh, districts, opened, xp, distance, minutes: Math.round((end - start) / 60000), missing: matcher.missing };
}

export async function importGpx(text, onProgress) {
  const pts = parseGpx(text);
  if (await db.get('walks', String(pts[0].t))) throw new Error('This walk is already saved.');
  const { parts, kept, rejected, hasAcc } = walkedParts(pts);
  if (!parts.length) throw new Error('No walking found in this file. It may be a ride or too inaccurate.');
  const m = new Matcher();
  let distance = 0, n = 0;
  const near = new Set();
  for (const part of parts) {
    m.breakTrail();
    for (const { p } of part) { await m.add(p); placesNear(p).forEach((id) => near.add(id)); if (!(++n % 50)) onProgress?.(n / kept); }
    distance += lengthOf(part);
  }
  if (m.missing > kept / 4) throw new Error('The street map could not be loaded. Go online and import again.');
  return { ...(await record({ matcher: m, near: [...near], distance, start: pts[0].t, end: pts[pts.length - 1].t, source: 'gpx' })), rejected, hasAcc };
}

// --- live walk with the screen kept on ---
let w = null;
export const active = () => !!w;

async function wake() {
  if (!('wakeLock' in navigator)) { w.lock = 'This phone cannot keep the screen on'; return; }
  try {
    const l = await navigator.wakeLock.request('screen');
    if (!w) return l.release();
    w.sentinel = l; w.lock = 'Screen stays on';
    l.addEventListener('release', () => { if (w && w.sentinel === l) { w.lock = 'Screen lock released'; draw(); } });
  } catch { if (w) w.lock = 'Screen may switch off'; }
}
document.addEventListener('visibilitychange', () => { if (w && document.visibilityState === 'visible') wake().then(draw); });

function draw() {
  if (!w) return;
  const s = Math.floor((Date.now() - w.start) / 1000);
  $('#wt').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  $('#wd').textContent = km(w.distance);
  $('#ws').textContent = w.m.done.size;
  $('#wa').textContent = w.error || (w.acc === null ? 'Waiting for GPS' : `GPS ${w.acc} m${w.acc > MAX_ACC ? ', too inaccurate' : ''}`);
  $('#wl').textContent = w.lock;
  const g = w.guide, i = g ? g.stops.findIndex((id) => !w.near.has(id)) : -1;
  $('#wnext').hidden = !g;
  if (g) {
    const id = g.stops[i], q = i < 0 ? null : D().placeById[id], clue = q && S.clues && !q.memorial, to = i < 0 ? { de: g.to, c: g.end } : { de: clue ? `“${q.en}”` : q.de, c: g.gates?.[id] || D().placeById[id].c };
    $('#wn').textContent = `${i < 0 ? 'End' : `${i + 1}/${g.stops.length}`} · ${to.de}`;
    $('#wnl').textContent = clue ? 'The Kindl’s clue' : 'Next stop'; $('#wkindl').innerHTML = clue ? kindl('small') : '';
    $('#wdir').textContent = w.p ? `${km(dist(w.p, to.c))} ${wind(w.p, to.c)}` : '…';
  }
  const at = w.at && D().placeById[w.at];
  $('#wstory').hidden = !at;
  if (at) { $('#wsn').textContent = at.de; $('#wst').textContent = at.story; }
}

export async function start(onDone, onMove, guide = null, onMap) {
  if (w) return show();
  if (!navigator.geolocation) throw new Error('This browser has no location access.');
  w = { m: new Matcher(), start: Date.now(), distance: 0, anchor: null, acc: null, hist: [], lock: 'Screen lock…', guide, near: new Set(), at: null, p: null, chain: Promise.resolve(), error: '' };
  $('#walk').hidden = false;
  resetSlider();
  w.id = navigator.geolocation.watchPosition(({ coords: c }) => {
    if (!w) return;
    const now = Date.now(), p = [c.longitude, c.latitude];
    w.error = ''; w.acc = Math.round(c.accuracy);
    if (c.accuracy > MAX_ACC) return draw();
    onMove(p); w.p = p;
    for (const id of placesNear(p, w.guide?.gates)) {
      if (!w.near.has(id) && !D().placeById[id].memorial) navigator.vibrate?.(200);
      w.near.add(id); w.at = id;
    }
    if (w.hist.length && now - w.hist[w.hist.length - 1].t > 30000) { w.hist = []; w.anchor = null; const m = w.m; w.chain = w.chain.then(() => m.breakTrail()); }
    w.hist.push({ p, t: now });
    while (now - w.hist[0].t > 10000) w.hist.shift();
    const h = w.hist[0], dt = (now - h.t) / 1000;
    if (dt >= 4 && dist(h.p, p) / dt > MAX_SPEED) { w.anchor = null; const m = w.m; w.chain = w.chain.then(() => m.breakTrail()); return draw(); } // riding
    if (!w.anchor) w.anchor = p;
    const d = dist(w.anchor, p);
    if (d >= 20) { w.distance += d; w.anchor = p; }
    const m = w.m;
    w.chain = w.chain.then(() => m.add(p)).then(draw);
  }, (e) => { if (w) { w.error = e.code === 1 ? 'Location is blocked. Allow it in Chrome.' : 'No GPS signal'; draw(); } }, { enableHighAccuracy: true, maximumAge: 0, timeout: 20000 });
  w.tick = setInterval(draw, 1000);
  w.keep = setInterval(snapshot, 15000);
  w.onDone = onDone; w.onMap = onMap;
  await wake(); draw();
}
const snapshot = () => w && db.put('kv', 'live', { start: w.start, end: Date.now(), distance: w.distance, done: w.m.streets(), near: [...w.near] });

async function stop() {
  const x = w;
  navigator.geolocation.clearWatch(x.id); clearInterval(x.tick); clearInterval(x.keep);
  await x.chain; w = null;
  x.sentinel?.release().catch(() => {});
  $('#walk').hidden = true;
  const res = x.distance < 50 && !x.m.done.size ? null : await record({ matcher: x.m, near: [...x.near], distance: x.distance, start: x.start, end: Date.now(), source: 'live' });
  await db.del('kv', 'live');
  x.onDone(res);
}

// If the app was closed during a walk, save what was recorded.
export async function recover() {
  const l = await db.get('kv', 'live');
  if (!l) return null;
  await db.del('kv', 'live');
  if (l.distance < 50 && !l.done.length) return null;
  return record({ matcher: { streets: () => l.done, missing: 0 }, near: l.near, distance: l.distance, start: l.start, end: l.end, source: 'live' });
}

// Unlocking needs a drag from the left edge, so pocket taps do nothing.
let ok = false;
const slider = () => $('#unlock');
function resetSlider() { slider().value = 0; $('#wstop').disabled = $('#wmap').disabled = true; }
export function show() { resetSlider(); $('#walk').hidden = false; draw(); }
export function bindWalk() {
  slider().addEventListener('pointerdown', (e) => { const b = slider().getBoundingClientRect(); ok = (e.clientX - b.left) / b.width < 0.2; });
  slider().addEventListener('input', () => { if (!ok) return resetSlider(); $('#wstop').disabled = $('#wmap').disabled = +slider().value < 90; });
  slider().addEventListener('change', () => { if (+slider().value < 90) resetSlider(); });
  $('#wstop').addEventListener('click', stop);
  $('#wmap').addEventListener('click', () => { $('#walk').hidden = true; w.onMap?.(); });
}
