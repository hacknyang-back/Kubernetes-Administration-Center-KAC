// Issue numbers before showing a case. A reload, a second tab or a reveal can only retire one.
const key = 'kac.academy.routing.attempt.v1';
let latest = 0;
function stored() {
  const raw = localStorage.getItem(key);
  if (raw === null) return 0;
  if (!/^-?[1-9]\d{0,8}$/.test(raw)) throw Error('invalid attempt');
  return Number(raw);
}
export function issue() {
  const random = () => 10000 + Math.floor(Math.random() * 80000);
  try {
    const last = Math.max(Math.abs(stored()), latest);
    if (last >= 999_999_999) throw Error('no attempt numbers left');
    latest = last ? last + 1 : random();
    localStorage.setItem(key, String(latest));
    return { seed: latest, review: false };
  } catch {
    latest = latest ? latest + 1 : random();
    return { seed: latest, review: true };
  }
}
export function current(seed: number) {
  try { return latest === seed && seed === stored(); } catch { return false; }
}
export function retire(seed: number) {
  try { if (current(seed)) localStorage.setItem(key, String(-seed)); }
  catch { /* The screen stays in review mode even if the browser stops accepting writes. */ }
}
