// Equivalent kubectl commands for every KAC action + a command to verify the result.
import { sh } from './shell.ts';
const n = (ns?: string | null) => (ns ? ` -n ${sh(ns)}` : '');
const kindArg = (kind: string) => kind.toLowerCase();

/** The command that does what KAC's one-shot exec did: KAC passes the words on without a shell, so none of them may mean something to the reader's shell. */
export const execLine = (a: { namespace: string; name: string; container: string; argv: string[] }) => `kubectl exec ${sh(a.name)}${n(a.namespace)} -c ${sh(a.container)} -- ${a.argv.map(sh).join(' ')}`;

/** kubectl opens 127.0.0.1 unless told otherwise, and that is KAC's own address: the Pod's page would be sent KAC's cookie, because cookies ignore ports. */
export const portForwardLine = (a: { namespace: string; name: string; port: string | number; kacHost?: string }) => `kubectl port-forward --address ${a.kacHost === '127.0.0.2' ? '127.0.0.3' : '127.0.0.2'} ${sh(`pod/${a.name}`)}${n(a.namespace)} ${sh(`:${a.port}`)}`;

export type Cmd = { run: string[]; verify: string[] };

export function kubectlFor(action: string, a: { kind: string; name: string; namespace?: string | null; replicas?: number; revision?: number; opts?: any; container?: string }): Cmd {
  const r = sh(`${kindArg(a.kind)}/${a.name}`), name = sh(a.name), N = n(a.namespace);
  switch (action) {
    case 'scale': return { run: [`kubectl scale ${r} --replicas=${a.replicas}${N}`], verify: [`kubectl get ${r}${N}`, `kubectl rollout status ${r}${N}`] };
    case 'restart': return { run: [`kubectl rollout restart ${r}${N}`], verify: [`kubectl rollout status ${r}${N}`, `kubectl get rs${N} -o wide`] };
    case 'rollback': return { run: [`kubectl rollout undo ${r}${a.revision ? ` --to-revision=${a.revision}` : ''}${N}`], verify: [`kubectl rollout status ${r}${N}`, `kubectl rollout history ${r}${N}`] };
    case 'delete': return { run: [`kubectl delete ${r}${N}`], verify: [`kubectl get ${r}${N}  # NotFound 이면 삭제 완료`] };
    case 'apply': return { run: [`kubectl apply --server-side --field-manager=hacknyang-kac -f <파일>`], verify: [`kubectl get ${r}${N} -o yaml`] };
    case 'dry-run': return { run: [`kubectl apply --server-side --field-manager=hacknyang-kac --dry-run=server -f <파일>`, `kubectl diff --server-side -f <파일>`], verify: [] };
    case 'cordon': return { run: [`kubectl cordon ${name}`], verify: [`kubectl get node ${name}  # STATUS에 SchedulingDisabled`] };
    case 'uncordon': return { run: [`kubectl uncordon ${name}`], verify: [`kubectl get node ${name}`] };
    case 'drain': return { run: [`kubectl drain ${name}${a.opts?.ignoreDaemonSets ? ' --ignore-daemonsets' : ''}${a.opts?.deleteEmptyDirData ? ' --delete-emptydir-data' : ''}${a.opts?.force ? ' --force' : ''}`], verify: [`kubectl get pods -A --field-selector ${sh(`spec.nodeName=${a.name}`)}`] };
    case 'logs': return { run: [`kubectl logs ${name}${N}${a.container ? ` -c ${sh(a.container)}` : ''}${a.opts?.previous ? ' --previous' : ''}${a.opts?.follow ? ' -f' : ''}`], verify: [] };
    case 'node-logs': return { run: [`kubectl get --raw "/api/v1/nodes/${encodeURIComponent(a.name)}/proxy/logs/?query=${encodeURIComponent(a.opts?.query ?? 'kubelet')}"`], verify: [] };
    case 'label': return { run: [`kubectl label ${r}${N} ${a.opts?.set ?? '<key>=<value>'} --overwrite`], verify: [`kubectl get ${r}${N} --show-labels`] };
    case 'taint': return { run: [`kubectl taint node ${name} ${a.opts?.set ?? '<key>=<value>:<effect>'}`], verify: [`kubectl describe node ${name} | grep Taints`] };
    default: return { run: [`kubectl get ${r}${N} -o yaml`, `kubectl describe ${r}${N}`], verify: [] };
  }
}
