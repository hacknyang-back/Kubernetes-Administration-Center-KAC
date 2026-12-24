// The second half of the sign-in. Cookies ignore ports, so the browser also sends KAC's cookie to any other program that answers on this
// address. The key stays in this origin's storage (address and port), which no other port can read, and KAC wants both.
const NAME = 'kac.key'; let kept = ''; // kept: for browsers that refuse storage

/** After a sign-in the address ends in #k=<key>. Takes it out of the address before anything is drawn. */
export function takeKey(at: Pick<Location, 'hash'> = location, past: Pick<History, 'replaceState'> = history) {
  const m = /^#k=([a-f0-9]{64})$/.exec(at.hash); if (!m) return;
  kept = m[1]; try { localStorage.setItem(NAME, kept); } catch {}
  past.replaceState(null, '', '/');
}
/** Read each time: another tab may have signed in to a restarted KAC. */
export const kacKey = () => { try { return localStorage.getItem(NAME) ?? kept; } catch { return kept; } };
