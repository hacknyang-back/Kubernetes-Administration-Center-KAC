import { makeProof } from '../../../../packages/core/proof.ts';
// The second half of the sign-in. Cookies ignore ports, so the browser also sends KAC's cookie to any other program that answers on this
// address. The key stays in this origin's storage (address and port), which no other port can read. It signs each request and is never sent.
const NAME = 'kac.key'; let kept = ''; // kept: for browsers that refuse storage

/** After a sign-in the address ends in #k=<key>.<time of KAC>. Takes it out of the address before anything is drawn. */
export function takeKey(at: Pick<Location, 'hash'> = location, past: Pick<History, 'replaceState'> = history) {
  const m = /^#k=([a-f0-9]{64})\.(\d{13})$/.exec(at.hash); if (!m) return;
  kept = `${m[1]}.${+m[2] - Date.now()}`; try { localStorage.setItem(NAME, kept); } catch {}
  past.replaceState(null, '', '/');
}
/** Read each time: another tab may have signed in again. The clock of KAC is only learned at the sign-in, where the answer is surely KAC's. */
const key = () => { let k = kept; try { k = localStorage.getItem(NAME) ?? kept; } catch {} const [secret, ahead] = k.split('.'); return { secret, ahead: +ahead || 0 }; };
/** The proof for one request. `url` is the whole path with its query. */
export function proofFor(method: string, url: string, body = '') { const { secret, ahead } = key(); return secret ? makeProof(secret, Math.round(Date.now() + ahead), method, location.host, url, body) : ''; }
/** An address for an EventSource, which cannot send a header. */
export const signed = (url: string) => `${url}${url.includes('?') ? '&' : '?'}proof=${proofFor('GET', url)}`;
