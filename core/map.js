// Map drawing. The style is our own, in the City of Munich's published web colours.
import { D, bounds } from './geo.js';
import { TILEJSON } from './tiles.js';
import { S } from './store.js';

const EMPTY = { type: 'FeatureCollection', features: [] };
const LIGHT = { land: '#F2F6FA', park: '#D9E6DD', water: '#BDD4EA', build: '#E5EEF5', road: '#FFFFFF', edge: '#9CA8B3', path: '#9CA8B3', text: '#3A5368', halo: '#F2F6FA', border: '#005A9F' };
const DARK = { land: '#00213A', park: '#0B3238', water: '#005A9F', build: '#002D4F', road: '#337BB2', edge: '#002D4F', path: '#3A5368', text: '#D3DBDE', halo: '#00213A', border: '#BDD4EA' };

export function style(dark, blank = false) {
  const c = dark ? DARK : LIGHT;
  const omt = (id, type, layer, more) => ({ id, type, source: 'omt', 'source-layer': layer, ...more });
  const cls = (...v) => ['match', ['get', 'class'], v, true, false];
  const w = (...s) => ['interpolate', ['exponential', 1.5], ['zoom'], ...s];
  const label = (size, font = 'Noto Sans Regular') => ({ 'text-font': [font], 'text-size': size, 'text-field': ['get', 'name'] });
  const ink = { 'text-color': c.text, 'text-halo-color': c.halo, 'text-halo-width': 1.5 };
  const layers = [{ id: 'bg', type: 'background', paint: { 'background-color': blank ? '#002D4F' : c.land } }];
  if (blank) layers.push(omt('water', 'fill', 'water', { paint: { 'fill-color': '#1B98D5' } }), omt('river', 'line', 'waterway', { filter: cls('river'), paint: { 'line-color': '#1B98D5', 'line-width': w(9, 1.5, 14, 6) } }));
  else layers.push(
    omt('green', 'fill', 'landcover', { filter: cls('wood', 'grass'), paint: { 'fill-color': c.park } }),
    omt('park', 'fill', 'park', { paint: { 'fill-color': c.park } }),
    omt('water', 'fill', 'water', { paint: { 'fill-color': c.water } }),
    omt('river', 'line', 'waterway', { filter: cls('river', 'canal', 'stream'), paint: { 'line-color': c.water, 'line-width': w(10, 1, 16, 5) } }),
    omt('build', 'fill', 'building', { minzoom: 14, paint: { 'fill-color': c.build, 'fill-outline-color': c.edge } }),
    omt('rail', 'line', 'transportation', { filter: cls('rail'), paint: { 'line-color': c.edge, 'line-width': 1 } }),
    omt('path', 'line', 'transportation', { minzoom: 14, filter: cls('path', 'track'), paint: { 'line-color': c.path, 'line-width': 1, 'line-dasharray': [3, 2] } }),
    omt('minor-e', 'line', 'transportation', { minzoom: 13, filter: cls('minor', 'service'), paint: { 'line-color': c.edge, 'line-width': w(13, 1.5, 17, 11) } }),
    omt('major-e', 'line', 'transportation', { filter: cls('motorway', 'trunk', 'primary', 'secondary', 'tertiary'), paint: { 'line-color': c.edge, 'line-width': w(10, 1.5, 14, 6, 17, 18) } }),
    omt('minor', 'line', 'transportation', { minzoom: 13, filter: cls('minor', 'service'), layout: { 'line-cap': 'round' }, paint: { 'line-color': dark ? '#004376' : c.road, 'line-width': w(13, 0.8, 17, 9) } }),
    omt('major', 'line', 'transportation', { filter: cls('motorway', 'trunk', 'primary', 'secondary', 'tertiary'), layout: { 'line-cap': 'round' }, paint: { 'line-color': c.road, 'line-width': w(10, 0.8, 14, 4.5, 17, 16) } }),
  );
  layers.push(
    { id: 'pick', type: 'fill', source: 'districts', paint: { 'fill-color': '#FFE400', 'fill-opacity': blank ? 1 : 0.18 }, filter: ['==', ['get', 'n'], -1] },
    { id: 'answer', type: 'fill', source: 'answer', paint: { 'fill-color': ['get', 'color'] } },
    { id: 'borders', type: 'line', source: 'districts', paint: { 'line-color': blank ? '#BDD4EA' : c.border, 'line-width': blank ? 1.5 : w(9, 1, 15, 2.5), ...(blank ? {} : { 'line-dasharray': [4, 2] }) } },
  );
  if (!blank) layers.push(
    { id: 'transit', type: 'line', source: 'lines', layout: { visibility: 'none', 'line-join': 'round' }, paint: { 'line-color': ['get', 'color'], 'line-width': w(9, 1.5, 14, 4) } },
    { id: 'stops', type: 'circle', source: 'stops', minzoom: 11, layout: { visibility: 'none' }, paint: { 'circle-radius': 4, 'circle-color': '#FFFFFF', 'circle-stroke-color': '#002D4F', 'circle-stroke-width': 1.5 } },
    { id: 'walked', type: 'line', source: 'walked', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': '#1B98D5', 'line-width': w(10, 2, 14, 5, 17, 10) } },
    { id: 'route-e', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': dark ? '#002D4F' : '#FFFFFF', 'line-width': 9 } },
    { id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': dark ? '#FFFFFF' : '#002D4F', 'line-width': 4 } },
    omt('streets-t', 'symbol', 'transportation_name', { minzoom: 13, layout: { ...label(12), 'symbol-placement': 'line' }, paint: ink }),
    omt('place-t', 'symbol', 'place', { minzoom: 10, maxzoom: 15, filter: cls('suburb', 'quarter'), layout: { ...label(12), visibility: 'none' }, paint: ink }),
    { id: 'hoods-t', type: 'symbol', source: 'hoods', minzoom: 11, layout: { ...label(13, 'Noto Sans Bold'), visibility: 'none' }, paint: ink },
    { id: 'stops-t', type: 'symbol', source: 'stops', minzoom: 13, layout: { ...label(12, 'Noto Sans Bold'), visibility: 'none', 'text-offset': [0, 1], 'text-anchor': 'top' }, paint: ink },
  );
  layers.push({ id: 'me', type: 'circle', source: 'me', paint: { 'circle-radius': 8, 'circle-color': '#005A9F', 'circle-stroke-color': '#FFFFFF', 'circle-stroke-width': 3 } });
  const d = D();
  const geo = (g) => ({ type: 'geojson', data: g });
  const points = { type: 'FeatureCollection', features: d.hoods.features.map((f) => ({ type: 'Feature', properties: { name: f.properties.name }, geometry: { type: 'Point', coordinates: f.properties.c } })) };
  return {
    version: 8,
    glyphs: 'https://tiles.openfreemap.org/fonts/{fontstack}/{range}.pbf',
    sources: {
      omt: { type: 'vector', url: TILEJSON },
      districts: { ...geo(d.districts), attribution: 'Boundaries: City of Munich' },
      hoods: geo(points), lines: geo(d.lines), stops: geo(d.stops), walked: geo(EMPTY), route: geo(EMPTY), me: geo(EMPTY), answer: geo(EMPTY),
    },
    layers,
  };
}

export function newMap(el, blank) {
  const map = new maplibregl.Map({
    container: el, style: style(S.dark, blank), center: [11.566, 48.15], zoom: 10, minZoom: 8.5, maxZoom: 18,
    maxBounds: [[11.1, 47.9], [12.0, 48.4]], attributionControl: false, dragRotate: false, pitchWithRotate: false, touchPitch: false,
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-left');
  map.on('error', () => {}); // missing tiles are normal offline; our own layers still draw
  return map;
}

export let main;
let canvas, walked = [];

export function initMain(el, onTap) {
  main = newMap(el, false);
  main.fitBounds([[11.36, 48.06], [11.72, 48.25]], { padding: 16, animate: false });
  canvas = document.createElement('canvas');
  canvas.className = 'fog';
  main.getCanvasContainer().append(canvas); // above the map, below the place markers
  main.on('style.load', () => { applyLayers(); setWalked(walked); setRoute(route); setMe(me); });
  main.on('render', fog);
  const near = () => main.getContainer().classList.toggle('near', main.getZoom() >= 12.3);
  main.on('zoom', near); near();
  main.on('click', (e) => onTap([e.lngLat.lng, e.lngLat.lat]));
}

export function applyLayers() {
  const vis = (ids, on) => ids.forEach((i) => main.getLayer(i) && main.setLayoutProperty(i, 'visibility', on ? 'visible' : 'none'));
  vis(['transit', 'stops', 'stops-t'], S.transit);
  vis(['hoods-t'], S.hoods);
  main.triggerRepaint();
}
export const setDark = () => main.setStyle(style(S.dark), { diff: false });
export const highlight = (n) => main.getLayer('pick') && main.setFilter('pick', ['==', ['get', 'n'], n ?? -1]);

let me = null;
export function setMe(p) {
  me = p;
  main.getSource('me')?.setData(p ? { type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: p } } : EMPTY);
}
export function setWalked(lines) {
  walked = lines;
  main.getSource('walked')?.setData({ type: 'Feature', properties: {}, geometry: { type: 'MultiLineString', coordinates: lines } });
}
let route = null;
export function setRoute(line) {
  route = line || null;
  main.getSource('route')?.setData(route ? { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: route } } : EMPTY);
}
// inner: free space on each side, so sheets and bars never cover the district
export const show = (n, inner) => main.fitBounds(bounds(D().byN[n].geometry), { padding: inner, duration: 600 });

// Flat fog over the city, cut open along every street that was really walked.
function fog() {
  const r = window.devicePixelRatio || 1, w = main.getContainer().clientWidth, h = main.getContainer().clientHeight;
  if (canvas.width !== Math.round(w * r) || canvas.height !== Math.round(h * r)) { canvas.width = Math.round(w * r); canvas.height = Math.round(h * r); canvas.style.width = `${w}px`; canvas.style.height = `${h}px`; }
  const c = canvas.getContext('2d');
  c.setTransform(r, 0, 0, r, 0, 0);
  c.clearRect(0, 0, w, h);
  if (!S.fog) return;
  c.fillStyle = S.dark ? 'rgba(0,20,36,.5)' : 'rgba(0,45,79,.24)';
  c.fillRect(0, 0, w, h);
  if (!walked.length) return;
  c.globalCompositeOperation = 'destination-out';
  c.lineCap = c.lineJoin = 'round';
  c.lineWidth = Math.max(8, 60 / (156543 * Math.cos(0.84) / 2 ** (main.getZoom() + 1)));
  c.beginPath();
  const b = main.getBounds();
  for (const line of walked) {
    if (!line.some(([x, y]) => x > b.getWest() - 0.01 && x < b.getEast() + 0.01 && y > b.getSouth() - 0.01 && y < b.getNorth() + 0.01)) continue;
    line.forEach((p, i) => { const q = main.project(p); i ? c.lineTo(q.x, q.y) : c.moveTo(q.x, q.y); });
  }
  c.stroke();
  c.globalCompositeOperation = 'source-over';
}

// Place markers. A guided walk shows only its own stops, numbered in order.
let marks = [];
const closed = (w) => w.start[0] === w.end[0] && w.start[1] === w.end[1];
export function drawPlaces(onTap, walk) {
  setRoute(walk?.line);
  marks.forEach((m) => m.remove());
  const list = walk ? walk.stops.map((id) => D().placeById[id]) : S.places ? D().places : [];
  marks = list.map((p, i) => {
    const el = document.createElement('button');
    el.className = `mark${p.memorial ? ' memorial' : `${p.kind ? ` ${p.kind}` : ''}${S.visited[p.id] ? ' seen' : ''}`}${walk ? ' stop' : ''}`;
    el.setAttribute('aria-label', p.de);
    el.innerHTML = `<span>${walk ? i + 1 : ''}</span>`;
    el.addEventListener('click', (e) => { e.stopPropagation(); onTap(p.id); });
    return new maplibregl.Marker({ element: el }).setLngLat(p.c).addTo(main);
  });
  if (walk) for (const [t, c] of [['Start', walk.start], ['End', walk.end]]) {
    if (t === 'End' && closed(walk)) continue;
    marks.push(new maplibregl.Marker({ element: Object.assign(document.createElement('div'), { className: 'flag', textContent: closed(walk) ? 'Start and end' : t }), anchor: 'bottom' }).setLngLat(c).addTo(main));
  }
}
export function showWalk(w, inner) {
  const pts = [w.start, w.end, ...w.stops.map((s) => D().placeById[s].c), ...(w.line || [])];
  const x = pts.map((p) => p[0]), y = pts.map((p) => p[1]);
  main.fitBounds([[Math.min(...x), Math.min(...y)], [Math.max(...x), Math.max(...y)]], { padding: inner, maxZoom: 16, duration: 600 });
}
export const goTo = (c, below) => main.easeTo({ center: c, zoom: Math.max(main.getZoom(), 15), offset: [0, (100 - below) / 2], duration: 600 });
