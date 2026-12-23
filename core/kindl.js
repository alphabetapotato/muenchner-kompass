// The Münchner Kindl: asks one question a day, gives clues on walks and hides at the town hall.
// Our own drawing, a small monk with a compass. It is not the city's coat of arms. It never appears at a memorial.
import { S, save } from './store.js';
import { D } from './geo.js';
import { today } from './learn.js';
import { inQuiz } from './pics.js';

export const kindl = (cls = '') => `<svg class="kindl ${cls}" viewBox="0 0 96 120" aria-hidden="true">
  <path class="robe" d="M66 62 84 40l8 6-16 30z"/><circle class="skin" cx="87" cy="39" r="6"/>
  <path class="robe" d="M48 50c-16 0-25 12-28 30l-6 34h68l-6-34c-3-18-12-30-28-30z"/>
  <path class="trim" d="M44 58h8v56h-8z"/><path class="trim" d="M14.7 110h66.6l.7 4H14z"/>
  <path class="robe" d="M48 4C31 4 22 17 22 33c0 15 11 25 26 25s26-10 26-25C74 17 65 4 48 4z"/>
  <path class="trim" d="M48 13c-12 0-18 9-18 20s7 19 18 19 18-8 18-19-6-20-18-20z"/>
  <ellipse class="skin" cx="48" cy="34" rx="14" ry="15"/>
  <circle class="ink" cx="42.500" cy="33" r="1.800"/><circle class="ink" cx="53.500" cy="33" r="1.800"/><path class="line" d="M43 40c3 3 7 3 10 0"/>
  <path class="robe" d="M30 64 20 86l10 6 14-14z"/><circle class="trim" cx="34" cy="88" r="11"/><circle class="robe" cx="34" cy="88" r="8"/><path class="trim" d="m34 81 3 7-3 7-3-7z"/>
</svg>`;

// ---------- one question a day ----------
// The date decides the question, so it stays the same all day.
export function dice(text) { let h = 2166136261; for (const c of text) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h = Math.imul(h ^ (h >>> 13), 3266489909); h ^= h >>> 16; return (h >>> 0) / 4294967296; }; }
const draw = (l, r, n) => { l = [...l]; const out = []; while (l.length && out.length < n) out.push(l.splice(Math.floor(r() * l.length), 1)[0]); return out; };
export function question() {
  const r = dice(`kindl ${today()}`), short = (n) => D().byN[n].properties.short;
  const all = D().places.filter((p) => !p.memorial && !D().packs[p.n]); // packs come and go, so the question does not depend on them
  const mine = all.filter((p) => S.learnt.includes(p.n) || p.n === 1 || D().byN[p.n].properties.own || p.kind);
  const [p] = draw(mine, r, 1), kind = r();
  if (kind < 0.4 && inQuiz(p.id)) return { p, text: 'What does this photo show?', photo: true, options: draw([p, ...draw(all.filter((x) => x.id !== p.id && !!x.kind === !!p.kind), r, 2)], r, 3).map((x) => [x.de, x.id === p.id]) };
  if (kind < 0.7) return { p, text: `“${p.en}”. Which place is this?`, options: draw([p, ...draw(all.filter((x) => x.id !== p.id && x.kind === p.kind), r, 2)], r, 3).map((x) => [x.de, x.id === p.id]) };
  return { p, text: `In which district is ${p.de}?`, options: draw([p.n, ...draw(D().byN[p.n].properties.near, r, 2)], r, 3).map((n) => [short(n), n === p.n]) };
}
export async function answer(ok, id) {
  S.daily = { day: today(), ok, id };
  if (ok) S.xp += 5;
  await active();
}
// Days with practice. They only fill the week, and a missed day costs nothing.
export async function active() {
  if (!S.days.includes(today())) S.days = [...S.days, today()].slice(-60);
  await save();
}
export function week() { // Monday to Sunday
  const now = new Date(), monday = -((now.getDay() + 6) % 7);
  return Array.from({ length: 7 }, (_, i) => ({ letter: 'MTWTFSS'[i], on: S.days.includes(today(monday + i)), now: monday + i === 0 }));
}

// ---------- the hunt at the town hall ----------
export const HUNT = [
  ['tower', 'I stand on the highest point of the square.', 'On the tip of the town hall tower, about 85 m up.', 'rathaus'],
  ['corner', 'I look down on Dienerstraße. St George is above me.', 'At the corner of the town hall to Dienerstraße, below the figure of St George.', 'rathaus'],
  ['gate', 'Walk in under the arch and look for a coat of arms.', 'At the passage through the gate of the town hall.', 'kindl'],
  ['stairs', 'I am painted. You must go inside and look on the stairs.', 'In a fresco in the staircase. The town hall must be open.', 'kindl'],
];
export async function found(id) {
  if (S.hunt.includes(id)) return false;
  S.hunt = [...S.hunt, id]; S.xp += 10;
  await active(); return true;
}
