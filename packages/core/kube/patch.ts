// Paths into objects (JSONPath as kubectl writes it) and the three ways to change an object: strategic merge, JSON merge, JSON patch.
import { sameValue } from './world.ts';
import { Unsupported } from './sh.ts';

type Part = { key: string } | { at: number } | { all: true } | { slice: [number, number | undefined] } | { find: { path: Part[]; op: string; want: any } } | { deep: string };
export function parsePath(src: string): Part[] {
  const out: Part[] = []; let i = 0; const s = src.trim().replace(/^\$/, '');
  while (i < s.length) {
    if (s[i] === '.' && s[i + 1] === '.') { const m = /^\.\.([\w-]+)/.exec(s.slice(i)); if (!m) throw new Error('..'); out.push({ deep: m[1] }); i += m[0].length; continue; }
    if (s[i] === '[') {
      const end = closing(s, i), t = s.slice(i + 1, end).trim(); i = end + 1; let m;
      if (t === '*') out.push({ all: true }); else if (/^-?\d+$/.test(t)) out.push({ at: +t }); else if ((m = /^(-?\d*):(-?\d*)$/.exec(t))) out.push({ slice: [+(m[1] || 0), m[2] ? +m[2] : undefined] }); else if ((m = /^'(.*)'$|^"(.*)"$/.exec(t))) out.push({ key: m[1] ?? m[2] });
      else if ((m = /^\?\(\s*@(.*?)\s*(?:(==|!=|>=|<=|>|<)\s*(.+?))?\s*\)$/.exec(t))) out.push({ find: { path: parsePath(m[1]), op: m[2] ?? '', want: m[3] === undefined ? undefined : /^['"]/.test(m[3]) ? m[3].slice(1, -1) : m[3] === 'true' ? true : m[3] === 'false' ? false : +m[3] } }); else throw new Error(t);
      continue;
    }
    const m = /^\.?((?:\\.|[^.[\]\\\s])+)/.exec(s.slice(i)); if (!m) { if (s[i] === '.' && i === s.length - 1) break; throw new Error(s.slice(i)); } out.push(m[1] === '*' ? { all: true } : { key: m[1].replace(/\\(.)/g, '$1') }); i += m[0].length;
  }
  return out;
}
function closing(s: string, i: number) { let q = ''; for (let j = i + 1; j < s.length; j++) { if (q) { if (s[j] === q) q = ''; } else if (s[j] === '"' || s[j] === "'") q = s[j]; else if (s[j] === ']') return j; } throw new Error(s); }
export function pick(o: any, path: Part[]): any[] {
  let now = [o]; const deep = (x: any, k: string): any[] => (x && typeof x === 'object' ? [...(!Array.isArray(x) && k in x ? [x[k]] : []), ...Object.values(x).flatMap((y) => deep(y, k))] : []);
  for (const p of path) now = now.flatMap((x) => {
    if (x === null || x === undefined) return []; if ('key' in p) return x[p.key] === undefined ? [] : [x[p.key]]; if ('deep' in p) return deep(x, p.deep); if ('all' in p) return typeof x === 'object' ? Object.values(x) : []; if (!Array.isArray(x)) return [];
    if ('at' in p) { const v = x.at(p.at); return v === undefined ? [] : [v]; } if ('slice' in p) return x.slice(p.slice[0], p.slice[1]); const { path: q, op, want } = p.find;
    return x.filter((y) => { const v = pick(y, q)[0]; return op === '' ? v !== undefined : op === '==' ? v === want || String(v) === String(want) : op === '!=' ? String(v) !== String(want) : op === '>' ? v > want : op === '<' ? v < want : op === '>=' ? v >= want : v <= want; });
  });
  return now;
}
const print = (v: any) => (v !== null && typeof v === 'object' ? JSON.stringify(v) : String(v));
/** `{range .items[*]}{.metadata.name}{"\n"}{end}` */
export function jsonpath(tmpl: string, o: any): string {
  const t = tmpl.includes('{') ? tmpl : `{${tmpl}}`, parts: { text?: string; code?: string }[] = []; let i = 0;
  while (i < t.length) { if (t[i] !== '{') { const j = t.indexOf('{', i); parts.push({ text: t.slice(i, j < 0 ? undefined : j) }); i = j < 0 ? t.length : j; continue; } let q = '', j = i + 1; for (; j < t.length && (q || t[j] !== '}'); j++) if (q) { if (t[j] === '\\') j++; else if (t[j] === q) q = ''; } else if (t[j] === '"' || t[j] === "'") q = t[j]; if (t[j] !== '}') throw new Error('unclosed action'); parts.push({ code: t.slice(i + 1, j).trim() }); i = j + 1; }
  const run = (from: number, to: number, cur: any): string => { let out = ''; for (let n = from; n < to; n++) { const { text, code } = parts[n]; if (text !== undefined) { out += text; continue; } if (code === 'end') continue; if (code!.startsWith('range ')) { let d = 1, e = n + 1; for (; e < to; e++) { if (parts[e].code?.startsWith('range ')) d++; if (parts[e].code === 'end' && --d === 0) break; } if (e >= to) throw new Error('unexpected EOF, expected {end}'); for (const x of pick(cur, parsePath(code!.slice(6)))) out += run(n + 1, e, x); n = e; continue; } if (/^["']/.test(code!)) { out += code!.slice(1, -1).replace(/\\n/g, '\n').replace(/\\t/g, '\t'); continue; } out += pick(cur, parsePath(code!.replace(/^@/, ''))).map(print).join(' '); } return out; };
  return run(0, parts.length, o);
}

// ── merges
/** Lists that kubectl merges item by item, and the field that names an item. All other lists are replaced whole. */
const keyOf = (field: string, items: any[], kind: string): string | null => {
  if (['containers', 'initContainers', 'env', 'volumes', 'imagePullSecrets', 'ephemeralContainers', 'secrets'].includes(field)) return 'name'; if (field === 'volumeMounts') return 'mountPath'; if (field === 'topologySpreadConstraints') return 'topologyKey'; if (field === 'hostAliases') return 'ip';
  if (field === 'ports') return items.some((x) => x?.containerPort !== undefined) ? 'containerPort' : kind === 'Service' ? 'port' : null; return field === 'ownerReferences' ? 'uid' : null;
};
const isMap = (x: any) => x !== null && typeof x === 'object' && !Array.isArray(x);
/** What the object becomes when `next` is laid on `live`; what `last` had and `next` has no more goes away. */
export function merge(live: any, next: any, last: any, kind: string, lists = true): any {
  const out = isMap(live) ? structuredClone(live) : {}; if (next.$patch === 'replace') { const { $patch: _p, ...rest } = next; return structuredClone(rest); }
  for (const k of Object.keys(isMap(last) ? last : {})) if (next[k] === undefined) delete out[k];
  for (const [k, v] of Object.entries(next) as [string, any][]) {
    if (v === null) { delete out[k]; continue; } if (isMap(v)) { out[k] = merge(out[k], v, last?.[k], kind, lists); continue; } if (!Array.isArray(v)) { out[k] = v; continue; }
    const key = lists ? keyOf(k, [...v, ...(Array.isArray(out[k]) ? out[k] : [])], kind) : null; if (!key || !Array.isArray(out[k])) { out[k] = structuredClone(v.filter((x) => x?.$patch !== 'delete')); continue; }
    const old: any[] = out[k], before: any[] = last?.[k] ?? [], gone = (x: any) => v.some((y) => y.$patch === 'delete' && y[key] === x[key]) || (before.some((y) => y[key] === x[key]) && !v.some((y) => y[key] === x[key]));
    const kept = old.filter((x) => !gone(x)).map((x) => { const y = v.find((z) => z[key] === x[key]); return y ? merge(x, y, before.find((z) => z[key] === x[key]), kind, lists) : x; }), added = v.filter((x) => x.$patch !== 'delete' && !old.some((y) => y[key] === x[key]));
    // the order of the file wins for the items that the file names
    const all = [...kept, ...structuredClone(added)]; out[k] = [...v.map((x) => all.find((y) => y[key] === x[key])).filter(Boolean), ...all.filter((x) => !v.some((y) => y[key] === x[key]))]; if (!last && !added.length) out[k] = kept;
  }
  return out;
}
/** Names that lead out of an object, to what all objects of the page share. */
export const OUTSIDE = new Set(['__proto__', 'constructor', 'prototype']);
/** Only what the object itself holds: a function that every object of the page shares can also be reached by name, and changed. */
const own = (o: any, k: string) => (o !== null && typeof o === 'object' && Object.hasOwn(o, k) ? o[k] : undefined);
export function jsonPatch(o: any, ops: any[]): any {
  let doc = structuredClone(o);
  for (const p of ops) {
    const keys = String(p.path).split('/').slice(1).map((k) => k.replace(/~1/g, '/').replace(/~0/g, '~')), last = keys.pop()!; if (OUTSIDE.has(last) || keys.some((k) => OUTSIDE.has(k))) throw new Error('the server rejected our request due to an error in our request'); let at = doc; for (const k of keys) { at = own(at, k); if (at === undefined || at === null || typeof at !== 'object') throw new Error(`the server rejected our request due to an error in our request`); }
    if (p.op === 'add') { if (Array.isArray(at)) at.splice(last === '-' ? at.length : +last, 0, p.value); else at[last] = p.value; } else if (p.op === 'replace' || p.op === 'remove') { if (own(at, last) === undefined) throw new Error('the server rejected our request due to an error in our request'); if (p.op === 'replace') at[last] = p.value; else if (Array.isArray(at)) at.splice(+last, 1); else delete at[last]; } else if (p.op === 'test') { if (!sameValue(own(at, last), p.value)) throw new Error('the server rejected our request due to an error in our request'); } else throw new Unsupported(`JSON patch의 op "${p.op}"`);
  }
  return doc;
}
