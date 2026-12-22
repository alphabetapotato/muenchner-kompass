// Named streets, read from the same OpenStreetMap tiles the map uses.
import { VectorTile, PbfReader } from './mvt.js';
import { tileOf, lngLatOf, districtAt, bounds, D, distToPolygon } from './geo.js';

const Z = 14;
export const TILEJSON = 'https://tiles.openfreemap.org/planet';
let template = null;
const mem = new Map(), raw = new Map();

async function url(z, x, y) {
  template ||= fetch(TILEJSON).then((r) => { if (!r.ok) throw new Error('offline'); return r.json(); }).then((j) => j.tiles[0]);
  try { return (await template).replace('{z}', z).replace('{x}', x).replace('{y}', y); } catch (e) { template = null; throw e; }
}

async function tile(x, y) {
  const key = `${x}/${y}`;
  if (raw.has(key)) return raw.get(key);
  const job = (async () => {
    const r = await fetch(await url(Z, x, y));
    if (!r.ok) throw new Error('Map tile missing');
    const buf = await r.arrayBuffer();
    return buf.byteLength ? new VectorTile(new PbfReader(new Uint8Array(buf))).layers : {};
  })();
  raw.set(key, job);
  if (raw.size > 40) raw.delete(raw.keys().next().value);
  job.catch(() => raw.delete(key));
  return job;
}
const place = (x, y, layer) => (p) => lngLatOf(x + p.x / layer.extent, y + p.y / layer.extent, Z);

// Everything walkable in a tile, with the tags that decide whether you may walk there.
export async function waysInTile(x, y) {
  const layer = (await tile(x, y)).transportation, out = [];
  for (let i = 0; layer && i < layer.length; i++) {
    const f = layer.feature(i);
    if (f.type === 1) continue; // squares come as areas; their edge is walkable
    for (const line of f.loadGeometry()) out.push({ ...f.properties, line: line.map(place(x, y, layer)) });
  }
  return out;
}

async function streetsInTile(x, y) {
  const key = `${x}/${y}`;
  if (mem.has(key)) return mem.get(key);
  const job = (async () => {
    const layer = (await tile(x, y)).transportation_name;
    const out = [];
    for (let i = 0; layer && i < layer.length; i++) {
      const f = layer.feature(i);
      const name = f.properties.name;
      if (!name || f.type !== 2 || f.properties.class === 'motorway' || f.properties.class === 'rail' || f.properties.class === 'transit') continue;
      for (const line of f.loadGeometry()) out.push({ name, line: line.map(place(x, y, layer)) });
    }
    return out;
  })();
  mem.set(key, job);
  if (mem.size > 80) mem.delete(mem.keys().next().value);
  job.catch(() => mem.delete(key));
  return job;
}

export async function streetsNear(p) { // the tile the point is in, plus neighbours when close to an edge
  const [fx, fy] = tileOf(p, Z);
  const x = Math.floor(fx), y = Math.floor(fy), e = 0.02;
  const xs = [x], ys = [y];
  if (fx - x < e) xs.push(x - 1); else if (fx - x > 1 - e) xs.push(x + 1);
  if (fy - y < e) ys.push(y - 1); else if (fy - y > 1 - e) ys.push(y + 1);
  return (await Promise.all(xs.flatMap((a) => ys.map((b) => streetsInTile(a, b))))).flat();
}

// Loads a district's tiles (they stay on the phone) and counts its named streets.
export async function saveDistrict(n, onProgress) {
  const g = D().byN[n].geometry;
  const [[w, s], [e, nn]] = bounds(g);
  const jobs = [];
  for (let z = 11; z <= Z; z++) {
    const [x0, y0] = tileOf([w, nn], z).map(Math.floor), [x1, y1] = tileOf([e, s], z).map(Math.floor);
    for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) {
      const c = lngLatOf(x + 0.5, y + 0.5, z);
      if (z < Z || distToPolygon(c, g) < 1200) jobs.push([z, x, y]);
    }
  }
  const names = new Set();
  let done = 0;
  const work = async () => {
    for (let j; (j = jobs.pop());) {
      const [z, x, y] = j;
      if (z < Z) { const r = await fetch(await url(z, x, y)); if (!r.ok) throw new Error('offline'); await r.arrayBuffer(); }
      else for (const st of await streetsInTile(x, y)) {
        if (!names.has(st.name) && districtAt(st.line[Math.floor(st.line.length / 2)]) === n) names.add(st.name);
      }
      onProgress?.(++done / (done + jobs.length));
    }
  };
  await Promise.all([work(), work(), work(), work()]);
  return names.size;
}
