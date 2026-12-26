// The part of Go templates that Helm charts of the lessons use. Anything else is refused by name.
import YAML from 'yaml';
import { b64, hash } from './world.ts';
import { Unsupported } from './sh.ts';

type Node = { t: 'text'; v: string } | { t: 'out'; e: string } | { t: 'set'; name: string; e: string } | { t: 'if' | 'with'; arms: { e: string | null; body: Node[] }[] } | { t: 'range'; k?: string; v?: string; e: string; body: Node[]; other: Node[] };
export class TemplateError extends Error {}
function tokens(src: string) { const out: { text?: string; code?: string }[] = []; let i = 0, trim = false; while (i < src.length) { const a = src.indexOf('{{', i); let text = src.slice(i, a < 0 ? undefined : a); if (trim) text = text.replace(/^\s+/, ''); if (a < 0) { out.push({ text }); break; } const left = src[a + 2] === '-' && /\s/.test(src[a + 3]); if (left) text = text.replace(/\s+$/, ''); out.push({ text }); const b = src.indexOf('}}', a); if (b < 0) throw new TemplateError('unclosed action'); trim = src[b - 1] === '-' && /\s/.test(src[b - 2]); out.push({ code: src.slice(a + (left ? 3 : 2), b - (trim ? 1 : 0)).trim() }); i = b + 2; if (i >= src.length) break; } return out; }
function tree(src: string, defs: Map<string, Node[]>): Node[] {
  const l = tokens(src); let i = 0;
  const block = (): { body: Node[]; end: string } => {
    const body: Node[] = [];
    for (; i < l.length; ) {
      const { text, code } = l[i++]; if (text !== undefined) { if (text) body.push({ t: 'text', v: text }); continue; } const c = code!; if (c.startsWith('/*')) continue; if (c === 'end' || c === 'else' || c.startsWith('else if ')) return { body, end: c };
      let m; if ((m = /^(if|with)\s+([\s\S]+)$/.exec(c))) { const arms: { e: string | null; body: Node[] }[] = []; let e: string | null = m[2]; for (;;) { const r = block(); arms.push({ e, body: r.body }); if (r.end === 'end') break; e = r.end === 'else' ? null : r.end.slice(8); } body.push({ t: m[1] as 'if', arms }); }
      else if ((m = /^range\s+(?:(\$\w*)\s*(?:,\s*(\$\w*)\s*)?:=\s*)?([\s\S]+)$/.exec(c))) { const r = block(), other = r.end === 'else' ? block().body : []; body.push({ t: 'range', ...(m[2] ? { k: m[1], v: m[2] } : m[1] ? { v: m[1] } : {}), e: m[3], body: r.body, other }); }
      else if ((m = /^define\s+"([^"]+)"$/.exec(c))) defs.set(m[1], block().body); else if ((m = /^(\$\w+)\s*:?=\s*([\s\S]+)$/.exec(c))) body.push({ t: 'set', name: m[1], e: m[2] }); else if ((m = /^template\s+([\s\S]+)$/.exec(c))) body.push({ t: 'out', e: `include ${m[1]}` }); else if (/^(block|break|continue)\b/.test(c)) throw new Unsupported(`템플릿의 ${c.split(' ')[0]}`); else body.push({ t: 'out', e: c });
    }
    return { body, end: '' };
  };
  const r = block(); if (r.end) throw new TemplateError(`unexpected {{${r.end}}}`); return r.body;
}
const truth = (v: any) => !(v === undefined || v === null || v === false || v === 0 || v === '' || (typeof v === 'object' && !Object.keys(v).length));
const text = (v: any) => (v === undefined || v === null ? '' : typeof v === 'object' ? (Array.isArray(v) ? `[${v.join(' ')}]` : `map[${Object.entries(v).map(([a, b]) => `${a}:${b}`).join(' ')}]`) : String(v));
const yaml = (v: any) => YAML.stringify(v ?? null, { lineWidth: 0 }).replace(/\n$/, '');
const pad = (n: number, s: string) => { if (n > 1000) throw new TemplateError('[연습장] 들여쓰기는 1000칸까지'); return s.split('\n').map((x) => ' '.repeat(n) + x).join('\n'); };
export function render(files: Record<string, string>, root: any): Record<string, string> {
  const defs = new Map<string, Node[]>(), trees = Object.entries(files).map(([f, t]) => { try { return [f, tree(t, defs)] as const; } catch (e: any) { if (e instanceof Unsupported) throw e; throw new TemplateError(`parse error at (${f}): ${e.message}`); } });
  type Scope = { dot: any; vars: Map<string, any> };
  // one count for the whole chart: a template may call others that call others
  let steps = 0, size = 0; const spend = (n: number) => { if ((steps += n) > 20_000) throw new TemplateError('[연습장] 템플릿의 반복이 너무 많습니다 (2만 번까지)'); }, keep = (s: string) => { if ((size += s.length) > 5e6 || s.length > 1e6) throw new TemplateError('[연습장] 템플릿의 결과가 너무 깁니다'); return s; };
  const F: Record<string, (...a: any[]) => any> = {
    default: (d, v) => (truth(v) ? v : d), quote: (...a) => a.map((v) => JSON.stringify(text(v))).join(' '), squote: (v) => `'${text(v)}'`, upper: (v) => text(v).toUpperCase(), lower: (v) => text(v).toLowerCase(), trunc: (n, v) => (n < 0 ? text(v).slice(n) : text(v).slice(0, n)), trimSuffix: (x, v) => (x && text(v).endsWith(x) ? text(v).slice(0, -x.length) : text(v)), trimPrefix: (x, v) => (text(v).startsWith(x) ? text(v).slice(x.length) : text(v)), trim: (v) => text(v).trim(), toYaml: yaml, toJson: (v) => JSON.stringify(v), indent: (n, v) => pad(n, text(v)), nindent: (n, v) => `\n${pad(n, text(v))}`,
    eq: (a, ...b) => b.some((x) => x === a), ne: (a, b) => a !== b, gt: (a, b) => a > b, ge: (a, b) => a >= b, lt: (a, b) => a < b, le: (a, b) => a <= b, not: (v) => !truth(v), and: (...a) => a.find((v) => !truth(v)) ?? a.at(-1), or: (...a) => a.find(truth) ?? a.at(-1), printf: (f, ...a) => { let i = 0; return String(f).replace(/%[svdq]/g, (m) => (m === '%q' ? JSON.stringify(text(a[i++])) : text(a[i++]))); }, required: (m, v) => { if (v === undefined || v === null || v === '') throw new TemplateError(m); return v; }, fail: (m) => { throw new TemplateError(m); },
    b64enc: (v) => b64(text(v)), replace: (a, b, v) => text(v).replaceAll(a, b), contains: (a, v) => text(v).includes(a), empty: (v) => !truth(v), coalesce: (...a) => a.find(truth), ternary: (a, b, v) => (v ? a : b), toString: text, int: (v) => parseInt(v) || 0, add: (...a) => a.reduce((x, y) => x + +y, 0), sub: (a, b) => a - b, mul: (...a) => a.reduce((x, y) => x * +y, 1), list: (...a) => a, dict: (...a) => Object.fromEntries(Array.from({ length: a.length / 2 }, (_, i) => [a[2 * i], a[2 * i + 1]])), hasKey: (o, k) => k in (o ?? {}), get: (o, k) => o?.[k] ?? '', index: (o, ...k) => k.reduce((x, y) => x?.[y], o), len: (v) => (typeof v === 'object' ? Object.keys(v ?? {}).length : text(v).length), sha256sum: (v) => `${hash(v)}${hash([v])}`, join: (s, v) => (v ?? []).join(s), kindIs: (k, v) => ({ map: v && typeof v === 'object' && !Array.isArray(v), slice: Array.isArray(v), string: typeof v === 'string', bool: typeof v === 'boolean' } as any)[k] ?? false,
  };
  const value = (src: string, sc: Scope): any => {
    const tk = src.match(/"(?:\\.|[^"\\])*"|`[^`]*`|\(|\)|\||-?\d+(?:\.\d+)?(?![\w.])|[^\s()|]+/g) ?? []; let p = 0;
    const path = (v: any, ks: string[], all: string) => ks.reduce((x, k) => { if (x === undefined || x === null) throw new TemplateError(`nil pointer evaluating interface {}.${k} (${all})`); return x[k]; }, v);
    const term = (): any => { const t = tk[p++]; if (t === '(') { const v = pipe(); p++; const more = tk[p]; if (more?.startsWith('.') && more.length > 1) { p++; return path(v, more.slice(1).split('.'), src); } return v; } if (t[0] === '"') return JSON.parse(t); if (t[0] === '`') return t.slice(1, -1); if (/^-?\d/.test(t)) return +t; if (t === 'true' || t === 'false') return t === 'true'; if (t === 'nil') return null; if (t === '.') return sc.dot; if (t[0] === '.') return path(sc.dot, t.slice(1).split('.'), t); if (t[0] === '$') { const [n, ...ks] = t.split('.'); if (n !== '$' && !sc.vars.has(n)) throw new TemplateError(`undefined variable "${n}"`); return path(n === '$' ? root : sc.vars.get(n), ks, t); } return call(t, []); };
    const call = (n: string, a: any[]) => { if (n === 'include') { const d = defs.get(a[0]); if (!d) throw new TemplateError(`no template "${a[0]}" associated with template`); return run(d, { dot: a[1], vars: new Map() }); } if (n === 'tpl') return run(tree(a[0], defs), { dot: a[1], vars: new Map() }); if (!F[n]) throw new Unsupported(`템플릿 함수 ${n}`); return F[n](...a); };
    const command = (extra: any[]): any => { const t = tk[p]; if (/^[a-zA-Z]\w*$/.test(t) && !['true', 'false', 'nil'].includes(t)) { p++; const a: any[] = []; while (p < tk.length && tk[p] !== '|' && tk[p] !== ')') a.push(term()); return call(t, [...a, ...extra]); } return term(); };
    const pipe = (): any => { let v = command([]); while (tk[p] === '|') { p++; v = command([v]); } return v; };
    return pipe();
  };
  const run = (body: Node[], sc: Scope): string => keep(body.map((n): string => {
    spend(1); switch (n.t) {
      case 'text': return n.v; case 'out': return text(value(n.e, sc)); case 'set': sc.vars.set(n.name, value(n.e, sc)); return '';
      case 'if': case 'with': for (const a of n.arms) { const v = a.e === null ? true : value(a.e, sc); if (truth(v)) return run(a.body, n.t === 'with' && a.e !== null ? { ...sc, dot: v } : sc); } return '';
      case 'range': { const v = value(n.e, sc), l: [any, any][] = Array.isArray(v) ? v.map((x, i) => [i, x]) : typeof v === 'number' ? (spend(Math.max(0, v)), Array.from({ length: Math.max(0, v) }, (_, i) => [i, i] as [any, any])) : Object.keys(v ?? {}).sort().map((k) => [k, v[k]]); if (!l.length) return run(n.other, sc); return l.map(([k, x]) => { const vars = new Map(sc.vars); if (n.k) vars.set(n.k, k); if (n.v) vars.set(n.v, x); return run(n.body, { dot: x, vars }); }).join(''); }
    }
  }).join(''));
  return Object.fromEntries(trees.filter(([f]) => !/(^|\/)_|NOTES\.txt$/.test(f) || f.endsWith('NOTES.txt')).map(([f, t]) => { try { return [f, run(t, { dot: root, vars: new Map() })]; } catch (e: any) { if (e instanceof Unsupported) throw e; throw new TemplateError(`template: ${f}: ${e.message}`); } }));
}
