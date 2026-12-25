// Where KAC listens and what its address is called. One place, because the sign-in link, the Host check, the localhost redirect
// and the port-forward addresses must agree: cookies ignore ports, so a Pod that answers on KAC's own address is sent KAC's cookie.

const WILDCARD = ['0.0.0.0', '[::]'];
/** A host as a browser writes it: 127.1 → 127.0.0.1, 0:0:0:0:0:0:0:1 → [::1], KAC.Example → kac.example. Null when it is none. */
export function canonicalHost(host: string): string | null {
  const h = host.trim().replace(/^\[(.*)\]$/, '$1'); if (!h || /[/?#@\\\s]/.test(h)) return null;
  const u = URL.parse(`http://${h.includes(':') ? `[${h}]` : h}/`);
  return u && u.port === '' && u.hostname ? u.hostname : null;
}
/** The host of a Host header or an entry of KAC_ALLOWED_HOSTS (`name`, `name:port`, `[v6]:port`). */
export const hostOf = (hostPort: string) => canonicalHost(hostPort.trim().replace(/:\d+$/, ''));

export type Address = { /** for listen() */ bind: string; /** as in an address; the name KAC's cookie belongs to */ host: string };
/** KAC_HOST. `localhost` means 127.0.0.1, KAC's one loopback name; "every address" is opened on this computer as 127.0.0.1. */
export function kacAddress(raw = process.env.KAC_HOST || '127.0.0.1'): Address {
  const c = canonicalHost(raw);
  if (!c) throw new Error(`KAC_HOST가 올바른 주소가 아닙니다: ${JSON.stringify(raw)}. 포트 없이 127.0.0.1, ::1, 192.168.0.10처럼 적으세요. (KAC_HOST is not an address)`);
  const own = c === 'localhost' ? '127.0.0.1' : c;
  return { bind: own.replace(/^\[(.*)\]$/, '$1'), host: WILDCARD.includes(own) ? '127.0.0.1' : own };
}

/** Where a sign-in on localhost is sent: KAC has one loopback name. Another port than KAC's own is a tunnel or the dev server, and those are on 127.0.0.1. */
export const insteadOfLocalhost = (a: Address, port: number, host: string) => host.replace('localhost', host === `localhost:${port}` && a.host === '[::1]' ? '[::1]' : '127.0.0.1');
/** `Host` headers that KAC answers. */
export function allowedHostList(a: Address, port: number, extra = process.env.KAC_ALLOWED_HOSTS ?? '', dev = !!process.env.KAC_DEV): Set<string> {
  const all = new Set([`127.0.0.1:${port}`, `localhost:${port}`, `${a.host}:${port}`, ...(dev ? ['127.0.0.1:5174', 'localhost:5174'] : []), ...extra.split(',').map((x) => x.trim()).filter(Boolean).flatMap((x) => { const c = hostOf(x); return c ? [x, c + (/:\d+$/.exec(x)?.[0] ?? '')] : [x]; })]); // browsers send the short spelling
  for (const h of [...all]) if (/^localhost(:|$)/.test(h)) all.add(insteadOfLocalhost(a, port, h));
  return all;
}

/** `localhost` leads a browser to 127.0.0.1 or to ::1, whichever answers. KAC takes the other one too, so that no other program can answer there in its name. */
export const alsoHeld = (a: Address): string[] => (a.bind === '::1' ? ['127.0.0.1'] : ['127.0.0.1', '0.0.0.0'].includes(a.bind) ? ['::1'] : []);

/** Loopback addresses for port-forwards, best first, without those that KAC itself may be opened on. macOS has only ::1 unless 127.0.0.2 is added. */
export function forwardHosts(a: Address, allowed: Iterable<string>): string[] {
  const own = new Set([a.host, '127.0.0.1', ...[...allowed].map(hostOf)]);
  return ['127.0.0.2', '127.0.0.3', '::1'].filter((h) => !own.has(canonicalHost(h)));
}
