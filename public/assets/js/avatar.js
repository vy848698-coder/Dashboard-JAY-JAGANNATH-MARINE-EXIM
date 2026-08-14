/* Premium monogram avatar, drawn as inline SVG.
   Deterministic: the same person always gets the same treatment. */

import { esc } from './ui.js';

/* Four brand-safe treatments — all navy/teal grounds carrying a gold monogram,
   so a row of avatars still reads as one set. */
const SCHEMES = [
  { from: '#173553', to: '#0C1F35', ink: '#D4AF37', ring: '#D4AF37' },
  { from: '#0E5C64', to: '#083F45', ink: '#F3E4B4', ring: '#C8A44C' },
  { from: '#1B3A5C', to: '#112A46', ink: '#E7C868', ring: '#B8973A' },
  { from: '#123F55', to: '#0A2B3C', ink: '#D4AF37', ring: '#8FC4CB' },
];

/** Stable 32-bit hash so the scheme never shifts between renders. */
function hash(value) {
  let h = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    h ^= value.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

export function initials(name, email) {
  const source = String(name || '').trim();
  if (source) {
    const words = source.split(/\s+/).filter(Boolean);
    const letters = words.length > 1
      ? words[0][0] + words[words.length - 1][0]
      : words[0].slice(0, 2);
    return letters.toUpperCase();
  }
  return String(email || '?').trim().slice(0, 2).toUpperCase() || '?';
}

let uid = 0;

/**
 * @param {object} person   { name, email }
 * @param {number} size     rendered pixel size
 * @param {object} options  { ring: boolean }
 */
export function avatarSvg({ name, email }, size = 40, { ring = true } = {}) {
  const scheme = SCHEMES[hash(String(email || name || '')) % SCHEMES.length];
  const text = initials(name, email);
  const id = `av${(uid += 1)}`;
  const fontSize = text.length > 1 ? size * 0.36 : size * 0.44;

  return `
<svg class="avatar-svg" width="${size}" height="${size}" viewBox="0 0 100 100"
     role="img" aria-label="${esc(name || email || 'Account')}">
  <defs>
    <linearGradient id="${id}g" x1="0" y1="0" x2="0.4" y2="1">
      <stop offset="0" stop-color="${scheme.from}"/>
      <stop offset="1" stop-color="${scheme.to}"/>
    </linearGradient>
    <linearGradient id="${id}r" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="${scheme.ring}" stop-opacity=".95"/>
      <stop offset="0.5" stop-color="${scheme.ring}" stop-opacity=".25"/>
      <stop offset="1" stop-color="${scheme.ring}" stop-opacity=".9"/>
    </linearGradient>
  </defs>

  <circle cx="50" cy="50" r="50" fill="url(#${id}g)"/>

  <!-- meridian arcs, echoing the globe in the brand mark -->
  <ellipse cx="50" cy="50" rx="22" ry="49" fill="none"
           stroke="${scheme.ink}" stroke-opacity=".12" stroke-width="1"/>
  <path d="M2 38h96M2 62h96" stroke="${scheme.ink}" stroke-opacity=".10" stroke-width="1"/>

  ${ring ? `<circle cx="50" cy="50" r="46.5" fill="none" stroke="url(#${id}r)" stroke-width="2"/>` : ''}

  <text x="50" y="50" text-anchor="middle" dominant-baseline="central"
        fill="${scheme.ink}" font-family="Cinzel, Georgia, serif"
        font-size="${(fontSize / size) * 100}" font-weight="600"
        letter-spacing="${text.length > 1 ? 2 : 0}">${esc(text)}</text>
</svg>`.trim();
}

/** Replace an element's contents with the avatar. */
export function renderAvatar(el, person, size, options) {
  if (el) el.innerHTML = avatarSvg(person, size, options);
}
