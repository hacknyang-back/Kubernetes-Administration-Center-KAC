// Shape checks for manifests typed in the labs: the first reason an API server would refuse them, or null.
// Same form as the server's own field errors ("rules[0].verbs: Required value: …").
type Problem = string | null;
type Check = (v: any, path: string) => Problem;
const isMap = (v: any) => v !== null && typeof v === 'object' && !Array.isArray(v);
const what = (v: any) => (v == null ? '빈 값' : Array.isArray(v) ? '목록' : isMap(v) ? '묶음(map)' : JSON.stringify(v));
const invalid = (path: string, v: any, why: string) => `${path}: Invalid value: ${what(v)}: ${why}`;
const required = (path: string, why = '') => `${path}: Required value${why ? `: ${why}` : ''}`;
const oneOf = (path: string, v: any, ok: string[]) => (ok.includes(v) ? null : `${path}: Unsupported value: ${what(v)}: supported values: ${ok.join(', ')}`);
const first = (...ps: (Problem | (() => Problem))[]): Problem => { for (const p of ps) { const r = typeof p === 'function' ? p() : p; if (r) return r; } return null; };

const list = (v: any, path: string, each: Check): Problem => {
  if (v == null) return null;
  if (!Array.isArray(v)) return invalid(path, v, '목록이어야 합니다 (줄마다 "- " 또는 [ ])');
  return first(...v.map((x, i) => () => each(x, `${path}[${i}]`)));
};
const text: Check = (v, path) => (typeof v === 'string' ? null : invalid(path, v, '문자열이어야 합니다'));
const texts = (v: any, path: string) => list(v, path, text);
const maps = (v: any, path: string, each: Check) => list(v, path, (x, p) => (isMap(x) ? each(x, p) : invalid(p, x, '필드 묶음(이름: 값)이어야 합니다')));

const metadata = (o: any): Problem => first(
  o?.metadata?.name == null || o.metadata.name === '' ? required('metadata.name') : text(o.metadata.name, 'metadata.name'),
  () => (o.metadata.namespace == null ? null : text(o.metadata.namespace, 'metadata.namespace')));

export function rbacProblem(o: any): Problem {
  if (!['Role', 'ClusterRole', 'RoleBinding', 'ClusterRoleBinding'].includes(o?.kind)) return 'Role/ClusterRole/RoleBinding/ClusterRoleBinding만 적용할 수 있습니다';
  const rule: Check = (r, p) => first(
    texts(r.apiGroups, `${p}.apiGroups`), texts(r.resources, `${p}.resources`), texts(r.verbs, `${p}.verbs`), texts(r.resourceNames, `${p}.resourceNames`), texts(r.nonResourceURLs, `${p}.nonResourceURLs`),
    r.verbs?.length ? null : required(`${p}.verbs`, 'verbs must contain at least one value'),
    r.nonResourceURLs?.length ? null : first(r.apiGroups?.length ? null : required(`${p}.apiGroups`, 'resource rules must supply at least one api group (core는 "")'), r.resources?.length ? null : required(`${p}.resources`, 'resource rules must supply at least one resource')));
  const subject: Check = (s, p) => first(
    oneOf(`${p}.kind`, s.kind, ['User', 'Group', 'ServiceAccount']), s.name ? text(s.name, `${p}.name`) : required(`${p}.name`),
    s.kind === 'ServiceAccount' ? (s.namespace ? text(s.namespace, `${p}.namespace`) : o.kind === 'ClusterRoleBinding' ? required(`${p}.namespace`) : null) : null);
  return first(metadata(o), () => (o.kind.endsWith('Binding')
    ? first(maps(o.subjects, 'subjects', subject),
      !isMap(o.roleRef) ? (o.roleRef == null ? required('roleRef') : invalid('roleRef', o.roleRef, '필드 묶음(kind, name)이어야 합니다')) : null,
      () => first(oneOf('roleRef.kind', o.roleRef.kind, o.kind === 'RoleBinding' ? ['Role', 'ClusterRole'] : ['ClusterRole']), o.roleRef.name ? text(o.roleRef.name, 'roleRef.name') : required('roleRef.name')))
    : maps(o.rules, 'rules', rule)));
}

const cidr: Check = (v, p) => {
  const m = typeof v === 'string' ? /^([0-9a-f:.]+)\/(\d{1,3})$/i.exec(v) : null; const v6 = !!m?.[1].includes(':');
  return m && +m[2] <= (v6 ? 128 : 32) && (v6 || (/^\d+(\.\d+){3}$/.test(m[1]) && m[1].split('.').every((x) => +x <= 255))) ? null : invalid(p, v, 'must be a valid CIDR address (예: 10.0.0.0/8)');
};
const selector: Check = (s, p) => {
  if (!isMap(s)) return invalid(p, s, '{} 또는 matchLabels/matchExpressions 묶음이어야 합니다');
  return first(
    s.matchLabels == null ? null : isMap(s.matchLabels) ? first(...Object.entries(s.matchLabels).map(([k, v]) => text(v, `${p}.matchLabels.${k}`))) : invalid(`${p}.matchLabels`, s.matchLabels, '묶음(라벨: 값)이어야 합니다'),
    maps(s.matchExpressions, `${p}.matchExpressions`, (e, q) => first(e.key ? text(e.key, `${q}.key`) : required(`${q}.key`), oneOf(`${q}.operator`, e.operator, ['In', 'NotIn', 'Exists', 'DoesNotExist']), texts(e.values, `${q}.values`),
      /In$/.test(e.operator) && !e.values?.length ? required(`${q}.values`, 'In, NotIn에는 values가 필요합니다') : null)));
};
export function policyProblem(o: any): Problem {
  if (o?.kind !== 'NetworkPolicy') return 'kind: NetworkPolicy 문서가 아닙니다';
  const peer: Check = (r, p) => {
    if (!r.podSelector && !r.namespaceSelector && !r.ipBlock) return required(p, 'podSelector, namespaceSelector, ipBlock 가운데 하나가 필요합니다');
    if (r.ipBlock) return r.podSelector || r.namespaceSelector ? `${p}: Forbidden: ipBlock은 다른 selector와 함께 쓸 수 없습니다` : first(cidr(r.ipBlock.cidr, `${p}.ipBlock.cidr`), list(r.ipBlock.except, `${p}.ipBlock.except`, cidr));
    return first(r.podSelector ? selector(r.podSelector, `${p}.podSelector`) : null, r.namespaceSelector ? selector(r.namespaceSelector, `${p}.namespaceSelector`) : null);
  };
  const port: Check = (r, p) => first(r.protocol == null ? null : oneOf(`${p}.protocol`, r.protocol, ['TCP', 'UDP', 'SCTP']),
    r.port == null || (Number.isInteger(r.port) && r.port > 0 && r.port < 65536) || (typeof r.port === 'string' && /[a-z]/.test(r.port)) ? null : invalid(`${p}.port`, r.port, '1~65535의 숫자(따옴표 없이) 또는 영문자가 든 포트 이름이어야 합니다'),
    r.endPort == null || (Number.isInteger(r.endPort) && r.endPort >= r.port) ? null : invalid(`${p}.endPort`, r.endPort, 'port 이상인 숫자여야 합니다'));
  const rules = (dir: 'ingress' | 'egress', peers: 'from' | 'to') => maps(o.spec[dir], `spec.${dir}`, (r, p) => first(maps(r[peers], `${p}.${peers}`, peer), maps(r.ports, `${p}.ports`, port)));
  return first(metadata(o), () => (o.spec == null ? required('spec') : isMap(o.spec) ? null : invalid('spec', o.spec, '필드 묶음이어야 합니다')),
    // newer API servers read a missing podSelector as {}; the lab asks for it because "every Pod" should be a choice
    () => (o.spec.podSelector == null ? required('spec.podSelector', '모든 Pod를 고르려면 podSelector: {} 로 적습니다') : selector(o.spec.podSelector, 'spec.podSelector')),
    () => list(o.spec.policyTypes, 'spec.policyTypes', (v, p) => oneOf(p, v, ['Ingress', 'Egress'])), () => rules('ingress', 'from'), () => rules('egress', 'to'));
}
