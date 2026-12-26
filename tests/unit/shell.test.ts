import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import * as HN from '../../apps/web/public/hn/dist/hn-foundation.esm.js';
import { CUBE, FAMILIES, ICONS, NAV, placeOf } from '../../apps/web/src/lib/nav.ts';
import { CUBE_LARGE, CUBE_SMALL } from '../../apps/web/src/components/Cube.tsx';
import { KINDS } from '../../packages/core/kinds.ts';

const hn = resolve(import.meta.dirname, '../../apps/web/public/hn');
describe('shared foundation (HSF)', () => {
  it('the vendored copy is the released one, file by file', () => {
    const lock = JSON.parse(readFileSync(join(hn, 'hn-foundation.lock.json'), 'utf8')); expect(lock.version).toBe('1.3.0');
    const files = readdirSync(hn, { recursive: true }).map(String).filter((f) => statSync(join(hn, f)).isFile() && f !== 'hn-foundation.lock.json').sort();
    expect(files).toEqual(Object.keys(lock.files).sort());
    for (const f of files) expect(createHash('sha256').update(readFileSync(join(hn, f))).digest('hex'), f).toBe(lock.files[f]);
  });
  it('the menu is one the frame accepts, and every entry has a line from Cube', () => {
    HN.registerIcons(ICONS); expect(HN.validateAdapter({ brand: { name: 'KAC' }, nav: NAV })).toEqual([]);
    for (const i of NAV.flatMap((s) => s.items!)) if (i.id !== 'map') expect(CUBE[i.id], i.id).toBeTruthy();
  });
  it('every picture of Cube is there: a missing one would be answered with the page itself', () => {
    const web = resolve(hn, '../..'), html = readFileSync(join(web, 'index.html'), 'utf8'), src = [CUBE_SMALL, CUBE_LARGE, ...[...html.matchAll(/<link rel="(?:icon|apple-touch-icon)" href="([^"]+)"/g)].map((m) => m[1])];
    expect(src).toHaveLength(5); for (const f of src) expect(readFileSync(join(web, 'public', f)).subarray(1, 4).toString(), f).toBe('PNG');
  });
  it('index.html and main.tsx give the look the same values', () => {
    const html = readFileSync(resolve(hn, '../../index.html'), 'utf8'), main = readFileSync(resolve(hn, '../../src/main.tsx'), 'utf8');
    const prefix = /data-hn-prefix="([^"]+)"/.exec(html)![1], skins = /data-hn-skins="([^"]+)"/.exec(html)![1]; expect(main).toContain(`prefix: '${prefix}', skins: '${skins}'`);
  });
});
describe('menu', () => {
  it('every address belongs to an entry', () => {
    expect(placeOf([])).toBe('map'); expect(placeOf(['learn', 'hpa'])).toBe('learn'); expect(placeOf(['learn', 'sandbox'])).toBe('sandbox'); expect(placeOf(['nothing'])).toBe(null);
    expect(placeOf('o/core/v1/pods/kac-demo/web'.split('/'))).toBe('workloads'); expect(placeOf('r/rbac.authorization.k8s.io/v1/roles'.split('/'))).toBe('config'); expect(placeOf('r/core/v1/nodes'.split('/'))).toBe('nodes');
    for (const i of NAV.flatMap((s) => s.items!)) expect(placeOf(i.href!.slice(2).split('/')), i.id).toBe(i.id);
  });
  it('every tab over a list is a kind that KAC knows', () => {
    for (const [to] of Object.values(FAMILIES).flat()) if (to.startsWith('r/')) expect(KINDS.some((k) => `r/${k.group || 'core'}/${k.version}/${k.resource}` === to), to).toBe(true);
  });
});
