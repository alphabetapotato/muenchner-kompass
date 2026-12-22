import * as db from './store.js';
import { S, save } from './store.js';
import { loadData, D, districtAt } from './geo.js';
import * as M from './map.js';
import * as W from './walk.js';
import { saveDistrict } from './tiles.js';
import { unlock, due, nextDue, drill, today } from './learn.js';
import { $, esc, km, plural, sheet, closeSheet, toast } from './ui.js';
import { icon } from './icons.js';

const TABS = [['map', 'Map', 'map'], ['list', 'Districts', 'list'], ['practice', 'Practice', 'practice'], ['you', 'You', 'you']];
let here = null, seen = new Set(); // seen: districts revealed in this session
const P = (n) => D().byN[n].properties;
const level = (xp) => Math.floor(Math.sqrt(xp / 100)) + 1;

async function walkedStreets() {
  const all = (await db.all('streets')).map(([, s]) => s);
  const per = {};
  all.forEach((s) => (per[s.d] = (per[s.d] || 0) + 1));
  return { all, per };
}
async function refreshMap() { M.setWalked((await walkedStreets()).all.flatMap((s) => s.lines)); }

// ---------- header on the map ----------
function hud() {
  const n = here && districtAt(here);
  const hide = n && S.guess && !seen.has(n);
  $('#hm').textContent = !here ? 'Munich' : !n ? 'Outside Munich' : hide ? 'You are here' : `District ${n}`;
  $('#ht').textContent = !here ? 'Where are you?' : !n ? 'No district here' : hide ? 'Which district is this?' : P(n).short;
  $('#hi').innerHTML = icon(!here ? 'locate' : hide ? 'help' : 'next');
}
function hudTap() {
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
  const fact = (k, v) => `<div><p class="meta">${k}</p><p>${v}</p></div>`;
  sheet({
    meta: `District ${n} · Week ${p.week}${learnt ? ' · Learning' : ''}`,
    title: esc(p.name),
    body: `<div class="stats num">
        <div class="card"><p class="meta">Area km²</p><p class="big">${p.km2}</p></div>
        <div class="card"><p class="meta">Streets</p><p class="big">${per[n] || 0}${total ? `/${total}` : ''}</p></div>
        <div class="card"><p class="meta">Stations</p><p class="big">${p.rail.length}</p></div></div>
      ${fact('Next to', p.near.map((k) => esc(P(k).short)).join(', '))}
      ${fact('Neighbourhoods', p.hoods.slice(0, 12).map(esc).join(', '))}
      ${fact('U-Bahn and S-Bahn', p.rail.map(([s, l]) => `${esc(s)} <span class="meta">${esc(l.replaceAll(',', ' '))}</span>`).join(', ') || 'No station inside the district')}
      <p><a href="https://stadt.muenchen.de/infos/kulturgeschichtspfade.html" target="_blank" rel="noopener">City history walks (in German)</a></p>`,
    actions: [
      learnt ? { label: 'Practise', primary: true, icon: 'practice', run: () => { tab('practice'); } }
        : { label: 'Learn this district', primary: true, icon: 'check', run: async () => { await unlock(n); toast(`${p.short} is now in your practice.`); } },
      { label: 'Ask Claude', icon: 'share', run: () => ask(n) },
      { label: total ? 'Saved' : 'Save offline', icon: total ? 'check' : 'download', run: (b) => offline(n, b) },
    ],
    close: () => M.highlight(null),
  });
  M.show(n, { top: 128, bottom: $('#sheet').offsetHeight + 16, left: 24, right: 24 });
}
async function ask(n) {
  const p = P(n);
  const text = `I am learning Munich on foot. Tell me about District ${n}, ${p.name}.\nIt borders ${p.near.map((k) => P(k).name).join(', ')}.\nPlease give me: how to recognise it on the street, its main roads, and one true story with a source link. Keep the German names. Say clearly when something is uncertain.`;
  let copied = false;
  try { await navigator.clipboard.writeText(text); copied = true; } catch {}
  if (navigator.share) { try { await navigator.share({ text }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  toast(copied ? 'Question copied. Paste it into Claude.' : 'Sharing is not available here.');
}
async function offline(n, b) {
  b.disabled = true;
  try {
    S.totals[n] = await saveDistrict(n, (f) => ($('span', b).textContent = `${Math.round(f * 100)}%`));
    await save();
    toast(`Saved. ${P(n).short} has ${S.totals[n]} named streets and paths.`);
    district(n); return true;
  } catch { b.disabled = false; $('span', b).textContent = 'Try again'; toast('Could not load the map. Check your connection.'); return true; }
}

// ---------- walks ----------
function summary(r, title = 'Walk saved') {
  if (!r) return toast('Too short to save. Nothing was recorded.');
  refreshMap();
  const names = [...new Set(r.fresh.map((s) => s.name))];
  sheet({
    meta: `${km(r.distance)} · ${r.minutes} min${r.xp ? ` · +${r.xp} XP` : ''}`,
    title,
    body: `<div class="stats num"><div class="card"><p class="meta">Streets</p><p class="big">${r.found.length}</p></div>
      <div class="card"><p class="meta">New</p><p class="big">${r.fresh.length}</p></div>
      <div class="card"><p class="meta">Districts</p><p class="big">${r.districts.length}</p></div></div>
      ${names.length ? `<div><p class="meta">New streets</p><p>${names.map(esc).join(', ')}</p></div>` : ''}
      ${r.opened.length ? `<p>Now in your practice: ${r.opened.map((d) => esc(P(d).short)).join(', ')}.</p>` : ''}
      ${r.missing ? '<p>Some of the street map was missing, so a few streets may not be counted. Save the district offline before your next walk.</p>' : ''}
      ${backupDue() ? '<p>Time for a backup. Your walks exist only on this phone.</p>' : ''}`,
    actions: backupDue() ? [{ label: 'Save backup', primary: true, icon: 'download', run: backup }] : [],
  });
}
const backupDue = () => S.walksSinceBackup >= 3 || (S.walksSinceBackup > 0 && Date.now() - S.lastBackup > 7 * 864e5 && S.lastBackup > 0);
async function startWalk() {
  closeSheet();
  try { await W.start((r) => summary(r), moved); } catch (e) { toast(e.message); }
}
async function gpx(e) {
  const f = e.target.files[0]; e.target.value = '';
  if (!f) return;
  toast('Reading the track…');
  try { summary(await W.importGpx(await f.text(), (x) => toast(`Matching streets… ${Math.round(x * 100)}%`)), 'Track imported'); $('#toast').hidden = true; } catch (err) { toast(err.message); }
}

// ---------- pages ----------
async function pageList() {
  const { per } = await walkedStreets();
  const weeks = {};
  D().districts.features.forEach((f) => (weeks[f.properties.week] ||= []).push(f.properties));
  $('#v-list').innerHTML = `<h1>Districts</h1><p>All 25 <i>Stadtbezirke</i> in learning order.</p>` + Object.entries(weeks).map(([w, ps]) => `<div class="stack"><div class="week meta"><span>Week ${w}</span><span class="num">${ps.filter((p) => S.learnt.includes(p.n)).length}/${ps.length}</span></div>
    ${ps.map((p) => `<button class="tile" data-n="${p.n}"><span class="big">${p.n}</span><span><b>${esc(p.name)}</b><span class="meta num">${per[p.n] ? plural(per[p.n], 'street') + ' walked' : S.learnt.includes(p.n) ? 'Learning' : 'Not started'}</span></span>${icon(S.learnt.includes(p.n) ? 'check' : 'next')}</button>`).join('')}</div>`).join('');
  $('#v-list').querySelectorAll('[data-n]').forEach((b) => (b.onclick = () => district(+b.dataset.n)));
}
async function pagePractice() {
  const q = await due(), cards = await db.all('cards'), next = nextDistrict();
  const ok = cards.reduce((s, [, c]) => s + c.ok, 0), bad = cards.reduce((s, [, c]) => s + c.bad, 0);
  const firm = cards.filter(([, c]) => c.step >= 3).length;
  let title, text, main;
  if (q.length) { title = `${Math.min(q.length, 8)} to place`; text = 'Find each place on a map without names. It takes up to 3 minutes.'; main = ['Start practice', run]; }
  else if (!cards.length) { title = 'Learn your first district'; text = `Look at ${esc(P(next).short)} on the map, then place it from memory.`; main = ['Show it to me', () => district(next)]; }
  else { const d = await nextDue(); title = 'All done for today'; text = `Next review: ${d === today(1) ? 'tomorrow' : new Date(`${d}T12:00`).toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}.`; main = next ? [`Learn ${esc(P(next).short)}`, () => district(next)] : null; }
  $('#v-practice').innerHTML = `<h1>Practice</h1>
    <div class="card stack"><h2 class="num">${title}</h2><p>${text}</p>${main ? `<div class="actions" style="margin-top:8px"><button class="btn primary" id="p-go">${main[0]}</button></div>` : ''}</div>
    <div class="stats num"><div class="card"><p class="meta">Learning</p><p class="big">${S.learnt.length}/25</p></div>
    <div class="card"><p class="meta">Correct</p><p class="big">${ok + bad ? Math.round((ok / (ok + bad)) * 100) + '%' : '–'}</p></div>
    <div class="card"><p class="meta">Solid</p><p class="big">${firm}</p></div></div>
    <p>Correct answers come back after 1, 3, 7 and 21 days. Mistakes come back tomorrow. A place is solid after three correct reviews in a row.</p>`;
  if (main) $('#p-go').onclick = main[1];
}
const nextDistrict = () => D().districts.features.map((f) => f.properties).filter((p) => !S.learnt.includes(p.n)).sort((a, b) => a.week - b.week || a.n - b.n)[0]?.n;
function run() {
  drill((r) => { pagePractice(); if (r?.asked) toast(`${r.right} of ${r.asked} correct.`); });
}

async function pageYou() {
  const walks = (await db.all('walks')).map(([, w]) => w).sort((a, b) => b.start - a.start), { all } = await walkedStreets();
  const persisted = await navigator.storage?.persisted?.();
  const sum = walks.reduce((s, w) => s + w.distance, 0);
  const lvl = level(S.xp), need = lvl * lvl * 100 - S.xp;
  $('#v-you').innerHTML = `<h1>You</h1>
    <div class="card"><p class="meta num">Level ${lvl} · ${need} XP to next</p><p class="big">${S.xp} XP</p></div>
    <div class="stats num"><div class="card"><p class="meta">Walks</p><p class="big">${walks.length}</p></div>
      <div class="card"><p class="meta">Distance</p><p class="big">${km(sum)}</p></div>
      <div class="card"><p class="meta">Streets</p><p class="big">${all.length}</p></div></div>
    ${walks.length ? `<div class="card stack"><p class="meta">Last walks</p>${walks.slice(0, 5).map((w) => `<p class="num">${new Date(w.start).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}: ${km(w.distance)}, ${plural(w.streets.length, 'street')}</p>`).join('')}</div>` : ''}
    <div class="card"><label class="row"><span>Guess the district first</span><input type="checkbox" id="o-guess" ${S.guess ? 'checked' : ''}></label></div>
    <div class="card stack"><p class="meta">Backup</p><p>${persisted ? 'Your progress is stored on this phone.' : 'Your progress is stored on this phone, but Chrome may delete it if space runs out.'} ${S.lastBackup ? `Last backup: ${new Date(S.lastBackup).toLocaleDateString('en-GB')}.` : 'No backup yet.'}</p>
      <p>The backup shows where you walked. Keep it private.</p>
      <div class="actions"><button class="btn" id="o-export">${icon('download')}Save</button><button class="btn" id="o-import">${icon('upload')}Restore</button></div><input type="file" id="o-file" hidden></div>
    <div class="card stack"><p class="meta">App</p><p class="num" id="o-ver">Version …</p>
      <div class="actions"><button class="btn" id="o-update">Check for update</button><button class="btn" id="o-credits">Sources</button></div>
      <p><a href="./test/">Open the phone test</a></p></div>`;
  $('#o-guess').onchange = (e) => { S.guess = e.target.checked; save(); hud(); };
  $('#o-export').onclick = backup;
  $('#o-import').onclick = () => $('#o-file').click();
  $('#o-file').onchange = restore;
  $('#o-credits').onclick = credits;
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
    try { await db.importAll(text); M.setDark(); refreshMap(); hud(); pageYou(); toast('Backup restored.'); } catch (err) { toast(err instanceof SyntaxError ? 'This file is not a backup.' : err.message); }
  } }, { label: 'Cancel' }] });
}
function credits() {
  const link = (u, t) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`;
  sheet({ meta: 'Sources', title: 'Data, type and licences', body: `
    <p><b>Map and street names</b><br>© ${link('https://www.openstreetmap.org/copyright', 'OpenStreetMap contributors')}, ODbL. Tiles by ${link('https://openfreemap.org', 'OpenFreeMap')}, © ${link('https://openmaptiles.org', 'OpenMapTiles')}.</p>
    <p><b>District boundaries</b><br>Datenquelle: Landeshauptstadt München, GeodatenService, ${link('https://opendata.muenchen.de/dataset/vablock_bezirksteil_opendata', 'opendata.muenchen.de')}, ${link('https://www.govdata.de/dl-de/by-2-0', 'dl-de/by-2-0')}. Simplified and merged into districts.</p>
    <p><b>Neighbourhood names</b><br>OpenStreetMap. The city numbers its sub-districts but does not name them, so names and edges are approximate.</p>
    <p><b>U-Bahn and S-Bahn</b><br>Münchner Verkehrs- und Tarifverbund GmbH (MVV), timetable data of November 2026, ${link('https://creativecommons.org/licenses/by/4.0/', 'CC BY 4.0')}. Lines are drawn straight between stations.</p>
    <p><b>Colours</b><br>From the City of Munich's open ${link('https://github.com/it-at-m/muc-patternlab-vue', 'design system')} (MIT). This is a private project, not an app of the City of Munich.</p>
    <p><b>Type and icons</b><br>Roboto Condensed and Open Sans, SIL Open Font License 1.1. Icons by ${link('https://lucide.dev/license', 'Lucide')}, ISC. Map software: ${link('https://github.com/maplibre/maplibre-gl-js/blob/main/LICENSE.txt', 'MapLibre GL JS')}, BSD-3-Clause.</p>` });
}
function layers() {
  const o = [['transit', 'U-Bahn and S-Bahn'], ['hoods', 'Neighbourhood names'], ['fog', 'Fog over unwalked streets'], ['dark', 'Dark map']];
  const el = sheet({ meta: 'Map', title: 'Layers', body: `<div>${o.map(([k, t]) => `<label class="row"><span>${t}</span><input type="checkbox" data-k="${k}" ${S[k] ? 'checked' : ''}></label>`).join('')}</div>` });
  el.querySelectorAll('[data-k]').forEach((c) => (c.onchange = () => { S[c.dataset.k] = c.checked; save(); c.dataset.k === 'dark' ? M.setDark() : M.applyLayers(); }));
}

// ---------- shell ----------
function tab(id) {
  closeSheet();
  TABS.forEach(([t]) => { $(`#v-${t}`).hidden = t !== id; $(`#t-${t}`).toggleAttribute('aria-current', false); });
  $(`#t-${id}`).setAttribute('aria-current', 'page');
  if (id === 'map') M.main.resize();
  ({ list: pageList, practice: pagePractice, you: pageYou })[id]?.();
}

async function boot() {
  $('#tabs').innerHTML = TABS.map(([id, t, i]) => `<button id="t-${id}">${icon(i)}<span>${t}</span></button>`).join('');
  $('#b-layers').innerHTML = icon('layers'); $('#b-locate').innerHTML = icon('locate');
  $('#b-walk').innerHTML = `${icon('walk')}<span>Start walk</span>`; $('#b-gpx').innerHTML = `${icon('upload')}<span>Import GPX</span>`;
  await db.open(); await db.loadState(); await loadData();
  M.initMain('map', (p) => { const n = districtAt(p); if (n) { if (here && districtAt(here) === n && S.guess && !seen.has(n)) return hudTap(); district(n); } });
  TABS.forEach(([id]) => ($(`#t-${id}`).onclick = () => tab(id)));
  $('#hud').onclick = hudTap; $('#b-locate').onclick = locate; $('#b-layers').onclick = layers;
  $('#b-walk').onclick = startWalk; $('#b-gpx').onclick = () => $('#gpx').click(); $('#gpx').onchange = gpx;
  W.bindWalk(); hud(); tab('map'); refreshMap();
  navigator.storage?.persist?.();
  const r = await W.recover(); if (r) summary(r, 'Unfinished walk saved');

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
