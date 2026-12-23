import * as db from './store.js';
import { S, save } from './store.js';
import { loadData, D, districtAt, dist, getPack, missing, station, planFor } from './geo.js';
import * as M from './map.js';
import * as W from './walk.js';
import { plan } from './route.js';
import { DRILLS, play } from './extra.js';
import { GUIDE } from './guide.js';
import { thumb, hero, img, has, cover, savePics, url } from './pics.js';
import { kindl, question, answer, active, week, HUNT, found } from './kindl.js';
import { progress, city, steps, newStamps, stamp, bar, walkOfDay } from './explore.js';
import { saveDistrict } from './tiles.js';
import { unlock, learnStory, due, nextDue, drill, today } from './learn.js';
import { $, esc, km, plural, sheet, closeSheet, toast } from './ui.js';
import { icon } from './icons.js';

const TABS = [['map', 'Map', 'map'], ['walks', 'Walks', 'walk'], ['list', 'Districts', 'list'], ['practice', 'Practice', 'practice'], ['you', 'You', 'you']];
let here = null, seen = new Set(); // seen: districts revealed in this session
const P = (n) => D().byN[n].properties;
let guide = null; // the guided walk shown on the map
let aiming = null; // set while a point is chosen on the map
const day = (t) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const source = (k, p) => { const [t, u] = D().sources[k]; return `<p class="src"><a href="${u}" target="_blank" rel="noopener">${esc(t)}</a>${p ? `, p. ${p}` : ''}</p>`; };
const TIERS = { 1: 'Must-see', 2: 'Good to know', 3: 'Later' };
const star = (n) => (P(n).tier === 1 ? `<span class="must">${icon('star')}Must-see</span>` : TIERS[P(n).tier]) + (P(n).own ? ' · Your district' : '');
const level = (xp) => Math.floor(Math.sqrt(xp / 100)) + 1;

async function walkedStreets() {
  const all = (await db.all('streets')).map(([, s]) => s);
  const per = {};
  all.forEach((s) => (per[s.d] = (per[s.d] || 0) + 1));
  return { all, per };
}
async function refreshMap() { M.setWalked((await walkedStreets()).all.flatMap((s) => s.lines)); M.drawPlaces(place, guide); }

// ---------- header on the map ----------
function hud() {
  if (aiming) { $('#hm').textContent = 'Move the map under the cross'; $('#ht').textContent = aiming.title; $('#hi').innerHTML = ''; return; }
  const n = here && districtAt(here);
  const hide = n && S.guess && !seen.has(n);
  $('#hm').textContent = !here ? 'Munich' : !n ? 'Outside Munich' : hide ? 'You are here' : `District ${n}`;
  $('#ht').textContent = !here ? 'Where are you?' : !n ? 'No district here' : hide ? 'Which district is this?' : P(n).short;
  $('#hi').innerHTML = icon(!here ? 'locate' : hide ? 'help' : 'next');
}
function hudTap() {
  if (aiming) return;
  if (!here) return locate();
  const n = districtAt(here);
  if (!n) return toast('You are outside the city boundary.');
  if (!S.guess || seen.has(n)) return district(n);
  const others = [...P(n).near].sort(() => Math.random() - 0.5).slice(0, 3);
  const options = [n, ...others].sort(() => Math.random() - 0.5);
  const reveal = async (g) => {
    const ok = g === n;
    seen.add(n); hud();
    if (ok && S.learnt.includes(n)) { S.xp += 10; await save(); }
    toast(ok ? `Correct${S.learnt.includes(n) ? '. +10 XP' : '.'}` : `This is ${P(n).short}.`);
    district(n);
  };
  const el = sheet({ meta: 'Guess first', title: 'Which district is this?', body: `<div class="stack">${options.map((o) => `<button class="tile" data-n="${o}"><span class="big">${o}</span><span><b>${esc(P(o).short)}</b></span></button>`).join('')}</div>`, actions: [{ label: 'Not sure, show me', run: () => { setTimeout(() => reveal(null)); } }] });
  el.querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => reveal(+b.dataset.n)));
}
function locate() {
  if (!navigator.geolocation) return toast('This browser has no location access.');
  $('#hm').textContent = 'Searching'; $('#ht').textContent = 'Finding you…';
  navigator.geolocation.getCurrentPosition(({ coords: c }) => {
    moved([c.longitude, c.latitude]);
    M.main.easeTo({ center: here, zoom: Math.max(M.main.getZoom(), 15) });
  }, (e) => { hud(); toast(e.code === 1 ? 'Location is blocked. Allow it for this site in Chrome.' : 'No location yet. Try again outside.'); }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
}
function moved(p) { here = p; M.setMe(p); hud(); }

// ---------- district details ----------
async function district(n) {
  if (!D().byN[n]) return;
  tab('map');
  const p = P(n), { per } = await walkedStreets(), learnt = S.learnt.includes(n);
  const total = S.totals[n];
  seen.add(n); hud();
  M.highlight(n);
  const x = progress(n), step = await steps(n);
  const did = (ok, t) => `<p class="yes${ok ? '' : ' open'}">${ok ? icon('check') : '<span class="todo"></span>'}<span>${t}</span></p>`;
  const fact = (k, v) => `<div><p class="meta">${k}</p><p>${v}</p></div>`;
  sheet({
    meta: `District ${n} · ${star(n)}${p.own ? '' : ` · Week ${p.week}`}${learnt ? ' · Learning' : ''}`,
    title: esc(p.name),
    body: `${hero(cover(n), p.name, D().shows[cover(n)] || D().placeById[cover(n)]?.de)}${D().about[n] ? `<div><p>${esc(D().about[n][0])}</p>${source(D().about[n][1], D().about[n][2])}</div>` : ''}<div class="stats num">
        <div class="card"><p class="meta">Area km²</p><p class="big">${p.km2}</p></div>
        <div class="card"><p class="meta">Streets</p><p class="big">${per[n] || 0}${total ? `/${total}` : ''}</p></div>
        <div class="card"><p class="meta">Stations</p><p class="big">${p.rail.length}</p></div></div>
      <div class="card stack"><div class="week"><p class="meta">Explored</p><p class="big">${x.pct}%</p></div>${bar(x.pct)}<p>${x.p} of ${plural(x.allP, 'place')} and ${x.w} of ${plural(x.allW, 'walk')}</p></div>
      <div class="card stamp-row">${stamp(n)}<div class="stack"><p class="meta">${S.stamps[n] ? `Stamp from ${day(S.stamps[n])}` : 'Your stamp'}</p>${did(step.walk, 'Complete one walk here')}${did(step.map, 'Find it on the map without names')}</div></div>
      ${fact('Next to', p.near.map((k) => esc(P(k).short)).join(', '))}
      ${fact('Neighbourhoods', p.hoods.slice(0, 12).map(esc).join(', '))}
      ${fact('U-Bahn and S-Bahn', p.rail.map(([s, l]) => `${esc(s)} <span class="meta">${esc(l.replaceAll(',', ' '))}</span>`).join(', ') || 'No station inside the district')}
      ${missing(n) ? packCard(n) : ''}
      ${placeTiles(n)}
      <p><a href="https://stadt.muenchen.de/infos/kulturgeschichtspfade.html" target="_blank" rel="noopener">City history walks (in German)</a></p>
      <p><a href="https://map.erinnerungszeichen.de" target="_blank" rel="noopener">Map of memorials to victims of the Nazi regime</a></p>`,
    actions: [
      learnt ? { label: 'Practise', primary: true, icon: 'practice', run: () => { tab('practice'); } }
        : { label: 'Learn this district', primary: true, icon: 'check', run: async () => { await unlock(n); toast(`${p.short} is now in your practice.`); } },
      { label: 'Ask Claude', icon: 'share', run: () => ask(n) },
      { label: total ? 'Saved' : 'Save offline', icon: total ? 'check' : 'download', run: (b) => offline(n, b) },
    ],
    close: () => M.highlight(null),
  });
  bindPlaces(); bindGet((k) => district(k));
  M.show(n, { top: 128, bottom: $('#sheet').offsetHeight + 16, left: 24, right: 24 });
}
async function ask(n) {
  const p = P(n);
  await share(`I am learning Munich on foot. Tell me about District ${n}, ${p.name}.\nIt borders ${p.near.map((k) => P(k).name).join(', ')}.\nPlease give me: how to recognise it on the street, its main roads, and one true story with a source link. Keep the German names. Say clearly when something is uncertain.`);
}
// ---------- districts that come on request ----------
const packText = (n) => { const p = D().packs[n]; return [plural(p.places.length, 'place'), plural(p.walks.length, 'walk')].filter((t) => t[0] !== '0').join(' and '); };
const packCard = (n) => `<div class="card stack"><p><b>${packText(n)}</b> are not on your phone yet.</p><p>The download is ${D().packs[n].kb} KB. Photos follow when you open them.</p><div class="actions"><button class="btn" data-get="${n}">${icon('download')}<span>Get this district</span></button></div></div>`;
const bindGet = (then) => document.querySelectorAll('[data-get]').forEach((b) => (b.onclick = async () => { b.disabled = true; if (await get(+b.dataset.get)) then(+b.dataset.get); else b.disabled = false; }));
async function get(n) {
  try { await getPack(n); } catch { toast('Could not load the district. Check your connection.'); return false; }
  if (!S.packs.includes(n)) { S.packs.push(n); await save(); }
  M.drawPlaces(place, guide); toast(`${P(n).short} is on your phone now.`);
  return true;
}
// Loads the districts asked for earlier, and any that older progress belongs to.
async function openPacks() {
  const used = new Set([...Object.keys(S.visited), ...Object.keys(S.done), ...Object.keys(S.trips), ...(await db.all('cards')).map(([k]) => k.slice(1))]);
  const need = Object.entries(D().packs).filter(([n, p]) => S.packs.includes(+n) || [...p.places, ...p.walks].some((i) => used.has(i))).map(([n]) => +n);
  if (need.length !== S.packs.length) { S.packs = need; await save(); }
  await Promise.all(need.map((n) => getPack(n).catch(() => {})));
}
// ---------- places and guided walks ----------
const KIND = { lake: 'Lake', park: 'Park' };
const placeTiles = (n) => {
  const all = D().places.filter((p) => p.n === n);
  const tile = (p) => `<button class="tile" data-p="${p.id}">${thumb(p.id)}<span><b>${esc(p.de)}</b><span class="meta">${p.memorial ? 'Memorial' : p.kind ? KIND[p.kind] : esc(p.en)}</span></span>${icon(!p.memorial && S.visited[p.id] ? 'check' : 'next')}</button>`;
  return all.length ? `<div class="stack"><p class="meta">Places and stories</p>${all.map(tile).join('')}</div>` : '';
};
const bindPlaces = () => $('#sheet').querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => place(b.dataset.p)));
async function place(id) {
  const p = D().placeById[id], s = p.kind && station(p.c);
  if ($('#v-map').hidden) tab('map');
  const card = await db.get('cards', `s${id}`), been = !p.memorial && S.visited[id];
  sheet({
    meta: p.memorial ? 'Memorial' : `${p.kind ? `${KIND[p.kind]} · ` : ''}District ${p.n}${been ? ` · You were here on ${day(been)}` : ''}`,
    title: esc(p.de),
    body: `${hero(id, p.de)}<p><b>${esc(p.en)}</b><br>${esc(p.where)}</p><p>${esc(p.story)}</p>${source(p.src, p.p)}${s ? `<div><p class="meta">Getting there</p><p>${esc(s.name)} (${esc(s.lines.replaceAll(' ', ', '))}), about ${km(s.d)} in a straight line.</p></div>` : ''}${p.swim ? '<p>Official bathing lake: the city has the water checked in the bathing season.</p>' : ''}`,
    actions: p.memorial ? [] : [
      id === 'kindl' ? { label: 'Find the Kindl', icon: 'help', run: () => { setTimeout(hunt); } } : null,
      card ? null : { label: 'Remember this story', primary: true, icon: 'check', run: async () => { await learnStory(id); toast('You will be asked about it tomorrow.'); } },
      { label: 'Ask Claude', icon: 'share', run: () => share(`I am standing at ${p.de} (${p.where}) in Munich, District ${p.n}.\nI already know this: ${p.story}\nPlease tell me what to look for here and one more true detail with a source link. Keep the German names. Say clearly when something is uncertain.`) },
    ].filter(Boolean),
    close: refit,
  });
  M.goTo(p.c, $('#sheet').offsetHeight);
}
// The whole walk, clear of the header and the buttons.
const refit = () => { if (guide) M.showWalk(guide, { top: 136, bottom: 168, left: 48, right: 80 }); };
function setGuide(w) { guide = w; M.drawPlaces(place, guide); buttons(); }
function buttons() {
  const [a, b] = aiming ? [aiming.label, 'Cancel'] : W.active() ? ['Back to walk', ''] : guide ? ['Start this walk', 'Close walk'] : ['Start walk', ''];
  $('#b-walk').innerHTML = `${icon(aiming ? 'check' : 'walk')}<span>${a}</span>`; $('#b-alt').innerHTML = `${icon('close')}<span>${b}</span>`; $('#b-alt').hidden = !b;
}

// A walk with your own start and end. Trips keep only the choice: 'home', 'start' or a point.
function shape(w) {
  const t = S.trips[w.id] || {};
  const at = (v, side) => (Array.isArray(v) ? { c: v, name: 'Chosen point' } : v === 'home' && S.home ? { c: S.home, name: 'Home' } : { c: w[side], name: side === 'start' ? w.from : w.to });
  const a = at(t.start, 'start'), b = t.end === 'start' ? a : at(t.end, 'end');
  return { ...w, start: a.c, from: a.name, end: b.c, to: b.name, own: a.c !== w.start || b.c !== w.end, km: t.km || w.km, min: t.km ? t.min : w.min };
}
const spoken = (n) => ({ Home: 'home', 'Chosen point': 'your chosen point' })[n] || esc(n);
const loop = (w) => dist(w.start, w.end) < 30;
const minutes = (kms, stops) => Math.max(5, Math.round((kms / 4.2 * 60 + 4 * stops) / 5) * 5);
function guided(id) {
  const w = shape(D().walkById[id]);
  tab('map'); setGuide(w); walkSheet(w, 'Finding the way…');
  plan([w.start, ...w.stops.map((s) => D().placeById[s].c), w.end], w.own).then(async (r) => {
    if (guide !== w) return; // another walk was opened meanwhile
    const kms = +(r.metres / 1000).toFixed(1);
    if (r.gates) w.gates = Object.fromEntries(w.stops.map((s, i) => [s, r.gates[i + 1]]).filter(([s, g]) => dist(g, D().placeById[s].c) < Math.max(150, D().placeById[s].r || 0)));
    Object.assign(w, { stops: r.order.map((i) => w.stops[i - 1]), line: r.line, streets: r.streets, km: kms, min: minutes(kms, w.stops.length) });
    if (r.line) { S.trips[id] = { ...S.trips[id], km: w.km, min: w.min }; await save(); }
    M.drawPlaces(place, w);
    if ($(`#sheet [data-trip="${id}"]`)) walkSheet(w, r.line ? '' : 'The street map could not be loaded. Distance and time are estimates.');
  });
}
const walkPic = (w) => w.stops.find((s) => has(s) && !D().placeById[s].memorial) || w.stops.find(has);
function walkSheet(w, note) {
  const end = (side, name) => `<button class="tile" data-end="${side}">${icon(name === 'Home' ? 'home' : 'walk')}<span><b>${esc(name)}</b><span class="meta">${side === 'start' ? 'Start' : 'End'} · Change</span></span>${icon('edit')}</button>`;
  sheet({
    meta: `Week ${P(w.n).week} · about ${w.km} km · ${w.min} min`,
    title: esc(w.title),
    body: `<p data-trip="${w.id}">${loop(w) ? `Starts and ends at ${spoken(w.from)}.` : `From ${spoken(w.from)} to ${spoken(w.to)}.`}<br>${w.tags.map(esc).join(' · ')}</p>
      ${note ? `<p>${note}</p>` : ''}
      <div class="stack">${end('start', w.from)}${w.stops.map((s, i) => { const p = D().placeById[s]; const hide = S.clues && !p.memorial; return `<button class="tile" data-p="${s}"><span class="big">${i + 1}</span><span><b>${hide ? `“${esc(p.en)}”` : esc(p.de)}</b><span class="meta">${p.memorial ? 'Memorial' : hide ? 'Clue · tap for the answer' : p.kind ? KIND[p.kind] : esc(p.en)}</span></span>${hide ? `<span class="thumb">${icon('help')}</span>` : thumb(s)}</button>`; }).join('')}${end('end', w.to)}</div>
      <label class="card row">${kindl('small')}<span><b>Kindl clues</b><br>You see a clue instead of the name of each stop.</span><input type="checkbox" id="o-clues" ${S.clues ? 'checked' : ''}></label>
      <p><b>Your task</b><br>${esc(w.task)}</p>
      ${w.streets?.length ? `<div><p class="meta">Along the way</p><p>${w.streets.map(esc).join(', ')}</p></div>` : ''}
      <p>The line on the map is a suggestion. Follow the signs and crossings you find.</p>`,
    actions: [{ label: 'Start this walk', primary: true, icon: 'walk', run: startWalk }],
    close: refit,
  });
  bindPlaces();
  $('#o-clues').onchange = async (e) => { S.clues = e.target.checked; await save(); const y = $('#sheet .sheet-body').scrollTop; walkSheet(w, note); $('#sheet .sheet-body').scrollTop = y; };
  $('#sheet').querySelectorAll('[data-end]').forEach((b) => (b.onclick = () => endSheet(w.id, b.dataset.end)));
  M.showWalk(w, { top: 128, bottom: $('#sheet').offsetHeight + 24, left: 48, right: 48 });
}
async function setEnd(id, side, v) {
  const t = { ...S.trips[id], [side]: v };
  delete t.km; delete t.min; if (!v) delete t[side];
  S.trips[id] = t; await save();
  guided(id);
}
function endSheet(id, side) {
  const w = D().walkById[id], start = side === 'start', set = (v) => setEnd(id, side, v);
  const o = [
    S.home ? ['home', 'Home', 'Saved on this phone', () => set('home')] : ['home', 'Set my home', 'Saved only on this phone', async () => { if (await setHome()) set('home'); else guided(id); }],
    start ? null : ['walk', 'Back to the start', 'A round trip', () => set('start')],
    ['locate', 'Where I am now', 'Uses GPS once', () => { toast('Finding you…'); position().then((p) => set(p), (e) => { toast(e.message); }); }],
    ['map', 'Choose on the map', 'Move the map under the cross', async () => { const p = await aim(start ? 'Where do you start?' : 'Where do you end?', start ? 'Start here' : 'End here', shape(w)[side]); p ? set(p) : guided(id); }],
    ['check', esc(start ? w.from : w.to), 'Suggested', () => set(null)],
  ].filter(Boolean);
  const el = sheet({ meta: esc(w.title), title: start ? 'Where do you start?' : 'Where do you end?', body: `<div class="stack">${o.map(([i, t, m], k) => `<button class="tile" data-o="${k}">${icon(i)}<span><b>${t}</b><span class="meta">${m}</span></span></button>`).join('')}</div>`, close: refit });
  el.querySelectorAll('[data-o]').forEach((b) => (b.onclick = () => o[b.dataset.o][3]()));
}
const five = (p) => p.map((v) => +v.toFixed(5));
const position = () => new Promise((ok, no) => {
  if (!navigator.geolocation) return no(new Error('This browser has no location access.'));
  navigator.geolocation.getCurrentPosition(({ coords: c }) => { const p = five([c.longitude, c.latitude]); moved(p); districtAt(p) ? ok(p) : no(new Error('You are outside Munich. Choose a point on the map.')); },
    (e) => no(new Error(e.code === 1 ? 'Location is blocked. Allow it for this site in Chrome.' : 'No location yet. Try again outside.')), { enableHighAccuracy: true, timeout: 15000, maximumAge: 10000 });
});

// Choosing a point: the middle of the map counts. Resolves to a point, or null if cancelled.
function aim(title, label, at, far) { // far: nothing is known yet, so show the whole city first
  tab('map');
  return new Promise((ok) => {
    aiming = { title, label, done: (p, left) => { aiming = null; $('#aim').hidden = true; $('#v-map').classList.remove('aiming'); buttons(); hud(); if (!left) ok(p); } };
    $('#aim').hidden = false; $('#v-map').classList.add('aiming'); buttons(); hud();
    M.main.easeTo({ center: at, zoom: far ? 11 : Math.max(M.main.getZoom(), 16.5), duration: 600 });
  });
}
async function setHome() {
  const at = S.home || here;
  const p = await aim('Where is your home?', 'Save as home', at || [11.5755, 48.1372], !at);
  if (!p) return false;
  if (!districtAt(p)) { toast('This point is outside Munich.'); return false; }
  await changeHome(p); return true;
}
async function changeHome(p) { // distances of walks that use home are worked out again
  S.home = p;
  for (const t of Object.values(S.trips)) if (t.start === 'home' || t.end === 'home') { delete t.km; delete t.min; if (!p) { if (t.start === 'home') delete t.start; if (t.end === 'home') delete t.end; } }
  await save(); await ownDistrict();
}
// The district you live in comes first and is a must-see for you. If it is a "Later" district, its places and walks are loaded too.
async function ownDistrict() {
  const n = S.home && districtAt(S.home); planFor(n);
  if (n && missing(n)) try { await getPack(n); S.packs.push(n); await save(); M.main && M.drawPlaces(place, guide); } catch {} // without a connection it can still be loaded by hand
}
const homeText = () => `Home saved. ${P(districtAt(S.home)).short} now comes first.`;
const FILTERS = [['', 'All'], ['new', 'Not done'], ['Short', 'Short'], ['After dark', 'After dark'], ['Daylight', 'Daylight'], ['Winter', 'Winter']];
let filter = '';
function pageWalks() {
  const weeks = {}, fits = (w) => (!filter ? true : filter === 'new' ? !S.done[w.id] && W.counts(w) : w.tags.includes(filter));
  D().walks.map(shape).sort((a, b) => P(a.n).tier - P(b.n).tier || a.n - b.n).forEach((w) => ((weeks[P(w.n).week] ||= []).push(w)));
  const packs = {};
  Object.keys(D().packs).map(Number).filter((n) => missing(n) && D().packs[n].walks.length).forEach((n) => { (packs[P(n).week] ||= []).push(n); weeks[P(n).week] ||= []; });
  const tile = (w, i, ws) => `${i && ws[i - 1].n === w.n ? '' : `<p class="of">${P(w.n).tier === 1 ? icon('star') : ''}${esc(P(w.n).short)}</p>`}<button class="tile" data-w="${w.id}">${thumb(walkPic(w))}<span><b>${esc(w.title)}</b><span class="meta num">${w.km} km · ${w.min} min · ${w.own ? `From ${esc(w.from)}` : w.tags.map(esc).join(' · ')}</span></span>${icon(S.done[w.id] ? 'check' : 'next')}</button>`;
  const more = (n) => `<p class="of">${esc(P(n).short)}</p><button class="tile" data-get="${n}">${thumb(cover(n))}<span><b>Get ${plural(D().packs[n].walks.length, 'walk')}</b><span class="meta num">Not on this phone · ${D().packs[n].kb} KB</span></span>${icon('download')}</button>`;
  const html = Object.entries(weeks).map(([k, all]) => { const ws = all.filter(fits), ps = filter && filter !== 'new' ? [] : packs[k] || []; return ws.length + ps.length ? `<div class="stack"><div class="week meta"><span>Week ${k}</span><span class="num">${all.filter((w) => S.done[w.id]).length}/${all.filter(W.counts).length}</span></div>${ws.map(tile).join('')}${ps.map(more).join('')}</div>` : ''; }).join('');
  const d = walkOfDay(), dw = d && shape(d.w);
  $('#v-walks').innerHTML = `<h1>Walks</h1><p>Short routes with stories. A star marks the must-see districts.</p>
    ${d ? `<div class="stack"><p class="meta">Walk of the day · ${d.why}</p><button class="tile" id="w-day">${thumb(walkPic(dw))}<span><b>${esc(dw.title)}</b><span class="meta">${esc(P(dw.n).short)}</span><br><span class="meta num">${dw.km} km · ${dw.min} min</span></span>${icon('next')}</button></div>` : ''}
    <div class="chips" role="group" aria-label="Show">${FILTERS.map(([v, t]) => `<button class="chip" data-f="${v}" aria-pressed="${v === filter}">${t}</button>`).join('')}</div>
    <button class="tile" id="w-hunt">${kindl('small')}<span><b>Find the Münchner Kindl</b><span class="meta num">Marienplatz · ${S.hunt.length} of ${HUNT.length} found</span></span>${icon(S.hunt.length === HUNT.length ? 'check' : 'next')}</button>
    ${html || '<p>You have done all of these. Choose another filter.</p>'}`;
  if (d) $('#w-day').onclick = () => guided(d.w.id);
  $('#w-hunt').onclick = () => { tab('map'); setGuide(null); place('kindl').then(() => setTimeout(hunt)); };
  $('#v-walks').querySelectorAll('[data-f]').forEach((b) => (b.onclick = () => { const y = $('.chips').scrollLeft; filter = b.dataset.f; pageWalks(); $('.chips').scrollLeft = y; }));
  $('#v-walks').querySelectorAll('[data-w]').forEach((b) => (b.onclick = () => guided(b.dataset.w)));
  bindGet(() => { const y = $('#v-walks').scrollTop; pageWalks(); $('#v-walks').scrollTop = y; });
}
async function share(text, done = 'Question copied. Paste it into Claude.') {
  let copied = false;
  try { await navigator.clipboard.writeText(text); copied = true; } catch {}
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  toast(copied ? done : 'Sharing is not available here.');
}
async function offline(n, b) {
  b.disabled = true;
  try {
    if (missing(n) && !(await get(n))) throw new Error('No connection');
    const show = (f) => ($('span', b).textContent = `${Math.round(f * 100)}%`);
    S.totals[n] = await saveDistrict(n, (f) => show(f * 0.7));
    await savePics(n, (f) => show(0.7 + f * 0.3));
    await save();
    toast(`Saved. ${P(n).short} has ${S.totals[n]} named streets and paths.`);
    district(n); return true;
  } catch { b.disabled = false; $('span', b).textContent = 'Try again'; toast('Could not load the map. Check your connection.'); return true; }
}

// ---------- walks ----------
async function summary(r, title = 'Walk saved') {
  if (!r) return toast('Too short to save. Nothing was recorded.');
  active(); const stamps = await newStamps();
  if (r.guided.length) guide = null;
  setGuide(guide); refreshMap();
  const names = [...new Set(r.fresh.map((s) => s.name))];
  sheet({
    meta: `${km(r.distance)} · ${r.minutes} min${r.xp ? ` · +${r.xp} XP` : ''}`,
    title,
    body: `<div class="stats num"><div class="card"><p class="meta">Streets</p><p class="big">${r.found.length}</p></div>
      <div class="card"><p class="meta">New</p><p class="big">${r.fresh.length}</p></div>
      <div class="card"><p class="meta">Districts</p><p class="big">${r.districts.length}</p></div></div>
      ${r.guided.length ? `<p><b>Walk completed:</b> ${r.guided.map((w) => esc(w.title)).join(', ')}.</p>` : ''}
      ${stamps.map(won).join('')}
      ${r.places.length ? `<div><p class="meta">New places</p><p>${r.places.map((id) => esc(D().placeById[id].de)).join(', ')}. You will be asked about them tomorrow.</p></div>` : ''}
      ${names.length ? `<div><p class="meta">New streets</p><p>${names.map(esc).join(', ')}</p></div>` : ''}
      ${r.opened.length ? `<p>Now in your practice: ${r.opened.map((d) => esc(P(d).short)).join(', ')}.</p>` : ''}
      ${r.missing ? '<p>Some of the street map was missing, so a few streets may not be counted. Save the district offline before your next walk.</p>' : ''}
      ${backupDue() ? '<p>Time for a backup. Your walks exist only on this phone.</p>' : ''}`,
    actions: backupDue() ? [{ label: 'Save backup', primary: true, icon: 'download', run: backup }] : [],
  });
}
const won = (n, i, all, label = '<p class="meta">New stamp</p>') => `<div class="card stamp-row">${stamp(n)}<div>${label}<p><b>${esc(P(n).short)}</b></p><p>You walked there and you can find it without names.</p></div></div>`;
const backupDue = () => S.walksSinceBackup >= 3 || (S.walksSinceBackup > 0 && Date.now() - S.lastBackup > 7 * 864e5 && S.lastBackup > 0);
async function startWalk() {
  closeSheet();
  try { await W.start((r) => summary(r), moved, guide, () => { tab('map'); buttons(); if (here) M.main.easeTo({ center: here, zoom: 16 }); }); } catch (e) { toast(e.message); }
}

// ---------- pages ----------
let nature = false; // the Districts tab shows districts or lakes and parks
const seg = () => `<div class="seg" role="group" aria-label="Show"><button aria-pressed="${!nature}" data-s="">Districts</button><button aria-pressed="${nature}" data-s="1">Lakes and parks</button></div>`;
const bindSeg = () => $('#v-list').querySelectorAll('[data-s]').forEach((b) => (b.onclick = () => { nature = !!b.dataset.s; $('#v-list').scrollTop = 0; pageList(); }));
function pageNature() {
  const all = D().places.filter((p) => p.kind), at = here || S.home;
  const by = (k) => all.filter((p) => p.kind === k).sort((a, b) => (at ? dist(at, a.c) - dist(at, b.c) : P(a.n).tier - P(b.n).tier || a.de.localeCompare(b.de)));
  const card = (p) => `<button class="tile pic" data-p="${p.id}">${has(p.id) ? img(p.id, 500, 'shot') : `<span class="shot none">${icon(p.kind)}</span>`}<span><b>${esc(p.de)}</b><span class="meta num">${S.visited[p.id] ? 'Visited' : at ? km(dist(at, p.c)) : esc(P(p.n).short)}${p.swim ? ' · Swim' : ''}</span></span></button>`;
  const group = (k, name, text) => { const ps = by(k); return `<div class="stack"><div class="week"><h2 class="must">${icon(k)}${name}</h2><span class="meta num">${ps.filter((p) => S.visited[p.id]).length}/${ps.length}</span></div><p>${text}</p><div class="cards">${ps.map(card).join('')}</div></div>`; };
  $('#v-list').innerHTML = `<h1>Lakes and parks</h1>${seg()}<p>${here ? 'Sorted by distance from you.' : at ? 'Sorted by distance from your home.' : 'Must-see districts come first. Use the location button on the map to sort them by distance.'}</p>${group('lake', 'Lakes', '“Swim” marks the city’s official bathing lakes.')}${group('park', 'Parks', 'Green places with a story, from the royal garden to the new airfield park.')}`;
  bindSeg();
  $('#v-list').querySelectorAll('[data-p]').forEach((b) => (b.onclick = () => place(b.dataset.p)));
}
async function pageList() {
  if (nature) return pageNature();
  const { per } = await walkedStreets(), all = D().districts.features.map((f) => f.properties).sort((a, b) => a.week - b.week || a.n - b.n);
  const done = (p) => progress(p.n).pct, state = (p) => (missing(p.n) && !done(p) ? `Week ${p.week} · Not on this phone` : done(p) ? `${S.stamps[p.n] ? 'Stamp · ' : ''}${done(p)}% explored` : per[p.n] ? `${plural(per[p.n], 'street')} walked` : S.learnt.includes(p.n) ? 'Learning' : `Week ${p.week}`);
  const card = (p) => `<button class="tile pic" data-n="${p.n}">${img(cover(p.n), 500, 'shot')}<span><b>${p.n} ${esc(p.short)}</b><span class="meta num">${p.own && !per[p.n] && !done(p) ? 'Your district' : state(p)}</span></span></button>`;
  const row = (p) => `<button class="tile" data-n="${p.n}">${thumb(cover(p.n))}<span><b>${p.n} ${esc(p.short)}</b><span class="meta num">${state(p)}</span></span>${icon(missing(p.n) ? 'download' : S.learnt.includes(p.n) ? 'check' : 'next')}</button>`;
  const group = (t, name, text) => { const ps = all.filter((p) => p.tier === t); return `<div class="stack"><div class="week"><h2 class="${t === 1 ? 'must' : ''}">${t === 1 ? icon('star') : ''}${name}</h2><span class="meta num">${ps.filter((p) => S.learnt.includes(p.n)).length}/${ps.length}</span></div><p>${text}</p>${t === 1 && !S.home ? `<button class="tile" id="l-home">${icon('home')}<span><b>Set my home</b><span class="meta">Your own district comes first</span></span>${icon('next')}</button>` : ''}${t === 1 ? `<div class="cards">${ps.map(card).join('')}</div>` : ps.map(row).join('')}</div>`; };
  $('#v-list').innerHTML = `<h1>Districts</h1>${seg()}${group(1, TIERS[1], S.home ? 'Start with your own district. The others hold most of the sights and history.' : 'Start with these eight. They hold most of the sights and history.')}${group(2, TIERS[2], 'Do these next. Each has a few things worth the trip.')}${group(3, TIERS[3], 'Mostly places to live. Learn where they are first. Their places and walks come to your phone when you ask for them.')}`;
  bindSeg();
  $('#v-list').querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => district(+b.dataset.n)));
  if (!S.home) $('#l-home').onclick = async () => { const ok = await setHome(); tab('list'); if (ok) toast(homeText()); };
}
async function pagePractice() {
  const q = await due(), cards = await db.all('cards'), next = nextDistrict();
  const ok = cards.reduce((s, [, c]) => s + c.ok, 0), bad = cards.reduce((s, [, c]) => s + c.bad, 0);
  const firm = cards.filter(([, c]) => c.step >= 3).length;
  let title, text, main;
  if (q.length) { title = `${Math.min(q.length, 8)} to review`; text = 'Find places on a map without names and retell their stories. It takes up to 3 minutes.'; main = ['Start practice', run]; }
  else if (!cards.length) { title = 'Learn your first district'; text = `Look at ${esc(P(next).short)} on the map, then place it from memory.`; main = ['Show it to me', () => district(next)]; }
  else { const d = await nextDue(); title = 'All done for today'; text = !d ? 'Some stories belong to a district that is not on this phone. Go online once and open the app again.' : `Next review: ${d === today(1) ? 'tomorrow' : new Date(`${d}T12:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}.`; main = next ? [`Learn ${esc(P(next).short)}`, () => district(next)] : null; }
  $('#v-practice').innerHTML = `<h1>Practice</h1>
    <div class="card stack" id="k-ask"></div>
    <div class="card stack"><h2 class="num">${title}</h2><p>${text}</p>${main ? `<div class="actions" style="margin-top:8px"><button class="btn primary" id="p-go">${main[0]}</button></div>` : ''}</div>
    <div class="stack"><p class="meta">More drills</p>${DRILLS.map(([id, t, m, i]) => { const l = S.drills[id]; return `<button class="tile" data-play="${id}">${icon(i)}<span><b>${t}</b><span class="meta num">${l?.day === today() ? `Today ${l.right} of ${l.asked}` : m}</span></span>${icon('next')}</button>`; }).join('')}</div>
    <div class="stats num"><div class="card"><p class="meta">Learning</p><p class="big">${S.learnt.length}/25</p></div>
    <div class="card"><p class="meta">Correct</p><p class="big">${ok + bad ? Math.round((ok / (ok + bad)) * 100) + '%' : '–'}</p></div>
    <div class="card"><p class="meta">Solid</p><p class="big">${firm}</p></div></div>
    <p>Correct answers come back after 1, 3, 7 and 21 days. Mistakes come back tomorrow. A place is solid after three correct reviews in a row.</p>`;
  askCard();
  if (main) $('#p-go').onclick = main[1];
  $('#v-practice').querySelectorAll('[data-play]').forEach((b) => (b.onclick = async () => {
    try { const r = await play[b.dataset.play](); if (r.asked) await active(); await pagePractice(); if (r.asked) toast(`${r.right} of ${r.asked} correct.${r.xp ? ` +${r.xp} XP.` : ''}`); } catch (e) { toast(e.message); }
  }));
}
const nextDistrict = () => D().districts.features.map((f) => f.properties).filter((p) => !S.learnt.includes(p.n)).sort((a, b) => a.week - b.week || a.n - b.n)[0]?.n;
function run() {
  drill(async (r) => {
    if (r?.asked) await active();
    const stamps = await newStamps(); await pagePractice();
    if (!stamps.length) return r?.asked && toast(`${r.right} of ${r.asked} correct.`);
    sheet({ meta: r ? `${r.right} of ${r.asked} correct` : 'Practice', title: stamps.length > 1 ? 'New stamps' : 'New stamp', body: `<div class="stack">${stamps.map((n) => won(n, 0, 0, '')).join('')}</div>`, actions: [{ label: 'See all stamps', icon: 'next', run: () => { setTimeout(async () => { await tab('you'); pageStamps(); }); } }] });
  });
}

// The Kindl's question of the day.
function askCard() {
  const q = question(), d = S.daily?.day === today() ? S.daily : null, days = week(), n = days.filter((x) => x.on).length;
  if (d && D().placeById[d.id]) q.p = D().placeById[d.id]; // what was asked, even if today's pool has changed since
  const box = $('#k-ask');
  box.innerHTML = `<div class="kindl-row">${kindl()}<div><p class="meta">The Kindl’s question of the day</p><h2>${d ? (d.ok ? 'Correct. See you tomorrow.' : 'Not this time. See you tomorrow.') : esc(q.text)}</h2></div></div>
    ${d ? `${hero(q.p.id, q.p.de)}<p><b>${esc(q.p.de)}</b>, ${esc(P(q.p.n).short)}. ${esc(q.p.story)}</p>${source(q.p.src, q.p.p)}<div class="actions"><button class="btn" id="k-map">${icon('map')}<span>Show on the map</span></button></div>`
      : `${q.photo ? `<img class="hero" src="${url(q.p.id, 960)}" alt="Photo of the place in question" crossorigin="anonymous">` : ''}<div class="stack">${q.options.map(([t], i) => `<button class="btn" data-q="${i}">${esc(t)}</button>`).join('')}</div>`}
    <div class="days" role="img" aria-label="${n} of 7 days this week">${days.map((x) => `<span class="${x.on ? 'on' : ''}${x.now ? ' now' : ''}">${x.on ? icon('check') : x.letter}</span>`).join('')}</div>
    <p>${n ? `${plural(n, 'day')} this week.` : 'One answer fills today.'} A missed day costs nothing.</p>`;
  box.querySelectorAll('[data-q]').forEach((b) => (b.onclick = async () => { const ok = q.options[b.dataset.q][1]; await answer(ok, q.p.id); askCard(); toast(ok ? 'Correct. +5 XP.' : `It is ${q.options.find((o) => o[1])[0]}.`); }));
  if (d) $('#k-map').onclick = () => place(q.p.id);
}
// Four figures of the Kindl at the town hall. You say yourself what you found.
function hunt() {
  const n = S.hunt.length, el = sheet({ meta: `Marienplatz · ${n} of ${HUNT.length} found`, title: 'Find the Münchner Kindl', body: `
    <div class="kindl-row">${kindl()}<p>${n === HUNT.length ? 'You found all four of me. Now you see me everywhere.' : 'I am hiding at the Neues Rathaus. Four of my clues lead you to me.'}</p></div>
    ${HUNT.map(([id, clue, where, src], i) => `<div class="card stack"><p><b>${i + 1}. “${esc(clue)}”</b></p>${S.hunt.includes(id) ? `<p class="yes">${icon('check')}<span>${esc(where)}</span></p>${source(src)}` : `<p hidden data-hint="${id}">${esc(where)}</p><div class="actions"><button class="btn" data-found="${id}">Found it</button><button class="btn" data-show="${id}">Give me a hint</button></div>`}</div>`).join('')}
    <div><p class="meta">Who is the Kindl?</p><p>Since the 13th century the city’s arms have shown a monk, because Munichen sounds like the word for monks. Artists drew him younger and younger, until he was a child. In 1847 a painter let the Kindl step out of the arms. From 1890 it was on postcards. People born in Munich are called Münchner Kindl too.</p>${source('kindl')}</div>` });
  el.querySelectorAll('[data-show]').forEach((b) => (b.onclick = () => { $(`[data-hint="${b.dataset.show}"]`, el).hidden = false; b.disabled = true; }));
  el.querySelectorAll('[data-found]').forEach((b) => (b.onclick = async () => { const y = $('.sheet-body', el).scrollTop; await found(b.dataset.found); hunt(); $('#sheet .sheet-body').scrollTop = y; toast(S.hunt.length === HUNT.length ? 'All four found. +10 XP.' : 'Found. +10 XP.'); }));
}

function pageGuide(open = 0) {
  $('#v-you').innerHTML = `<h1>How to use the app</h1>
    <div class="stack">${GUIDE.map(([t, b], i) => `<details class="card" ${i === open ? 'open' : ''}><summary><b>${t}</b>${icon('next')}</summary><div class="stack">${b}</div></details>`).join('')}</div>
    <div class="actions"><button class="btn" id="g-back">Back to You</button></div>`;
  $('#v-you').scrollTop = 0;
  $('#g-back').onclick = () => { $('#v-you').scrollTop = 0; pageYou(); };
}
function pageStamps() {
  const c = city(), all = D().districts.features.map((f) => f.properties).sort((a, b) => a.n - b.n);
  $('#v-you').innerHTML = `<h1>Stamps</h1><p>A district gives you its stamp when you have completed one walk there and found it on the map without names.</p>
    <div class="card stack"><div class="week"><p class="meta">Munich explored</p><p class="big">${c.pct}%</p></div>${bar(c.pct)}<p>${c.p} of ${c.allP} places and ${c.w} of ${c.allW} walks</p></div>
    <div class="stamps">${all.map((p) => { const x = progress(p.n).pct; return `<button class="tile" data-n="${p.n}" aria-label="${esc(p.short)}, ${S.stamps[p.n] ? 'stamp earned' : 'no stamp yet'}, ${x}% explored">${stamp(p.n)}<span class="name">${esc(p.short.replaceAll('-', '-\u200b').replace(/(?<=\p{L})(vorstadt|höhe|hofen|burg)/gu, '\u00ad$1'))}</span>${bar(x)}</button>`; }).join('')}</div>
    <div class="actions"><button class="btn" id="g-back">Back to You</button></div>`;
  $('#v-you').scrollTop = 0;
  $('#v-you').querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => district(+b.dataset.n)));
  $('#g-back').onclick = () => { $('#v-you').scrollTop = 0; pageYou(); };
}
// Shown once, on the first start.
async function welcome() {
  if (S.intro) return;
  S.intro = true; await save();
  sheet({ meta: 'Welcome', title: 'Learn Munich on foot', body: `<div class="kindl-row">${kindl()}<p>I am the Münchner Kindl. I ask you one question a day and give you clues on your walks.</p></div><p>Learn one district, walk through it, then find it on a map without names. Stories help you remember.</p>
    <p><b>Do you live here?</b> Set your home and your own district comes first. Your home stays on this phone. If you are visiting, start in the city centre.</p>`, actions: [{ label: 'Set my home', primary: true, icon: 'home', run: () => { setTimeout(async () => { if (await setHome()) { district(districtAt(S.home)); toast(homeText()); } }); } }, { label: 'How to use the app', icon: 'help', run: () => { setTimeout(async () => { await tab('you'); pageGuide(); }); } }, { label: 'Start now' }] });
}
async function pageYou() {
  const walks = (await db.all('walks')).map(([, w]) => w).sort((a, b) => b.start - a.start), { all } = await walkedStreets();
  const persisted = await navigator.storage?.persisted?.();
  const sum = walks.reduce((s, w) => s + w.distance, 0);
  const lvl = level(S.xp), need = lvl * lvl * 100 - S.xp;
  $('#v-you').innerHTML = `<h1>You</h1>
    <button class="tile" id="o-guide">${icon('help')}<span><b>How to use the app</b><span class="meta">Walks, practice, backup</span></span>${icon('next')}</button>
    <button class="tile" id="o-stamps">${icon('stamp')}<span><b>Stamps</b><span class="meta num">${Object.keys(S.stamps).length} of 25 · Munich ${city().pct}% explored</span></span>${icon('next')}</button>
    <div class="card"><p class="meta num">Level ${lvl} · ${need} XP to next</p><p class="big">${S.xp} XP</p></div>
    <div class="stats num"><div class="card"><p class="meta">Walks</p><p class="big">${walks.length}</p></div>
      <div class="card"><p class="meta">Distance</p><p class="big">${km(sum)}</p></div>
      <div class="card"><p class="meta">Streets</p><p class="big">${all.length}</p></div></div>
    ${walks.length ? `<div class="card stack"><p class="meta">Last walks</p>${walks.slice(0, 5).map((w) => `<p class="num">${new Date(w.start).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}: ${km(w.distance)}, ${plural(w.streets.length, 'street')}</p>`).join('')}</div>` : ''}
    <div class="card"><label class="row"><span>Guess the district first</span><input type="checkbox" id="o-guess" ${S.guess ? 'checked' : ''}></label></div>
    <div class="card stack"><p class="meta">Home</p><p>${S.home ? `You live in ${esc(P(districtAt(S.home)).short)}, so this district comes first and is a must-see for you. Walks can start or end at home. Your home is saved only on this phone.` : 'Set your home and your own district comes first, as a must-see. Walks can start or end there. It stays on this phone, and a point close by is enough.'}</p>
      <div class="actions"><button class="btn" id="o-home">${S.home ? 'Change' : 'Set my home'}</button>${S.home ? '<button class="btn" id="o-nohome">Delete</button>' : ''}</div></div>
    <div class="card stack"><p class="meta">Backup</p><p>${persisted ? 'Your progress is stored on this phone.' : 'Your progress is stored on this phone, but Chrome may delete it if space runs out.'} ${S.lastBackup ? `Last backup: ${new Date(S.lastBackup).toLocaleDateString('en-GB')}.` : 'No backup yet.'}</p>
      <p>The backup shows where you walked and where your home is. Keep it private.</p>
      <div class="actions"><button class="btn" id="o-export">${icon('download')}Save</button><button class="btn" id="o-import">${icon('upload')}Restore</button></div><input type="file" id="o-file" hidden></div>
    <div class="card stack"><p class="meta">App</p><p class="num" id="o-ver">Version …</p>
      <div class="actions"><button class="btn" id="o-update">Check for update</button><button class="btn" id="o-credits">Sources</button></div>
    </div>
    <div class="card stack"><p class="meta">For others</p><p>Anyone can use this app. Everyone has their own home, plan and progress on their own phone.</p><div class="actions"><button class="btn" id="o-share">${icon('share')}Share this app</button></div></div>`;
  $('#o-share').onclick = () => share(`Münchner Kompass: learn Munich on foot. Free, no account.\n${new URL('./', location.href).href}`, 'Link copied. Paste it into a message.');
  $('#o-guess').onchange = (e) => { S.guess = e.target.checked; save(); hud(); };
  $('#o-home').onclick = async () => { const ok = await setHome(); tab('you'); if (ok) toast(homeText()); };
  if (S.home) $('#o-nohome').onclick = async () => { await changeHome(null); pageYou(); toast('Home deleted. The plan starts in the city centre again.'); };
  $('#o-export').onclick = backup;
  $('#o-import').onclick = () => $('#o-file').click();
  $('#o-file').onchange = restore;
  $('#o-credits').onclick = credits;
  $('#o-guide').onclick = () => pageGuide(); $('#o-stamps').onclick = pageStamps;
  $('#o-update').onclick = async () => { const r = await navigator.serviceWorker?.getRegistration(); if (!r) return toast('Updates work once the app is installed.'); await r.update().catch(() => {}); setTimeout(() => { if (!r.waiting && !r.installing) toast('You have the latest version.'); }, 1500); };
  const key = (await caches.keys()).find((k) => k.startsWith('mkapp-'));
  $('#o-ver').textContent = `Version ${key ? key.slice(6) : 'not stored yet'}`;
}
async function backup() {
  S.lastBackup = Date.now(); S.walksSinceBackup = 0; await save();
  const a = Object.assign(document.createElement('a'), { href: URL.createObjectURL(new Blob([await db.exportAll()], { type: 'application/json' })), download: `muenchner-kompass-${today()}.json` });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  toast('Backup saved to your downloads.');
  if (!$('#v-you').hidden) pageYou();
}
async function restore(e) {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  const text = await f.text();
  sheet({ meta: 'Restore', title: 'Replace your progress?', body: '<p>Everything in the app is replaced by this backup. This cannot be undone.</p>', actions: [{ label: 'Replace', primary: true, run: async () => {
    try { await db.importAll(text); await openPacks(); await ownDistrict(); await newStamps(); M.setDark(); refreshMap(); hud(); pageYou(); toast('Backup restored.'); } catch (err) { toast(err instanceof SyntaxError ? 'This file is not a backup.' : err.message); }
  } }, { label: 'Cancel' }] });
}
function credits() {
  const link = (u, t) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`;
  sheet({ meta: 'Sources', title: 'Data, type and licences', body: `
    <p><b>Map and street names</b><br>© ${link('https://www.openstreetmap.org/copyright', 'OpenStreetMap contributors')}, ODbL. Tiles by ${link('https://openfreemap.org', 'OpenFreeMap')}, © ${link('https://openmaptiles.org', 'OpenMapTiles')}.</p>
    <p><b>District boundaries</b><br>Datenquelle: Landeshauptstadt München, GeodatenService, ${link('https://opendata.muenchen.de/dataset/vablock_bezirksteil_opendata', 'opendata.muenchen.de')}, ${link('https://www.govdata.de/dl-de/by-2-0', 'dl-de/by-2-0')}. Simplified and merged into districts.</p>
    <p><b>Stories</b><br>Our own short summaries of brochures by the City of Munich. Each story links to its source and page. ${Object.values(D().sources).map(([t, u]) => link(u, esc(t))).join('. ')}. Positions: OpenStreetMap and Wikipedia.</p>
    <p><b>Photos</b><br>${link('https://commons.wikimedia.org', 'Wikimedia Commons')}. The author and licence stand under each large photo, with a link to the original. Small and large versions are scaled and cropped here. Photos come from Wikimedia’s servers when you open a page that shows them, and then stay on this phone.</p>
    <p><b>Must-see districts</b><br>Our own choice, by sights and history. It is not an official ranking. The district you live in is added for you.</p>
    <p><b>Münchner Kindl</b><br>Our own drawing. It is not the city’s coat of arms or logo.</p>
    <p><b>Bathing lakes</b><br>The city’s list of official bathing lakes, ${link('https://www.muenchen.de/node/566', 'muenchen.de')}. The app does not know the current water quality.</p>
    <p><b>Neighbourhood names</b><br>OpenStreetMap. The city numbers its sub-districts but does not name them, so names and edges are approximate.</p>
    <p><b>U-Bahn and S-Bahn</b><br>Münchner Verkehrs- und Tarifverbund GmbH (MVV), timetable data of November 2026, ${link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0')}. Lines are drawn straight between stations.</p>
    <p><b>Colours</b><br>From the City of Munich's open ${link('https://github.com/it-at-m/muc-patternlab-vue', 'design system')} (MIT). This is a private project, not an app of the City of Munich.</p>
    <p><b>Type and icons</b><br>Roboto Condensed and Open Sans, SIL Open Font License 1.1. Icons by ${link('https://lucide.dev/license', 'Lucide')}, ISC. Map software: ${link('https://github.com/maplibre/maplibre-gl-js/blob/main/LICENSE.txt', 'MapLibre GL JS')}, BSD-3-Clause.</p>` });
}
function layers() {
  const o = [['transit', 'U-Bahn and S-Bahn'], ['hoods', 'Neighbourhood names'], ['places', 'Places and memorials'], ['fog', 'Fog over unwalked streets'], ['dark', 'Dark map']];
  const el = sheet({ meta: 'Map', title: 'Layers', body: `<div>${o.map(([k, t]) => `<label class="row"><span>${t}</span><input type="checkbox" data-k="${k}" ${S[k] ? 'checked' : ''}></label>`).join('')}</div>` });
  el.querySelectorAll('[data-k]').forEach((c) => (c.onchange = () => { S[c.dataset.k] = c.checked; save(); c.dataset.k === 'dark' ? M.setDark() : c.dataset.k === 'places' ? M.drawPlaces(place, guide) : M.applyLayers(); }));
}

// ---------- shell ----------
function tab(id) {
  if (aiming) aiming.done(null, true); // left through a tab: just stop
  closeSheet();
  TABS.forEach(([t]) => { $(`#v-${t}`).hidden = t !== id; $(`#t-${t}`).toggleAttribute('aria-current', false); });
  $(`#t-${id}`).setAttribute('aria-current', 'page');
  if (id === 'map') M.main.resize();
  return ({ walks: pageWalks, list: pageList, practice: pagePractice, you: pageYou })[id]?.();
}

async function boot() {
  $('#tabs').innerHTML = TABS.map(([id, t, i]) => `<button id="t-${id}">${icon(i)}<span>${t}</span></button>`).join('');
  $('#b-layers').innerHTML = icon('layers'); $('#b-locate').innerHTML = icon('locate');
  buttons();
  await db.open(); await db.loadState(); await loadData(); await openPacks(); await ownDistrict(); await newStamps();
  M.initMain('map', (p) => { if (aiming) return M.main.easeTo({ center: p, duration: 300 }); const n = districtAt(p); if (n) { if (here && districtAt(here) === n && S.guess && !seen.has(n)) return hudTap(); district(n); } });
  TABS.forEach(([id]) => ($(`#t-${id}`).onclick = () => { $('#toast').hidden = true; if (id === 'list' && !$('#v-list').hidden) nature = false; tab(id); }));
  $('#hud').onclick = hudTap; $('#b-locate').onclick = locate; $('#b-layers').onclick = layers;
  $('#b-walk').onclick = () => { if (!aiming) return startWalk(); if (M.main.getZoom() < 15) { M.main.easeTo({ zoom: 16.5, duration: 600 }); return toast('Check the point under the cross, then tap again.'); } const c = M.main.getCenter(); aiming.done(five([c.lng, c.lat])); };
  $('#b-alt').onclick = () => (aiming ? aiming.done(null) : setGuide(null));
  W.bindWalk(); hud(); tab('map'); refreshMap();
  navigator.storage?.persist?.();
  const r = await W.recover(); if (r) summary(r, 'Unfinished walk saved'); else await welcome();

  if ('serviceWorker' in navigator) {
    let asked = false;
    const offer = (reg) => sheet({ meta: 'New version', title: 'Update available', body: '<p>Your progress stays as it is.</p>', actions: [{ label: 'Update now', primary: true, run: () => { asked = true; reg.waiting?.postMessage('SKIP_WAITING'); } }] });
    const reg = await navigator.serviceWorker.register('./sw.js');
    const ready = () => { if (reg.waiting && navigator.serviceWorker.controller && !W.active()) offer(reg); };
    ready();
    reg.addEventListener('updatefound', () => { const x = reg.installing; x?.addEventListener('statechange', () => x.state === 'installed' && ready()); });
    navigator.serviceWorker.addEventListener('controllerchange', () => asked && location.reload());
  }
}
boot().catch((e) => { console.error(e); toast('The app could not start. Reload the page.'); });
