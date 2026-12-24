import { KINDS } from '../../../../packages/core/kinds.ts';
// Starting points for "YAML 적용". Small, valid, and with the good habits (requests, readiness, labels) that the lessons teach.
const APP = 'labels: { app.kubernetes.io/managed-by: hacknyang-kac }';
const POD = `      containers:
      - name: web
        image: nginx:1.27
        ports: [{ name: http, containerPort: 80 }]
        readinessProbe: { httpGet: { path: /, port: http } }
        resources: { requests: { cpu: 50m, memory: 32Mi }, limits: { memory: 64Mi } }
`;
const head = (api: string, kind: string, name: string, ns = true) => `apiVersion: ${api}\nkind: ${kind}\nmetadata:\n  name: ${name}\n${ns ? '  namespace: kac-lab\n' : ''}  ${APP}\n`;
const tpl = (extra = '') => `  template:\n    metadata: { labels: { app: hello, app.kubernetes.io/managed-by: hacknyang-kac } }\n    spec:\n${extra}${POD}`;
const job = (pad: string) => `${pad}template:\n${pad}  spec:\n${pad}    restartPolicy: Never\n${pad}    containers:\n${pad}    - { name: work, image: busybox:1.37, command: [sh, -c, "date; echo done"] }\n`;
const deployment = head('apps/v1', 'Deployment', 'hello') + `spec:\n  replicas: 2\n  selector: { matchLabels: { app: hello } }\n${tpl()}`;
const service = head('v1', 'Service', 'hello') + 'spec:\n  selector: { app: hello }\n  ports: [{ port: 80, targetPort: http }]\n';
export const TEMPLATES: Record<string, string> = {
  'Deployment + Service': `${head('v1', 'Namespace', 'kac-lab', false)}---\n${deployment}---\n${service}`,
  Deployment: deployment, Service: service,
  Pod: head('v1', 'Pod', 'hello') + 'spec:\n' + POD.replace(/^ {4}/gm, ''),
  StatefulSet: head('apps/v1', 'StatefulSet', 'hello') + `spec:\n  serviceName: hello\n  replicas: 2\n  selector: { matchLabels: { app: hello } }\n${tpl()}`,
  DaemonSet: head('apps/v1', 'DaemonSet', 'hello') + `spec:\n  selector: { matchLabels: { app: hello } }\n${tpl()}`,
  Job: head('batch/v1', 'Job', 'hello') + 'spec:\n  backoffLimit: 2\n' + job('  '),
  CronJob: head('batch/v1', 'CronJob', 'hello') + 'spec:\n  schedule: "*/5 * * * *"\n  concurrencyPolicy: Forbid\n  jobTemplate:\n    spec:\n' + job('      '),
  ConfigMap: head('v1', 'ConfigMap', 'app-config') + 'data:\n  LOG_LEVEL: info\n',
  Secret: head('v1', 'Secret', 'app-secret') + 'type: Opaque\nstringData:\n  password: change-me\n',
  Namespace: head('v1', 'Namespace', 'kac-lab', false),
  ServiceAccount: head('v1', 'ServiceAccount', 'reader') + 'automountServiceAccountToken: false\n',
  Role: head('rbac.authorization.k8s.io/v1', 'Role', 'pod-reader') + 'rules:\n- apiGroups: [""]\n  resources: [pods]\n  verbs: [get, list, watch]\n',
  RoleBinding: head('rbac.authorization.k8s.io/v1', 'RoleBinding', 'read-pods') + 'subjects:\n- { kind: ServiceAccount, name: reader, namespace: kac-lab }\nroleRef: { apiGroup: rbac.authorization.k8s.io, kind: Role, name: pod-reader }\n',
  Ingress: head('networking.k8s.io/v1', 'Ingress', 'hello') + 'spec:\n  rules:\n  - host: hello.example.com\n    http:\n      paths:\n      - path: /\n        pathType: Prefix\n        backend: { service: { name: hello, port: { number: 80 } } }\n',
  NetworkPolicy: head('networking.k8s.io/v1', 'NetworkPolicy', 'allow-same-namespace') + 'spec:\n  podSelector: {}\n  policyTypes: [Ingress]\n  ingress:\n  - from: [{ podSelector: {} }]\n',
  PersistentVolumeClaim: head('v1', 'PersistentVolumeClaim', 'data') + 'spec:\n  accessModes: [ReadWriteOnce]\n  resources: { requests: { storage: 1Gi } }\n',
  HorizontalPodAutoscaler: head('autoscaling/v2', 'HorizontalPodAutoscaler', 'hello') + 'spec:\n  scaleTargetRef: { apiVersion: apps/v1, kind: Deployment, name: hello }\n  minReplicas: 2\n  maxReplicas: 5\n  metrics:\n  - type: Resource\n    resource: { name: cpu, target: { type: Utilization, averageUtilization: 70 } }\n',
  PodDisruptionBudget: head('policy/v1', 'PodDisruptionBudget', 'hello') + 'spec:\n  minAvailable: 1\n  selector: { matchLabels: { app: hello } }\n',
};
/** The template of a kind, in the namespace that is chosen. A kind without one gets its first lines, so nothing has to be looked up. */
export function templateFor(kind: string | null, gvr: string | null, ns: string): string {
  // both come from the address, which a link may have written: only names are taken, never lines of YAML
  if (!kind || !(Object.hasOwn(TEMPLATES, kind) || /^[A-Za-z][A-Za-z0-9]{0,62}$/.test(kind)) || (gvr && !/^[a-z0-9.-]+\/v\d+(?:(?:alpha|beta)\d+)?\/[a-z0-9-]+$/.test(gvr))) return TEMPLATES['Deployment + Service'];
  const known = Object.hasOwn(TEMPLATES, kind) && TEMPLATES[kind]; if (known) return ns && kind !== 'Deployment + Service' ? known.replaceAll('namespace: kac-lab', `namespace: ${ns}`) : known;
  const [g, v] = (gvr ?? '').split('/'), api = g && v ? (g === 'core' ? v : `${g}/${v}`) : 'v1';
  return head(api, kind, `my-${kind.toLowerCase()}`, KINDS.find((k) => k.kind === kind && (k.group || 'core') === g)?.namespaced ?? true).replace('namespace: kac-lab', `namespace: ${ns || 'default'}`) + '# spec:\n';
}
