// The sign-in cookie. It is not the access token: a cookie goes to every port of its address and may be seen by another program there,
// so it only holds an end time that KAC signed with the token. It ends on the server after 12 hours, and all of them end with the token.
// Alone it opens nothing: the page also sends a key that only KAC's own origin (address and port) has in its storage.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';

export const SESSION_SECONDS = 12 * 60 * 60;
export const safeEq = (a: string, b: string) => { const x = Buffer.from(a), y = Buffer.from(b); return x.length === y.length && timingSafeEqual(x, y); };
const sign = (token: string, body: string) => createHmac('sha256', token).update(`kac-session ${body}`).digest('hex');

/** Given to the page once, at the sign-in, in the part of the address that browsers do not send (#k=…). */
export const pageKey = (token: string) => createHmac('sha256', token).update('kac-page-key').digest('hex');

export function newSession(token: string, now = Date.now()): string {
  const body = `${Math.floor(now / 1000) + SESSION_SECONDS}.${randomBytes(8).toString('hex')}`;
  return `${body}.${sign(token, body)}`;
}
export function validSession(token: string, cookie: string, now = Date.now()): boolean {
  const m = /^(\d{1,12})\.([a-f0-9]{16})\.([a-f0-9]{64})$/.exec(cookie);
  return !!m && safeEq(m[3], sign(token, `${m[1]}.${m[2]}`)) && +m[1] * 1000 > now;
}
