// Commands shown for copying: a hostile object name must reach kubectl as one word, not as shell syntax.
import { it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { execLine, kubectlFor, portForwardLine } from '../../packages/core/kubectl.ts';
import { canI } from '../../packages/core/rbac.ts';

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
it.each([['a`echo INJECTED`'], ['x>/dev/null'], ['a(b)'], ['#c'], ['~'], ['a*'], ['back\\slash'], ['!!'], ['$HOME'], ["it's"], ['']])('exec: the argument %s reaches the Pod as it was typed', (arg) => {
  const line = execLine({ namespace: 'kac-demo', name: 'web-1', container: 'web', argv: ['echo', arg, 'end'] });
  expect(words(line)).toEqual(['exec', 'web-1', '-n', 'kac-demo', '-c', 'web', '--', 'echo', arg, 'end']);
});
it('exec: an ordinary command looks as before', () => { expect(execLine({ namespace: 'kac-demo', name: 'web-1', container: 'web', argv: ['cat', '/etc/resolv.conf'] })).toBe('kubectl exec web-1 -n kac-demo -c web -- cat /etc/resolv.conf'); });
it('auth can-i: the namespace is one argument', () => { expect(words(canI({ user: '', verb: 'get', group: '', resource: 'pods', namespace: 'a;echo INJECTED' }))).toEqual(['auth', 'can-i', 'get', 'pods', '-n', 'a;echo INJECTED']); });
it("port-forward: the command does not open KAC's own address, kubectl's default", () => {
  expect(portForwardLine({ namespace: 'kac-demo', name: 'web-1', port: '80', kacHost: '127.0.0.1' })).toBe('kubectl port-forward --address 127.0.0.2 pod/web-1 -n kac-demo :80');
  expect(portForwardLine({ namespace: 'kac-demo', name: 'web-1', port: '80', kacHost: '127.0.0.2' })).toContain('--address 127.0.0.3 ');
});
