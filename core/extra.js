// Four free drills: name the photo, point to it, further north, and describe the way.
import { S, save } from './store.js';
import { D, dist, bearing, wind, snap, districtAt } from './geo.js';
import { newMap } from './map.js';
import { plan } from './route.js';
import { today } from './learn.js';
import { url, credit, inQuiz } from './pics.js';
import { $, esc, km } from './ui.js';
import { icon } from './icons.js';

// The Isar from south to north, read from OpenStreetMap at 400 m steps.
const ISAR = [[11.5242,48.052],[11.5303,48.056],[11.5396,48.06],[11.5414,48.064],[11.5424,48.068],[11.5414,48.072],[11.5408,48.076],[11.5412,48.08],[11.5441,48.084],[11.5471,48.088],[11.55,48.092],[11.55,48.096],[11.5499,48.1],[11.553,48.104],[11.5572,48.108],[11.5601,48.112],[11.5596,48.116],[11.5629,48.12],[11.5701,48.124],[11.5776,48.128],[11.5852,48.132],[11.5896,48.136],[11.5942,48.14],[11.5961,48.144],[11.5974,48.148],[11.601,48.152],[11.6049,48.156],[11.6086,48.16],[11.6127,48.164],[11.6158,48.168],[11.6196,48.172],[11.623,48.176],[11.6265,48.18],[11.63,48.184],[11.6331,48.188],[11.6355,48.192],[11.6378,48.196],[11.6394,48.2],[11.6404,48.204],[11.646,48.208],[11.6505,48.212],[11.6514,48.216],[11.6531,48.22],[11.6612,48.224],[11.6622,48.228],[11.6674,48.232],[11.6722,48.236],[11.6732,48.24],[11.6753,48.244],[11.6815,48.248],[11.6842,48.252]];
export function isarFrom(p) {
  let b = null;
  for (let i = 1; i < ISAR.length; i++) { const h = snap(p, ISAR[i - 1], ISAR[i]); if (!b || h.d < b.d) b = h; }
  return b.at;
}
export const DRILLS = [
  ['photo', 'Which place is this?', 'Anywhere · 6 photos', 'image'],
  ['point', 'Point to it', 'Outdoors · uses the compass', 'locate'],
  ['north', 'Which is further north?', 'Anywhere · 1 minute', 'map'],
  ['way', 'Describe the way', 'Anywhere · say it out loud', 'walk'],
];
const shuffle = (l) => { l = [...l]; for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; };
const QUIT = Symbol('quit');

// Everything the learner has met so far. Before the first district is learnt, Week 1 and the centre are used.
function known() {
  const ns = S.learnt.length ? S.learnt : [11, 1];
  const stop = (f) => ({ name: f.properties.name, c: f.geometry.coordinates, lines: f.properties.lines.split(' '), n: districtAt(f.geometry.coordinates) });
  const stops = D().stops.features.map(stop);
  return {
    stops, ns,
    districts: ns.map((n) => ({ name: `${D().byN[n].properties.short} (centre)`, c: D().byN[n].properties.c })),
    places: D().places.filter((p) => !p.memorial && (S.visited[p.id] || ns.includes(p.n))).map((p) => ({ id: p.id, name: p.de, c: p.c })),
  };
}

function shell(kind, middle, cls = '') {
  const box = $('#drill');
  box.className = cls;
  box.hidden = false; $('#toast').hidden = true;
  box.innerHTML = `<header class="drill-head"><div><p class="meta num" id="dq"></p><h2 id="dt"></h2></div>
    <button class="btn square" id="dx" aria-label="Stop practice">${icon('close')}</button></header>
    ${middle}<footer class="drill-foot"><p id="dr"></p><div class="actions" id="da"></div></footer>`;
  let stop;
  const quit = new Promise((_, no) => (stop = () => no(QUIT)));
  quit.catch(() => {});
  $('#dx').onclick = stop;
  return {
    head: (i, n, title) => { $('#dq').textContent = `${kind} · ${i + 1} of ${n}`; $('#dt').textContent = title; },
    say: (t) => { $('#dr').innerHTML = t; },
    // Buttons: [label, value, primary]. Resolves with the value that was tapped.
    ask: (...b) => Promise.race([quit, new Promise((ok) => {
      $('#da').innerHTML = b.map(([t, , p], i) => `<button class="btn ${p ? 'primary' : ''}" data-i="${i}">${esc(t)}</button>`).join('');
      $('#da').querySelectorAll('button').forEach((e) => (e.onclick = () => ok(b[e.dataset.i][1])));
    })]),
    until: (p) => Promise.race([quit, p]),
    close: () => { box.hidden = true; box.innerHTML = ''; },
  };
}
// Points count once a day for each drill, so repeating is free practice.
async function finish(id, right, asked) {
  const first = S.drills[id]?.day !== today(), xp = first ? right * 5 : 0;
  if (asked) { S.xp += xp; S.drills[id] = { day: today(), right, asked }; await save(); }
  return { right, asked, xp };
}
async function rounds(id, ui, n, one) {
  let right = 0, asked = 0;
  try {
    for (let i = 0; i < n; i++) { const ok = await one(i, n); if (ok === null) break; asked++; if (ok) right++; await ui.ask([i + 1 < n ? 'Next' : 'Finish', true, true]); }
  } catch (e) { if (e !== QUIT) { ui.close(); throw e; } }
  ui.close();
  return finish(id, right, asked);
}

// ---------- which place is this? ----------
const loaded = (src) => new Promise((ok) => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(true); i.onerror = () => ok(false); i.src = src; });
async function photo() {
  const ui = shell('Photos', '<div id="shot"></div>', 'photo'), all = D().places.filter((p) => !p.memorial);
  try {
    ui.head(0, 6, 'Loading photos…');
    const mine = shuffle(known().places.filter((p) => inQuiz(p.id))), more = shuffle(all.filter((p) => [11, 1].includes(p.n) && inQuiz(p.id) && !mine.some((m) => m.id === p.id)));
    const list = [];
    let lost = 0;
    for (const p of [...mine, ...more]) { if (list.length === 6 || lost === 6) break; (await ui.until(loaded(url(p.id, 960)))) ? list.push(D().placeById[p.id]) : lost++; }
    if (list.length < 3) throw new Error('No photos on this phone yet. Go online and try again.');
    return await rounds('photo', ui, list.length, async (i, n) => {
      const p = list[i], near = all.filter((x) => x.id !== p.id && D().byN[p.n].properties.near.concat(p.n).includes(x.n));
      ui.head(i, n, 'Which place is this?');
      $('#shot').innerHTML = `<img src="${url(p.id, 960)}" alt="Photo of the place in question" crossorigin="anonymous">`;
      ui.say('');
      const said = await ui.ask(...shuffle([p, ...shuffle(near).slice(0, 2)]).map((x) => [x.de, x.id]));
      ui.say(`<b>${said === p.id ? 'Correct.' : `This is ${esc(p.de)}.`}</b> ${esc(p.where)}. ${esc(p.story)}<br><span class="src">${credit(p.id)}</span>`);
      return said === p.id;
    });
  } catch (e) { ui.close(); if (e === QUIT) return finish('photo', 0, 0); throw e; }
}

// ---------- point to it ----------
const DECLINATION = 4.5; // in Munich, magnetic north lies about this many degrees east of true north
const turn = (a, b) => ((b - a + 540) % 360) - 180;
function compass() {
  let log = [], beta = 0;
  const on = (e) => {
    if (e.alpha == null) return;
    beta = e.beta || 0;
    const now = Date.now();
    log.push([now, (360 - e.alpha + (screen.orientation?.angle || 0) + DECLINATION) % 360]);
    log = log.filter(([t]) => now - t < 700);
  };
  addEventListener('deviceorientationabsolute', on, true);
  return {
    ready: () => log.length > 0, flat: () => Math.abs(beta) < 50,
    read: () => { const s = log.reduce((v, [, h]) => [v[0] + Math.sin(h * Math.PI / 180), v[1] + Math.cos(h * Math.PI / 180)], [0, 0]); return (Math.atan2(s[0], s[1]) * 180 / Math.PI + 360) % 360; },
    stop: () => removeEventListener('deviceorientationabsolute', on, true),
  };
}
const locate = () => new Promise((ok, no) => {
  if (!navigator.geolocation) return no(new Error('This browser has no location access.'));
  navigator.geolocation.getCurrentPosition(({ coords: c }) => ok([c.longitude, c.latitude]), (e) => no(new Error(e.code === 1 ? 'Location is blocked. Allow it for this site in Chrome.' : 'No location yet. Try again outside.')), { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 });
});
const arrow = (deg, cls) => `<g class="${cls}" transform="rotate(${deg} 120 120)"><line x1="120" y1="120" x2="120" y2="46"/><path d="M120 28l14 24h-28z"/></g>`;
const dial = (deg, north) => `<svg viewBox="0 0 240 240" role="img" aria-label="Compass"><circle cx="120" cy="120" r="112"/>${deg == null ? '' : arrow(deg, 'to')}${arrow(0, 'you')}${north == null ? '' : `<g transform="rotate(${north} 120 120)"><rect x="118" y="8" width="4" height="12"/><text x="120" y="36">N</text></g>`}</svg>`;

async function point() {
  const ui = shell('Point to it', '<div id="dial"></div>'), c = compass();
  try {
    ui.head(0, 5, 'Finding you…'); $('#dial').innerHTML = dial(); ui.say('Hold the phone flat, away from metal and cars.');
    const here = await ui.until(locate());
    await ui.until(new Promise((ok, no) => { let n = 0; const t = setInterval(() => { if (c.ready()) { clearInterval(t); ok(); } else if (++n > 30) { clearInterval(t); no(new Error('No compass data. This drill needs a phone with a compass.')); } }, 100); }));
    const k = known(), stop = (n) => k.stops.find((s) => s.name === n);
    const must = [{ name: 'Marienplatz', c: stop('Marienplatz').c }, { name: 'Hauptbahnhof', c: stop('Hauptbahnhof').c }, { name: 'the Isar', c: isarFrom(here), river: true }];
    const more = [...(S.home ? [{ name: 'your home', c: S.home }] : []), ...shuffle([...k.districts, ...k.places])];
    const list = shuffle([...must, ...more.filter((t) => dist(here, t.c) > 400)].filter((t) => dist(here, t.c) > 200).slice(0, 5));
    return await rounds('point', ui, list.length, async (i, n) => {
      const t = list[i];
      ui.head(i, n, `Point to ${t.name}`);
      $('#dial').innerHTML = dial(); ui.say('Point the top of your phone there. Then confirm.');
      do { await ui.ask(['Confirm', true, true]); if (!c.flat()) ui.say('Hold the phone flat, like a compass. Then confirm.'); } while (!c.flat());
      const me = c.read(), to = (bearing(here, t.c) + 360) % 360, off = turn(me, to), ok = Math.abs(off) <= 30;
      $('#dial').innerHTML = dial(off, -me);
      ui.say(`<b>${ok ? 'Correct.' : 'Not quite.'}</b> You were ${Math.round(Math.abs(off))}° off${Math.abs(off) >= 5 ? `, too far ${off > 0 ? 'left' : 'right'}` : ''}. ${esc(t.name[0].toUpperCase() + t.name.slice(1))} is ${km(dist(here, t.c))} away, to the ${wind(here, t.c)}${t.river ? ' at the nearest point' : ''}. Green shows the right direction.`);
      return ok;
    });
  } catch (e) { ui.close(); if (e === QUIT) return finish('point', 0, 0); throw e; } finally { c.stop(); }
}

// ---------- blank map for the other two ----------
async function blank() {
  const map = newMap('dmap', true);
  await new Promise((ok) => map.once('style.load', ok));
  map.addLayer({ id: 'way', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#FFFFFF', 'line-width': 4 } });
  let pins = [];
  const clear = () => { pins.forEach((p) => p.remove()); pins = []; map.getSource('route').setData({ type: 'FeatureCollection', features: [] }); };
  const all = () => map.fitBounds([[11.36, 48.06], [11.72, 48.25]], { padding: 12, duration: 300 });
  return {
    map, clear, all,
    pins: (list) => list.forEach((x, i) => { const el = Object.assign(document.createElement('div'), { className: 'mark stop', innerHTML: `<span>${'AB'[i]}</span>` }); pins.push(new maplibregl.Marker({ element: el }).setLngLat(x.c).addTo(map)); }),
    line: (l) => map.getSource('route').setData({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: l } }),
    fit: (pts, maxZoom = 14) => { map.resize(); const x = pts.map((p) => p[0]), y = pts.map((p) => p[1]); map.fitBounds([[Math.min(...x), Math.min(...y)], [Math.max(...x), Math.max(...y)]], { padding: { top: 40, bottom: 88, left: 40, right: 40 }, maxZoom, duration: 500 }); },
  };
}

async function north() {
  const ui = shell('Compass sense', '<div id="dmap"></div>'), m = await blank(), k = known();
  const pool = [...k.districts, ...k.places, ...k.stops.filter((s) => k.ns.includes(s.n) || ['Marienplatz', 'Hauptbahnhof', 'Sendlinger Tor', 'Ostbahnhof'].includes(s.name))];
  const pairs = [];
  for (let i = 0; i < pool.length; i++) for (let j = i + 1; j < pool.length; j++) for (const ax of [1, 0]) {
    const a = pool[i], b = pool[j], d = dist(a.c, ax ? [a.c[0], b.c[1]] : [b.c[0], a.c[1]]);
    if (d > 500 && d < 5000 && a.name !== b.name) pairs.push({ a, b, ax, d });
  }
  const used = {}, list = [];
  for (const p of shuffle(pairs)) { if (list.length === 6) break; if ((used[p.a.name] || 0) + (used[p.b.name] || 0) > 1) continue; list.push(p); for (const x of [p.a, p.b]) used[x.name] = (used[x.name] || 0) + 1; }
  const r = await rounds('north', ui, list.length, async (i, n) => {
    const { a, b, ax, d } = list[i], way = Math.random() < 0.5 ? 1 : -1, word = ax ? (way > 0 ? 'north' : 'south') : way > 0 ? 'east' : 'west';
    m.clear(); m.all(); ui.head(i, n, `Which is further ${word}?`); ui.say('Picture the map first.');
    const said = await ui.ask([a.name, a], [b.name, b]), win = (a.c[ax] - b.c[ax]) * way > 0 ? a : b, lose = win === a ? b : a;
    m.pins([a, b]);
    ui.say(`<b>${said === win ? 'Correct.' : 'Not quite.'}</b> ${esc(win.name)} (${win === a ? 'A' : 'B'}) is ${km(d)} further ${word} than ${esc(lose.name)} (${lose === a ? 'A' : 'B'}).`);
    m.fit([a.c, b.c], 12.5);
    return said === win;
  });
  m.map.remove(); return r;
}

async function way() {
  const ui = shell('Describe the way', '<div id="dmap"></div>'), m = await blank(), k = known();
  const wide = new Set([...k.ns, ...k.ns.flatMap((n) => D().byN[n].properties.near)]);
  const from = k.stops.filter((s) => k.ns.includes(s.n)), to = k.stops.filter((s) => wide.has(s.n));
  const pairs = shuffle(from.flatMap((a) => to.map((b) => ({ a, b, d: dist(a.c, b.c) }))).filter((p) => p.d > 900 && p.d < 3500));
  const list = [];
  for (const p of pairs) if (list.length < 3 && !list.some((q) => [q.a.name, q.b.name].includes(p.a.name) || [q.a.name, q.b.name].includes(p.b.name))) list.push(p);
  const r = await rounds('way', ui, list.length, async (i, n) => {
    const { a, b } = list[i], job = plan([a.c, b.c], false);
    ui.head(i, n, `From ${a.name} to ${b.name}`);
    ui.say('How would you walk from A to B? Say the direction, the main streets and what you pass.');
    m.clear(); m.pins([a, b]); m.fit([a.c, b.c]);
    await ui.ask(['Show the way', true, true]);
    ui.say('Finding the way…'); $('#da').innerHTML = '';
    const w = await ui.until(job), line = w.line || Array.from({ length: 41 }, (_, j) => [a.c[0] + ((b.c[0] - a.c[0]) * j) / 40, a.c[1] + ((b.c[1] - a.c[1]) * j) / 40]);
    m.line(line);
    const over = [...new Set(line.map(districtAt).filter(Boolean))].map((d) => D().byN[d].properties.short);
    const pass = [];
    const marks = [...D().places.filter((p) => !p.memorial).map((p) => ({ name: p.de, c: p.c })), ...k.stops.filter((s) => s.name !== a.name && s.name !== b.name)];
    for (let j = 1; j < line.length; j++) for (const x of marks) if (!pass.includes(x.name) && snap(x.c, line[j - 1], line[j]).d < 120) pass.push(x.name); // in walking order
    const train = a.lines.filter((l) => b.lines.includes(l));
    ui.say(`<b>Go ${wind(a.c, b.c)} for about ${km(w.metres)}.</b>${w.main?.length ? ` Main streets: ${w.main.slice(0, 5).map(esc).join(', ')}.` : ''}${pass.length ? ` You pass: ${pass.slice(0, 4).map(esc).join(', ')}.` : ''}${over.length > 1 ? ` Districts: ${over.map(esc).join(', ')}.` : ''}${train.length ? ` Without walking: ${train.join(' or ')}.` : ''}`);
    m.fit(line);
    return ui.ask(['I knew it', true, true], ['Not yet', false]);
  });
  m.map.remove(); return r;
}
export const play = { photo, point, north, way };
