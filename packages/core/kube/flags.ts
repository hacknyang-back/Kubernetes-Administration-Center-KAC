// Reads a command line the way kubectl and helm do: long and short options, options with and without a value, and what comes after "--".
import { Unsupported } from './sh.ts';
import { far } from './schema.ts';

export type Line = { args: string[]; rest: string[] | null; f: Record<string, string[]> };
export type Spec = { /** options without a value */ on: string[]; /** options with a value */ val: string[]; short: Record<string, string> };
export function parse(argv: string[], s: Spec, cmd: string): Line {
  const args: string[] = [], f: Record<string, string[]> = {}; let rest: string[] | null = null; const put = (k: string, v: string) => (f[k] ??= []).push(v); const need = (k: string) => { throw new Usage(`error: flag needs an argument: ${k}\nSee '${cmd} --help' for usage.`); };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]; if (a === '--') { rest = argv.slice(i + 1); break; } if (!a.startsWith('-') || a === '-') { args.push(a); continue; }
    if (a.startsWith('--')) { const eq = a.indexOf('='), name = a.slice(2, eq < 0 ? undefined : eq); if (s.on.includes(name)) put(name, eq < 0 ? 'true' : a.slice(eq + 1)); else if (s.val.includes(name)) { const v = eq < 0 ? argv[++i] : a.slice(eq + 1); if (v === undefined) need(`--${name}`); put(name, v); } else unknown(`--${name}`, s, cmd); continue; }
    for (let j = 1; j < a.length; j++) { const name = s.short[a[j]]; if (!name) unknown(`-${a[j]}`, s, cmd); if (s.on.includes(name)) { put(name, 'true'); continue; } const v = a.slice(j + 1).replace(/^=/, '') || argv[++i]; if (v === undefined) need(`'${a[j]}' in -${a[j]}`); put(name, v); break; }
  }
  return { args, rest, f };
}
/** Said by the command itself: wrong use, not a missing part of the practice cluster. */
export class Usage extends Error {}
/** Not known here, and very like something that is. */
export class Typo extends Unsupported { readonly near: string; constructor(what: string, near: string) { super(what); this.near = near; } }
function unknown(opt: string, s: Spec, cmd: string): never {
  const all = [...s.on, ...s.val], bad = opt.replace(/^-+/, ''), near = bad.length > 2 ? all.map((x) => ({ x, d: far(bad, x) })).sort((a, b) => a.d - b.d)[0] : undefined;
  if (near && near.d <= 2) throw new Typo(`${cmd}의 옵션 ${opt}`, `--${near.x}`);
  throw new Unsupported(`${cmd}의 옵션 ${opt}`);
}
