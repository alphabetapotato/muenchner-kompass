// Blank-map practice with reviews after 1, 3, 7 and 21 days.
import * as db from './store.js';
import { S, save } from './store.js';
import { D, inside, distToPolygon, districtAt } from './geo.js';
import { newMap } from './map.js';
import { $, esc, plural } from './ui.js';
import { icon } from './icons.js';

const STEPS = [1, 3, 7, 21];
const MAX_CARDS = 8, MAX_MS = 180000;
export const today = (add = 0) => { const d = new Date(); d.setDate(d.getDate() + add); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

export async function unlock(n) { // a district and its neighbourhoods become practice cards
  if (S.learnt.includes(n)) return false;
  S.learnt.push(n);
  await db.put('cards', `d${n}`, { step: 0, due: today(), ok: 0, bad: 0 });
  // Neighbourhoods follow from tomorrow, so the first session stays short.
  for (const h of D().hoods.features) if (h.properties.n === n) await db.put('cards', `h${h.id}`, { step: 0, due: today(1), ok: 0, bad: 0 });
  await save();
  return true;
}
export const due = async () => (await db.all('cards')).filter(([, c]) => c.due <= today()).sort((a, b) => a[1].due.localeCompare(b[1].due));
export const nextDue = async () => (await db.all('cards')).map(([, c]) => c.due).sort()[0];

const target = (id) => {
  const f = id[0] === 'd' ? D().byN[id.slice(1)] : D().hoodById[id.slice(1)];
  return { f, name: f.properties.name, hood: id[0] === 'h' };
};

let map;
export async function drill(done) {
  const queue = (await due()).slice(0, MAX_CARDS);
  if (!queue.length) return done(null);
  const total = queue.length, t0 = Date.now();
  let i = 0, right = 0, pick = null, answered = false;
  const box = $('#drill');
  box.hidden = false;
  box.innerHTML = `<header class="drill-head"><div><p class="meta num" id="dq"></p><h2 id="dt"></h2></div>
    <button class="btn square" id="dx" aria-label="Stop practice">${icon('close')}</button></header>
    <div id="dmap"></div>
    <footer class="drill-foot"><p id="dr">Tap the map. Pinch to zoom in.</p>
    <div class="actions"><button class="btn" id="dn">Not sure</button><button class="btn primary" id="dc" disabled>Confirm</button></div></footer>`;
  map = newMap('dmap', true);
  await new Promise((ok) => map.once('style.load', ok));
  const mark = new maplibregl.Marker({ element: Object.assign(document.createElement('div'), { className: 'pin' }) });
  const paint = (features) => map.getSource('answer').setData({ type: 'FeatureCollection', features });
  const colour = (f, color) => ({ type: 'Feature', properties: { color }, geometry: f.geometry });

  const ask = () => {
    const [id, card] = queue[i], t = target(id);
    pick = null; answered = false; mark.remove(); paint([]);
    map.setFilter('pick', ['==', ['get', 'n'], -1]);
    map.fitBounds([[11.36, 48.06], [11.72, 48.25]], { padding: 12, duration: 300 });
    $('#dq').textContent = `${t.hood ? 'Neighbourhood' : 'District'} · ${i + 1} of ${total}`;
    $('#dt').textContent = t.name;
    $('#dr').textContent = card.ok + card.bad ? 'Tap where it is. Pinch to zoom in.' : 'First try. Tap where you think it is.';
    $('#dn').hidden = false; $('#dc').textContent = 'Confirm'; $('#dc').disabled = true;
  };
  map.on('click', (e) => {
    if (answered) return;
    pick = [e.lngLat.lng, e.lngLat.lat];
    mark.setLngLat(pick).addTo(map);
    if (!target(queue[i][0]).hood) map.setFilter('pick', ['==', ['get', 'n'], districtAt(pick) ?? -1]);
    $('#dc').disabled = false;
  });
  const judge = async () => {
    answered = true;
    const [id, card] = queue[i], t = target(id);
    // Neighbourhood edges are fuzzy in real life, so within 300 m still counts.
    const ok = !!pick && (t.hood ? distToPolygon(pick, t.f.geometry) <= 300 : inside(pick, t.f.geometry));
    const got = pick && districtAt(pick);
    const layers = [colour(t.f, '#3A7F53')];
    if (!ok && got && !t.hood) layers.unshift(colour(D().byN[got], '#984447'));
    paint(layers);
    map.setFilter('pick', ['==', ['get', 'n'], -1]);
    if (ok) { right++; S.xp += 10; card.ok++; card.due = today(STEPS[Math.min(card.step, 3)]); card.step = Math.min(card.step + 1, 3); }
    else { card.bad++; card.step = 0; card.due = today(1); }
    await db.put('cards', id, card); await save();
    const place = t.hood ? ` It is in ${esc(D().byN[t.f.properties.n].properties.short)}.` : '';
    $('#dr').textContent = ok ? `Correct. +10 XP.${place}` : `${got && !t.hood ? `That is ${D().byN[got].properties.short}. ` : ''}The green area is ${t.name}.${place}`;
    $('#dn').hidden = true; $('#dc').disabled = false;
    $('#dc').textContent = i + 1 < total && Date.now() - t0 < MAX_MS ? 'Next' : 'Finish';
  };
  const end = () => { map.remove(); box.hidden = true; box.innerHTML = ''; done({ right, asked: i + (answered ? 1 : 0) }); };
  $('#dc').onclick = () => { if (!answered) return judge(); if ($('#dc').textContent === 'Finish') return end(); i++; ask(); };
  $('#dn').onclick = () => { pick = null; mark.remove(); judge(); };
  $('#dx').onclick = end;
  ask();
}
