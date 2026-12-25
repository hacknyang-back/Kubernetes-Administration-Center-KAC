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
// A password can stand anywhere, also first or behind a slash. So a program or a path is written only when it is one that every Linux image may have.
const PROGRAMS = new Set('sh bash ash dash zsh cat ls ll echo printf env printenv id whoami hostname date uname uptime pwd ps top free df du mount stat file head tail less more grep egrep sed awk cut sort uniq wc find xargs test true false sleep kill touch mkdir rm rmdir cp mv ln chmod chown tar gzip gunzip zcat base64 sha256sum md5sum tr tee which type dig nslookup host getent ping traceroute ip ss netstat nc ncat telnet curl wget openssl nginx httpd redis-cli psql mysql mysqladmin mongosh mongo sqlite3 python python3 node java php ruby perl go npm pip apk apt apt-get dpkg yum dnf rpm kubectl crictl etcdctl jq vi vim nano'.split(' '));
const DIRS = new Set('app bin boot data dev etc home lib lib64 media mnt opt proc root run sbin srv sys tmp usr var conf conf.d config log logs local share spool cache www html nginx ssl certs secrets kubernetes.io serviceaccount self net kubernetes manifests'.split(' '));
const FILES = new Set('hosts hostname resolv.conf nsswitch.conf passwd group fstab os-release nginx.conf default.conf environ cmdline status mounts limits meminfo cpuinfo loadavg version tcp tcp6 udp token ca.crt namespace index.html access.log error.log null zero'.split(' '));
const OPTIONS = new Set('help version verbose quiet silent all output file config user username password pass token host port database db name namespace selector format json yaml no-headers header data request url insecure location head fail include force recursive follow tail since previous timeout connect-timeout max-time retry line-number ignore-case invert-match count lines bytes quiet human-readable long color context limit cacert cert key tls ssl no-check-certificate spider post-data method interactive tty command execute eval env workdir raw stat batch check test reload signal inplace expression delete numeric listening processes endpoints cluster write-out'.split(' '));
/** `/etc/nginx/x9` → `/etc/nginx/•••`: the folders and files that are known, the first other word hides the rest. */
const place = (a: string) => { const parts = a.replace(/\/$/, '').split('/').slice(1), bad = parts.findIndex((p, i) => !DIRS.has(p) && !(i === parts.length - 1 && i > 0 && FILES.has(p))); return bad < 0 ? { text: a, whole: true } : { text: `/${parts.slice(0, bad).map((p) => p + '/').join('')}${HIDDEN}`, whole: false }; };
/** A command without its values: the program, option names and known places. An argument may be a password, and only the person who typed it knows. */
export function commandShape(argv: string[]): string {
  let hidden = 0; const hide = (s = '') => { hidden++; return s + HIDDEN; };
  const shown = argv.slice(0, MAX_ARGS).map((a, i) => {
    if (i === 0) { const [, dir = '', name] = /^((?:\/usr)?(?:\/local)?\/s?bin\/)?([\w.+-]+)$/.exec(a) ?? []; return PROGRAMS.has(name) ? a : hide(dir); }
    const long = /^--([a-z][a-z-]*)(=?)/.exec(a); if (long) return !OPTIONS.has(long[1]) ? hide('--') : a === long[0] && !long[2] ? a : hide(long[0]); // an unknown option name may be a password that starts with --
    if (/^(--?|-[A-Za-z])$/.test(a)) return a;
    const option = /^-[A-Za-z]/.exec(a); if (option) return hide(option[0]);
    if (a[0] !== '/' || /^-./.test(argv[i - 1])) return hide(); // right after an option it may be that option's value
    const p = place(a); if (!p.whole) hidden++; return p.text;
  });
  const notes = [hidden && `값 ${hidden}개 가림 · hidden`, argv.length > MAX_ARGS && `외 ${argv.length - MAX_ARGS}개 · more`].filter(Boolean);
  return shown.join(' ') + (notes.length ? ` (${notes.join(', ')})` : '');
}

/** The parts of an API server's or webhook's message that never hold a value. */
const PHRASES = [/expected [a-z]+(?=, got)/, /Invalid value/, /Required value/, /Unsupported value/, /Duplicate value/, /Too long/, /Too many/, /Forbidden/, /field is immutable/, /already exists/, /not found/, /object has been modified/, /exceeded quota/,
  /violates PodSecurity "[a-z]+:[\w.]+"/, /admission webhook "[\w.-]{1,120}" denied the request/, /cannot [a-z]+ resource "[a-z]+(?:\/[a-z]+)?"/];
/** Two field managers disagree (server-side apply). Any other sentence of this shape may quote a value. */
const MANAGER = /conflicts? with "[\w.-]{1,60}"/;
/** Sentences of the API server itself. A webhook writes what it likes into a warning, also the value it warns about. */
const WARNINGS = [/would violate PodSecurity "[a-z]+:[\w.]+"/, /(?:[a-z0-9.-]{1,80}\/)?v\d+(?:(?:alpha|beta)\d+)? [A-Z][A-Za-z]{1,60} is deprecated in v1\.\d+\+(?:, unavailable in v1\.\d+\+)?/, /unknown field/, /duplicate field/];
/** Warnings of a change that worked: the known part of known ones, and how many others there were. */
export function warningsKept(all: unknown, secret: boolean): string[] | undefined {
  if (!Array.isArray(all) || !all.length) return undefined;
  const known = secret ? [] : all.flatMap((w) => WARNINGS.flatMap((p) => p.exec(String(w))?.[0] ?? []).slice(0, 1)), rest = all.length - known.length;
  return [...known, ...(rest ? [`경고 ${rest}개 (내용은 기록하지 않음 · warnings not logged)`] : [])];
}
/** Reasons of the API server (metav1.StatusReason), and the codes of KAC and of node. A webhook may answer with a reason of its own, which can be anything. */
const REASONS = new Set('Unauthorized Forbidden NotFound AlreadyExists Conflict Gone Invalid ServerTimeout StoreReadError Timeout TooManyRequests BadRequest MethodNotAllowed NotAcceptable RequestEntityTooLarge UnsupportedMediaType InternalError Expired ServiceUnavailable error timeout network config no_config too_large bad_path invalid not_found not_running bad_container bad_command bad_target drain_blocked paused read_only confirm_required discovery_failed not_served wrong_kind masked_secret ECONNREFUSED ECONNRESET ENOTFOUND ETIMEDOUT EHOSTUNREACH ENETUNREACH EPIPE'.split(' '));
const ROOTS = /^(metadata|spec|status|data|stringData|binaryData|immutable|type|kind|apiVersion|rules|subjects|roleRef|aggregationRule|secrets|imagePullSecrets|automountServiceAccountToken|webhooks|provisioner|parameters|reclaimPolicy|volumeBindingMode|value|template|endpoints|subsets|ports|addressType)(?=[.[]|$)/;
const reasonOf = (e: any) => [e?.reason, e?.code].find((x) => typeof x === 'string' && REASONS.has(x)) ?? 'error';
const fieldsOf = (e: any): string[] => (Array.isArray(e?.details?.causes) ? e.details.causes : [])
  .map((c: any) => String(c?.field ?? '').replace(/\[(?!\d+\])[^\]]*\]/g, '[…]')).filter((f: string) => ROOTS.test(f) && /^[\w.\[\]…-]{1,160}$/.test(f)).slice(0, 5); // a key in brackets is typed text too

/** Why a change failed. The API server and webhooks quote what they refuse, a login tool prints what it likes: of those only known words are kept.
 *  Sentences that KAC wrote itself are kept whole. `note` is added by KAC to an error from elsewhere. */
export function failure(e: any, secret: boolean): string {
  const note = e?.note ? ` ·${e.note}` : '';
  if (secret) return `${reasonOf(e)} (내용은 기록하지 않음 · details not logged)${note}`;
  if (e?.reason === 'config') return `자격 증명/TLS 설정 오류 (내용은 기록하지 않음 · credential error, details not logged)${note}`;
  const outside = !(e instanceof Error) || (typeof (e as any).status === 'number' && (e as any).status > 0) || /^(Syntax|Type|Range|Reference)Error$/.test(e.name);
  if (!outside) return e.message + note;
  const said = String(e?.message ?? ''), known = [...PHRASES, ...(e?.reason === 'Conflict' ? [MANAGER] : [])].flatMap((p) => p.exec(said)?.[0] ?? []), fields = fieldsOf(e);
  if (!known.length && !fields.length) return `${reasonOf(e)} (내용은 기록하지 않음 · details not logged)${note}`;
  return `${reasonOf(e)}: ${[...known, fields.length && `필드 ${fields.join(', ')}`].filter(Boolean).join(' · ')}${note}`;
}
