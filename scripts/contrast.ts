// WCAG contrast of KAC's own colour pairs in all eight looks (4 designs × light/dark): text 4.5:1, large signs and UI 3:1.
// The colours are read from the style sheets as the browser would resolve them. Usage: node scripts/contrast.ts
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const web = resolve(import.meta.dirname, '../apps/web'); const css = (f: string) => readFileSync(resolve(web, f), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
const FILES = ['public/hn/dist/hn-foundation.css', 'src/kac.brand.css', 'src/styles.css', 'public/hn/dist/skins/arena.css', 'public/hn/dist/skins/dense.css'].map(css);
export const LOOKS = ['ember', 'classic', 'arena', 'dense'].flatMap((d) => ['light', 'dark'].map((theme) => ({ name: `${d} ${theme}`, design: d === 'arena' ? 'ember' : d === 'dense' ? 'classic' : d, skin: ['arena', 'dense'].includes(d) ? d : '', theme })));

/** Custom properties of <html> in one look. Rules inside @supports and @media are left out: they refine shapes, not these colours. */
export function tokens(look: (typeof LOOKS)[number]): (name: string) => string {
  const set = new Map<string, { v: string; w: number }>();
  FILES.forEach((text) => {
    let depth = 0, from = 0, sel = '';
    for (let i = 0; i < text.length; i++) {
      if (text[i] === '{') { if (!depth++) { sel = text.slice(from, i).trim(); from = i + 1; } } else if (text[i] === '}') {
        if (!--depth) {
          if (!sel.startsWith('@')) for (const one of sel.split(',').map((x) => x.trim())) {
            const attrs = [...one.matchAll(/\[data-(\w+)(?:=["']?([\w-]+)["']?)?\]/g)]; if (!/^(:root)?(\[data-[^\]]+\])*$/.test(one) || !one) continue;
            if (!attrs.every(([, k, v]) => { const have = (look as any)[k]; return have && (!v || v === have); })) continue;
            const w = attrs.length + +one.startsWith(':root');
            for (const [, k, v] of text.slice(from, i).split('{')[0].matchAll(/(--[\w-]+)\s*:\s*([^;]+)/g)) { const was = set.get(k); if (!was || w >= was.w) set.set(k, { v: v.trim(), w }); }
          }
          from = i + 1;
        }
      } else if (text[i] === ';' && !depth) from = i + 1;
    }
  });
  const get = (name: string): string => { const v = set.get(name)?.v; if (!v) throw new Error(`${name} is not set in ${look.name}`); const m = /^var\((--[\w-]+)\)$/.exec(v); return m ? get(m[1]) : v; };
  return get;
}
const lum = (hex: string) => { const h = hex.replace('#', ''); const c = (h.length === 3 ? [...h].map((x) => x + x) : h.match(/../g)!).slice(0, 3).map((x) => parseInt(x, 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
export const ratio = (a: string, b: string) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };

export const PAIRS: [name: string, fg: string, bg: string, min: number][] = [
  ...['--surface', '--bg', '--surface-2'].flatMap((bg) => (['--text', '--text-2', '--muted', '--accent-text'] as const).map((fg) => [`${fg.slice(2)} on ${bg.slice(2)}`, fg, bg, 4.5] as [string, string, string, number])),
  ...(['ok', 'warn', 'err', 'info'] as const).flatMap((t) => [[`${t} on surface`, `--${t}`, '--surface', 4.5], [`${t} badge`, `--${t}`, `--${t}-bg`, 4.5]] as [string, string, string, number][]),
  ['idle badge', '--idle', '--idle-bg', 4.5], ['selected text', '--accent-text', '--primary-soft', 4.5], ['primary button', '--hn-on-primary', '--primary', 4.5], ['primary button, hover', '--hn-on-primary', '--hn-primary-hover', 4.5],
  ['map: labels on the ground', '--text-2', '--hn-bg-muted', 4.5], ['map: tip', '--hn-slab-text', '--hn-slab', 4.5], ['terminal text', '--code-text', '--code-bg', 4.5],
  ['focus ring on surface', '--suite', '--surface', 3], ['focus ring on page', '--suite', '--bg', 3], ['selected edge on the map', '--suite', '--hn-bg-muted', 3],
];
if (import.meta.main) {
  let bad = 0, n = 0;
  for (const look of LOOKS) { const get = tokens(look); for (const [name, fg, bg, min] of PAIRS) { n++; const [a, b] = [get(fg), get(bg)], r = ratio(a, b); if (r < min) { bad++; console.log(`✗ ${r.toFixed(2)} < ${min}  ${look.name}: ${name}  ${a} on ${b}`); } } }
  console.log(bad ? `${bad} of ${n} pairs too weak` : `✓ ${n} colour pairs in ${LOOKS.length} looks`); process.exit(bad ? 1 : 0);
}
