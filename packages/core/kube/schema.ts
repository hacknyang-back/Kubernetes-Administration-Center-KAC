// What the practice cluster knows of the Kubernetes API: kinds with their short names, and the fields of each kind.
// The table drives three things: "unknown field" answers, type errors, and `kubectl explain`.
// Fields follow the API reference (https://kubernetes.io/docs/reference/kubernetes-api/); rarely used ones are left out and are then reported
// as not known to the practice cluster (NOT as wrong) — see `KNOWN_ELSEWHERE`.
import { KINDS } from '../kinds.ts';

export type KKind = { kind: string; group: string; version: string; resource: string; namespaced: boolean; short: string[]; crd?: boolean };
const SHORT: Record<string, string> = {
  Pod: 'po', Service: 'svc', Deployment: 'deploy', ReplicaSet: 'rs', StatefulSet: 'sts', DaemonSet: 'ds', CronJob: 'cj', Namespace: 'ns', Node: 'no', ConfigMap: 'cm', ServiceAccount: 'sa', PersistentVolume: 'pv', PersistentVolumeClaim: 'pvc',
  StorageClass: 'sc', Ingress: 'ing', NetworkPolicy: 'netpol', HorizontalPodAutoscaler: 'hpa', PodDisruptionBudget: 'pdb', PriorityClass: 'pc', ResourceQuota: 'quota', LimitRange: 'limits', CustomResourceDefinition: 'crd crds', Event: 'ev', Gateway: 'gtw', GatewayClass: 'gc',
};
const CRD_KINDS = ['Gateway', 'GatewayClass', 'HTTPRoute'];
export const BUILTIN: KKind[] = [
  ...KINDS.filter((k) => !CRD_KINDS.includes(k.kind) && !['ServiceCIDR', 'VolumeAttachment', 'Event'].includes(k.kind)).map(({ kind, group, version, resource, namespaced }) => ({ kind, group, version, resource, namespaced, short: SHORT[kind]?.split(' ') ?? [] })),
  { kind: 'CustomResourceDefinition', group: 'apiextensions.k8s.io', version: 'v1', resource: 'customresourcedefinitions', namespaced: false, short: ['crd', 'crds'] },
];
export const apiVersionOf = (k: { group: string; version: string }) => (k.group ? `${k.group}/${k.version}` : k.version);
/** Kinds this cluster serves: the built-in ones and those of the installed CRDs. */
export function kindsOf(s: Record<string, any[]>): KKind[] {
  return [...BUILTIN, ...(s.customresourcedefinitions ?? []).map((c): KKind => ({ kind: c.spec.names.kind, group: c.spec.group, version: c.spec.versions.find((v: any) => v.storage)?.name ?? c.spec.versions[0].name, resource: c.spec.names.plural, namespaced: c.spec.scope === 'Namespaced', short: c.spec.names.shortNames ?? [], crd: true }))];
}
/** "deploy", "deployments.apps", "Deployment", "pods" → the kind. */
export function findKind(s: Record<string, any[]>, word: string): KKind | undefined {
  const [w, ...g] = word.toLowerCase().split('.'), group = g.join('.');
  return kindsOf(s).find((k) => (k.resource === w || k.kind.toLowerCase() === w || k.short.includes(w)) && (!group || k.group === group || `${k.version}.${k.group}` === group));
}

// ── fields: "name[!]:type". s text, i whole number, b yes/no, q quantity, is number or text, m map of text, mq map of quantities, o any object, (A|B) one of, [x] list, Name another entry
const TEXT = `
Meta: name:s namespace:s labels:m annotations:m generateName:s ownerReferences:[o] uid:s resourceVersion:s creationTimestamp:s deletionTimestamp:s deletionGracePeriodSeconds:i generation:i finalizers:[s] managedFields:[o] selfLink:s
Selector: matchLabels:m matchExpressions:[SelectorReq]
SelectorReq: key!:s operator!:(In|NotIn|Exists|DoesNotExist) values:[s]
NodeSelectorReq: key!:s operator!:(In|NotIn|Exists|DoesNotExist|Gt|Lt) values:[s]
PodTemplate: metadata:Meta spec:PodSpec
PodSpec: containers!:[Container] initContainers:[Container] ephemeralContainers:[o] volumes:[Volume] restartPolicy:(Always|OnFailure|Never) nodeName:s nodeSelector:m affinity:Affinity tolerations:[Toleration] serviceAccountName:s serviceAccount:s automountServiceAccountToken:b securityContext:PodSecurityContext terminationGracePeriodSeconds:i activeDeadlineSeconds:i dnsPolicy:(ClusterFirst|ClusterFirstWithHostNet|Default|None) dnsConfig:o hostNetwork:b hostPID:b hostIPC:b hostUsers:b priorityClassName:s priority:i preemptionPolicy:(Never|PreemptLowerPriority) topologySpreadConstraints:[Spread] imagePullSecrets:[NameRef] hostname:s subdomain:s setHostnameAsFQDN:b schedulerName:s runtimeClassName:s enableServiceLinks:b shareProcessNamespace:b hostAliases:[o] readinessGates:[o] schedulingGates:[o] overhead:mq resources:Resources os:o resourceClaims:[o]
Container: name!:s image:s command:[s] args:[s] env:[EnvVar] envFrom:[EnvFrom] ports:[ContainerPort] resources:Resources volumeMounts:[VolumeMount] volumeDevices:[o] livenessProbe:Probe readinessProbe:Probe startupProbe:Probe lifecycle:Lifecycle securityContext:SecurityContext imagePullPolicy:(Always|IfNotPresent|Never) workingDir:s stdin:b stdinOnce:b tty:b restartPolicy:(Always|OnFailure|Never) resizePolicy:[o] terminationMessagePath:s terminationMessagePolicy:(File|FallbackToLogsOnError)
Lifecycle: postStart:Handler preStop:Handler stopSignal:s
Handler: exec:Exec httpGet:HttpGet tcpSocket:TcpSocket sleep:Sleep
Sleep: seconds!:i
EnvVar: name!:s value:s valueFrom:EnvSource
EnvSource: configMapKeyRef:KeyRef secretKeyRef:KeyRef fieldRef:FieldRef resourceFieldRef:ResourceFieldRef
KeyRef: name:s key!:s optional:b
FieldRef: fieldPath!:s apiVersion:s
ResourceFieldRef: resource!:s containerName:s divisor:q
EnvFrom: configMapRef:OptRef secretRef:OptRef prefix:s
OptRef: name:s optional:b
NameRef: name:s
ContainerPort: containerPort!:i name:s protocol:(TCP|UDP|SCTP) hostPort:i hostIP:s
Resources: requests:mq limits:mq claims:[o]
VolumeMount: name!:s mountPath!:s readOnly:b subPath:s subPathExpr:s mountPropagation:s recursiveReadOnly:s
Probe: httpGet:HttpGet tcpSocket:TcpSocket exec:Exec grpc:o initialDelaySeconds:i periodSeconds:i timeoutSeconds:i successThreshold:i failureThreshold:i terminationGracePeriodSeconds:i
HttpGet: path:s port!:is host:s scheme:(HTTP|HTTPS) httpHeaders:[NameValue]
NameValue: name!:s value!:s
TcpSocket: port!:is host:s
Exec: command:[s]
SecurityContext: runAsNonRoot:b runAsUser:i runAsGroup:i privileged:b allowPrivilegeEscalation:b readOnlyRootFilesystem:b capabilities:Capabilities seccompProfile:Seccomp seLinuxOptions:o appArmorProfile:o procMount:s
Capabilities: add:[s] drop:[s]
Seccomp: type!:(RuntimeDefault|Localhost|Unconfined) localhostProfile:s
PodSecurityContext: runAsNonRoot:b runAsUser:i runAsGroup:i fsGroup:i fsGroupChangePolicy:s supplementalGroups:[i] seccompProfile:Seccomp seLinuxOptions:o sysctls:[o] appArmorProfile:o
Volume: name!:s emptyDir:EmptyDir configMap:ConfigMapVolume secret:SecretVolume persistentVolumeClaim:ClaimVolume hostPath:HostPath projected:Projected downwardAPI:o nfs:Nfs csi:o ephemeral:o image:o
EmptyDir: medium:s sizeLimit:q
ConfigMapVolume: name:s items:[KeyToPath] defaultMode:i optional:b
SecretVolume: secretName:s items:[KeyToPath] defaultMode:i optional:b
KeyToPath: key!:s path!:s mode:i
ClaimVolume: claimName!:s readOnly:b
HostPath: path!:s type:s
Projected: sources:[o] defaultMode:i
Nfs: server!:s path!:s readOnly:b
Affinity: nodeAffinity:NodeAffinity podAffinity:PodAffinity podAntiAffinity:PodAffinity
NodeAffinity: requiredDuringSchedulingIgnoredDuringExecution:NodeSelector preferredDuringSchedulingIgnoredDuringExecution:[PreferredNode]
NodeSelector: nodeSelectorTerms!:[NodeTerm]
NodeTerm: matchExpressions:[NodeSelectorReq] matchFields:[NodeSelectorReq]
PreferredNode: weight!:i preference!:NodeTerm
PodAffinity: requiredDuringSchedulingIgnoredDuringExecution:[PodTerm] preferredDuringSchedulingIgnoredDuringExecution:[PreferredPod]
PodTerm: labelSelector:Selector topologyKey!:s namespaces:[s] namespaceSelector:Selector matchLabelKeys:[s] mismatchLabelKeys:[s]
PreferredPod: weight!:i podAffinityTerm!:PodTerm
Toleration: key:s operator:(Exists|Equal|Lt|Gt) value:s effect:(NoSchedule|PreferNoSchedule|NoExecute) tolerationSeconds:i
Spread: maxSkew!:i topologyKey!:s whenUnsatisfiable!:(DoNotSchedule|ScheduleAnyway) labelSelector:Selector minDomains:i nodeAffinityPolicy:s nodeTaintsPolicy:s matchLabelKeys:[s]
Pod: spec:PodSpec status:o
Deployment: spec:DeploymentSpec status:o
DeploymentSpec: replicas:i selector!:Selector template!:PodTemplate strategy:DeployStrategy minReadySeconds:i revisionHistoryLimit:i paused:b progressDeadlineSeconds:i
DeployStrategy: type:(RollingUpdate|Recreate) rollingUpdate:RollingDeploy
RollingDeploy: maxSurge:is maxUnavailable:is
ReplicaSet: spec:ReplicaSetSpec status:o
ReplicaSetSpec: replicas:i selector!:Selector template:PodTemplate minReadySeconds:i
StatefulSet: spec:StatefulSetSpec status:o
StatefulSetSpec: serviceName:s replicas:i selector!:Selector template!:PodTemplate volumeClaimTemplates:[ClaimTemplate] podManagementPolicy:(OrderedReady|Parallel) updateStrategy:o minReadySeconds:i revisionHistoryLimit:i persistentVolumeClaimRetentionPolicy:o ordinals:o
ClaimTemplate: apiVersion:s kind:s metadata:Meta spec:ClaimSpec status:o
DaemonSet: spec:DaemonSetSpec status:o
DaemonSetSpec: selector!:Selector template!:PodTemplate updateStrategy:o minReadySeconds:i revisionHistoryLimit:i
Job: spec:JobSpec status:o
JobSpec: template!:PodTemplate completions:i parallelism:i backoffLimit:i activeDeadlineSeconds:i ttlSecondsAfterFinished:i completionMode:(NonIndexed|Indexed) suspend:b selector:Selector manualSelector:b podFailurePolicy:o successPolicy:o backoffLimitPerIndex:i maxFailedIndexes:i podReplacementPolicy:s managedBy:s
CronJob: spec:CronJobSpec status:o
CronJobSpec: schedule!:s jobTemplate!:JobTemplate concurrencyPolicy:(Allow|Forbid|Replace) suspend:b successfulJobsHistoryLimit:i failedJobsHistoryLimit:i startingDeadlineSeconds:i timeZone:s
JobTemplate: metadata:Meta spec:JobSpec
Service: spec:ServiceSpec status:o
ServiceSpec: type:(ClusterIP|NodePort|LoadBalancer|ExternalName) selector:m ports:[ServicePort] clusterIP:s clusterIPs:[s] externalName:s externalIPs:[s] externalTrafficPolicy:(Cluster|Local) internalTrafficPolicy:(Cluster|Local) sessionAffinity:(None|ClientIP) sessionAffinityConfig:o publishNotReadyAddresses:b ipFamilies:[s] ipFamilyPolicy:s loadBalancerIP:s loadBalancerClass:s loadBalancerSourceRanges:[s] allocateLoadBalancerNodePorts:b healthCheckNodePort:i trafficDistribution:s
ServicePort: port!:i targetPort:is nodePort:i protocol:(TCP|UDP|SCTP) name:s appProtocol:s
EndpointSlice: addressType!:(IPv4|IPv6|FQDN) endpoints:[o] ports:[o]
Ingress: spec:IngressSpec status:o
IngressSpec: ingressClassName:s rules:[IngressRule] tls:[IngressTls] defaultBackend:IngressBackend
IngressRule: host:s http:IngressHttp
IngressHttp: paths!:[IngressPath]
IngressPath: path:s pathType!:(Prefix|Exact|ImplementationSpecific) backend!:IngressBackend
IngressBackend: service:IngressService resource:o
IngressService: name!:s port:IngressPort
IngressPort: number:i name:s
IngressTls: hosts:[s] secretName:s
IngressClass: spec:IngressClassSpec
IngressClassSpec: controller:s parameters:o
NetworkPolicy: spec:NetpolSpec
NetpolSpec: podSelector:Selector policyTypes:[(Ingress|Egress)] ingress:[NetpolIn] egress:[NetpolOut]
NetpolIn: from:[NetpolPeer] ports:[NetpolPort]
NetpolOut: to:[NetpolPeer] ports:[NetpolPort]
NetpolPeer: podSelector:Selector namespaceSelector:Selector ipBlock:IpBlock
IpBlock: cidr!:s except:[s]
NetpolPort: port:is protocol:(TCP|UDP|SCTP) endPort:i
ConfigMap: data:m binaryData:m immutable:b
Secret: data:m stringData:m type:s immutable:b
Namespace: spec:o status:o
Node: spec:NodeSpec status:o
NodeSpec: podCIDR:s podCIDRs:[s] unschedulable:b taints:[Taint] providerID:s
Taint: key!:s value:s effect!:(NoSchedule|PreferNoSchedule|NoExecute) timeAdded:s
ServiceAccount: secrets:[o] imagePullSecrets:[NameRef] automountServiceAccountToken:b
Role: rules:[Rule]
ClusterRole: rules:[Rule] aggregationRule:o
Rule: verbs!:[s] apiGroups:[s] resources:[s] resourceNames:[s] nonResourceURLs:[s]
RoleBinding: subjects:[Subject] roleRef!:RoleRef
ClusterRoleBinding: subjects:[Subject] roleRef!:RoleRef
Subject: kind!:(User|Group|ServiceAccount) name!:s namespace:s apiGroup:s
RoleRef: kind!:(Role|ClusterRole) name!:s apiGroup:s
PersistentVolume: spec:VolumeSpec status:o
VolumeSpec: capacity:mq accessModes:[AccessMode] persistentVolumeReclaimPolicy:(Retain|Delete|Recycle) storageClassName:s volumeMode:(Filesystem|Block) hostPath:HostPath local:LocalVolume nfs:Nfs csi:o claimRef:o nodeAffinity:VolumeAffinity mountOptions:[s] volumeAttributesClassName:s
AccessMode: (ReadWriteOnce|ReadOnlyMany|ReadWriteMany|ReadWriteOncePod)
LocalVolume: path!:s fsType:s
VolumeAffinity: required:NodeSelector
PersistentVolumeClaim: spec:ClaimSpec status:o
ClaimSpec: accessModes:[AccessMode] resources:Resources storageClassName:s volumeName:s volumeMode:(Filesystem|Block) selector:Selector dataSource:DataSource dataSourceRef:DataSource volumeAttributesClassName:s
DataSource: kind!:s name!:s apiGroup:s namespace:s
StorageClass: provisioner!:s parameters:m reclaimPolicy:(Delete|Retain) volumeBindingMode:(Immediate|WaitForFirstConsumer) allowVolumeExpansion:b mountOptions:[s] allowedTopologies:[o]
ResourceQuota: spec:QuotaSpec status:o
QuotaSpec: hard:mq scopes:[s] scopeSelector:o
LimitRange: spec:LimitRangeSpec
LimitRangeSpec: limits!:[LimitItem]
LimitItem: type!:(Container|Pod|PersistentVolumeClaim) default:mq defaultRequest:mq max:mq min:mq maxLimitRequestRatio:mq
PriorityClass: value!:i globalDefault:b description:s preemptionPolicy:(Never|PreemptLowerPriority)
HorizontalPodAutoscaler: spec:HpaSpec status:o
HpaSpec: scaleTargetRef!:ScaleRef minReplicas:i maxReplicas!:i metrics:[Metric] behavior:Behavior
ScaleRef: kind!:s name!:s apiVersion:s
Metric: type!:(Resource|Pods|Object|External|ContainerResource) resource:ResourceMetric pods:o object:o external:o containerResource:o
ResourceMetric: name!:s target!:MetricTarget
MetricTarget: type!:(Utilization|AverageValue|Value) averageUtilization:i averageValue:q value:q
Behavior: scaleUp:ScaleRules scaleDown:ScaleRules
ScaleRules: stabilizationWindowSeconds:i selectPolicy:(Max|Min|Disabled) policies:[o] tolerance:q
PodDisruptionBudget: spec:PdbSpec status:o
PdbSpec: minAvailable:is maxUnavailable:is selector:Selector unhealthyPodEvictionPolicy:s
CustomResourceDefinition: spec:CrdSpec status:o
CrdSpec: group!:s names!:CrdNames scope!:(Namespaced|Cluster) versions!:[CrdVersion] conversion:o preserveUnknownFields:b
CrdNames: plural!:s singular:s kind!:s listKind:s shortNames:[s] categories:[s]
CrdVersion: name!:s served!:b storage!:b schema:o subresources:o additionalPrinterColumns:[o] deprecated:b
Lease: spec:o
CSIDriver: spec:o
GatewayClass: spec:GatewayClassSpec status:o
GatewayClassSpec: controllerName!:s description:s parametersRef:o
Gateway: spec:GatewaySpec status:o
GatewaySpec: gatewayClassName!:s listeners!:[Listener] addresses:[o] infrastructure:o
Listener: name!:s port!:i protocol!:(HTTP|HTTPS|TLS|TCP|UDP) hostname:s allowedRoutes:AllowedRoutes tls:o
AllowedRoutes: namespaces:RouteNamespaces kinds:[o]
RouteNamespaces: from:(All|Same|Selector|None) selector:Selector
HTTPRoute: spec:HttpRouteSpec status:o
HttpRouteSpec: parentRefs:[ParentRef] hostnames:[s] rules:[HttpRule]
ParentRef: name!:s namespace:s kind:s group:s sectionName:s port:i
HttpRule: name:s matches:[HttpMatch] backendRefs:[BackendRef] filters:[o] timeouts:o
HttpMatch: path:PathMatch headers:[o] method:s queryParams:[o]
PathMatch: type:(PathPrefix|Exact|RegularExpression) value:s
BackendRef: name!:s port:i weight:i kind:s group:s namespace:s filters:[o]
`;
export type Field = { name: string; required: boolean; type: string };
const TYPES = new Map<string, Field[] | string>();
for (const line of TEXT.trim().split('\n')) {
  const i = line.indexOf(':'), name = line.slice(0, i), rest = line.slice(i + 1).trim();
  TYPES.set(name, rest.startsWith('(') ? rest : rest.split(' ').map((f) => { const j = f.indexOf(':'); return { name: f.slice(0, j).replace('!', ''), required: f[j - 1] === '!', type: f.slice(j + 1) }; }));
}
const TOP: Field[] = [{ name: 'apiVersion', required: false, type: 's' }, { name: 'kind', required: false, type: 's' }, { name: 'metadata', required: false, type: 'Meta' }];
export const fieldsOf = (type: string): Field[] | null => { const t = TYPES.get(type); return Array.isArray(t) ? t : null; };
export const hasSchema = (kind: string) => TYPES.has(kind);
/** Real fields that the table leaves out: said to be "not simulated", never "wrong". */
const KNOWN_ELSEWHERE = /^(status|managedFields)$/;

export type Issue = { path: string; kind: 'unknown' | 'type' | 'required' | 'enum'; text: string };
const GO: Record<string, string> = { s: 'string', i: 'int32', b: 'bool', m: 'map[string]string', mq: 'map[string]Quantity', q: 'Quantity', is: 'IntOrString', o: 'object' };
const said = (v: unknown) => (Array.isArray(v) ? 'array' : v === null ? 'null' : typeof v === 'object' ? 'object' : typeof v === 'boolean' ? 'bool' : typeof v);
const QUANTITY = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+|n|u|m|k|M|G|T|P|E|Ki|Mi|Gi|Ti|Pi|Ei)?$/;

function walk(type: string, v: any, path: string, owner: string, out: Issue[]): void {
  if (v === null || v === undefined) return;
  const wrong = (want: string) => out.push({ path, kind: 'type', text: `json: cannot unmarshal ${said(v)} into Go struct field ${owner}${path.replace(/\[\d+\]/g, '')} of type ${want}` });
  if (type.startsWith('[')) { if (!Array.isArray(v)) return void wrong(`[]${type.slice(1, -1).replace(/^\(.*/, 'string')}`.replace('[]s', '[]string')); v.forEach((x, i) => walk(type.slice(1, -1), x, `${path}[${i}]`, owner, out)); return; }
  if (type.startsWith('(')) { if (typeof v !== 'string') return void wrong('string'); const all = type.slice(1, -1).split('|'); if (!all.includes(v)) out.push({ path, kind: 'enum', text: `Unsupported value: ${JSON.stringify(v)}: supported values: ${all.map((x) => JSON.stringify(x)).join(', ')}` }); return; }
  if (type === 's') { if (typeof v !== 'string') wrong('string'); return; }
  if (type === 'i') { if (!Number.isInteger(v)) wrong('int32'); return; }
  if (type === 'b') { if (typeof v !== 'boolean') wrong('bool'); return; }
  if (type === 'q') { if (!QUANTITY.test(String(v))) out.push({ path, kind: 'type', text: 'quantities must match the regular expression \'^([+-]?[0-9.]+)([eEinumkKMGTP]*[-+]?[0-9]*)$\'' }); return; }
  if (type === 'is') { if (typeof v !== 'string' && !Number.isInteger(v)) wrong('IntOrString'); return; }
  if (type === 'o') return;
  if (type === 'm' || type === 'mq') {
    if (typeof v !== 'object' || Array.isArray(v)) return void wrong(GO[type]);
    for (const [k, x] of Object.entries(v)) if (type === 'mq') walk('q', x, `${path}.${k}`, owner, out); else if (typeof x !== 'string' && x !== null) out.push({ path: `${path}.${k}`, kind: 'type', text: `json: cannot unmarshal ${said(x)} into Go struct field ${owner}${path} of type string` });
    return;
  }
  const t = TYPES.get(type); if (typeof t === 'string') return walk(t, v, path, owner, out);
  if (typeof v !== 'object' || Array.isArray(v)) return void wrong(type);
  fields(t!, v, path, owner, out);
}
function fields(list: Field[], v: any, path: string, owner: string, out: Issue[]) {
  const at = (n: string) => (path ? `${path}.${n}` : n);
  for (const k of Object.keys(v)) if (!list.some((f) => f.name === k) && !KNOWN_ELSEWHERE.test(k)) out.push({ path: at(k), kind: 'unknown', text: `unknown field "${at(k)}"` });
  for (const f of list) if (v[f.name] === undefined || v[f.name] === null || (f.required && (v[f.name] === '' || (Array.isArray(v[f.name]) && !v[f.name].length)))) { if (f.required) out.push({ path: at(f.name), kind: 'required', text: 'Required value' }); } else walk(f.type, v[f.name], at(f.name), owner, out);
}
/** Everything about an object that the API server would refuse because of its shape. */
export function shapeIssues(o: any): Issue[] {
  const t = TYPES.get(o.kind); const out: Issue[] = [];
  if (Array.isArray(t)) fields([...TOP, ...t], o, '', `${o.kind}.`, out); else fields(TOP, { metadata: o.metadata }, '', `${o.kind}.`, out);
  return out;
}
/** How many letters must change to get from one word to the other. */
export const far = (a: string, b: string) => { const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]); for (let j = 1; j <= b.length; j++) d[0][j] = j; for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + +(a[i - 1] !== b[j - 1])); return d[a.length][b.length]; };
/** The field a mistyped name was probably meant to be. */
export function nearest(kind: string, path: string): string | null {
  const parts = path.replace(/\[\d+\]/g, '').split('.'), bad = parts.pop()!; let list: Field[] | null = [...TOP, ...(fieldsOf(kind) ?? [])];
  for (const p of parts) { const f: Field | undefined = list?.find((x) => x.name === p); list = f ? fieldsOf(f.type.replace(/^\[|\]$/g, '')) : null; }
  const best = (list ?? []).map((f) => ({ n: f.name, d: far(bad.toLowerCase(), f.name.toLowerCase()) })).sort((a, b) => a.d - b.d)[0];
  return best && best.d <= Math.max(2, bad.length / 3) ? best.n : null;
}
const show = (t: string): string => (t.startsWith('[') ? `<[]${show(t.slice(1, -1)).slice(1, -1)}>` : t.startsWith('(') ? '<string>' : typeof TYPES.get(t) === 'string' ? '<string>' : `<${({ ...GO, i: 'integer', b: 'boolean', o: 'Object' } as any)[t] ?? t}>`);
/** `kubectl explain deploy.spec.strategy`: the field table, without the sentences of the real documentation. */
export function explain(k: KKind, path: string[]): { type: string; fields: Field[] | null; enums: string[] } | null {
  let type = k.kind, list: Field[] | null = [...TOP, ...(fieldsOf(k.kind) ?? [])], shown = k.kind;
  for (const p of path) { const f = list?.find((x) => x.name === p); if (!f) return null; type = f.type.replace(/^\[|\]$/g, ''); shown = f.type; list = fieldsOf(type); }
  const e = type.startsWith('(') ? type : TYPES.get(type);
  return { type: show(shown), fields: list, enums: typeof e === 'string' ? e.slice(1, -1).split('|') : [] };
}
export const typeText = show;
