// watch → Server-Sent Events. Bookmarks, reconnect from the last resourceVersion, 410 Gone (re-list), back-off, silent connections.
// https://kubernetes.io/docs/reference/using-api/api-concepts/#efficient-detection-of-changes
// To the browser: RESYNC = read the list again · LIVE = connected now · ERROR = not connected (a retry follows) · otherwise a change.
import type { ServerResponse } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';
import { ANSWER, KubeError, kget, kstream } from './kube.ts';

/** The API server ends a watch after 240 s and sends bookmarks about once a minute; longer silence is a dead connection. */
export const WATCH = { silentMs: 270_000, /** wait for the answer to a new watch */ openMs: 30_000, /** a watch that lasted this long was a working one */ longMs: 10_000, /** first pause before the next try; it doubles */ pauseMs: 1000 };

export async function relayWatch(path: string, from: string | undefined, out: ServerResponse) {
  if (out.destroyed) return; // the tab was closed while KAC still looked for the kind: "close" does not come again
  out.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-store', Connection: 'keep-alive' });
  const send = (o: any) => { if (!out.destroyed) out.write(`data: ${JSON.stringify(o)}\n\n`); };
  const left = new AbortController(); let rv = from; let pause = WATCH.pauseMs;
  out.on('close', () => left.abort()); // the tab is gone: this also ends a request that has no answer yet
  out.flushHeaders();
  while (!left.signal.aborted) {
    let since = 0, clean = false, why = '연결이 끝났습니다 (connection ended)';
    try {
      if (!rv) { rv = (await kget(path, { limit: 1 })).metadata?.resourceVersion; send({ type: 'RESYNC', resourceVersion: rv }); }
      const slow = new AbortController(); const limit = setTimeout(() => { why = 'API 서버가 답하지 않습니다 (no answer)'; slow.abort(); }, WATCH.openMs);
      const up = await kstream({ signal: AbortSignal.any([left.signal, slow.signal]), path, query: { watch: 1, resourceVersion: rv, allowWatchBookmarks: 'true', timeoutSeconds: 240 } }).finally(() => clearTimeout(limit));
      send({ type: 'LIVE' }); since = Date.now();
      await new Promise<void>((resolve, reject) => {
        let silent: NodeJS.Timeout; const heard = () => { clearTimeout(silent); silent = setTimeout(() => { why = '응답이 없어 다시 연결합니다 (silent, reconnecting)'; up.destroy(); }, WATCH.silentMs); };
        const end = () => { clearTimeout(silent); resolve(); };
        heard(); let buf = ''; up.setEncoding('utf8');
        up.on('data', (c: string) => {
          heard(); buf += c; let i; if (buf.length > ANSWER.maxBytes && !c.includes('\n')) { why = '끝나지 않는 줄 (endless line)'; buf = ''; up.destroy(); return; }
          while ((i = buf.indexOf('\n')) >= 0) {
            const line = buf.slice(0, i); buf = buf.slice(i + 1); if (!line.trim()) continue;
            let ev: any; try { ev = JSON.parse(line); } catch {} if (!ev || typeof ev !== 'object') { reject(new KubeError(0, 'error', 'API 서버가 JSON이 아닌 답을 보냈습니다 (중간의 프록시나 로그인 화면일 수 있습니다).')); up.destroy(); return; }
            if (ev.type === 'ERROR') { reject(new KubeError(ev.object?.code ?? 0, ev.object?.reason ?? 'error', ev.object?.message ?? 'watch 오류')); up.destroy(); return; }
            rv = ev.object?.metadata?.resourceVersion ?? rv;
            if (ev.type !== 'BOOKMARK') send({ type: ev.type, name: ev.object?.metadata?.name, namespace: ev.object?.metadata?.namespace, resourceVersion: rv });
          }
        });
        up.on('end', () => { clean = true; end(); }); up.on('close', end); up.on('error', end);
      });
    } catch (e: any) { if (e.cause?.name !== 'AbortError' && !/ABORT_ERR/.test(e.message)) why = e.message; if (e.status === 410) rv = undefined; }
    if (left.signal.aborted) return;
    if (since && Date.now() - since > WATCH.longMs) { pause = WATCH.pauseMs; if (clean) continue; } // it worked: a normal end after minutes goes on at once
    send({ type: 'ERROR', message: why, retryMs: pause });
    await sleep(pause, undefined, { signal: left.signal }).catch(() => {}); pause = Math.min(pause * 2, 30_000);
  }
}
