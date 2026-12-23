// A token file that is empty or damaged (disk full on the first start) must not leave KAC open.
import { it, expect, vi } from 'vitest';
import { mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const start = async (content?: string) => {
  const dir = mkdtempSync(join(tmpdir(), 'kac-store-')); const file = join(dir, 'token');
  if (content !== undefined) writeFileSync(file, content);
  process.env.KAC_DATA_DIR = dir; vi.resetModules();
  const { TOKEN } = await import('../../apps/server/lib/store.ts');
  return { TOKEN, saved: readFileSync(file, 'utf8'), mode: statSync(file).mode & 0o777 };
};
it.each([['missing', undefined], ['empty', ''], ['cut off', 'abc123'], ['zero-filled', '\0'.repeat(48)]])('%s token file → a new token', async (_n, content) => {
  const { TOKEN, saved, mode } = await start(content);
  expect(TOKEN).toMatch(/^[a-f0-9]{48}$/); expect(saved).toBe(TOKEN); expect(mode).toBe(0o600);
});
it('keeps a complete token', async () => {
  const t = 'a1'.repeat(24); expect((await start(t + '\n')).TOKEN).toBe(t);
});
