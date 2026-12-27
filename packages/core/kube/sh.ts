// A small shell for the practice terminal and for the scripts inside containers: words, quotes, $VAR, $(command), pipes, > >> <, && || ;, while/until/for/if.
// A script is compiled to a flat list, so a container can stop at `sleep` and go on in a later tick, and its place can be saved with the lesson.
// What it does not know is said (Unsupported), never silently skipped.
export class Unsupported extends Error {}

// ── patterns that somebody typed
/** Repeats that hold repeats try every way to share the text between them: thirty letters are enough to stop the page, and a Pod that prints them stops it again after each reload.
 *  Returns how much a pattern repeats and chooses; more than `MOST`, or a repeat without end around another one, is not run. */
const MOST = 12;
/** A group that can be repeated without that danger: words that begin differently, or one repeat with a mark at its side that it cannot take itself: `(Error|Fail)`, `(-[a-z0-9]+)`, `([0-9]+\.)`. */
const MARK = String.raw`(\\[.\-/]|[-/:,;=_ @])`, SOME = String.raw`(\[\^?[^\]\\]+\]|\\[dw]|[A-Za-z0-9])(?:[*+]|\{\d+(?:,\d*)?\})`;
function harmless(body: string): boolean {
  const words = body.split('|'); if (words.every((x) => /^[\w-]+$/.test(x))) return new Set(words.map((x) => x[0].toLowerCase())).size === words.length;
  const m = new RegExp(`^${MARK}${SOME}$`).exec(body), n = new RegExp(`^${SOME}${MARK}$`).exec(body), [mark, set] = m ? [m[1], m[2]] : n ? [n[2], n[1]] : ['', '']; return !!mark && !new RegExp(set, 'i').test(mark.at(-1)!);
}
function weight(src: string): number {
  type Group = { n: number; choice: boolean; from: number; ok?: boolean }; const none = (): Group => ({ n: 0, choice: false, from: 0 }), open: Group[] = [none()]; let last = none();
  for (let i = 0; i < src.length; i++) {
    const c = src[i], top = open.at(-1)!; const m = /^(?:[*+?]|\{(\d+)(,?)(\d*)\})\??/.exec(src.slice(i, i + 24));
    if (m && i > 0 && src[i - 1] !== '(') { const max = m[1] === undefined ? (c === '?' ? 1 : Infinity) : m[2] && !m[3] ? Infinity : +(m[3] || m[1]), inside = last.n; if (inside && max > 1) { if (max === Infinity && !last.ok) return Infinity; top.n += max === Infinity ? 1 : inside * max; } else top.n += m[2] === '' ? 0 : 1; last = none(); i += m[0].length - 1; continue; }
    if (c === '\\') { i++; last = none(); continue; }
    if (c === '[') { i++; while (i < src.length && src[i] !== ']') i += src[i] === '\\' ? 2 : 1; last = none(); continue; }
    if (c === '(') { open.push({ n: 0, choice: false, from: i + 1 }); if (src[i + 1] === '?') i += 2; continue; }
    if (c === ')' && open.length > 1) { last = open.pop()!; last.ok = harmless(src.slice(last.from, i)); last.n += +last.choice; open.at(-1)!.n += last.n; continue; }
    if (c === '|') top.choice = true; last = none();
  }
  return open.reduce((n, g) => n + g.n, 0);
}
/** The pattern, and a check to call with each text before it is used there: longer and longer beginnings are tried, so a slow one shows while it is still quick. */
export function pattern(src: string, flags = ''): { re: RegExp; ready: (text: string) => string } {
  const re = new RegExp(src, flags), probe = new RegExp(src, flags.replace('g', '')); const no = (): never => { throw new Unsupported('너무 오래 걸릴 수 있는 패턴 (반복 안의 반복)'); };
  const repeats = weight(src), began = performance.now(); if (src.length > 1000 || repeats > MOST) no();
  return { re, ready: (text) => { if (text.length > 200_000) throw new Unsupported('20만 자보다 긴 줄에서 찾기'); const slow = (n: number) => { const t = performance.now(); probe.test(text.slice(0, n)); return performance.now() - t > 40; }; if (repeats) for (let n = 8; n < text.length; n = Math.ceil(n * 1.25)) if (slow(n) && slow(n)) no(); if (performance.now() - began > 2000) no(); return text; } };
}

type Part = { t: 'lit' | 'var' | 'sub'; v: string; q: boolean };
type Word = Part[];
type Tok = { w: Word } | { o: string };
export type Command = { words: Word[]; out?: { to: Word; add: boolean }; err?: 'out' | 'drop'; in?: Word; here?: { text: string; raw: boolean } };
export type Step = { op: 'run'; cmds: Command[] } | { op: 'j'; to: number } | { op: 'jz'; to: number } | { op: 'jnz'; to: number } | { op: 'not' } | { op: 'for'; name: string; words: Word[]; id: number; end: number };
export type Place = { ip: number; rc: number; wake: number; vars: Record<string, string>; loops: Record<string, string[]>; hang?: boolean };

const plain = (w: Word) => (w.every((p) => p.t === 'lit' && !p.q) ? w.map((p) => p.v).join('') : null);
function lex(src: string): Tok[] {
  const out: Tok[] = []; let i = 0, cur: Word | null = null; const heres: { cmdAt: number; tag: string; raw: boolean; strip: boolean }[] = [];
  const end = () => { if (cur) out.push({ w: cur }); cur = null; }; const add = (p: Part) => { cur ??= []; cur.push(p); };
  const dollar = (q: boolean) => { // at '$'
    if (src[i + 1] === '(') { let d = 1, j = i + 2; while (j < src.length && d) { if (src[j] === '(') d++; else if (src[j] === ')') d--; j++; } if (d) throw new Unsupported('닫는 괄호 )가 없습니다'); add({ t: 'sub', v: src.slice(i + 2, j - 1), q }); i = j; return; }
    const m = /^\$(?:\{([A-Za-z_]\w*)\}|([A-Za-z_]\w*|[?0-9@#]))/.exec(src.slice(i)); if (!m) { add({ t: 'lit', v: '$', q }); i++; return; }
    add({ t: 'var', v: m[1] ?? m[2], q }); i += m[0].length;
  };
  while (i < src.length) {
    const c = src[i];
    if (c === '\\' && src[i + 1] === '\n') { i += 2; continue; }
    if (c === '\n') { end(); out.push({ o: ';' }); i++;
      for (const h of heres.splice(0)) { const lines: string[] = []; for (;;) { const e = src.indexOf('\n', i), l = src.slice(i, e < 0 ? src.length : e); const t = h.strip ? l.replace(/^\t+/, '') : l; i = e < 0 ? src.length : e + 1; if (t === h.tag) break; if (e < 0 && !l) throw new Unsupported(`${h.tag} 줄로 끝나지 않았습니다 (heredoc)`); lines.push(t); if (e < 0) throw new Unsupported(`${h.tag} 줄로 끝나지 않았습니다 (heredoc)`); } (out[h.cmdAt] as any).here = { text: lines.join('\n') + '\n', raw: h.raw }; }
      continue; }
    if (/\s/.test(c)) { end(); i++; continue; }
    if (c === '#' && !cur) { while (i < src.length && src[i] !== '\n') i++; continue; }
    const op = /^(?:2>&1|2>\/dev\/null|&>\/dev\/null|>\/dev\/null|<<-?|&&|\|\||>>|[;|&<>()])/.exec(src.slice(i))?.[0];
    if (op && !(op.startsWith('2>') && cur)) {
      end(); i += op.length;
      if (op.startsWith('<<')) { const m = /^\s*(['"]?)([A-Za-z_]\w*)\1/.exec(src.slice(i)); if (!m) throw new Unsupported('heredoc 표시(예: EOF)가 필요합니다'); i += m[0].length; out.push({ o: '<<' }); heres.push({ cmdAt: out.length - 1, tag: m[2], raw: !!m[1], strip: op === '<<-' }); continue; }
      if (op === '(' || op === ')') throw new Unsupported('괄호로 묶은 명령은 연습장이 지원하지 않습니다');
      out.push({ o: op }); continue;
    }
    if (c === "'") { const j = src.indexOf("'", i + 1); if (j < 0) throw new Unsupported("닫는 따옴표 '가 없습니다"); add({ t: 'lit', v: src.slice(i + 1, j), q: true }); i = j + 1; continue; }
    if (c === '"') { i++; add({ t: 'lit', v: '', q: true }); while (src[i] !== '"') { if (i >= src.length) throw new Unsupported('닫는 따옴표 "가 없습니다'); if (src[i] === '$') { dollar(true); continue; } if (src[i] === '\\' && /["\\$`]/.test(src[i + 1] ?? '')) i++; add({ t: 'lit', v: src[i], q: true }); i++; } i++; continue; }
    if (c === '$') { dollar(false); continue; }
    if (c === '`') { const j = src.indexOf('`', i + 1); if (j < 0) throw new Unsupported('닫는 `가 없습니다'); add({ t: 'sub', v: src.slice(i + 1, j), q: false }); i = j + 1; continue; }
    if (c === '\\') { add({ t: 'lit', v: src[i + 1] ?? '', q: true }); i += 2; continue; }
    add({ t: 'lit', v: c, q: false }); i++;
  }
  end(); if (heres.length) throw new Unsupported(`${heres[0].tag} 줄로 끝나지 않았습니다 (heredoc)`); return out;
}

const memo = new Map<string, Step[]>();
export function compile(src: string): Step[] {
  const known = memo.get(src); if (known) return known;
  const toks = lex(src), steps: Step[] = []; let i = 0, loops = 0;
  const op = () => { const t = toks[i]; return t && 'o' in t ? t.o : null; };
  const word = () => { const t = toks[i]; return t && 'w' in t ? plain(t.w) : null; };
  const skip = () => { while (op() === ';') i++; };
  const need = (w: string) => { skip(); if (word() !== w) throw new Unsupported(`"${w}"가 필요한 자리입니다`); i++; };
  const pipeline = () => {
    if (word() === '!') { i++; pipeline(); steps.push({ op: 'not' }); return; }
    const w = word();
    if (w === 'while' || w === 'until') { i++; const top = steps.length; list(['do']); need('do'); const j = steps.push({ op: w === 'while' ? 'jnz' : 'jz', to: 0 }) - 1; list(['done']); need('done'); steps.push({ op: 'j', to: top }); (steps[j] as any).to = steps.length; return; }
    if (w === 'if') { i++; const ends: number[] = []; for (;;) { list(['then']); need('then'); const j = steps.push({ op: 'jnz', to: 0 }) - 1; list(['elif', 'else', 'fi']); ends.push(steps.push({ op: 'j', to: 0 }) - 1); (steps[j] as any).to = steps.length; skip(); if (word() === 'elif') { i++; continue; } if (word() === 'else') { i++; list(['fi']); } need('fi'); break; } for (const e of ends) (steps[e] as any).to = steps.length; return; }
    if (w === 'for') { i++; const name = word(); i++; if (!name || word() !== 'in') throw new Unsupported('for 이름 in 값… 의 모양이어야 합니다'); i++; const words: Word[] = []; while (toks[i] && 'w' in toks[i]) words.push((toks[i++] as any).w); need('do'); const at = steps.push({ op: 'for', name, words, id: loops++, end: 0 }) - 1; list(['done']); need('done'); steps.push({ op: 'j', to: at }); (steps[at] as any).end = steps.length; return; }
    const cmds: Command[] = [];
    for (;;) {
      const c: Command = { words: [] };
      for (; toks[i]; i++) {
        const t = toks[i]; if ('w' in t) { c.words.push(t.w); continue; }
        if (t.o === '2>&1') c.err = 'out'; else if (t.o === '2>/dev/null') c.err = 'drop'; else if (t.o === '>/dev/null') c.out = { to: [{ t: 'lit', v: '/dev/null', q: true }], add: false }; else if (t.o === '&>/dev/null') { c.err = 'out'; c.out = { to: [{ t: 'lit', v: '/dev/null', q: true }], add: false }; }
        else if (t.o === '>' || t.o === '>>' || t.o === '<') { const n = toks[++i]; if (!n || !('w' in n)) throw new Unsupported(`${t.o} 뒤에 파일 이름이 필요합니다`); if (t.o === '<') c.in = n.w; else c.out = { to: n.w, add: t.o === '>>' }; }
        else if (t.o === '<<') c.here = (t as any).here; else break;
      }
      if (!c.words.length) throw new Unsupported('명령이 비어 있습니다'); cmds.push(c); if (op() !== '|') break; i++;
    }
    if (op() === '&') throw new Unsupported('&(뒤에서 실행)는 연습장이 지원하지 않습니다');
    steps.push({ op: 'run', cmds });
  };
  const andOr = () => { pipeline(); while (op() === '&&' || op() === '||') { const j = steps.push({ op: op() === '&&' ? 'jnz' : 'jz', to: 0 }) - 1; i++; skip(); pipeline(); (steps[j] as any).to = steps.length; } };
  const list = (stop: string[]) => { for (;;) { skip(); if (!toks[i]) { if (stop.length) throw new Unsupported(`"${stop[0]}"가 없습니다`); return; } const w = word(); if (w && stop.includes(w)) return; if (w && ['do', 'done', 'then', 'fi', 'else'].includes(w)) throw new Unsupported(`"${w}"가 올 자리가 아닙니다`); andOr(); if (toks[i] && op() !== ';') throw new Unsupported('명령을 읽지 못했습니다'); } };
  list([]); if (memo.size > 300) memo.clear(); memo.set(src, steps); return steps;
}

export type Result = { rc: number; out?: string; err?: string; sleep?: number; hang?: boolean; exit?: boolean; edit?: Doc };
/** A text that the terminal opens in the editor (vi, kubectl edit). */
export type Doc = { path: string; text: string };
export type Env = {
  /** the tools of a small image word their complaints in their own way */ busybox?: boolean;
  env: Record<string, string>;
  run: (argv: string[], stdin: string | null) => Result | null; // null: this command does not exist here
  read: (path: string) => string | null; write: (path: string, text: string, add: boolean) => string | null; // the text of an error, or null
  notFound: (name: string) => string;
};
export const start = (vars: Record<string, string> = {}): Place => ({ ip: 0, rc: 0, wake: 0, vars, loops: {} });

/** Own names only: every object also has a `constructor` and a `toString`, and those are no variables. */
const valueOf = (at: Place, e: Env, n: string): string => (Object.hasOwn(at.vars, n) ? at.vars[n] : Object.hasOwn(e.env, n) ? e.env[n] : undefined) ?? '';
function expand(w: Word, e: Env, at: Place): string[] {
  let parts: string[] = [''], any = false;
  for (const p of w) {
    if (p.t === 'lit') { parts[parts.length - 1] += p.v; any ||= p.q || !!p.v; continue; }
    const v = p.t === 'var' ? (p.v === '?' ? String(at.rc) : valueOf(at, e, p.v)) : collect(p.v, e).replace(/\n+$/, '');
    if (p.q) { parts[parts.length - 1] += v; any = true; continue; }
    const [first, ...rest] = v.split(/\s+/); parts[parts.length - 1] += first; parts.push(...rest); any ||= !!v;
  }
  if (parts.reduce((n, x) => n + x.length, 0) > 1e6) throw new Unsupported('글자 100만 개보다 긴 값');
  return any ? parts.filter((x, i) => x || parts.length === 1 || i === 0) : [];
}
let deep = 0, left = 0;
/** The output of $(…). All that stand inside one another share one number of steps: loops in loops would multiply. */
export function collect(src: string, e: Env): string {
  if (!deep) left = 2000; deep++;
  try { const at = start(); let out = ''; const steps = compile(src); for (let n = 0; at.ip < steps.length && n < 200 && left-- > 0; n++) { const r = step(steps, at, e); out += r.out; if (r.done) break; } return out; } finally { deep--; }
}

const lines = (t: string) => (t ? t.replace(/\n$/, '').split('\n') : []);
const join = (l: string[]) => (l.length ? l.join('\n') + '\n' : '');
/** Text tools that a pipe may use, the same everywhere. */
export function tool(a: string[], input: string, read: (p: string) => string | null, busybox = false): Result | null {
  const [name, ...rest] = a; const flags = rest.filter((x) => /^-[A-Za-z]/.test(x)), args = rest.filter((x) => !/^-[A-Za-z\d]/.test(x)); const has = (f: string) => flags.some((x) => !x.startsWith('--') && x.includes(f));
  const text = (files: string[]) => { if (!files.length) return { t: input }; let t = ''; for (const f of files) { const x = read(f); if (x === null) return { t: '', e: `${name}: ${busybox && name !== 'grep' ? `can't open '${f}'` : f}: No such file or directory\n` }; t += x; } return { t }; };
  const num = (def: number) => { const i = rest.findIndex((x) => /^-n?\d+$/.test(x) || x === '-n'); if (i < 0) return { n: def, files: args }; const inline = /\d+/.exec(rest[i])?.[0], n = +(inline ?? rest[i + 1]); return { n, files: args.filter((x) => inline || x !== rest[i + 1]) }; };
  switch (name) {
    case 'echo': { const n = rest[0] === '-n', e = rest[0] === '-e'; const t = rest.slice(n || e ? 1 : 0).join(' '); return { rc: 0, out: (e ? t.replace(/\\n/g, '\n').replace(/\\t/g, '\t') : t) + (n ? '' : '\n') }; }
    case 'printf': return { rc: 0, out: rest.join(' ').replace(/\\n/g, '\n') };
    case 'cat': { const r = text(args); return r.e ? { rc: 1, err: r.e } : { rc: 0, out: r.t }; }
    case 'grep': case 'egrep': {
      let after = 0, before = 0; const left: string[] = []; for (let i = 0; i < rest.length; i++) { const m = /^-([ABC])(\d*)$/.exec(rest[i]); if (m) { const n = +(m[2] || rest[++i]); if (m[1] !== 'B') after = n; if (m[1] !== 'A') before = n; } else if (rest[i] === '-e') left.push(rest[++i]); else if (!/^-[a-zA-Z]/.test(rest[i])) left.push(rest[i]); }
      if (!left.length) return { rc: 2, err: 'usage: grep [-i] [-v] [-A 줄] PATTERN [FILE]\n' };
      let p: ReturnType<typeof pattern>; try { p = pattern(has('F') ? left[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : left[0].replace(/\\\|/g, '|'), has('i') ? 'i' : ''); } catch (e) { if (e instanceof Unsupported) throw e; return { rc: 2, err: `grep: Invalid regular expression\n` }; }
      const r = text(left.slice(1)); if (r.e) return { rc: 2, err: r.e }; const l = lines(r.t), re = p.re, hit = l.map((x) => re.test(p.ready(x)) !== has('v')); const n = hit.filter(Boolean).length;
      if (has('q')) return { rc: n ? 0 : 1 }; if (has('c')) return { rc: n ? 0 : 1, out: `${n}\n` }; if (has('o')) return { rc: n ? 0 : 1, out: join(l.filter((_, i) => hit[i]).map((x) => re.exec(x)?.[0] ?? '')) };
      return { rc: n ? 0 : 1, out: join(l.filter((_, i) => hit.slice(Math.max(0, i - after), i + before + 1).some(Boolean))) };
    }
    case 'head': { const { n, files } = num(10), r = text(files); return r.e ? { rc: 1, err: r.e } : { rc: 0, out: join(lines(r.t).slice(0, n)) }; }
    case 'tail': { const { n, files } = num(10), r = text(files); return r.e ? { rc: 1, err: r.e } : { rc: 0, out: join(lines(r.t).slice(-n)), hang: has('f') || has('F') || undefined }; }
    case 'wc': { const r = text(args); if (r.e) return { rc: 1, err: r.e }; const l = lines(r.t); return { rc: 0, out: `${has('l') ? l.length : has('w') ? r.t.split(/\s+/).filter(Boolean).length : has('c') ? r.t.length : `${l.length} ${r.t.split(/\s+/).filter(Boolean).length} ${r.t.length}`}\n` }; }
    case 'sort': { const r = text(args); if (r.e) return { rc: 1, err: r.e }; let l = lines(r.t).sort(has('n') ? (x, y) => parseFloat(x) - parseFloat(y) : undefined); if (has('r')) l.reverse(); if (has('u')) l = [...new Set(l)]; return { rc: 0, out: join(l) }; }
    case 'uniq': { const l = lines(text(args).t); return { rc: 0, out: join(l.filter((x, i) => x !== l[i - 1])) }; }
    case 'tr': { const [x, y] = args; if (!x || (y === undefined && !has('d')) || x.length > 2 && y?.length !== x.length && !has('d')) return null; const un = (s: string) => s.replace(/\\n/g, '\n').replace(/\\t/g, '\t'); const f = un(x), t = un(y ?? ''); return { rc: 0, out: [...input].map((c) => { const i = f.indexOf(c); return i < 0 ? c : has('d') ? '' : t[Math.min(i, t.length - 1)]; }).join('') }; }
    case 'cut': { const d = /(?:^| )-d ?('?)(.)\1/.exec(rest.join(' '))?.[2] ?? '\t', f = /-f ?(\d+)/.exec(rest.join(' '))?.[1]; if (!f) return null; return { rc: 0, out: join(lines(input).map((l) => l.split(d)[+f - 1] ?? '')) }; }
    case 'awk': { const m = /^\{\s*print\s+((?:\$\d+[, ]*)+)\}$/.exec(args[0] ?? ''); if (!m) return null; const n = [...m[1].matchAll(/\$(\d+)/g)].map((x) => +x[1]); const r = text(args.slice(1)); return r.e ? { rc: 1, err: r.e } : { rc: 0, out: join(lines(r.t).map((l) => n.map((k) => (k ? l.trim().split(/\s+/)[k - 1] ?? '' : l)).join(' '))) }; }
    case 'base64': { const r = text(args); if (r.e) return { rc: 1, err: r.e }; const bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)); try { return { rc: 0, out: has('d') || rest.includes('--decode') ? new TextDecoder().decode(bytes(r.t.replace(/\s/g, ''))) : `${btoa(String.fromCharCode(...new TextEncoder().encode(r.t)))}\n` }; } catch { return { rc: 1, err: 'base64: invalid input\n' }; } }
    case 'seq': { const [x, y] = args.map(Number); const from = y === undefined ? 1 : x, to = y ?? x; return { rc: 0, out: join(Array.from({ length: Math.max(0, Math.min(1000, to - from + 1)) }, (_, i) => String(from + i))) }; }
    case 'true': case ':': return { rc: 0 }; case 'false': return { rc: 1 };
    case 'sleep': return rest[0] === 'infinity' ? { rc: 0, hang: true } : { rc: 0, sleep: Math.max(1, Math.ceil(parseFloat(rest[0]) * ({ m: 60, h: 3600, d: 86400 }[rest[0]?.slice(-1) as 'm'] ?? 1)) || 1) };
    case 'exit': return { rc: +(rest[0] ?? 0) & 255, exit: true };
    case 'test': case '[': { const x = name === '[' ? rest.slice(0, -1) : rest; const neg = x[0] === '!' ? (x.shift(), true) : false; const ok = x.length === 2 ? (x[0] === '-n' ? !!x[1] : x[0] === '-z' ? !x[1] : ['-f', '-e', '-s', '-r'].includes(x[0]) ? read(x[1]) !== null : null) : x.length === 3 ? ({ '=': x[0] === x[2], '==': x[0] === x[2], '!=': x[0] !== x[2], '-eq': +x[0] === +x[2], '-ne': +x[0] !== +x[2], '-gt': +x[0] > +x[2], '-lt': +x[0] < +x[2], '-ge': +x[0] >= +x[2], '-le': +x[0] <= +x[2] } as any)[x[1]] ?? null : !!x[0]; return ok === null ? null : { rc: ok !== neg ? 0 : 1 }; }
  }
  return null;
}

export type Stepped = { out: string; done?: boolean; exit?: number; sleep?: number; hang?: boolean; edit?: Doc };
/** Runs one entry of the list. Output of errors goes with the rest, as on a terminal. */
export function step(steps: Step[], at: Place, e: Env): Stepped {
  const s = steps[at.ip]; if (!s) return { out: '', done: true, exit: at.rc }; at.ip++;
  if (s.op === 'j') { at.ip = s.to; return { out: '' }; }
  if (s.op === 'jz') { if (at.rc === 0) at.ip = s.to; return { out: '' }; }
  if (s.op === 'jnz') { if (at.rc !== 0) at.ip = s.to; return { out: '' }; }
  if (s.op === 'not') { at.rc = at.rc ? 0 : 1; return { out: '' }; }
  if (s.op === 'for') { const left = (at.loops[s.id] ??= s.words.flatMap((w) => expand(w, e, at))); if (!left.length) { delete at.loops[s.id]; at.ip = s.end; at.rc = 0; } else at.vars[s.name] = left.shift()!; return { out: '' }; }
  let stdin: string | null = null, seen = '';
  for (const [i, c] of s.cmds.entries()) {
    let argv = c.words.flatMap((w) => expand(w, e, at)); const last = i === s.cmds.length - 1;
    if (c.here) stdin = c.here.raw ? c.here.text : c.here.text.replace(/\$\{?([A-Za-z_]\w*)\}?/g, (_, n) => valueOf(at, e, n));
    if (c.in) { const p = expand(c.in, e, at)[0], t = e.read(p); if (t === null) { at.rc = 1; return { out: `sh: ${p}: No such file or directory\n` }; } stdin = t; }
    if (argv.length === 1 && /^[A-Za-z_]\w*=/.test(argv[0])) { const [k, ...v] = argv[0].split('='); at.vars[k] = v.join('='); at.rc = 0; continue; }
    if (argv[0] === 'export' && argv[1]?.includes('=')) { const [k, ...v] = argv[1].split('='); at.vars[k] = v.join('='); at.rc = 0; continue; }
    while (argv.length > 1 && /^[A-Z_][A-Z0-9_]*=/.test(argv[0])) argv = argv.slice(1); // ETCDCTL_API=3 etcdctl …
    if (argv[0] === 'exec' || argv[0] === 'command') argv = argv.slice(1);
    if (!argv.length) continue;
    const r = e.run(argv, stdin) ?? tool(argv, stdin ?? '', e.read, e.busybox) ?? { rc: 127, err: e.notFound(argv[0]) };
    let out = r.out ?? '', err = r.err ?? ''; if (c.err === 'out') { out += err; err = ''; } else if (c.err === 'drop') err = '';
    if (c.out) { const p = expand(c.out.to, e, at)[0]; const bad = p === '/dev/null' ? null : e.write(p, out, c.out.add); out = ''; if (bad) { err += bad; r.rc = 1; } }
    seen += err; if (last) seen += out; else stdin = out; at.rc = r.rc;
    if (r.edit) return { out: seen, edit: r.edit };
    if (r.exit) return { out: seen, done: true, exit: r.rc };
    if (r.hang && last) { at.hang = true; return { out: seen, hang: true }; }
    if (r.sleep) return { out: seen, sleep: r.sleep };
  }
  return { out: seen };
}
