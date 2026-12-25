// KAC local state: data dir, access token, read-only/admin mode, audit log (JSONL, no secret values).
import { closeSync, existsSync, fstatSync, openSync, readSync, writeSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';
import { clean } from './record.ts';

export const ROOT = resolve(import.meta.dirname, '../../..');
export const DATA = resolve(process.env.KAC_DATA_DIR || join(ROOT, 'data'));
mkdirSync(DATA, { recursive: true, mode: 0o700 });

const tokenFile = join(DATA, 'token');
const newToken = () => randomBytes(24).toString('hex');
/** The access token of this run. It is never read from the file: while KAC is off another program may answer on its address, and whatever
 *  a browser or a script sent there (the sign-in address of the last run, too) must open nothing once KAC is back. */
export let TOKEN = newToken();
/** For scripts, which read the file. Written when KAC has its address: a second KAC that finds the port taken must not replace the token of the first.
 *  Returns why it could not be written; signing in does not need the file. */
export function saveToken(): string | null {
  const tmp = `${tokenFile}.${process.pid}.tmp`;
  try { rmSync(tmp, { force: true }); writeFileSync(tmp, TOKEN, { mode: 0o600, flag: 'wx' }); renameSync(tmp, tokenFile); return null; } catch (e: any) { return e.message; }
}
/** Ends every sign-in, the sign-in address and the token of scripts at once. */
export function renewToken() { TOKEN = newToken(); return saveToken(); }

// Every start is read-only; admin mode must be switched on explicitly (master prompt §10).
let mode: 'read' | 'admin' = 'read';
export const getMode = () => mode;
export const setMode = (m: 'read' | 'admin') => { mode = m; };

/** `started` = written before the change; a change with only this record was cut off (or still runs). */
export type AuditEntry = { at: string; id?: string; action: string; target: string; dryRun?: boolean; result: 'started' | 'ok' | 'partial' | 'error'; status?: number; message?: string; identity?: string | null; context?: string | null; warnings?: string[] };
const auditFile = join(DATA, 'audit.jsonl');
const RESULTS = ['started', 'ok', 'partial', 'error'];
/** One entry in the shape the page expects. Used for writing, and for reading: lines of an older KAC may hold anything. */
function entry(e: any, max?: number): AuditEntry {
  const text = (k: string) => (typeof e[k] === 'string' ? { [k]: clean(e[k], max) } : {});
  return { action: '?', target: '?', ...text('at'), ...text('id'), ...text('action'), ...text('target'), ...(typeof e.dryRun === 'boolean' && { dryRun: e.dryRun }), result: RESULTS.includes(e.result) ? e.result : 'error', ...(typeof e.status === 'number' && { status: e.status }),
    ...text('message'), ...text('identity'), ...text('context'), ...(Array.isArray(e.warnings) && { warnings: e.warnings.slice(0, 20).map((w: any) => clean(w, max ?? 300)) }) } as AuditEntry;
}
/** Never throws: the change already happened. Returns why the record could not be written. */
export function audit(e: Omit<AuditEntry, 'at'>): string | null {
  try {
    const fd = openSync(auditFile, 'a+', 0o600);
    try {
      const { size } = fstatSync(fd); const end = Buffer.alloc(1); if (size) readSync(fd, end, 0, 1, size - 1);
      writeSync(fd, (size && end[0] !== 10 ? '\n' : '') + JSON.stringify(entry({ at: new Date().toISOString(), ...e })) + '\n'); // a line cut by a crash must not swallow this one
    } finally { closeSync(fd); }
    return null;
  } catch (err: any) { console.error(`KAC: 감사 기록을 쓰지 못했습니다 (audit log not written: ${err.message})`); return err.message; }
}
export function readAudit(limit = 500): AuditEntry[] {
  if (!existsSync(auditFile)) return [];
  let skipped = 0;
  const all = readFileSync(auditFile, 'utf8').split('\n').filter(Boolean).slice(-limit * 2).flatMap((l): AuditEntry[] => { try { const e = JSON.parse(l); if (e && typeof e === 'object' && !Array.isArray(e)) return [entry({ at: '', ...e }, 700)]; } catch {} skipped++; return []; });
  const ended = new Set(all.filter((e) => e.id && e.result !== 'started').map((e) => e.id));
  const list = all.filter((e) => e.result !== 'started' || !ended.has(e.id)).slice(-limit).reverse();
  return skipped ? [{ at: '', action: 'audit.skipped', target: 'audit.jsonl', result: 'error', message: `읽을 수 없는 기록 ${skipped}줄을 건너뛰었습니다 (저장 중에 꺼졌거나 파일이 손상됨 · unreadable lines skipped).` }, ...list] : list;
}
