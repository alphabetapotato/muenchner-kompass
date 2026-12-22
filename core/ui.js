import { icon } from './icons.js';
export const $ = (s, r = document) => r.querySelector(s);
export const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const km = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
export const plural = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

let onClose = null;
// A bottom sheet. actions: [{ label, primary, icon, run }]; run may return true to keep it open.
export function sheet({ meta = '', title, body = '', actions = [], close }) {
  closeSheet();
  const el = $('#sheet');
  el.innerHTML = `<div class="sheet-head"><div><p class="meta">${meta}</p><h2>${title}</h2></div>
    <button class="btn square" data-close aria-label="Close">${icon('close')}</button></div>
    <div class="sheet-body">${body}</div>
    ${actions.length ? `<div class="actions">${actions.map((a, i) => `<button class="btn ${a.primary ? 'primary' : ''}" data-a="${i}">${a.icon ? icon(a.icon) : ''}<span>${a.label}</span></button>`).join('')}</div>` : ''}`;
  el.classList.toggle('tall', body.includes('<figure')); // a photo needs room above the text
  el.hidden = false;
  onClose = close;
  $('[data-close]', el).onclick = closeSheet;
  el.querySelectorAll('[data-a]').forEach((b) => (b.onclick = async () => { if ((await actions[b.dataset.a].run?.(b)) !== true) closeSheet(); }));
  return el;
}
export function closeSheet() {
  const el = $('#sheet');
  if (el.hidden) return;
  el.hidden = true;
  const f = onClose; onClose = null; f?.();
}
let timer;
export function toast(text) {
  const t = $('#toast');
  t.textContent = text; t.hidden = false;
  clearTimeout(timer); timer = setTimeout(() => (t.hidden = true), 4000);
}
