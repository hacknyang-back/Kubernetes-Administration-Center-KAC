// KAC local state: data dir, access token, read-only/admin mode, audit log (JSONL, no secret values).
import { closeSync, existsSync, fstatSync, openSync, readSync, writeSync, mkdirSync, readFileSync, renameSync, writeFileSync, chmodSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join, resolve } from 'node:path';

export const ROOT = resolve(import.meta.dirname, '../../..');
export const DATA = resolve(process.env.KAC_DATA_DIR || join(ROOT, 'data'));
mkdirSync(DATA, { recursive: true, mode: 0o700 });

const tokenFile = join(DATA, 'token');
// An empty or damaged token (disk full on the first start) would weaken or break access, so treat it as missing.
if (!existsSync(tokenFile) || !/^[a-f0-9]{48,}$/.test(readFileSync(tokenFile, 'utf8').trim())) {
  writeFileSync(tokenFile + '.tmp', randomBytes(24).toString('hex'), { mode: 0o600 }); renameSync(tokenFile + '.tmp', tokenFile);
}
chmodSync(tokenFile, 0o600);
export const TOKEN = readFileSync(tokenFile, 'utf8').trim();

// Every start is read-only; admin mode must be switched on explicitly (master prompt §10).
let mode: 'read' | 'admin' = 'read';
export const getMode = () => mode;
export const setMode = (m: 'read' | 'admin') => { mode = m; };

/** `started` = written before the change; a change with only this record was cut off (or still runs). */
export type AuditEntry = { at: string; id?: string; action: string; target: string; dryRun?: boolean; result: 'started' | 'ok' | 'partial' | 'error'; status?: number; message?: string; identity?: string | null; context?: string | null; warnings?: string[] };
const auditFile = join(DATA, 'audit.jsonl');
/** Never throws: the change already happened. Returns why the record could not be written. */
export function audit(e: Omit<AuditEntry, 'at'>): string | null {
  try {
    const fd = openSync(auditFile, 'a+', 0o600);
    try {
      const { size } = fstatSync(fd); const end = Buffer.alloc(1); if (size) readSync(fd, end, 0, 1, size - 1);
      writeSync(fd, (size && end[0] !== 10 ? '\n' : '') + JSON.stringify({ at: new Date().toISOString(), ...e }) + '\n'); // a line cut by a crash must not swallow this one
    } finally { closeSync(fd); }
    return null;
  } catch (err: any) { console.error(`KAC: 감사 기록을 쓰지 못했습니다 (audit log not written: ${err.message})`); return err.message; }
}
export function readAudit(limit = 500): AuditEntry[] {
  if (!existsSync(auditFile)) return [];
  let skipped = 0;
  const all = readFileSync(auditFile, 'utf8').split('\n').filter(Boolean).slice(-limit * 2).flatMap((l): AuditEntry[] => { try { return [JSON.parse(l)]; } catch { skipped++; return []; } });
  const ended = new Set(all.filter((e) => e.id && e.result !== 'started').map((e) => e.id));
  const list = all.filter((e) => e.result !== 'started' || !ended.has(e.id)).slice(-limit).reverse();
  return skipped ? [{ at: '', action: 'audit.skipped', target: 'audit.jsonl', result: 'error', message: `읽을 수 없는 기록 ${skipped}줄을 건너뛰었습니다 (저장 중에 꺼졌거나 파일이 손상됨 · unreadable lines skipped).` }, ...list] : list;
}
