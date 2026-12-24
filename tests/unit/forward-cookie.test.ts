// Cookies ignore ports. A forwarded Pod's page may send the browser to KAC's own address with the forwarded port;
// nothing may answer there, or the Pod would be sent KAC's token cookie.
import { it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, writeFileSync } from 'node:fs';
import net from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startFake } from '../fixtures/fake-kube.ts';

let fake: any, stream: any;
beforeAll(async () => {
  fake = await startFake(0); const d = mkdtempSync(join(tmpdir(), 'kac-fwd-')); const kc = join(d, 'kc');
  writeFileSync(kc, `apiVersion: v1\nkind: Config\nclusters:\n- name: s\n  cluster: { server: "http://127.0.0.1:${fake.port}", insecure-skip-tls-verify: true }\nusers:\n- name: u\n  user: { token: t }\ncontexts:\n- name: c\n  context: { cluster: s, user: u }\ncurrent-context: c\n`);
  process.env.KAC_DATA_DIR = d; process.env.KAC_KUBECONFIG = kc;
  (await import('../../apps/server/lib/kube.ts')).loadConfig(); stream = await import('../../apps/server/lib/stream.ts');
});
afterAll(() => { stream.stopAllForwards(); fake.close(); });

const answers = (host: string, port: number) => new Promise<boolean>((res) => { const s = net.connect(port, host); s.once('connect', () => { s.destroy(); res(true); }); s.once('error', () => res(false)); });

it("a forwarded port does not answer on 127.0.0.1, the address that holds KAC's cookie", async () => {
  const f = await stream.startForward('kac-demo', 'db-0', 5432);
  expect(await answers('127.0.0.1', f.localPort)).toBe(false);
  expect(['127.0.0.2', '[::1]']).toContain(f.localHost);
  expect(await answers(f.localHost.replace(/[[\]]/g, ''), f.localPort)).toBe(true);
});
it('two requests at the same moment open one port, and stopping it closes the port', async () => {
  const both = await Promise.all([stream.startForward('kac-demo', 'db-0', 5433), stream.startForward('kac-demo', 'db-0', 5433)]);
  expect(both[0].localPort).toBe(both[1].localPort); stream.stopForward(both[0].id);
  for (const f of both) expect(await answers(f.localHost.replace(/[[\]]/g, ''), f.localPort)).toBe(false);
});
it('no more than 10 at once, also when they are asked for at the same moment', async () => {
  stream.stopAllForwards(); const r = await Promise.allSettled(Array.from({ length: 14 }, (_, i) => stream.startForward('kac-demo', 'db-0', 6000 + i)));
  expect(r.filter((x) => x.status === 'fulfilled')).toHaveLength(10); expect(stream.listForwards()).toHaveLength(10); stream.stopAllForwards();
});
