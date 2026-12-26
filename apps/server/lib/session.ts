// Shared rule of every secret here: it is born with this run of KAC and dies with it, so nothing has to be taken back afterwards.
// The sign-in cookie. It is not the access token: a cookie goes to every port of its address and may be seen by another program there,
// so it only holds an end time that KAC signed. It ends on the server after 12 hours, and all of them end with the token and when KAC stops:
// whatever another program gathers on this address while KAC is off is worth nothing once KAC is back.
// Alone it opens nothing: the page also proves that it has the key of this sign-in, which only KAC's own origin (address and port) has in its storage.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { claim, PROOF_MS } from '../../../packages/core/proof.ts';

export const SESSION_SECONDS = 12 * 60 * 60;
export const safeEq = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const RUN = randomBytes(32); // only this process knows it
const mac = (token: string, text: string) => createHmac('sha256', RUN).update(`${token} ${text}`);
const sign = (token: string, body: string) => mac(token, `kac-session ${body}`).digest('hex');

/** The key of one sign-in; it ends with it. Given to the page once, in the part of the address that browsers do not send (#k=…), and never sent back. */
export const pageKey = (token: string, session: string) => mac(token, `kac-page-key ${session}`).digest('hex');
/** The digest that the body must have, or null when the proof is not one for this request (packages/core/proof.ts). */
export function provenBody(key: string, proof: string, method: string, host: string, url: string, now = Date.now()): string | null {
  const m = /^(\d{13})\.([a-f0-9]{64})\.([a-f0-9]{64})$/.exec(proof); if (!m || Math.abs(now - +m[1]) > PROOF_MS) return null;
  return safeEq(m[3], createHmac('sha256', key).update(claim(+m[1], method, host, url, m[2])).digest('hex')) ? m[2] : null;
}

export function newSession(token: string, now = Date.now()): string {
  const body = `${Math.floor(now / 1000) + SESSION_SECONDS}.${randomBytes(8).toString('hex')}`;
  return `${body}.${sign(token, body)}`;
}
export function validSession(token: string, cookie: string, now = Date.now()): boolean {
  const m = /^(\d{1,12})\.([a-f0-9]{16})\.([a-f0-9]{64})$/.exec(cookie);
  return !!m && safeEq(m[3], sign(token, `${m[1]}.${m[2]}`)) && +m[1] * 1000 > now;
}
