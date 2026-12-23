// Commands shown for copying: a hostile object name must reach kubectl as one word, not as shell syntax.
import { it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { kubectlFor } from '../../packages/core/kubectl.ts';

// what a real shell passes on: kubectl is replaced by a function that prints one argument per line
const words = (cmd: string) => execFileSync('sh', ['-c', `kubectl() { for a in "$@"; do printf '%s\\0' "$a"; done; }\n${cmd}`], { encoding: 'utf8' }).split('\0').slice(0, -1);

it.each(['viewer;echo INJECTED #', 'a$(echo INJECTED)', 'a`echo INJECTED`', "it's", 'two words', 'line\necho INJECTED'])('Role named %s stays one argument', (name) => {
  for (const action of ['get', 'delete']) for (const c of Object.values(kubectlFor(action, { kind: 'Role', name, namespace: 'team-a' })).flat())
    expect(words(c.replace(/ {2}# .*$/, ''))).toContain(`role/${name}`);
});
it('ordinary names look as before', () => {
  expect(kubectlFor('get', { kind: 'Pod', name: 'web-1', namespace: 'kac-demo' }).run).toEqual(['kubectl get pod/web-1 -n kac-demo -o yaml', 'kubectl describe pod/web-1 -n kac-demo']);
  expect(kubectlFor('get', { kind: 'ClusterRole', name: 'system:node' }).run[0]).toBe('kubectl get clusterrole/system:node -o yaml');
  expect(kubectlFor('drain', { kind: 'Node', name: 'worker-1', opts: { ignoreDaemonSets: true } })).toEqual({ run: ['kubectl drain worker-1 --ignore-daemonsets'], verify: ['kubectl get pods -A --field-selector spec.nodeName=worker-1'] });
  expect(kubectlFor('node-logs', { kind: 'Node', name: 'worker-1' }).run[0]).toBe('kubectl get --raw "/api/v1/nodes/worker-1/proxy/logs/?query=kubelet"');
});
