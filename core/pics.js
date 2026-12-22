// Photos from Wikimedia Commons. They are loaded when needed and kept on the phone by sw.js.
import { D } from './geo.js';
import { esc } from './ui.js';
import { icon } from './icons.js';

const THUMBS = 'https://upload.wikimedia.org/wikipedia/commons/thumb/';
const cc = (l) => { const m = l.match(/^CC (BY(?:-SA)?) (\d\.\d)(?: (de))?$/); return m ? `https://creativecommons.org/licenses/${m[1].toLowerCase()}/${m[2]}/${m[3] ? 'de/' : ''}` : { CC0: 'https://creativecommons.org/publicdomain/zero/1.0/', FAL: 'https://artlibre.org/licence/lal/en/' }[l]; };
const NAMES = { FAL: 'Free Art License' };
export const has = (id) => !!D().pics[id];
export const inQuiz = (id) => has(id) && !!D().pics[id][5];
export const cover = (n) => D().cover[n] || `d${n}`; // the photo that stands for a district
export const url = (id, w) => { const [p, , , max] = D().pics[id]; return `${THUMBS}${p}/${Math.min(w, max)}px-${p.slice(5)}`; }; // Commons offers fixed widths: 250, 500, 960
const tall = (id) => (D().pics[id][4] ? ' tall' : '');

export const credit = (id) => {
  const [p, author, lic] = D().pics[id], u = cc(lic), name = NAMES[lic] || lic;
  return `Photo: <a href="https://commons.wikimedia.org/wiki/File:${p.slice(5)}" target="_blank" rel="noopener">${esc(author)}</a>, ${u ? `<a href="${u}" target="_blank" rel="noopener">${name}</a>` : name.toLowerCase()}`;
};
export const img = (id, w, cls, alt = '') => `<img class="${cls}${tall(id)}" src="${url(id, w)}" alt="${esc(alt)}" loading="lazy" decoding="async" crossorigin="anonymous">`;
const NONE = `<span class="thumb">${icon('image')}</span>`;
export const thumb = (id) => (id && has(id) ? img(id, 250, 'thumb') : NONE);
// shows: said when the photo stands for something larger than the thing in it.
export const hero = (id, alt, shows) => (id && has(id) ? `<figure>${img(id, 960, 'hero', alt)}<figcaption class="src">${shows ? `${esc(shows)}. ` : ''}${credit(id)}</figcaption></figure>` : '');

// Without a connection a missing photo leaves no broken frame.
document.addEventListener('error', (e) => {
  const t = e.target;
  if (t.tagName !== 'IMG') return;
  if (t.classList.contains('thumb')) t.outerHTML = NONE;
  else if (t.classList.contains('hero')) t.closest('figure')?.remove();
}, true);

// Part of "Save offline". A photo that fails is skipped.
export async function savePics(n, onProgress) {
  const ids = [...new Set([cover(n), ...D().places.filter((p) => p.n === n).map((p) => p.id)])].filter(has);
  for (const [i, id] of ids.entries()) {
    for (const w of [250, 960]) await fetch(url(id, w)).then((r) => r.blob()).catch(() => {});
    onProgress?.((i + 1) / ids.length);
  }
}
