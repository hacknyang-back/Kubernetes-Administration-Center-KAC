// The access token belongs to one run of KAC. What the file holds, whole, damaged or planted, never becomes the token again.
import { it, expect, vi } from 'vitest';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const start = async (content?: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'kac-store-')); const file = join(dir, 'token');
  if (content !== undefined) writeFileSync(file, content);
  process.env.KAC_DATA_DIR = dir; vi.resetModules();
  const store = await import('../../apps/server/lib/store.ts'); const { TOKEN } = store; const before = content === undefined ? undefined : readFileSync(file, 'utf8');
  expect(before).toBe(content); expect(store.saveToken()).toBe(null); // not touched before KAC has its address (main.ts)
  return { store, dir, file, TOKEN, saved: readFileSync(file, 'utf8'), mode: statSync(file).mode & 0o777 };
};
it.each([['missing', undefined], ['empty', ''], ['cut off', 'abc123'], ['zero-filled', '\0'.repeat(48)], ['whole, of the last run', 'a1'.repeat(24)]])('%s token file → a new token', async (_n, content) => {
  const { TOKEN, saved, mode } = await start(content);
  expect(TOKEN).toMatch(/^[a-f0-9]{48}$/); expect(saved).toBe(TOKEN); expect(mode).toBe(0o600);
});
it('a new token at once: the variable and the file change together, and no temporary file stays', async () => {
  const { store, dir, file, TOKEN } = await start(); expect(store.renewToken()).toBe(null); expect(store.TOKEN).not.toBe(TOKEN); expect(readFileSync(file, 'utf8')).toBe(store.TOKEN); expect(readdirSync(dir)).toEqual(['token']);
});
it('writing follows no link that waits under the name of the temporary file, and a failure is told, not thrown', async () => {
  const { store, dir, file } = await start(); const other = join(dir, 'other'); writeFileSync(other, 'mine'); symlinkSync(other, `${file}.${process.pid}.tmp`);
  expect(store.saveToken()).toBe(null); expect(readFileSync(other, 'utf8')).toBe('mine'); expect(readFileSync(file, 'utf8')).toBe(store.TOKEN);
  process.env.KAC_DATA_DIR = join(dir, 'b'); vi.resetModules(); mkdirSync(join(dir, 'b', 'token', 'x'), { recursive: true }); const b = await import('../../apps/server/lib/store.ts'); expect(b.saveToken()).toMatch(/EISDIR|ENOTEMPTY|EEXIST|EPERM/); expect(b.TOKEN).toMatch(/^[a-f0-9]{48}$/);
});
