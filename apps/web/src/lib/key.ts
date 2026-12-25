import { makeProof } from '../../../../packages/core/proof.ts';
// The second half of the sign-in. Cookies ignore ports, so the browser also sends KAC's cookie to any other program that answers on this
// address. The key stays in this origin's storage (address and port), which no other port can read. It signs each request and is never sent.
const NAME = 'kac.key'; let kept = ''; // kept: for browsers that refuse storage

/** After a sign-in the address ends in #k=<key>.<time of KAC>. Takes it out of the address before anything is drawn. */
export async function takeKey(at: Pick<Location, 'hash'> = location, past: Pick<History, 'replaceState'> = history) {
  const m = /^#k=([a-f0-9]{64})\.(\d{13})$/.exec(at.hash); if (!m) return;
  past.replaceState(null, '', '/'); const next = `${m[1]}.${+m[2] - Date.now()}`;
  if (parts(stored()).secret && await refused(next)) return; // any web site can lead here with a made-up key, and that must not sign the user out
  kept = next; try { localStorage.setItem(NAME, kept); } catch {}
}
/** Only a clear no counts: without an answer the new key is taken, as after any sign-in. */
const refused = (k: string) => { const url = '/api/refs'; return fetch(url, { credentials: 'same-origin', headers: { 'X-KAC-Proof': prove(k, 'GET', url) } }).then((r) => r.status === 401, () => false); };
/** Read each time: another tab may have signed in again. The clock of KAC is only learned at the sign-in, where the answer is surely KAC's. */
const stored = () => { try { return localStorage.getItem(NAME) ?? kept; } catch { return kept; } };
const parts = (k: string) => { const [secret, ahead] = k.split('.'); return { secret, ahead: +ahead || 0 }; };
const prove = (k: string, method: string, url: string, body = '') => { const { secret, ahead } = parts(k); return secret ? makeProof(secret, Math.round(Date.now() + ahead), method, location.host, url, body) : ''; };
/** The proof for one request. `url` is the whole path with its query. */
export const proofFor = (method: string, url: string, body = '') => prove(stored(), method, url, body);
/** An address for an EventSource, which cannot send a header. */
export const signed = (url: string) => `${url}${url.includes('?') ? '&' : '?'}proof=${proofFor('GET', url)}`;
