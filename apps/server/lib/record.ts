// What may stand in the audit record. Names and the shape of a change do; values that somebody typed do not,
// because a password looks like any other text. Rule: write what is known to be harmless, never filter what looks secret.

/** Characters that do not show, or that reorder the text around them, are written as \u{…}; long text is cut and says so. */
export function clean(x: unknown, max = 600): string {
  const s = String(x), t = s.slice(0, max).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/gu, (c) => `\\u{${c.codePointAt(0)!.toString(16)}}`);
  return s.length > max ? `${t}… (+${s.length - max}자)` : t;
}
/** A name as Kubernetes allows it; anything else is quoted, so that it cannot pass for the words around it. */
const word = (x: unknown) => { const s = clean(x, 253); return /^[\w.:-]+$/.test(s) ? s : JSON.stringify(s); };
export const ref = (kind: string, ns: unknown, name: unknown) => `${word(kind)} ${ns ? word(ns) + '/' : ''}${word(name)}`;

const HIDDEN = '•••', MAX_ARGS = 20;
/** A command without its values: the program, option names and plain paths. An argument may be a password, and only the person who typed it knows. */
export function commandShape(argv: string[]): string {
  let hidden = 0; const hide = (s = '') => { hidden++; return s + HIDDEN; };
  const shown = argv.slice(0, MAX_ARGS).map((a, i) => {
    if (i === 0) return /^[\w.+\/-]{1,64}$/.test(a) ? a : hide();
    if (/^(--?|--[a-z][a-z-]{0,40}|-[A-Za-z])$/.test(a)) return a;
    const option = /^(--[a-z][a-z-]{0,40}=|-[A-Za-z])/.exec(a); if (option) return hide(option[1]);
    return /^\/[\w.\/+-]{0,200}$/.test(a) && !/^-./.test(argv[i - 1]) ? a : hide(); // right after an option it may be that option's value
  });
  const notes = [hidden && `값 ${hidden}개 가림 · hidden`, argv.length > MAX_ARGS && `외 ${argv.length - MAX_ARGS}개 · more`].filter(Boolean);
  return shown.join(' ') + (notes.length ? ` (${notes.join(', ')})` : '');
}

/** The parts of an API server's or webhook's message that never hold a value. */
const PHRASES = [/expected [a-z]+(?=, got)/, /Invalid value/, /Required value/, /Unsupported value/, /Duplicate value/, /Too long/, /Too many/, /Forbidden/, /field is immutable/, /already exists/, /not found/, /object has been modified/, /exceeded quota/,
  /violates PodSecurity "[a-z]+:[\w.]+"/, /admission webhook "[\w.-]{1,120}" denied the request/, /cannot [a-z]+ resource "[a-z]+(?:\/[a-z]+)?"/, /conflicts? with "[\w.-]{1,60}"/];
/** Sentences of the API server itself. A webhook writes what it likes into a warning, also the value it warns about. */
const WARNINGS = [/would violate PodSecurity "[a-z]+:[\w.]+"/, /(?:[a-z0-9.-]{1,80}\/)?v\d+(?:(?:alpha|beta)\d+)? [A-Z][A-Za-z]{1,60} is deprecated in v1\.\d+\+(?:, unavailable in v1\.\d+\+)?/, /unknown field/, /duplicate field/];
/** Warnings of a change that worked: the known part of known ones, and how many others there were. */
export function warningsKept(all: unknown, secret: boolean): string[] | undefined {
  if (!Array.isArray(all) || !all.length) return undefined;
  const known = secret ? [] : all.flatMap((w) => WARNINGS.flatMap((p) => p.exec(String(w))?.[0] ?? []).slice(0, 1)), rest = all.length - known.length;
  return [...known, ...(rest ? [`경고 ${rest}개 (내용은 기록하지 않음 · warnings not logged)`] : [])];
}
const reasonOf = (e: any) => [e?.reason, e?.code].find((x) => typeof x === 'string' && /^[A-Za-z_]{1,40}$/.test(x)) ?? 'error';
const fieldsOf = (e: any): string[] => (Array.isArray(e?.details?.causes) ? e.details.causes : [])
  .map((c: any) => String(c?.field ?? '').replace(/\[(?!\d+\])[^\]]*\]/g, '[…]')).filter((f: string) => /^[A-Za-z][\w.\[\]…-]{0,160}$/.test(f)).slice(0, 5); // a key in brackets is typed text too

/** Why a change failed. The API server and webhooks quote what they refuse, a login tool prints what it likes: of those only known words are kept.
 *  Sentences that KAC wrote itself are kept whole. `note` is added by KAC to an error from elsewhere. */
export function failure(e: any, secret: boolean): string {
  const note = e?.note ? ` ·${e.note}` : '';
  if (secret) return `${reasonOf(e)} (내용은 기록하지 않음 · details not logged)${note}`;
  if (e?.reason === 'config') return `자격 증명/TLS 설정 오류 (내용은 기록하지 않음 · credential error, details not logged)${note}`;
  const outside = !(e instanceof Error) || (typeof (e as any).status === 'number' && (e as any).status > 0) || /^(Syntax|Type|Range|Reference)Error$/.test(e.name);
  if (!outside) return e.message + note;
  const said = String(e?.message ?? ''), known = PHRASES.flatMap((p) => p.exec(said)?.[0] ?? []), fields = fieldsOf(e);
  if (!known.length && !fields.length) return `${reasonOf(e)} (내용은 기록하지 않음 · details not logged)${note}`;
  return `${reasonOf(e)}: ${[...known, fields.length && `필드 ${fields.join(', ')}`].filter(Boolean).join(' · ')}${note}`;
}
