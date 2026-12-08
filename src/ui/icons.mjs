/**
 * Antigravity Atelier v0.4 — Bespoke Vector Icon Set & Sculpted Logo Mark
 *
 * Pure browser-ready ESM, zero dependencies, zero innerHTML.
 * Every UI glyph is optically aligned on a unified 16x16 grid with a precision
 * 1.38px stroke weight for razor-sharp rendering at 14px–16px.
 * The logo mark is a sculpted symmetrical rising catenary arch with flared
 * terminals and a poised levitation point.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';

const ICON_SPECS = Object.freeze({
  chat: [
    {
      tag: 'path',
      attrs: {
        d: 'M2.75 4.6c0-1.02.83-1.85 1.85-1.85h6.8c1.02 0 1.85.83 1.85 1.85v4.8c0 1.02-.83 1.85-1.85 1.85H6.65L3.5 13.45c-.32.22-.75-.01-.75-.4V4.6Z'
      }
    }
  ],
  agent: [
    { tag: 'rect', attrs: { x: 2.25, y: 2.75, width: 11.5, height: 10.5, rx: 2.1 } },
    { tag: 'path', attrs: { d: 'M5.15 6.15 7.25 8 5.15 9.85' } },
    { tag: 'line', attrs: { x1: 8.65, y1: 9.85, x2: 10.85, y2: 9.85 } }
  ],
  settings: [
    { tag: 'line', attrs: { x1: 2.25, y1: 5.25, x2: 4, y2: 5.25 } },
    { tag: 'line', attrs: { x1: 7.3, y1: 5.25, x2: 13.75, y2: 5.25 } },
    { tag: 'circle', attrs: { cx: 5.65, cy: 5.25, r: 1.65 } },
    { tag: 'line', attrs: { x1: 2.25, y1: 10.75, x2: 8.7, y2: 10.75 } },
    { tag: 'line', attrs: { x1: 12, y1: 10.75, x2: 13.75, y2: 10.75 } },
    { tag: 'circle', attrs: { cx: 10.35, cy: 10.75, r: 1.65 } }
  ],
  plus: [
    { tag: 'line', attrs: { x1: 8, y1: 3.25, x2: 8, y2: 12.75 } },
    { tag: 'line', attrs: { x1: 3.25, y1: 8, x2: 12.75, y2: 8 } }
  ],
  send: [
    { tag: 'line', attrs: { x1: 8, y1: 12.5, x2: 8, y2: 3.75 } },
    { tag: 'path', attrs: { d: 'M4.35 7.15 8 3.5l3.65 3.65' } }
  ],
  'chevron-down': [
    { tag: 'path', attrs: { d: 'M4.25 6.25 8 10l3.75-3.75' } }
  ],
  'chevron-right': [
    { tag: 'path', attrs: { d: 'M6.25 4.25 10 8l-3.75 3.75' } }
  ],
  check: [
    { tag: 'path', attrs: { d: 'M3.25 8.35 6.35 11.4 12.75 4.75' } }
  ],
  search: [
    { tag: 'circle', attrs: { cx: 7.15, cy: 7.15, r: 4.4 } },
    { tag: 'line', attrs: { x1: 10.3, y1: 10.3, x2: 13.45, y2: 13.45 } }
  ],
  sidebar: [
    { tag: 'rect', attrs: { x: 2.25, y: 2.75, width: 11.5, height: 10.5, rx: 2.1 } },
    { tag: 'line', attrs: { x1: 6.15, y1: 2.75, x2: 6.15, y2: 13.25 } }
  ],
  revert: [
    { tag: 'path', attrs: { d: 'M3.25 6.45A5 5 0 1 1 4.25 11.3' } },
    { tag: 'path', attrs: { d: 'M3.25 3.35v3.1h3.1' } }
  ],
  thread: [
    { tag: 'line', attrs: { x1: 2.75, y1: 4.75, x2: 13.25, y2: 4.75 } },
    { tag: 'line', attrs: { x1: 2.75, y1: 8, x2: 11, y2: 8 } },
    { tag: 'line', attrs: { x1: 2.75, y1: 11.25, x2: 8.5, y2: 11.25 } }
  ],
  folder: [
    {
      tag: 'path',
      attrs: {
        d: 'M2.25 4.65c0-.86.69-1.55 1.55-1.55h2.55c.42 0 .82.17 1.11.47l.92.93h3.82c.86 0 1.55.69 1.55 1.55v5.3c0 .86-.69 1.55-1.55 1.55H3.8c-.86 0-1.55-.69-1.55-1.55V4.65Z'
      }
    }
  ],
  code: [
    { tag: 'path', attrs: { d: 'M5.25 4.85 2.25 8l3 3.15' } },
    { tag: 'path', attrs: { d: 'M10.75 4.85 13.75 8l-3 3.15' } },
    { tag: 'line', attrs: { x1: 9.15, y1: 3.65, x2: 6.85, y2: 12.35 } }
  ],
  'eye-off': [
    {
      tag: 'path',
      attrs: {
        d: 'M2.25 8s2.15-3.65 5.75-3.65S13.75 8 13.75 8s-2.15 3.65-5.75 3.65S2.25 8 2.25 8Z'
      }
    },
    { tag: 'line', attrs: { x1: 2.75, y1: 13.25, x2: 13.25, y2: 2.75 } }
  ],
  close: [
    { tag: 'line', attrs: { x1: 4.25, y1: 4.25, x2: 11.75, y2: 11.75 } },
    { tag: 'line', attrs: { x1: 11.75, y1: 4.25, x2: 4.25, y2: 11.75 } }
  ],
  copy: [
    { tag: 'rect', attrs: { x: 5.5, y: 5.5, width: 7.75, height: 7.75, rx: 1.65 } },
    {
      tag: 'path',
      attrs: {
        d: 'M3.9 10.5h-.1c-.86 0-1.55-.69-1.55-1.55V3.8c0-.86.69-1.55 1.55-1.55h5.15c.86 0 1.55.69 1.55 1.55v.1'
      }
    }
  ]
});

export const ICON_NAMES = Object.freeze(Object.keys(ICON_SPECS));

function makeSvgElement(tag, attrs) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    el.setAttribute(k, String(v));
  }
  return el;
}

/**
 * Creates a crisp 16x16 vector UI icon with uniform 1.38px optical stroke weight.
 * @param {string} name
 * @param {{ size?: number, className?: string, label?: string }} [opts]
 * @returns {SVGSVGElement}
 */
export function createIcon(name, { size = 16, className = 'at-icon', label } = {}) {
  const spec = Object.hasOwn(ICON_SPECS, name) ? ICON_SPECS[name] : ICON_SPECS.thread;
  const svg = makeSvgElement('svg', {
    class: className,
    width: size,
    height: size,
    viewBox: '0 0 16 16',
    fill: 'none',
    stroke: 'currentColor',
    'stroke-width': '1.38',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'aria-hidden': label ? 'false' : 'true',
    'data-icon': name
  });

  if (label) {
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', label);
  }

  for (const node of spec) {
    svg.appendChild(makeSvgElement(node.tag, node.attrs));
  }

  return svg;
}

/**
 * Creates the sculpted Antigravity Atelier logo mark:
 * An optically centered symmetrical rising catenary arch with subtly flared
 * terminals and a poised levitating core point — razor-sharp from 15px upwards.
 * @param {{ size?: number, className?: string }} [opts]
 * @returns {SVGSVGElement}
 */
export function createLogoMark({ size = 20, className = 'at-logo-svg' } = {}) {
  const svg = makeSvgElement('svg', {
    class: className,
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    'aria-hidden': 'true',
    'data-icon': 'antigravity-mark'
  });

  // Sculpted symmetrical rising arch with taut crown and softly flared terminals
  const arch = makeSvgElement('path', {
    d: 'M3.9 19.15C6.55 11.6 9.65 3.25 12 3.25s5.45 8.35 8.1 15.9c.28.8-.62 1.47-1.45 1-2.2-1.27-4.3-12.9-6.65-12.9s-4.45 11.63-6.65 12.9c-.83.47-1.73-.2-1.45-1Z',
    fill: 'currentColor'
  });

  // Poised levitation focal point suspended in the vault with subtle layered depth
  const core = makeSvgElement('circle', {
    cx: '12',
    cy: '15.85',
    r: '2.05',
    fill: 'var(--at-accent, currentColor)',
    'fill-opacity': '0.94'
  });

  svg.appendChild(arch);
  svg.appendChild(core);
  return svg;
}
