// The diagnosis, marked. The cause of every fault was written down before it was made (tests/real/faults.ts), and the lists are those of a real Kubernetes 1.38 (kind on GitHub Actions), three looks at each.
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { FAULTS, play, score, type Look } from '../real/faults.ts';

const seen = JSON.parse(gunzipSync(readFileSync(new URL('../real/faults.json.gz', import.meta.url))).toString()) as Record<string, Look[]>, sheet = FAULTS.filter((f) => seen[f.id]);
describe('the diagnosis names the cause, and nothing that is not so', () => {
  it('the sheet is large enough, and has states without a fault', () => { expect(sheet.length).toBe(FAULTS.length); expect(sheet.reduce((n, f) => n + f.want.length, 0)).toBeGreaterThan(60); expect(sheet.filter((f) => f.id.startsWith('ok-')).length).toBeGreaterThan(10); });
  it('on a real cluster', () => { expect(sheet.map((f) => score(f, seen[f.id])).filter((m) => m.missed.length || m.invented.length)).toEqual([]); });
  it('on the practice cluster', { timeout: 60_000 }, () => { expect(FAULTS.filter((f) => !f.real).map((f) => score(f, play(f, 'practice'))).filter((m) => m.missed.length || m.invented.length)).toEqual([]); });
});
