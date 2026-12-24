// Lessons on the practice cluster (kube/bench.ts). A step is finished by what the cluster looks like, or by what the student has seen in the terminal.
// Checked against kubernetes.io for v1.38 on 2026-12-24.
import type { Lesson, LessonStep, Quiz } from './lessons.ts';
import type { Bench } from './kube/bench.ts';
import { cond, get, list, type World } from './kube/world.ts';
import { podView } from './podstatus.ts';

const cmd = (line: string) => ({ type: 'cmd', line });
/** The student saw it, whichever command showed it. */
const saw = (st: Bench, re: RegExp) => st.log.some((l) => l.k === 'out' && re.test(l.text));
const pods = (w: World, app: string) => list(w, 'pods', 'default').filter((p) => p.metadata.labels?.app === app && !p.metadata.deletionTimestamp);
const ready = (p: any) => !!p && cond(p, 'Ready')?.status === 'True';
const pod = (w: World, name: string) => get(w, 'pods', 'default', name);
const box = (p: any, i = 0) => p?.status?.containerStatuses?.[i];
/** A step solved by one command, sent once and then again every ten seconds while the step stays open. */
const step = (title: string, body: string, task: string, line: string, done: (st: Bench) => boolean, solve: (st: Bench) => string | null = () => line, near?: (st: Bench) => string | null): LessonStep => ({ near, title, body, task, kubectl: line, coach: 'terminal', done, solve: (st: Bench) => { const l = solve(st); return l && (st.typed.at(-1) !== l || st.w.t % 10 === 0) ? cmd(l) : null; } });
const greeting = (st: Bench): string | undefined => get(st.w, 'configmaps', 'default', 'hello')?.data?.GREETING;

const app = (name: string, spec: string, replicas = 1) => `apiVersion: apps/v1
kind: Deployment
metadata:
  name: ${name}
spec:
  replicas: ${replicas}
  selector:
    matchLabels: { app: ${name} }
  template:
    metadata:
      labels: { app: ${name} }
    spec:
${spec}`;

export const KUBE_LESSONS: Lesson[] = [
  {
    id: 'configmap', engine: 'kube', track: '구성', title: 'ConfigMap: 설정을 이미지 밖에 두기', level: '입문', minutes: 9, concepts: ['ConfigMap', '환경 변수', '볼륨', 'rollout restart'], refs: ['k8s-configmap'],
    summary: '같은 ConfigMap을 환경 변수와 파일로 넣고, 값을 바꿨을 때 어느 쪽만 새 값이 되는지 봅니다.', chips: ['kubectl get cm', 'kubectl get pods', 'kubectl logs deploy/hello'],
    preset: { scene: { files: { 'hello.yaml': app('hello', `      containers:
      - name: hello
        image: busybox:1.37
        command: [sh, -c, 'while true; do echo "env=$GREETING file=$(cat /etc/hello/GREETING)"; sleep 3; done']
        env:
        - name: GREETING
          valueFrom: { configMapKeyRef: { name: hello, key: GREETING } }
        volumeMounts:
        - { name: conf, mountPath: /etc/hello }
      volumes:
      - name: conf
        configMap: { name: hello }
`) } } },
    steps: [
      step('ConfigMap 만들기', '설정값을 이미지 안에 넣으면 값 하나를 바꿀 때마다 이미지를 새로 만들어야 합니다. ConfigMap은 설정을 이미지 밖에 이름표를 붙여 둔 것입니다. 비밀이 아닌 값만 넣고, 전체 크기는 1MiB를 넘을 수 없습니다.', 'GREETING=annyeong 값을 가진 ConfigMap hello를 만드세요.', 'kubectl create configmap hello --from-literal=GREETING=annyeong', (st) => greeting(st) === 'annyeong', undefined, (st) => { const m = get(st.w, 'configmaps', 'default', 'hello'); return m && greeting(st) !== 'annyeong' ? `ConfigMap hello는 있지만 GREETING이 "${greeting(st) ?? '없음'}"입니다. kubectl edit configmap hello로 annyeong으로 고치세요.` : null; }),
      step('두 가지 방법으로 쓰는 앱 띄우기', 'hello.yaml은 같은 값을 환경 변수로도, /etc/hello 폴더의 파일로도 받습니다. 오른쪽 파일 목록에서 열어 보고 적용하세요.', 'hello.yaml을 적용하고 Pod가 Running이 될 때까지 기다리세요.', 'kubectl apply -f hello.yaml', (st) => pods(st.w, 'hello').some(ready)),
      step('앱이 받은 값 보기', '앱은 3초마다 두 값을 적습니다. 지금은 둘 다 같습니다.', '로그에서 env와 file 값을 확인하세요.', 'kubectl logs deploy/hello --tail=3', (st) => saw(st, /env=\S+ file=\S+/)),
      step('ConfigMap 값 바꾸기', '이제 ConfigMap만 바꿉니다. Pod는 건드리지 않습니다.', 'GREETING을 hello로 바꾸세요.', `kubectl patch configmap hello -p '{"data":{"GREETING":"hello"}}'`, (st) => greeting(st) === 'hello', undefined, (st) => (['annyeong', 'hello'].includes(greeting(st) ?? '') ? null : `지금 GREETING은 "${greeting(st) ?? '없음'}"입니다. hello로 바꾸세요.`)),
      step('무엇이 바뀌었나', '볼륨으로 넣은 파일은 kubelet이 주기적으로 맞춰 주므로 조금 뒤 새 값이 됩니다. 환경 변수는 컨테이너가 시작할 때 한 번 정해지므로 그대로입니다. subPath로 넣은 파일도 바뀌지 않습니다.', '잠시 기다렸다가 로그를 다시 보고, 두 값이 달라진 줄을 찾으세요.', 'kubectl logs deploy/hello --tail=3', (st) => { const l = st.log.filter((x) => x.k === 'out').flatMap((x) => [...x.text.matchAll(/env=(\S+) file=(\S+)/g)]); return l.some((m) => m[1] !== m[2]); }, (st) => (st.w.t % 4 ? null : `kubectl logs deploy/hello --tail=${2 + (st.typed.length % 5)}`)),
      step('환경 변수에도 새 값 넣기', 'Pod를 새로 만들면 새 값을 읽습니다. rollout restart는 Pod를 하나씩 바꿔 줍니다.', 'Deployment hello를 다시 시작하고, 로그의 두 값이 같아졌는지 보세요.', 'kubectl rollout restart deploy/hello', (st) => { const p = pods(st.w, 'hello'); return !!get(st.w, 'deployments', 'default', 'hello')?.spec.template.metadata.annotations && p.length === 1 && p.every(ready); }),
    ],
    myths: [['ConfigMap을 고치면 앱이 바로 새 설정으로 돈다.', '환경 변수는 Pod를 새로 만들어야 바뀝니다. 볼륨의 파일은 바뀌지만, 앱이 파일을 다시 읽어야 효과가 있습니다.'], ['비밀번호도 ConfigMap에 넣으면 된다.', 'ConfigMap은 비밀을 지키지 않습니다. Secret을 쓰고 권한을 좁히세요.']],
    card: ['ConfigMap = 이미지 밖에 둔 설정. 최대 1MiB, 같은 Namespace의 Pod만 씁니다.', '환경 변수(env, envFrom): 시작할 때 한 번 읽습니다.', '볼륨: 파일로 보이고, 조금 뒤 스스로 새 값이 됩니다(subPath는 예외).', '확실하게 바꾸기: kubectl rollout restart deploy/이름', 'immutable: true로 두면 실수로 바꿀 수 없습니다.'],
    caveats: ['연습장에서는 파일이 몇 초 만에 바뀝니다. 실제로는 kubelet의 동기화 주기와 캐시 때문에 1분 넘게 걸릴 수도 있습니다.'],
  },
  {
    id: 'secret', engine: 'kube', track: '구성', title: 'Secret: 가려져 있지만 잠긴 것은 아니다', level: '기초', minutes: 8, concepts: ['Secret', 'base64', 'secretKeyRef', 'RBAC'], refs: ['k8s-secret', 'k8s-rbac'],
    summary: 'Secret의 값이 누구에게 보이는지 직접 풀어 보고, 권한으로 지키는 법을 봅니다.', chips: ['kubectl get secret', 'kubectl describe secret db'],
    preset: { scene: { setup: 'apiVersion: v1\nkind: ServiceAccount\nmetadata: { name: viewer }\n---\napiVersion: rbac.authorization.k8s.io/v1\nkind: RoleBinding\nmetadata: { name: viewer }\nroleRef: { apiGroup: rbac.authorization.k8s.io, kind: ClusterRole, name: view }\nsubjects: [{ kind: ServiceAccount, name: viewer, namespace: default }]\n', files: { 'app.yaml': 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: app\n  labels: { app: app }\nspec:\n  containers:\n  - name: app\n    image: busybox:1.37\n    command: [sh, -c, \'echo "비밀번호 길이: ${#DB_PASSWORD}"; sleep infinity\']\n    env:\n    - name: DB_PASSWORD\n      valueFrom: { secretKeyRef: { name: db, key: password } }\n' } } },
    steps: [
      step('Secret 만들기', 'Secret은 비밀번호나 토큰처럼 조심할 값을 따로 두는 자리입니다. 연습용 값만 쓰세요.', 'password=cube-1234 값을 가진 Secret db를 만드세요.', 'kubectl create secret generic db --from-literal=password=cube-1234', (st) => !!get(st.w, 'secrets', 'default', 'db')?.data?.password),
      step('describe로 보기', 'describe는 값을 가리고 크기만 보여 줍니다. 그래서 안전해 보입니다.', 'Secret db를 describe로 보세요.', 'kubectl describe secret db', (st) => saw(st, /password:\s+\d+ bytes/)),
      step('값 풀어 보기', 'data에 있는 글자는 암호가 아니라 base64라는 표기법입니다. 열쇠 없이 누구나 되돌릴 수 있습니다.', 'jsonpath로 값을 꺼내 base64 -d로 풀어 보세요.', "kubectl get secret db -o jsonpath='{.data.password}' | base64 -d", (st) => { const v = get(st.w, 'secrets', 'default', 'db')?.data?.password; return !!v && st.log.some((l) => l.k === 'out' && l.text.includes(atob(v))); }),
      step('앱에 넣기', '앱은 secretKeyRef로 값을 받습니다. YAML에는 값이 아니라 "어느 Secret의 어느 키"인지만 적힙니다. 그래서 YAML은 저장소에 올려도 되지만, Secret의 YAML은 올리면 안 됩니다.', 'app.yaml을 적용하고 Pod가 Running이 되게 하세요.', 'kubectl apply -f app.yaml', (st) => ready(pod(st.w, 'app'))),
      step('누가 볼 수 있나', '지키는 것은 권한입니다. 기본으로 있는 ClusterRole view는 일부러 Secret을 뺐습니다.', 'ServiceAccount viewer가 Secret을 읽을 수 있는지 물어보세요.', 'kubectl auth can-i get secrets --as=system:serviceaccount:default:viewer', (st) => st.log.some((l, i) => l.k === 'in' && /can-i\s+(get|list|watch)\s+secrets?/.test(l.text) && /viewer/.test(l.text) && /^no/.test(st.log[i + 1]?.text ?? ''))),
      step('돌아가는 길', 'Secret을 못 읽어도, 그 Namespace에서 Pod를 만들 수 있으면 Secret을 Pod에 붙여 읽을 수 있습니다. 컨테이너 안에 들어갈 수 있는 사람도 봅니다. 권한은 함께 살펴야 합니다.', 'Pod app 안에서 DB_PASSWORD를 출력해 보세요.', 'kubectl exec app -- printenv DB_PASSWORD', (st) => st.typed.some((l) => /exec/.test(l) && /(printenv|env|DB_PASSWORD)/.test(l)) && ready(pod(st.w, 'app'))),
    ],
    myths: [['Secret은 암호화되어 있다.', 'base64는 암호화가 아닙니다. 기본 설정에서는 etcd에도 암호화하지 않고 저장합니다. 필요하면 저장 시 암호화(EncryptionConfiguration)를 켜야 합니다.'], ['get 권한만 막으면 된다.', '같은 Namespace에 Pod를 만들 권한이나 exec 권한이 있으면 돌아서 볼 수 있습니다.']],
    card: ['Secret은 "조심할 값의 자리"이지 금고가 아닙니다.', 'data = base64(누구나 풉니다), stringData = 쓸 때만 평문.', '지키는 것: RBAC, 저장 시 암호화, 짧은 수명, exec과 Pod 생성 권한 줄이기.', 'Secret의 YAML은 Git에 올리지 않습니다.'],
  },
  {
    id: 'probes', engine: 'kube', track: '컨트롤 루프', title: '세 가지 Probe: 살았나, 준비됐나, 다 켜졌나', level: '기초', minutes: 10, concepts: ['readinessProbe', 'livenessProbe', 'startupProbe', 'Endpoint'], refs: ['k8s-probes', 'k8s-pod-lifecycle'],
    summary: 'readiness가 실패하면 문에서 빠지고, liveness가 실패하면 다시 시작합니다. 둘을 일부러 틀려 보며 차이를 봅니다.', chips: ['kubectl get pods', 'kubectl get endpointslices', 'kubectl describe pod web'],
    preset: { scene: { setup: `${app('web', '      containers:\n      - name: web\n        image: nginx:1.27\n        ports: [{ containerPort: 80 }]\n        readinessProbe:\n          httpGet: { path: /, port: 80 }\n          periodSeconds: 3\n', 2)}---\napiVersion: v1\nkind: Service\nmetadata: { name: web }\nspec:\n  selector: { app: web }\n  ports: [{ port: 80 }]\n` } },
    steps: [
      step('준비된 Pod만 문 뒤에 선다', 'Pod가 Running이어도 요청을 받을 준비가 됐는지는 다른 문제입니다. readinessProbe가 성공한 Pod만 Service의 EndpointSlice에서 ready가 됩니다.', 'Service web 뒤의 주소를 보세요.', 'kubectl describe svc web', (st) => saw(st, /Endpoints:\s+\d+\.\d+/)),
      step('readiness를 틀리게', '확인할 포트를 81로 바꿔 봅니다. 앱은 80에서 멀쩡히 돌지만 kubelet은 81을 두드립니다. 아래 명령은 YAML의 한 자리만 바꿔치기합니다. 외울 필요는 없고, kubectl edit deploy web으로 열어 고쳐도 됩니다.', 'readinessProbe의 포트를 81로 바꾸세요.', `kubectl patch deploy web --type=json -p '[{"op":"replace","path":"/spec/template/spec/containers/0/readinessProbe/httpGet/port","value":81}]'`, (st) => get(st.w, 'deployments', 'default', 'web')?.spec.template.spec.containers[0].readinessProbe?.httpGet?.port === 81),
      step('무슨 일이 생겼나', '새 Pod는 Running이지만 READY가 0/1입니다. 다시 시작하지도 않습니다(RESTARTS 0). 롤링 업데이트는 새 Pod가 준비될 때까지 옛 Pod를 남겨 두므로 서비스는 끊기지 않습니다.', 'Pod 목록에서 0/1 Running을 찾으세요.', 'kubectl get pods', (st) => saw(st, /0\/1\s+Running\s+0/), (st) => (st.w.t % 4 ? null : ['kubectl get pods', 'kubectl get pods -o wide'][st.typed.length % 2])),
      step('되돌리기', '고장 난 배포는 되돌리는 것이 가장 빠릅니다.', '이전 버전으로 롤백하고 모든 Pod가 1/1이 되게 하세요.', 'kubectl rollout undo deploy/web', (st) => { const p = pods(st.w, 'web'); return get(st.w, 'deployments', 'default', 'web')?.spec.template.spec.containers[0].readinessProbe?.httpGet?.port === 80 && p.length === 2 && p.every(ready); }),
      step('liveness를 틀리게', '이번에는 livenessProbe입니다. 없는 주소 /nope를 두드리게 하면 404가 오고, 기본값으로 3번 연속 실패하면 kubelet이 컨테이너를 죽이고 다시 시작합니다.', 'path가 /nope인 livenessProbe를 넣고, RESTARTS가 올라가는지 지켜보세요.', `kubectl patch deploy web -p '{"spec":{"template":{"spec":{"containers":[{"name":"web","livenessProbe":{"httpGet":{"path":"/nope","port":80},"periodSeconds":2}}]}}}}'`, (st) => pods(st.w, 'web').some((p) => (box(p)?.restartCount ?? 0) > 0 && p.spec.containers[0].livenessProbe)),
      step('까닭을 이벤트에서 읽기', '멀쩡한 앱을 liveness가 죽이고 있습니다. describe의 Events에 "Liveness probe failed"와 상태 코드가 남습니다.', 'web Pod의 이벤트에서 Liveness probe failed를 찾으세요.', 'kubectl get events --field-selector reason=Unhealthy', (st) => saw(st, /Liveness probe failed/)),
      step('잘못된 liveness 치우기', '앱은 처음부터 멀쩡했습니다. 고칠 것은 앱이 아니라 Probe입니다.', '한 번 더 롤백해 서비스를 되살리세요.', 'kubectl rollout undo deploy/web', (st) => { const p = pods(st.w, 'web'); return !get(st.w, 'deployments', 'default', 'web')?.spec.template.spec.containers[0].livenessProbe && p.length === 2 && p.every(ready); }),
      step('늦게 켜지는 앱에는 startupProbe', 'startupProbe가 성공할 때까지 다른 두 Probe는 쉽니다. 켜지는 데 오래 걸리는 앱을 liveness가 죽이지 않게 하는 방법입니다. 2초마다 30번까지 봐주면, 켜지는 데 60초까지 걸려도 됩니다.', 'web에 startupProbe를 넣고 모든 Pod가 1/1이 되게 하세요.', `kubectl patch deploy web -p '{"spec":{"template":{"spec":{"containers":[{"name":"web","startupProbe":{"httpGet":{"path":"/","port":80},"periodSeconds":2,"failureThreshold":30}}]}}}}'`, (st) => { const p = pods(st.w, 'web'); return p.length === 2 && p.every((x) => ready(x) && x.spec.containers[0].startupProbe); }),
    ],
    myths: [['liveness에 데이터베이스 연결까지 확인하면 더 안전하다.', 'DB가 잠깐 느려질 때 모든 Pod가 함께 다시 시작합니다. liveness는 "이 프로세스를 다시 켜면 낫는가"만 봐야 합니다.'], ['Running이면 요청을 받는다.', 'READY가 1/1이어야 Service가 요청을 보냅니다.']],
    card: ['readiness 실패 → Service에서 빠짐. 다시 시작하지 않음.', 'liveness 실패(기본 3번 연속) → 컨테이너를 다시 시작.', 'startup → 성공할 때까지 나머지 둘을 쉬게 함.', '기본값: periodSeconds 10, timeoutSeconds 1, failureThreshold 3.'],
  },
  {
    id: 'qos', engine: 'kube', track: '스케줄링', title: 'requests, limits, QoS: 예약과 한도', level: '기초', minutes: 9, concepts: ['requests', 'limits', 'OOMKilled', 'QoS'], refs: ['k8s-resources', 'k8s-memory-limit', 'k8s-qos'],
    summary: '예약은 자리를 정하고 한도는 사용을 막습니다. 메모리 한도를 넘겨 OOMKilled를 만들고 고칩니다.', chips: ['kubectl get pods', 'kubectl describe pod eater', 'kubectl describe node worker-1'],
    preset: { scene: { files: { 'eater.yaml': 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: eater\nspec:\n  containers:\n  - name: eater\n    image: polinux/stress\n    command: [stress]\n    args: [--vm, "1", --vm-bytes, 150M]\n    resources:\n      requests: { cpu: 100m, memory: 64Mi }\n      limits: { memory: 100Mi }\n', 'steady.yaml': 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: steady\nspec:\n  containers:\n  - name: steady\n    image: nginx:1.27\n    resources:\n      requests: { cpu: 100m, memory: 64Mi }\n      limits: { cpu: 100m, memory: 64Mi }\n' } } },
    steps: [
      step('한도보다 많이 먹는 앱', 'eater는 메모리를 150M쯤 쓰는데 한도는 100Mi입니다. CPU는 한도를 넘으면 느려지지만, 메모리는 나눠 쓸 수 없어 커널이 프로세스를 죽입니다.', 'eater.yaml을 적용하고 어떻게 되는지 보세요.', 'kubectl apply -f eater.yaml', (st) => { const s = box(pod(st.w, 'eater')); return [s?.state?.terminated, s?.lastState?.terminated].some((t) => t?.reason === 'OOMKilled'); }),
      step('까닭 확인하기', '137은 128 + 9, 곧 SIGKILL로 끝났다는 뜻입니다. describe의 Last State에 Reason: OOMKilled가 남습니다.', 'describe에서 OOMKilled와 Exit Code를 찾으세요.', 'kubectl describe pod eater', (st) => saw(st, /OOMKilled[\s\S]*Exit Code:\s+137/)),
      step('한도 올리기', '앱이 정말 150M를 쓴다면 한도를 올려야 합니다. 여기서는 Pod를 새로 만들어 바꿉니다.', '메모리 한도를 200Mi로 고쳐 Pod를 다시 만들고 Running이 되게 하세요. (sed 대신 파일을 열어 고쳐도 됩니다)', "sed -i 's/memory: 100Mi/memory: 200Mi/' eater.yaml && kubectl replace --force -f eater.yaml", (st) => { const p = pod(st.w, 'eater'); return !!p && !p.metadata.deletionTimestamp && ready(p) && p.spec.containers[0].resources.limits?.memory !== '100Mi'; }),
      step('QoS 등급 보기', '쿠버네티스는 requests와 limits를 보고 등급을 붙입니다. 모든 컨테이너의 CPU와 메모리가 requests = limits면 Guaranteed, 아무것도 없으면 BestEffort, 나머지는 Burstable입니다.', 'steady.yaml을 적용하고, 아무 설정 없는 Pod plain도 만드세요.', 'kubectl apply -f steady.yaml && kubectl run plain --image=nginx:1.27', (st) => ready(pod(st.w, 'steady')) && list(st.w, 'pods', 'default').some((p) => p.status?.qosClass === 'BestEffort' && ready(p))),
      step('세 등급 비교하기', '노드의 메모리가 모자라면 requests보다 많이 쓰는 Pod부터 내보냅니다. 그래서 대체로 BestEffort, Burstable, Guaranteed 순서로 밀려납니다.', '세 Pod의 QoS 등급을 한 표로 보세요.', "kubectl get pods -o custom-columns='NAME:.metadata.name,QOS:.status.qosClass'", (st) => saw(st, /BestEffort/) && saw(st, /Guaranteed/) && saw(st, /Burstable/)),
    ],
    myths: [['requests는 앱이 실제로 쓰는 양이다.', '예약입니다. 스케줄러는 실제 사용량이 아니라 requests의 합으로 자리를 계산합니다.'], ['limits는 크게 잡을수록 안전하다.', '노드에 있는 것보다 많이 약속하면, 모두가 한꺼번에 쓸 때 누군가 쫓겨납니다.']],
    card: ['requests: 스케줄러가 자리를 잡는 기준.', 'limits: CPU는 느려지고, 메모리는 OOMKilled(137).', 'Guaranteed: 모든 컨테이너의 CPU와 메모리가 requests = limits.', 'BestEffort: 아무것도 없음. 자원이 모자라면 먼저 밀려납니다.'],
  },
  {
    id: 'init-sidecar', engine: 'kube', track: '컨트롤 루프', title: 'init 컨테이너와 사이드카', level: '기초', minutes: 9, concepts: ['initContainers', 'restartPolicy: Always', '공유 볼륨'], refs: ['k8s-init', 'k8s-sidecar'],
    summary: '본 앱보다 먼저 끝나야 하는 일과, 본 앱 곁에서 계속 도는 일을 나눠 봅니다.', chips: ['kubectl get pods', 'kubectl describe pod shop', 'kubectl logs shop -c log-tail'],
    preset: { scene: { files: { 'shop.yaml': `apiVersion: v1
kind: Pod
metadata:
  name: shop
spec:
  initContainers:
  - name: wait-db
    image: busybox:1.37
    command: [sh, -c, 'until nslookup db.default.svc.cluster.local; do echo "db를 기다립니다"; sleep 2; done']
  - name: log-tail
    image: busybox:1.37
    restartPolicy: Always
    command: [sh, -c, 'while true; do echo "로그를 모읍니다"; sleep 3; done']
  containers:
  - name: shop
    image: nginx:1.27
` } } },
    steps: [
      step('먼저 할 일이 끝나지 않으면', 'initContainers는 위에서부터 하나씩 끝나야 다음으로 갑니다. wait-db는 db라는 Service가 생길 때까지 끝나지 않습니다.', 'shop.yaml을 적용하고 STATUS가 Init:0/2인 것을 보세요.', 'kubectl apply -f shop.yaml', (st) => !!pod(st.w, 'shop') && saw(st, /Init:0\/2/), (st) => (pod(st.w, 'shop') ? (st.w.t % 3 ? null : ['kubectl get pods', 'kubectl get pod shop'][st.typed.length % 2]) : 'kubectl apply -f shop.yaml')),
      step('무엇을 기다리는지 로그로 보기', '컨테이너가 여럿이면 -c로 고릅니다. 아직 본 앱은 시작도 하지 않았으므로 앱 로그를 봐도 소용이 없습니다.', 'wait-db 컨테이너의 로그를 보세요.', 'kubectl logs shop -c wait-db', (st) => saw(st, /db를 기다립니다/)),
      step('기다리는 것을 만들어 주기', 'nslookup이 성공하려면 이름이 db인 Service만 있으면 됩니다. DNS는 Service가 생기면 이름을 만들어 줍니다. 명령에 db 대신 전체 이름을 쓴 까닭: busybox의 nslookup은 짧은 이름을 여러 갈래로 물어보고, 하나라도 없으면 실패로 끝납니다.', 'Service db를 만들고 Pod가 2/2 Running이 되게 하세요.', 'kubectl create service clusterip db --tcp=5432:5432', (st) => ready(pod(st.w, 'shop'))),
      step('왜 2/2일까', 'log-tail은 initContainers에 있지만 restartPolicy: Always가 있어 끝나지 않고 계속 돕니다. 이것이 사이드카입니다. 본 앱보다 먼저 시작하고, 본 앱이 끝난 뒤에 정리됩니다. v1.29부터 기본으로 켜졌습니다.', '사이드카 log-tail의 로그를 보세요.', 'kubectl logs shop -c log-tail --tail=3', (st) => saw(st, /로그를 모읍니다/)),
    ],
    myths: [['사이드카는 containers에 하나 더 쓰면 된다.', '그렇게도 돌지만, 시작 순서를 정할 수 없고 Job에서는 사이드카 때문에 Job이 끝나지 않습니다. initContainers + restartPolicy: Always가 그 문제를 풉니다.'], ['init 컨테이너의 결과는 본 앱에 저절로 전해진다.', '파일 시스템이 서로 다릅니다. 넘겨줄 것이 있으면 emptyDir 같은 볼륨을 함께 붙여야 합니다.']],
    card: ['init: 순서대로, 모두 성공해야 본 앱이 시작합니다.', '사이드카: initContainers 안의 restartPolicy: Always.', 'STATUS Init:1/2 = 둘 중 하나가 끝남.', '로그는 kubectl logs POD -c 컨테이너'],
  },
  {
    id: 'statefulset', engine: 'kube', track: '스토리지', title: 'StatefulSet과 Headless Service: 이름과 디스크가 남는 Pod', level: '기초', minutes: 11, concepts: ['StatefulSet', 'Headless Service', 'volumeClaimTemplates'], refs: ['k8s-statefulset', 'k8s-dns'],
    summary: 'db-0에 쓴 자료가 Pod를 지워도 남는지, 이름으로 바로 찾아갈 수 있는지 확인합니다.', chips: ['kubectl get pods,pvc', 'kubectl get sts', 'kubectl exec db-0 -- cat /data/note'],
    preset: { scene: { files: { 'db.yaml': `apiVersion: v1
kind: Service
metadata: { name: db }
spec:
  clusterIP: None
  selector: { app: db }
  ports: [{ port: 80 }]
---
apiVersion: apps/v1
kind: StatefulSet
metadata: { name: db }
spec:
  serviceName: db
  replicas: 2
  selector:
    matchLabels: { app: db }
  template:
    metadata:
      labels: { app: db }
    spec:
      containers:
      - name: db
        image: nginx:1.27
        volumeMounts:
        - { name: data, mountPath: /data }
  volumeClaimTemplates:
  - metadata: { name: data }
    spec:
      accessModes: [ReadWriteOnce]
      resources: { requests: { storage: 1Gi } }
` } } },
    steps: [
      step('차례로 생기는 Pod', 'Deployment의 Pod는 이름 끝이 매번 다르지만, StatefulSet의 Pod는 db-0, db-1처럼 번호가 붙고 앞 번호가 Ready가 된 뒤에 다음이 생깁니다.', 'db.yaml을 적용하고 두 Pod가 모두 Ready가 되게 하세요.', 'kubectl apply -f db.yaml', (st) => { const p = pods(st.w, 'db'); return p.length === 2 && p.every(ready); }),
      step('Pod마다 자기 디스크', 'volumeClaimTemplates는 Pod마다 PVC를 하나씩 만듭니다. 이름은 틀 이름-Pod 이름입니다.', 'PVC data-db-0과 data-db-1을 확인하세요.', 'kubectl get pvc', (st) => saw(st, /data-db-0\s+Bound/) && saw(st, /data-db-1\s+Bound/)),
      step('db-0에만 쓰기', '두 디스크는 서로 다릅니다. StatefulSet은 자료를 복제해 주지 않습니다. 복제는 데이터베이스가 할 일입니다.', 'db-0의 /data/note에 아무 글이나 쓰세요.', "kubectl exec db-0 -- sh -c 'echo cube > /data/note'", (st) => Object.values(st.w.vols).some((v) => Object.keys(v).some((f) => /note$/.test(f)))),
      step('Pod 지우기', '지우면 같은 이름, 같은 디스크로 다시 생깁니다. IP는 바뀔 수 있습니다.', 'db-0을 지우고, 다시 Ready가 되면 /data/note를 읽으세요.', 'kubectl delete pod db-0', (st) => st.w.did.some((d) => d.verb === 'delete' && d.name === 'db-0') && ready(pod(st.w, 'db-0')) && st.log.some((l, i) => l.k === 'in' && /cat \/data\/note/.test(l.text) && !!st.log[i + 1]?.text && !/rror|No such/.test(st.log[i + 1].text)), (st) => (!st.w.did.some((d) => d.verb === 'delete' && d.name === 'db-0') ? 'kubectl delete pod db-0' : ready(pod(st.w, 'db-0')) ? 'kubectl exec db-0 -- cat /data/note' : null)),
      step('이름으로 콕 집어 찾기', 'clusterIP: None인 Service를 Headless Service라고 합니다. 대표 주소를 만들지 않는 대신, DNS가 Pod마다 이름을 줍니다. 주 서버에만 쓰기를 보내는 데이터베이스에 꼭 필요합니다.', 'db-0에서 db-1.db로 요청을 보내 보세요.', 'kubectl exec db-0 -- curl -s db-1.db', (st) => st.typed.some((l) => /db-1\.db/.test(l)) && saw(st, /Welcome to nginx|db-1\.db\.default/)),
      step('줄여도 디스크는 남는다', '자료를 잃지 않도록, 개수를 줄여도 PVC는 그대로 둡니다. 정말 지우려면 PVC를 직접 지워야 합니다. (persistentVolumeClaimRetentionPolicy로 바꿀 수 있습니다)', 'replicas를 1로 줄이고 data-db-1이 남아 있는지 보세요.', 'kubectl scale sts db --replicas=1', (st) => pods(st.w, 'db').length === 1 && !!get(st.w, 'persistentvolumeclaims', 'default', 'data-db-1')),
    ],
    myths: [['StatefulSet을 쓰면 자료가 복제된다.', '이름과 디스크와 순서만 지켜 줍니다. 복제와 백업은 앱의 몫입니다.'], ['데이터베이스는 무조건 StatefulSet이다.', '자리와 이름이 필요한 앱이면 그렇습니다. 하나만 돌리는 앱은 Deployment + PVC로도 됩니다. 이때 strategy는 Recreate가 안전합니다.']],
    card: ['이름: 이름-0, 이름-1 … 순서대로 만들고 거꾸로 지웁니다.', '디스크: volumeClaimTemplates → PVC 틀-이름-번호.', 'DNS: Pod이름.Service이름.Namespace.svc.cluster.local', '줄이거나 지워도 PVC는 기본으로 남습니다.'],
  },
  {
    id: 'daemonset', engine: 'kube', track: '스케줄링', title: 'DaemonSet: 노드마다 하나씩', level: '기초', minutes: 7, concepts: ['DaemonSet', 'toleration', 'nodeSelector'], refs: ['k8s-daemonset', 'k8s-taints'],
    summary: '로그 수집기처럼 모든 노드에 하나씩 있어야 하는 Pod를 띄우고, 컨트롤 플레인에도 올려 봅니다.', chips: ['kubectl get ds', 'kubectl get pods -o wide', 'kubectl get ds -A'],
    preset: { scene: { workers: 3, files: { 'agent.yaml': 'apiVersion: apps/v1\nkind: DaemonSet\nmetadata:\n  name: agent\nspec:\n  selector:\n    matchLabels: { app: agent }\n  template:\n    metadata:\n      labels: { app: agent }\n    spec:\n      containers:\n      - name: agent\n        image: busybox:1.37\n        command: [sh, -c, "sleep infinity"]\n' } } },
    steps: [
      step('개수를 정하지 않는다', 'DaemonSet에는 replicas가 없습니다. 조건에 맞는 노드의 수가 곧 Pod의 수입니다. CNI, 로그 수집기, 모니터링 에이전트가 이렇게 돕니다.', 'agent.yaml을 적용하고 워커 3대에 하나씩 뜨게 하세요.', 'kubectl apply -f agent.yaml', (st) => pods(st.w, 'agent').filter(ready).length === 3),
      step('컨트롤 플레인에는 왜 없을까', 'cp-1에는 node-role.kubernetes.io/control-plane:NoSchedule taint가 있어 견디는 표시(toleration)가 없는 Pod는 오지 못합니다.', 'cp-1의 Taints를 확인하세요.', 'kubectl describe node cp-1', (st) => saw(st, /Taints:\s+node-role\.kubernetes\.io\/control-plane/)),
      step('컨트롤 플레인에도 올리기', '모든 노드의 로그를 모으려면 cp-1에도 있어야 합니다. Pod 템플릿에 toleration을 넣습니다.', 'control-plane taint를 견디는 toleration을 넣어 Pod가 4개가 되게 하세요.', `kubectl patch ds agent -p '{"spec":{"template":{"spec":{"tolerations":[{"key":"node-role.kubernetes.io/control-plane","operator":"Exists","effect":"NoSchedule"}]}}}}'`, (st) => pods(st.w, 'agent').filter(ready).length === 4),
      step('일부 노드에만', 'nodeSelector를 쓰면 이름표가 붙은 노드에만 뜹니다. 이름표를 붙이고 떼는 것만으로 Pod가 생기고 사라집니다.', 'nodeSelector로 disk=ssd를 요구하게 하고, worker-2에만 이름표를 붙이세요.', `kubectl patch ds agent -p '{"spec":{"template":{"spec":{"nodeSelector":{"disk":"ssd"}}}}}' && kubectl label node worker-2 disk=ssd`, (st) => { const p = pods(st.w, 'agent'); return p.length === 1 && ready(p[0]) && !!get(st.w, 'daemonsets', 'default', 'agent')?.spec.template.spec.nodeSelector; }),
    ],
    myths: [['DaemonSet Pod는 drain하면 다른 노드로 옮겨 간다.', '노드마다 하나인 Pod라 옮길 곳이 없습니다. 그래서 drain할 때 --ignore-daemonsets가 필요합니다.']],
    card: ['Pod 수 = 조건에 맞는 노드 수. replicas가 없습니다.', '새 노드가 들어오면 저절로 하나 생깁니다.', '컨트롤 플레인에도 올리려면 toleration이 필요합니다.', 'NotReady나 자원 압박 taint는 DaemonSet Pod가 기본으로 견딥니다.'],
  },
  {
    id: 'logs', engine: 'kube', track: '운영', title: '관측과 로그: 무엇부터 볼까', level: '기초', minutes: 8, concepts: ['logs', '--previous', 'events', 'top'], refs: ['k8s-logging', 'k8s-debug-pods', 'k8s-metrics'],
    summary: '자꾸 죽는 앱의 까닭을 이벤트, 지난 로그, 사용량으로 좁혀 갑니다.', chips: ['kubectl get pods', 'kubectl get events --sort-by=.lastTimestamp', 'kubectl top pods'],
    preset: { scene: { setup: `${app('api', '      containers:\n      - name: api\n        image: registry.kac.local/shop-api:1.4\n        env: [{ name: CONFIG_FILE, value: /etc/api/config.yaml }]\n')}---\n${app('web', '      containers:\n      - name: web\n        image: registry.kac.local/shop-web:1.1\n        resources: { requests: { cpu: 50m, memory: 64Mi } }\n', 2)}` } },
    steps: [
      step('상태부터 보기', '문제를 만나면 넓은 곳에서 좁은 곳으로 갑니다. 먼저 목록에서 STATUS와 RESTARTS를 봅니다.', 'Pod 목록에서 자꾸 다시 시작하는 앱을 찾으세요.', 'kubectl get pods', (st) => saw(st, /api-\S+\s+0\/1\s+(CrashLoopBackOff|Error)/), (st) => (st.w.t % 4 ? null : ['kubectl get pods', 'kubectl get pods -o wide'][st.typed.length % 2])),
      step('이벤트: 쿠버네티스가 본 것', '이벤트는 스케줄러와 kubelet이 남긴 메모입니다. "BackOff"는 다시 시작을 미루고 있다는 뜻일 뿐, 왜 죽었는지는 앱만 압니다. 이벤트는 기본 1시간 뒤 사라집니다.', 'BackOff 이벤트를 찾으세요.', 'kubectl get events --sort-by=.lastTimestamp', (st) => saw(st, /Back-off restarting failed container/)),
      step('지난 로그: 앱이 남긴 말', '컨테이너가 다시 시작하면 지금 로그는 비어 있거나 짧을 수 있습니다. --previous는 바로 전에 죽은 컨테이너의 로그를 보여 줍니다.', 'api의 지난 로그에서 까닭을 찾으세요.', 'kubectl logs deploy/api --previous', (st) => st.typed.some((l) => /logs/.test(l) && /(-p\b|--previous)/.test(l)) && saw(st, /no such file or directory/)),
      step('고치기', '설정 파일을 읽으라고 해 놓고 파일을 붙이지 않았습니다. 이 앱은 CONFIG_FILE이 없으면 기본값으로 돕니다.', '환경 변수 CONFIG_FILE을 지워 api를 살리세요.', 'kubectl set env deploy/api CONFIG_FILE-', (st) => { const p = pods(st.w, 'api'); return p.length === 1 && p.every(ready); }),
      step('숫자: 얼마나 쓰고 있나', 'kubectl top은 metrics-server가 모은 지금의 사용량입니다. 지난 기록은 없으므로 추세를 보려면 Prometheus 같은 도구가 따로 필요합니다.', 'Pod의 CPU와 메모리 사용량을 보세요.', 'kubectl top pods', (st) => saw(st, /CPU\(cores\)[\s\S]*web-/)),
    ],
    myths: [['kubectl logs로 어제 로그도 볼 수 있다.', '노드에 남은 만큼만 보입니다. 기본으로 파일 하나가 10Mi를 넘으면 새 파일로 넘어가고 5개까지 두는데, kubectl logs는 그 가운데 가장 새 파일만 보여 줍니다. Pod가 지워지면 로그도 사라지므로 밖으로 모아 두어야 합니다.'], ['CrashLoopBackOff가 원인이다.', '"자꾸 죽어서 쉬었다 켠다"는 증상입니다. 원인은 지난 로그와 종료 코드에 있습니다.']],
    card: ['순서: get → describe(이벤트) → logs → logs --previous → top.', '로그는 표준 출력에 쓰면 kubelet이 모읍니다.', '종료 코드 1 = 앱의 오류, 137 = SIGKILL(메모리 부족 등), 143 = SIGTERM.', '오래 두려면 노드마다 수집기(DaemonSet)로 밖에 모읍니다.'],
  },
  {
    id: 'job', engine: 'kube', track: '컨트롤 루프', title: 'Job과 CronJob: 끝나는 일, 되풀이하는 일', level: '기초', minutes: 9, concepts: ['Job', 'completions', 'backoffLimit', 'CronJob'], refs: ['k8s-job', 'k8s-cronjob'],
    summary: '끝나는 일을 맡기고, 실패했을 때와 정해진 때마다 도는 것을 봅니다.', chips: ['kubectl get jobs,pods', 'kubectl get cronjob', 'kubectl describe job broken'],
    preset: { scene: { files: { 'pack.yaml': 'apiVersion: batch/v1\nkind: Job\nmetadata: { name: pack }\nspec:\n  completions: 4\n  parallelism: 2\n  template:\n    metadata:\n      labels: { app: pack }\n    spec:\n      restartPolicy: Never\n      containers:\n      - name: pack\n        image: busybox:1.37\n        command: [sh, -c, "sleep 3; echo 상자를 쌌습니다"]\n', 'broken.yaml': 'apiVersion: batch/v1\nkind: Job\nmetadata: { name: broken }\nspec:\n  backoffLimit: 2\n  template:\n    metadata:\n      labels: { app: broken }\n    spec:\n      restartPolicy: Never\n      containers:\n      - name: broken\n        image: busybox:1.37\n        command: [sh, -c, "echo 실패; exit 3"]\n' } } },
    steps: [
      step('네 번 끝내기, 한 번에 둘씩', 'Deployment는 계속 살아 있게 하고, Job은 정해진 횟수만큼 성공하게 합니다. completions는 성공할 횟수, parallelism은 한꺼번에 도는 수입니다.', 'pack.yaml을 적용하고 4/4로 끝날 때까지 지켜보세요.', 'kubectl apply -f pack.yaml', (st) => cond(get(st.w, 'jobs', 'default', 'pack') ?? {}, 'Complete')?.status === 'True'),
      step('끝난 Pod는 남는다', '끝난 Pod는 Completed로 남아 로그를 볼 수 있습니다. ttlSecondsAfterFinished를 정하면 그 시간 뒤에 Job과 함께 지워집니다.', 'pack의 로그를 보세요.', 'kubectl logs -l app=pack', (st) => saw(st, /상자를 쌌습니다/)),
      step('계속 실패하면', '실패하면 다시 시도하되, backoffLimit(기본 6)을 넘으면 포기합니다.', 'broken.yaml을 적용하고 Job이 Failed가 될 때까지 기다리세요.', 'kubectl apply -f broken.yaml', (st) => cond(get(st.w, 'jobs', 'default', 'broken') ?? {}, 'Failed')?.status === 'True'),
      step('정해진 때마다', 'CronJob은 시간이 되면 Job을 만듭니다. "*/1 * * * *"는 1분마다입니다. 시각은 따로 정하지 않으면 kube-controller-manager의 시간대를 따르고, timeZone으로 정할 수 있습니다.', '1분마다 date를 실행하는 CronJob tick을 만들고, 첫 Job이 끝날 때까지 시간을 보내세요. (위의 "15초" 단추를 쓰세요)', 'kubectl create cronjob tick --image=busybox:1.37 --schedule="*/1 * * * *" -- date', (st) => list(st.w, 'jobs', 'default').some((j) => j.metadata.name.startsWith('tick-') && cond(j, 'Complete')?.status === 'True')),
      step('잠깐 멈추기', '지우지 않고 suspend로 멈출 수 있습니다. 점검하는 동안 배치가 돌지 않게 할 때 씁니다.', 'CronJob tick을 멈추세요.', `kubectl patch cronjob tick -p '{"spec":{"suspend":true}}'`, (st) => get(st.w, 'cronjobs', 'default', 'tick')?.spec.suspend === true),
    ],
    myths: [['CronJob은 정확히 한 번씩 돈다.', '드물게 두 번 돌거나 빠질 수 있습니다. 같은 일을 두 번 해도 괜찮게(멱등하게) 만드세요.'], ['Job의 restartPolicy는 Always로 둔다.', 'Never나 OnFailure만 됩니다.']],
    card: ['Job: completions번 성공하면 끝. parallelism개씩.', '실패: backoffLimit(기본 6)을 넘으면 Failed.', 'CronJob: 분 시 일 월 요일. 겹침은 concurrencyPolicy로.', '이력: 성공 3개, 실패 1개를 기본으로 남깁니다.'],
  },
  {
    id: 'snapshot', engine: 'kube', track: '스토리지', title: '볼륨 스냅숏: 그때로 돌아가기', level: '운영', minutes: 9, concepts: ['VolumeSnapshot', 'dataSource', 'CRD'], refs: ['k8s-snapshot', 'k8s-pv', 'k8s-csi'],
    summary: '자료를 찍어 두고, 실수로 지운 뒤 새 볼륨으로 되살립니다.', chips: ['kubectl get pvc', 'kubectl get volumesnapshots', 'kubectl exec db -- ls /data'],
    preset: { scene: { snapshots: true, setup: 'apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata: { name: data }\nspec:\n  accessModes: [ReadWriteOnce]\n  resources: { requests: { storage: 1Gi } }\n---\napiVersion: v1\nkind: Pod\nmetadata: { name: db }\nspec:\n  containers:\n  - name: db\n    image: busybox:1.37\n    command: [sh, -c, "sleep infinity"]\n    volumeMounts: [{ name: d, mountPath: /data }]\n  volumes:\n  - name: d\n    persistentVolumeClaim: { claimName: data }\n', files: { 'snap.yaml': 'apiVersion: snapshot.storage.k8s.io/v1\nkind: VolumeSnapshot\nmetadata: { name: before }\nspec:\n  volumeSnapshotClassName: kac-snap\n  source:\n    persistentVolumeClaimName: data\n', 'restore.yaml': 'apiVersion: v1\nkind: PersistentVolumeClaim\nmetadata: { name: data-back }\nspec:\n  accessModes: [ReadWriteOnce]\n  resources: { requests: { storage: 1Gi } }\n  dataSource:\n    apiGroup: snapshot.storage.k8s.io\n    kind: VolumeSnapshot\n    name: before\n---\napiVersion: v1\nkind: Pod\nmetadata: { name: db-back }\nspec:\n  containers:\n  - name: db\n    image: busybox:1.37\n    command: [sh, -c, "sleep infinity"]\n    volumeMounts: [{ name: d, mountPath: /data }]\n  volumes:\n  - name: d\n    persistentVolumeClaim: { claimName: data-back }\n' } } },
    steps: [
      step('자료 쓰기', '볼륨에 지킬 자료를 만듭니다.', 'db의 /data/orders에 글을 쓰세요.', "kubectl exec db -- sh -c 'echo 주문-1024 > /data/orders'", (st) => Object.values(st.w.vols).some((v) => Object.keys(v).some((f) => /orders$/.test(f)))),
      step('찍어 두기', 'VolumeSnapshot은 쿠버네티스에 처음부터 있는 종류가 아니라 CRD입니다. 스냅숏 컨트롤러와, 스냅숏을 지원하는 CSI 드라이버가 있어야 합니다.', 'snap.yaml을 적용하고 readyToUse가 true가 되는지 보세요.', 'kubectl apply -f snap.yaml', (st) => get(st.w, 'volumesnapshots', 'default', 'before')?.status?.readyToUse === true),
      step('실수하기', '이제 원본을 지웁니다. 볼륨은 실수를 막아 주지 않습니다.', 'db의 /data/orders를 지우세요.', 'kubectl exec db -- rm /data/orders', (st) => { const pv = get(st.w, 'persistentvolumeclaims', 'default', 'data')?.spec.volumeName; return !!pv && !Object.keys(st.w.vols[`p:${pv}`] ?? {}).some((f) => /orders$/.test(f)); }),
      step('새 볼륨으로 되살리기', '스냅숏을 원본 위에 덮어쓰지 않습니다. dataSource로 스냅숏을 가리키는 새 PVC를 만들고, 앱이 그 PVC를 쓰게 합니다. 같은 Namespace여야 합니다.', 'restore.yaml을 적용하고 db-back에서 /data/orders를 읽으세요.', 'kubectl apply -f restore.yaml', (st) => ready(pod(st.w, 'db-back')) && st.typed.some((l) => /db-back/.test(l) && /cat/.test(l)) && saw(st, /주문-1024/), (st) => (ready(pod(st.w, 'db-back')) ? 'kubectl exec db-back -- cat /data/orders' : 'kubectl apply -f restore.yaml')),
    ],
    myths: [['스냅숏이 있으면 백업은 필요 없다.', '스냅숏은 흔히 원본과 같은 저장 장치에 있습니다. 장치나 클러스터를 잃을 때를 위해 다른 곳에 백업을 따로 두어야 합니다.'], ['스냅숏은 앱의 상태까지 맞춰 준다.', '쓰던 중간에 찍힐 수 있습니다. 데이터베이스는 쓰기를 잠깐 멈추거나 자체 백업 도구를 함께 쓰세요.']],
    card: ['VolumeSnapshotClass(어떻게) → VolumeSnapshot(찍기) → PVC의 dataSource(되살리기).', 'CRD + 스냅숏 컨트롤러 + CSI 드라이버가 있어야 합니다.', '되살리기는 언제나 새 PVC로.'],
  },
  {
    id: 'spread', engine: 'kube', track: '스케줄링', title: 'affinity와 topology spread: 뭉치거나 흩어지거나', level: '운영', minutes: 10, concepts: ['podAntiAffinity', 'topologySpreadConstraints', 'maxSkew', 'zone'], refs: ['k8s-assign-pod', 'k8s-spread'],
    summary: '노드 하나가 꺼져도 버티도록 Pod를 흩어 놓고, 너무 엄격하면 생기는 일을 봅니다.', chips: ['kubectl get pods -o wide', 'kubectl get nodes -L topology.kubernetes.io/zone', 'kubectl get events --field-selector reason=FailedScheduling'],
    preset: { scene: { workers: 3, files: { 'apart.yaml': app('apart', '      affinity:\n        podAntiAffinity:\n          requiredDuringSchedulingIgnoredDuringExecution:\n          - labelSelector: { matchLabels: { app: apart } }\n            topologyKey: kubernetes.io/hostname\n      containers:\n      - name: apart\n        image: nginx:1.27\n', 3), 'zones.yaml': app('zones', '      topologySpreadConstraints:\n      - maxSkew: 1\n        topologyKey: topology.kubernetes.io/zone\n        whenUnsatisfiable: DoNotSchedule\n        labelSelector: { matchLabels: { app: zones } }\n      containers:\n      - name: zones\n        image: nginx:1.27\n', 4) } } },
    steps: [
      step('구역 보기', '노드에는 어느 구역(zone)에 있는지 이름표가 붙습니다. 워커 3대 가운데 둘은 같은 구역입니다.', '노드의 구역을 표로 보세요.', 'kubectl get nodes -L topology.kubernetes.io/zone', (st) => saw(st, /zone-a/) && saw(st, /zone-b/)),
      step('한 노드에 하나만', 'podAntiAffinity는 "이런 Pod가 있는 곳에는 가지 않겠다"입니다. topologyKey가 hostname이면 노드마다 하나만 됩니다.', 'apart.yaml을 적용하고 세 Pod가 서로 다른 노드에 있는지 보세요.', 'kubectl apply -f apart.yaml', (st) => { const p = pods(st.w, 'apart').filter(ready); return p.length === 3 && new Set(p.map((x) => x.spec.nodeName)).size === 3; }),
      step('너무 엄격하면', 'required는 지키지 못하면 아예 배치하지 않습니다. 워커가 3대인데 4개를 원하면 하나는 갈 곳이 없습니다.', 'apart를 4개로 늘리고 Pending Pod를 확인하세요.', 'kubectl scale deploy apart --replicas=4', (st) => pods(st.w, 'apart').length === 4 && pods(st.w, 'apart').some((p) => !p.spec.nodeName && cond(p, 'PodScheduled')?.status === 'False')),
      step('구역마다 고르게', 'topologySpreadConstraints는 "구역끼리의 차이를 maxSkew 안으로"입니다. 하나만 허락하는 것보다 부드러워서, 개수가 늘어도 고르게 나뉩니다.', 'zones.yaml을 적용하고 구역마다 2개씩인지 보세요.', 'kubectl apply -f zones.yaml', (st) => { const zone = (p: any) => get(st.w, 'nodes', null, p.spec.nodeName)?.metadata.labels['topology.kubernetes.io/zone'], z = pods(st.w, 'zones').filter(ready).map(zone); return z.length === 4 && z.filter((x) => x === 'zone-a').length === 2; }),
    ],
    myths: [['흩어 놓는 규칙은 도는 중에도 다시 맞춰 준다.', '이름 그대로 IgnoredDuringExecution입니다. 배치할 때만 봅니다. 나중에 쏠려도 저절로 옮기지 않습니다.'], ['required가 preferred보다 늘 낫다.', '자리가 없으면 Pod가 아예 뜨지 못합니다. 꼭 지켜야 할 때만 required를 쓰세요.']],
    card: ['nodeAffinity: 노드의 이름표로 고르기.', 'podAffinity / podAntiAffinity: 다른 Pod의 곁으로 / 멀리.', 'topologySpreadConstraints: 구역이나 노드 사이의 차이를 maxSkew 안으로.', 'DoNotSchedule = 못 지키면 Pending, ScheduleAnyway = 되도록.'],
  },
  {
    id: 'priority', engine: 'kube', track: '스케줄링', title: '우선순위와 선점: 누가 먼저 자리를 얻나', level: '운영', minutes: 8, concepts: ['PriorityClass', '선점', 'preemptionPolicy'], refs: ['k8s-priority'],
    summary: '꽉 찬 클러스터에서 중요한 Pod가 덜 중요한 Pod를 밀어내는 것을 봅니다.', chips: ['kubectl get pods -o wide', 'kubectl get priorityclass', 'kubectl get events'],
    preset: { scene: { setup: app('batch', '      containers:\n      - name: batch\n        image: busybox:1.37\n        command: [sh, -c, "sleep infinity"]\n        resources: { requests: { cpu: 800m } }\n', 4), files: { 'pay.yaml': 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: pay\nspec:\n  priorityClassName: important\n  containers:\n  - name: pay\n    image: nginx:1.27\n    resources: { requests: { cpu: 800m } }\n' } } },
    steps: [
      step('꽉 찬 클러스터', 'batch가 CPU 예약을 거의 다 차지했습니다. 우선순위를 정하지 않은 Pod의 값은 0입니다.', '같은 크기의 Pod를 우선순위 없이 만들어 Pending이 되는지 보세요.', `kubectl run plain --image=nginx:1.27 --overrides='{"spec":{"containers":[{"name":"plain","image":"nginx:1.27","resources":{"requests":{"cpu":"800m"}}}]}}'`, (st) => list(st.w, 'pods', 'default').some((p) => p.metadata.labels?.app !== 'batch' && !p.spec.nodeName && cond(p, 'PodScheduled')?.status === 'False')),
      step('우선순위 만들기', 'PriorityClass는 Namespace에 속하지 않습니다. 숫자가 클수록 먼저입니다. 10억보다 큰 값은 시스템이 씁니다.', '값이 1000인 PriorityClass important를 만드세요.', 'kubectl create priorityclass important --value=1000', (st) => (get(st.w, 'priorityclasses', null, 'important')?.value ?? 0) > 0),
      step('밀어내기', 'important인 Pod가 갈 곳이 없으면, 스케줄러는 우선순위가 낮은 Pod를 내보내 자리를 만듭니다. 이것이 선점(preemption)입니다. 밀려난 Pod에게도 정리할 시간은 줍니다.', 'pay.yaml을 적용하고 pay가 Running이 될 때까지 보세요.', 'kubectl apply -f pay.yaml', (st) => ready(pod(st.w, 'pay'))),
      step('누가 밀려났나', '밀려난 Pod의 이벤트에 Preempted가 남습니다. Deployment가 대신할 Pod를 만들지만 자리가 없어 Pending입니다.', 'Preempted 이벤트를 찾으세요.', 'kubectl get events --field-selector reason=Preempted', (st) => saw(st, /Preempted/)),
    ],
    myths: [['PodDisruptionBudget이 있으면 선점당하지 않는다.', '되도록 지키지만 보장하지는 않습니다. 다른 방법이 없으면 어기고 내보냅니다.'], ['모두 높은 우선순위를 주면 모두 빨라진다.', '모두 같으면 아무도 먼저가 아닙니다. 정말 중요한 것에만 쓰고, ResourceQuota로 쓸 수 있는 곳을 좁히세요.']],
    card: ['PriorityClass: 클러스터 전체의 등급. 값이 클수록 먼저.', '선점: 낮은 Pod를 내보내고 자리를 만듭니다.', 'preemptionPolicy: Never = 줄은 앞에 서지만 밀어내지는 않음.', '원인은 이벤트 Preempted, FailedScheduling에서 읽습니다.'],
  },
  {
    id: 'dns', engine: 'kube', track: '네트워크', title: 'DNS: 이름으로 찾아가기', level: '기초', minutes: 9, concepts: ['CoreDNS', 'FQDN', 'search 도메인'], refs: ['k8s-dns', 'k8s-debug-service'],
    summary: '짧은 이름이 언제 통하고 언제 안 통하는지, CoreDNS가 멈추면 어떻게 보이는지 확인합니다.', chips: ['kubectl exec box -- nslookup web', 'kubectl exec box -- cat /etc/resolv.conf', 'kubectl -n kube-system get pods -l k8s-app=kube-dns'],
    preset: { scene: { setup: `apiVersion: v1\nkind: Namespace\nmetadata: { name: shop }\n---\n${app('web', '      containers:\n      - name: web\n        image: nginx:1.27\n')}---\napiVersion: v1\nkind: Service\nmetadata: { name: web }\nspec:\n  selector: { app: web }\n  ports: [{ port: 80 }]\n---\napiVersion: v1\nkind: Pod\nmetadata: { name: api, namespace: shop, labels: { app: api } }\nspec:\n  containers: [{ name: api, image: "nginx:1.27" }]\n---\napiVersion: v1\nkind: Service\nmetadata: { name: api, namespace: shop }\nspec:\n  selector: { app: api }\n  ports: [{ port: 80 }]\n---\napiVersion: v1\nkind: Pod\nmetadata: { name: box }\nspec:\n  containers:\n  - name: box\n    image: busybox:1.37\n    command: [sh, -c, "sleep infinity"]\n` } },
    steps: [
      step('같은 Namespace는 짧은 이름으로', 'Service를 만들면 CoreDNS가 이름을 만들어 줍니다. 같은 Namespace에서는 Service 이름만으로 찾을 수 있습니다. busybox의 nslookup은 가능한 이름을 모두 물어보므로, 찾은 답 아래에 NXDOMAIN 줄이 함께 나와도 괜찮습니다.', 'box에서 web의 주소를 물어보세요.', 'kubectl exec box -- nslookup web', (st) => saw(st, /web\.default\.svc\.cluster\.local/)),
      step('왜 짧은 이름이 통할까', 'Pod의 /etc/resolv.conf에 search 줄이 있습니다. web을 물으면 web.default.svc.cluster.local부터 차례로 붙여 물어봅니다.', 'box의 /etc/resolv.conf를 보세요.', 'kubectl exec box -- cat /etc/resolv.conf', (st) => saw(st, /search default\.svc\.cluster\.local/)),
      step('다른 Namespace는 이름을 더', 'api는 shop Namespace에 있어서 api만으로는 찾지 못합니다. 이름.Namespace까지 써야 합니다.', 'box에서 api.shop으로 요청을 보내세요.', 'kubectl exec box -- wget -qO- -T 2 http://api.shop', (st) => st.typed.some((l) => /api\.shop/.test(l)) && saw(st, /Welcome to nginx/)),
      step('CoreDNS가 멈추면', '모든 앱이 함께 이상해지면 DNS를 의심합니다. 일부러 CoreDNS를 0개로 줄여 봅니다.', 'coredns를 0개로 줄이고 box에서 이름을 다시 물어보세요.', 'kubectl -n kube-system scale deploy coredns --replicas=0', (st) => saw(st, /(timed out|no servers could be reached|bad address)/), (st) => (get(st.w, 'deployments', 'kube-system', 'coredns')?.spec.replicas ? 'kubectl -n kube-system scale deploy coredns --replicas=0' : st.w.t % 5 ? null : ['kubectl exec box -- nslookup web', 'kubectl exec box -- nslookup kubernetes'][st.typed.length % 2])),
      step('되살리기', '이름은 안 되는데 IP로는 되면 DNS 문제입니다.', 'coredns를 2개로 되돌리고, 이름을 다시 찾을 수 있는지 보세요.', 'kubectl -n kube-system scale deploy coredns --replicas=2', (st) => list(st.w, 'pods', 'kube-system').filter((p) => p.metadata.labels?.['k8s-app'] === 'kube-dns' && ready(p)).length === 2),
    ],
    myths: [['Pod 이름으로 바로 찾아갈 수 있다.', 'DNS 이름은 Service가 만듭니다. Pod의 이름은 Headless Service와 StatefulSet(또는 hostname, subdomain)이 있을 때만 생깁니다.'], ['DNS가 안 되면 앱이 틀렸다.', '여러 앱이 한꺼번에 이름을 못 찾으면 kube-system의 CoreDNS와 NetworkPolicy(53번 포트)를 먼저 봅니다.']],
    card: ['같은 Namespace: web', '다른 Namespace: web.shop', '끝까지 쓰면: web.shop.svc.cluster.local', 'Headless Service: Pod들의 IP를 그대로 돌려줍니다.', '확인 순서: resolv.conf → nslookup → CoreDNS Pod → 정책(UDP/TCP 53).'],
  },
  {
    id: 'ingress', engine: 'kube', track: '네트워크', title: 'Ingress: 주소와 경로로 나누는 문', level: '기초', minutes: 9, concepts: ['Ingress', 'ingressClassName', 'host', 'path'], refs: ['k8s-ingress', 'k8s-ingress-controllers', 'k8s-ingress-nginx-retirement'],
    summary: '주소 하나로 두 앱을 나눠 보내고, 404와 503이 뜻하는 것을 구별합니다.', chips: ['kubectl get ingress', 'kubectl describe ingress shop', 'kubectl get svc'],
    preset: { scene: { ingress: true, setup: ['web', 'api'].map((n) => `${app(n, `      containers:\n      - name: ${n}\n        image: registry.kac.local/shop-${n}:${n === 'web' ? '1.1' : '1.4'}\n`)}---\napiVersion: v1\nkind: Service\nmetadata: { name: ${n} }\nspec:\n  selector: { app: ${n} }\n  ports: [{ port: 80, targetPort: 8080 }]\n`).join('---\n') } },
    steps: [
      step('규칙 만들기', 'Ingress는 "어떤 주소와 경로로 오면 어느 Service로"라는 규칙일 뿐입니다. 그 규칙을 읽고 실제로 요청을 나르는 것은 Ingress 컨트롤러입니다. 이 연습장에는 traefik이 있습니다.', 'shop.example의 /api는 api로, 나머지는 web으로 보내는 Ingress shop을 만드세요.', 'kubectl create ingress shop --class=traefik --rule="shop.example/api*=api:80" --rule="shop.example/*=web:80"', (st) => (get(st.w, 'ingresses', 'default', 'shop')?.spec.rules ?? []).flatMap((r: any) => r.http?.paths ?? []).length > 1),
      step('밖에서 들어가 보기', '컨트롤러의 주소로 요청을 보내되, Host 머리글로 어느 사이트인지 알려 줍니다. 실제로는 DNS가 shop.example을 이 주소로 가리키게 합니다. $( )는 괄호 안의 명령이 답한 글자를 그 자리에 넣습니다. kubectl get ingress의 ADDRESS를 보고 직접 적어도 됩니다.', '책상에서 shop.example의 /를 열어 보세요.', `curl -H "Host: shop.example" http://$(kubectl get ingress shop -o jsonpath='{.status.loadBalancer.ingress[0].ip}')/`, (st) => saw(st, /shop-web/)),
      step('경로로 나뉘는지', '같은 주소인데 경로만 다르면 다른 앱이 답합니다. 더 긴 경로가 먼저입니다.', '/api를 열어 shop-api가 답하는지 보세요.', `curl -H "Host: shop.example" http://$(kubectl get ingress shop -o jsonpath='{.status.loadBalancer.ingress[0].ip}')/api`, (st) => saw(st, /shop-api/)),
      step('404: 맞는 규칙이 없다', '이번에는 Host 없이 주소로만 엽니다. 컨트롤러는 대답하지만 맞는 규칙이 없습니다. -i는 상태 코드까지 보여 줍니다.', 'Host 머리글 없이 열어 404를 보세요.', `curl -i http://$(kubectl get ingress shop -o jsonpath='{.status.loadBalancer.ingress[0].ip}')/`, (st) => saw(st, /404 Not Found/)),
      step('503: 규칙은 맞는데 보낼 곳이 없다', '규칙은 맞는데 뒤에 준비된 Pod가 없으면 대개 503입니다. 404와 503, 숫자만 보고도 어디를 볼지 알 수 있습니다.', 'web을 0개로 줄이고 /를 다시 열어 503을 확인하세요.', 'kubectl scale deploy web --replicas=0', (st) => saw(st, /503 Service Unavailable/), (st) => (get(st.w, 'deployments', 'default', 'web')?.spec.replicas ? 'kubectl scale deploy web --replicas=0' : `curl -i -H "Host: shop.example" http://$(kubectl get ingress shop -o jsonpath='{.status.loadBalancer.ingress[0].ip}')/`)),
      step('되살리기', '앱이 돌아오면 Ingress는 고칠 것이 없습니다.', 'web을 다시 1개로 늘리세요.', 'kubectl scale deploy web --replicas=1', (st) => pods(st.w, 'web').some(ready)),
    ],
    myths: [['Ingress를 만들면 바로 밖에서 들어올 수 있다.', '컨트롤러가 없으면 아무 일도 일어나지 않습니다. ADDRESS가 비어 있으면 컨트롤러와 ingressClassName을 보세요.'], ['Ingress가 앞으로도 표준이다.', 'Ingress API는 더 늘어나지 않습니다(frozen). 없어질 계획은 없지만, 쿠버네티스는 새로 시작한다면 Gateway API를 권합니다. ingress-nginx는 2026년 3월에 지원이 끝났습니다.']],
    card: ['Ingress = 규칙, 컨트롤러 = 일꾼.', 'host → path(긴 것 먼저) → Service → Pod.', '404 = 맞는 규칙 없음, 503 = 뒤에 준비된 Pod 없음.', 'ADDRESS가 비었으면 컨트롤러와 ingressClassName 확인.'],
  },
  {
    id: 'gateway', engine: 'kube', track: '네트워크', title: 'Gateway API: 문과 길을 나눠 맡기', level: '운영', minutes: 9, concepts: ['GatewayClass', 'Gateway', 'HTTPRoute', 'weight'], refs: ['k8s-gateway', 'k8s-ingress'],
    summary: '문(Gateway)과 길(HTTPRoute)을 따로 만들고, 새 버전에 요청을 조금만 보내 봅니다.', chips: ['kubectl get gatewayclass,gateway,httproute', 'kubectl describe httproute shop'],
    preset: { scene: { ingress: true, gateway: true, setup: ['1.1', '2.0'].map((v) => { const n = v === '1.1' ? 'web' : 'web-new'; return `${app(n, `      containers:\n      - name: web\n        image: registry.kac.local/shop-web:${v}\n`)}---\napiVersion: v1\nkind: Service\nmetadata: { name: ${n} }\nspec:\n  selector: { app: ${n} }\n  ports: [{ port: 80, targetPort: 8080 }]\n`; }).join('---\n'), files: { 'gateway.yaml': 'apiVersion: gateway.networking.k8s.io/v1\nkind: Gateway\nmetadata: { name: front }\nspec:\n  gatewayClassName: traefik\n  listeners:\n  - { name: http, port: 80, protocol: HTTP }\n', 'route.yaml': 'apiVersion: gateway.networking.k8s.io/v1\nkind: HTTPRoute\nmetadata: { name: shop }\nspec:\n  parentRefs: [{ name: front }]\n  hostnames: [shop.example]\n  rules:\n  - backendRefs:\n    - { name: web, port: 80, weight: 100 }\n    - { name: web-new, port: 80, weight: 0 }\n' } } },
    steps: [
      step('문 세우기', 'Gateway API는 역할을 나눕니다. GatewayClass는 인프라 제공자, Gateway(문)는 클러스터 운영자, HTTPRoute(길)는 앱 개발자의 몫입니다. 쿠버네티스에 들어 있지 않아 CRD와 컨트롤러를 따로 설치합니다.', 'gateway.yaml을 적용하고 PROGRAMMED가 True인지 보세요.', 'kubectl apply -f gateway.yaml', (st) => cond(get(st.w, 'gateways', 'default', 'front') ?? {}, 'Programmed')?.status === 'True'),
      step('길 놓기', 'HTTPRoute는 parentRefs로 어느 문에 붙을지 정합니다.', 'route.yaml을 적용하고 shop.example을 열어 보세요.', 'kubectl apply -f route.yaml', (st) => !!get(st.w, 'httproutes', 'default', 'shop') && saw(st, /shop-web/), (st) => (get(st.w, 'httproutes', 'default', 'shop') ? `curl -H "Host: shop.example" http://$(kubectl get gateway front -o jsonpath='{.status.addresses[0].value}')/` : 'kubectl apply -f route.yaml')),
      step('새 버전에 조금만', 'Ingress에서는 컨트롤러마다 다른 주석을 써야 했던 일이, Gateway API에서는 weight라는 정식 필드입니다. 카나리 배포라고 합니다.', 'web의 weight를 80, web-new를 20으로 바꾸세요. (route.yaml을 열어 고치고 다시 적용해도 됩니다)', `kubectl patch httproute shop --type=json -p '[{"op":"replace","path":"/spec/rules/0/backendRefs/0/weight","value":80},{"op":"replace","path":"/spec/rules/0/backendRefs/1/weight","value":20}]'`, (st) => { const b = get(st.w, 'httproutes', 'default', 'shop')?.spec.rules[0].backendRefs ?? []; return b.length === 2 && b.every((x: any) => x.weight > 0); }),
      step('나뉘는지 세어 보기', '여러 번 요청해 보면 대략 비율대로 나뉩니다. 비율은 약속이지, 다섯 번에 꼭 한 번이라는 뜻은 아닙니다.', '열 번쯤 요청해 2.0이 섞여 나오는지 보세요.', `for i in 1 2 3 4 5 6 7 8 9 10; do curl -s -H "Host: shop.example" http://$(kubectl get gateway front -o jsonpath='{.status.addresses[0].value}')/; done`, (st) => saw(st, /2\.0/) && saw(st, /1\.1/), (st) => `for i in 1 2 3 4 5 6 7 8 9 10${' 11'.repeat(1 + (st.typed.length % 3))}; do curl -s -H "Host: shop.example" http://$(kubectl get gateway front -o jsonpath='{.status.addresses[0].value}')/; done`),
    ],
    myths: [['Gateway API는 쿠버네티스에 들어 있다.', 'CRD로 따로 설치하고, 지원하는 컨트롤러가 있어야 합니다.'], ['Ingress를 지우고 바로 갈아타야 한다.', 'Ingress는 계속 쓸 수 있습니다. 새 기능이 더해지지 않을 뿐입니다.']],
    card: ['GatewayClass(어떤 컨트롤러) → Gateway(문: 포트, TLS) → HTTPRoute(길: 주소, 경로, 비율).', 'parentRefs로 문에 붙고, backendRefs로 Service를 고릅니다.', 'weight로 요청을 나눕니다(카나리).', '안 되면 status의 Accepted, ResolvedRefs, Programmed를 봅니다.'],
  },
  {
    id: 'serviceaccount', engine: 'kube', track: '보안', title: 'ServiceAccount와 토큰: Pod의 신분증', level: '기초', minutes: 9, concepts: ['ServiceAccount', '토큰', 'automountServiceAccountToken', 'RoleBinding'], refs: ['k8s-sa', 'k8s-rbac', 'k8s-can-i'],
    summary: 'API를 부르는 앱이 403을 받는 까닭을 찾고, 필요한 만큼만 권한을 줍니다.', chips: ['kubectl get sa', 'kubectl logs deploy/watcher', 'kubectl get pods'],
    preset: { scene: { setup: app('watcher', '      containers:\n      - name: watcher\n        image: registry.kac.local/pod-watcher:1.0\n') } },
    steps: [
      step('아무 권한 없는 신분증', 'Pod는 ServiceAccount라는 신분으로 API Server에 말을 겁니다. 정하지 않으면 그 Namespace의 default를 쓰는데, 여기에는 거의 아무 권한이 없습니다.', 'watcher의 로그에서 누가 무엇을 못 했는지 읽으세요.', 'kubectl logs deploy/watcher', (st) => saw(st, /system:serviceaccount:default:default"? cannot list resource/), (st) => (st.w.t % 4 ? null : ['kubectl logs deploy/watcher', 'kubectl logs deploy/watcher --tail=5'][st.typed.length % 2])),
      step('전용 신분증 만들기', 'default에 권한을 주면 같은 Namespace의 모든 Pod가 그 권한을 갖습니다. 앱마다 따로 만드는 것이 좋습니다.', 'ServiceAccount watcher를 만들고 Deployment가 쓰게 하세요.', 'kubectl create sa watcher && kubectl set serviceaccount deploy/watcher watcher', (st) => !!get(st.w, 'serviceaccounts', 'default', 'watcher') && get(st.w, 'deployments', 'default', 'watcher')?.spec.template.spec.serviceAccountName === 'watcher'),
      step('필요한 만큼만 주기', '이 앱은 자기 Namespace의 Pod를 보기만 합니다. Role에 그것만 적고 RoleBinding으로 묶습니다.', 'pods를 get, list, watch하는 Role을 만들어 watcher에 묶고, Pod가 살아나는지 보세요.', 'kubectl create role pod-reader --verb=get,list,watch --resource=pods && kubectl create rolebinding watcher --role=pod-reader --serviceaccount=default:watcher', (st) => pods(st.w, 'watcher').length === 1 && pods(st.w, 'watcher').every(ready)),
      step('더 할 수 있는 일은 없는지', '권한은 준 것과 주지 않은 것을 모두 확인해야 합니다.', 'watcher가 Secret을 읽을 수 없는지 확인하세요.', 'kubectl auth can-i get secrets --as=system:serviceaccount:default:watcher', (st) => st.log.some((l, i) => l.k === 'in' && /can-i/.test(l.text) && /:watcher/.test(l.text) && /^no/.test(st.log[i + 1]?.text ?? ''))),
      step('API가 필요 없는 앱에는', '토큰은 Pod 안에 파일로 들어갑니다. API를 부르지 않는 앱이라면 넣지 않는 편이 안전합니다. 앱이 뚫려도 훔칠 토큰이 없습니다.', 'automountServiceAccountToken이 false인 Pod를 만들고, 토큰 폴더가 없는지 확인하세요.', `kubectl run quiet --image=nginx:1.27 --overrides='{"spec":{"automountServiceAccountToken":false}}'`, (st) => list(st.w, 'pods', 'default').some((p) => p.spec.automountServiceAccountToken === false && ready(p))),
    ],
    myths: [['ServiceAccount를 만들면 토큰 Secret도 생긴다.', 'v1.24부터는 저절로 만들지 않습니다. Pod에는 시간이 지나면 바뀌는 토큰이 붙고, 직접 필요하면 kubectl create token으로 짧게 쓰는 토큰을 받습니다.'], ['cluster-admin을 주면 편하다.', '앱 하나가 뚫리면 클러스터 전체를 내주는 셈입니다.']],
    card: ['신분: system:serviceaccount:Namespace:이름', '권한: Role(무엇을) + RoleBinding(누구에게).', '403 글에 누가, 무엇을, 어디서 못 했는지 다 적혀 있습니다.', 'API를 안 쓰는 앱: automountServiceAccountToken: false.'],
  },
  {
    id: 'pod-security', engine: 'kube', track: '보안', title: 'Pod Security: 위험한 Pod를 문 앞에서 막기', level: '운영', minutes: 9, concepts: ['Pod Security Admission', 'restricted', 'securityContext'], refs: ['k8s-psa', 'k8s-pss'],
    summary: 'Namespace에 이름표를 붙여 위험한 Pod를 막고, 통과하는 Pod를 만들어 봅니다.', chips: ['kubectl get ns --show-labels', 'kubectl get pods -n safe'],
    preset: { scene: { setup: 'apiVersion: v1\nkind: Namespace\nmetadata: { name: safe }\n', files: { 'good.yaml': 'apiVersion: v1\nkind: Pod\nmetadata:\n  name: good\n  namespace: safe\nspec:\n  securityContext:\n    runAsNonRoot: true\n    seccompProfile: { type: RuntimeDefault }\n  containers:\n  - name: web\n    image: nginxinc/nginx-unprivileged:1.28\n    securityContext:\n      allowPrivilegeEscalation: false\n      capabilities: { drop: [ALL] }\n' } } },
    steps: [
      step('먼저 경고만', '세 등급이 있습니다. privileged(제한 없음), baseline(알려진 위험만 막음), restricted(가장 엄격). warn은 막지 않고 알려만 주므로 먼저 켜 보기에 좋습니다.', 'Namespace safe에 warn=restricted 이름표를 붙이고, 그 안에 nginx Pod를 만들어 경고를 보세요.', 'kubectl label ns safe pod-security.kubernetes.io/warn=restricted && kubectl run try --image=nginx:1.27 -n safe', (st) => saw(st, /Warning: would violate PodSecurity "restricted/)),
      step('이제 막기', 'enforce는 어기는 Pod를 거절합니다. 이미 돌고 있는 Pod는 건드리지 않습니다.', 'enforce=restricted를 붙이고, nginx Pod를 하나 더 만들어 거절되는지 보세요.', 'kubectl label ns safe pod-security.kubernetes.io/enforce=restricted ; kubectl run try2 --image=nginx:1.27 -n safe', (st) => saw(st, /violates PodSecurity "restricted/)),
      step('무엇이 모자란지 읽기', '거절하는 글에 고칠 것이 모두 적혀 있습니다. 권한 상승 막기, capability 버리기, root가 아닌 사용자, seccomp 프로필입니다. good.yaml은 이 넷을 갖췄습니다.', 'good.yaml을 적용하고 Running이 되게 하세요.', 'kubectl apply -f good.yaml', (st) => ready(get(st.w, 'pods', 'safe', 'good'))),
      step('Deployment는 왜 조용할까', '검사는 Pod가 만들어질 때 합니다. Deployment는 만들어지지만, ReplicaSet이 Pod를 만들다 거절당합니다. kubectl은 경고만 보여 주므로 놓치기 쉽습니다.', 'safe에 nginx Deployment를 만들고, 이벤트에서 FailedCreate를 찾으세요.', 'kubectl create deploy web --image=nginx:1.27 -n safe', (st) => saw(st, /FailedCreate/), (st) => (get(st.w, 'deployments', 'safe', 'web') ? 'kubectl get events -n safe' : 'kubectl create deploy web --image=nginx:1.27 -n safe')),
    ],
    myths: [['runAsNonRoot: true만 쓰면 root가 아닌 사용자로 돈다.', '사용자를 바꿔 주지 않습니다. root로 도는 이미지면 시작을 막을 뿐입니다. root가 필요 없는 이미지를 쓰거나 runAsUser를 정해야 합니다.'], ['예전의 PodSecurityPolicy를 쓰면 된다.', 'v1.25에서 없어졌습니다. 지금은 Pod Security Admission이 그 자리입니다.']],
    card: ['등급: privileged < baseline < restricted.', '방식: warn(알림), audit(감사 기록), enforce(거절).', 'restricted 4가지: allowPrivilegeEscalation false, drop ALL, runAsNonRoot, seccomp RuntimeDefault.', 'Deployment가 0/1이면 ReplicaSet의 FailedCreate 이벤트를 봅니다.'],
  },
  {
    id: 'quota', engine: 'kube', track: '보안', title: 'ResourceQuota와 LimitRange: 나눠 쓰기', level: '기초', minutes: 8, concepts: ['ResourceQuota', 'LimitRange', 'FailedCreate'], refs: ['k8s-quota', 'k8s-limitrange'],
    summary: 'Namespace가 쓸 수 있는 양을 정하고, 넘으면 어디에 어떻게 나타나는지 봅니다.', chips: ['kubectl describe quota -n team', 'kubectl get deploy,pods -n team', 'kubectl get events -n team'],
    preset: { scene: { setup: 'apiVersion: v1\nkind: Namespace\nmetadata: { name: team }\n', files: { 'range.yaml': 'apiVersion: v1\nkind: LimitRange\nmetadata: { name: basic, namespace: team }\nspec:\n  limits:\n  - type: Container\n    defaultRequest: { cpu: 100m, memory: 64Mi }\n    default: { cpu: 200m, memory: 128Mi }\n' } } },
    steps: [
      step('전체 양 정하기', 'ResourceQuota는 Namespace 전체의 합을 제한합니다. 한 팀이 클러스터를 다 쓰는 일을 막습니다.', 'team에 CPU requests 500m, Pod 5개까지인 quota를 만드세요.', 'kubectl create quota team --hard=requests.cpu=500m,pods=5 -n team', (st) => list(st.w, 'resourcequotas', 'team').length > 0),
      step('requests가 없으면 거절', 'CPU requests에 quota를 걸면, requests를 적지 않은 Pod는 얼마인지 셀 수 없어 거절됩니다.', 'team에 nginx Pod를 requests 없이 만들어 보세요.', 'kubectl run a --image=nginx:1.27 -n team', (st) => saw(st, /failed quota: \S+ must specify requests\.cpu/)),
      step('기본값 채워 주기', 'LimitRange는 컨테이너마다의 기본값과 범위를 정합니다. 적지 않은 Pod에 저절로 채워집니다. 이미 돌고 있는 Pod에는 영향을 주지 않습니다.', 'range.yaml을 적용하고 같은 Pod를 다시 만드세요.', 'kubectl apply -f range.yaml && kubectl run a --image=nginx:1.27 -n team', (st) => list(st.w, 'pods', 'team').some((p) => ready(p) && p.spec.containers[0].resources?.requests?.cpu)),
      step('넘치면 조용히 멈춘다', '6개를 원하지만 500m 안에는 100m Pod가 5개뿐이고, 하나는 이미 있습니다. Deployment는 오류를 내지 않고 4/6에서 멈춥니다.', 'team에 replicas가 6인 Deployment web을 만들고, 이벤트에서 exceeded quota를 찾으세요.', 'kubectl create deploy web --image=nginx:1.27 --replicas=6 -n team', (st) => saw(st, /exceeded quota/), (st) => (get(st.w, 'deployments', 'team', 'web') ? (st.w.t % 3 ? null : ['kubectl get events -n team', 'kubectl describe rs -n team'][st.typed.length % 2]) : 'kubectl create deploy web --image=nginx:1.27 --replicas=6 -n team')),
      step('얼마나 썼나 보기', 'describe quota의 Used와 Hard를 견주면 얼마나 남았는지 알 수 있습니다.', 'team의 quota를 describe로 보세요.', 'kubectl describe quota -n team', (st) => saw(st, /requests\.cpu\s+500m\s+500m/)),
    ],
    myths: [['quota를 넘으면 돌고 있던 Pod가 꺼진다.', '새로 만드는 것만 거절합니다. 이미 있는 것은 그대로 둡니다.'], ['quota가 있으면 그만큼의 자원이 보장된다.', '쓸 수 있는 최대치일 뿐, 노드에 자리가 있다는 약속은 아닙니다.']],
    card: ['ResourceQuota: Namespace 전체의 합.', 'LimitRange: 컨테이너 하나의 기본값, 최소, 최대.', 'CPU나 메모리에 quota를 걸면 requests/limits를 꼭 적어야 합니다.', 'Deployment가 덜 떴으면 FailedCreate 이벤트를 봅니다.'],
  },
  {
    id: 'kustomize', engine: 'kube', track: '구성', title: 'Kustomize: 같은 앱, 환경마다 조금 다르게', level: '운영', minutes: 9, concepts: ['base', 'overlay', 'configMapGenerator', 'kubectl apply -k'], refs: ['k8s-kustomize'],
    summary: 'YAML을 복사하지 않고, 공통 부분 위에 바뀌는 것만 덧댑니다.', chips: ['kubectl kustomize app/prod', 'cat app/prod/kustomization.yaml', 'kubectl get deploy,cm'],
    preset: { scene: { files: { 'app/base/kustomization.yaml': 'resources:\n- web.yaml\nconfigMapGenerator:\n- name: web\n  literals:\n  - LEVEL=info\n', 'app/base/web.yaml': app('web', '      containers:\n      - name: web\n        image: nginx:1.27\n        envFrom:\n        - configMapRef: { name: web }\n'), 'app/prod/kustomization.yaml': 'resources:\n- ../base\nnamePrefix: prod-\nreplicas:\n- { name: web, count: 3 }\nimages:\n- { name: nginx, newTag: "1.28" }\n' } } },
    steps: [
      step('적용하기 전에 보기', 'base는 공통, prod는 바뀌는 것만 적은 overlay입니다. kubectl kustomize는 합친 결과를 보여 주기만 합니다.', 'app/prod를 합친 결과를 보세요. 이름, 개수, 이미지가 바뀌었나요?', 'kubectl kustomize app/prod', (st) => saw(st, /name: prod-web[\s\S]*nginx:1\.28/)),
      step('적용하기', '-k는 합친 결과를 바로 적용합니다. kubectl에 들어 있어 따로 설치하지 않아도 됩니다.', 'app/prod를 적용하고 prod-web 3개가 모두 Ready가 되게 하세요.', 'kubectl apply -k app/prod', (st) => get(st.w, 'deployments', 'default', 'prod-web')?.status?.readyReplicas === 3),
      step('이름 뒤의 꼬리', 'configMapGenerator가 만든 ConfigMap에는 내용으로 계산한 꼬리가 붙습니다. 값이 바뀌면 이름이 바뀌고, 그러면 Pod 템플릿도 바뀌어 저절로 롤링 업데이트가 됩니다. ConfigMap 레슨에서 손으로 하던 재시작이 필요 없습니다.', 'base의 LEVEL을 debug로 고치고 다시 적용해, 새 ConfigMap이 생기는지 보세요.', "sed -i 's/LEVEL=info/LEVEL=debug/' app/base/kustomization.yaml && kubectl apply -k app/prod", (st) => list(st.w, 'configmaps', 'default').filter((c) => c.metadata.name.startsWith('prod-web-')).length > 1 && get(st.w, 'deployments', 'default', 'prod-web')?.status?.updatedReplicas === 3),
      step('환경 하나 더 만들기', 'overlay는 폴더 하나와 파일 하나면 됩니다.', 'app/dev/kustomization.yaml을 만들어(namePrefix: dev-) 적용하세요.', "mkdir -p app/dev && printf 'resources:\\n- ../base\\nnamePrefix: dev-\\n' > app/dev/kustomization.yaml && kubectl apply -k app/dev", (st) => (get(st.w, 'deployments', 'default', 'dev-web')?.status?.readyReplicas ?? 0) > 0),
    ],
    myths: [['Kustomize는 Helm처럼 틀에 값을 끼워 넣는다.', '틀이 없습니다. 그대로도 쓸 수 있는 YAML 위에 고칠 것을 덧댑니다.'], ['-k로 적용하면 옛 ConfigMap도 치워 준다.', '남습니다. 되돌릴 때 필요해서 두는 편이 안전하고, 쌓이면 따로 치웁니다.']],
    card: ['base = 공통, overlay = 다른 점만.', '먼저 보기: kubectl kustomize 폴더', '적용: kubectl apply -k 폴더', '자주 쓰는 것: namePrefix, replicas, images, patches, configMapGenerator.'],
  },
  {
    id: 'helm', engine: 'kube', track: '운영', title: 'Helm의 원리: 틀과 값과 이력', level: '운영', minutes: 10, concepts: ['Chart', 'values', 'release', 'rollback'], refs: ['helm-charts'],
    summary: 'Chart를 설치하고 값을 바꾸고 되돌리면서, Helm이 실제로 하는 일을 봅니다.', chips: ['helm list', 'helm history shop', 'helm get values shop', 'kubectl get deploy,pods'],
    preset: { scene: { charts: { web: [{ name: 'web', version: '1.0.0', appVersion: '1.27', description: '연습용 웹 앱', files: { 'Chart.yaml': 'apiVersion: v2\nname: web\nversion: 1.0.0\nappVersion: "1.27"\n', 'values.yaml': '# 바꿀 수 있는 값\nreplicaCount: 1\nimage:\n  repository: nginx\n  tag: ""\nservice:\n  port: 80\n', 'templates/deployment.yaml': 'apiVersion: apps/v1\nkind: Deployment\nmetadata:\n  name: {{ .Release.Name }}-web\nspec:\n  replicas: {{ .Values.replicaCount }}\n  selector:\n    matchLabels: { app: {{ .Release.Name }}-web }\n  template:\n    metadata:\n      labels: { app: {{ .Release.Name }}-web }\n    spec:\n      containers:\n      - name: web\n        image: "{{ .Values.image.repository }}:{{ .Values.image.tag | default .Chart.AppVersion }}"\n', 'templates/service.yaml': 'apiVersion: v1\nkind: Service\nmetadata:\n  name: {{ .Release.Name }}-web\nspec:\n  selector: { app: {{ .Release.Name }}-web }\n  ports:\n  - port: {{ .Values.service.port }}\n    targetPort: 80\n' } }] } } },
    steps: [
      step('저장소 더하기', 'Chart는 쿠버네티스 앱의 꾸러미입니다. 틀(templates)과 기본값(values.yaml)이 들어 있습니다. 이 주소는 연습장에만 있습니다.', '저장소 https://charts.kac.local/stable 을 kac이라는 이름으로 더하고, 기본값을 보세요.', 'helm repo add kac https://charts.kac.local/stable && helm show values kac/web', (st) => saw(st, /replicaCount: 1/)),
      step('설치 전에 YAML 보기', 'helm template은 틀에 값을 끼운 결과만 보여 줍니다. Helm이 클러스터에 보내는 것은 결국 평범한 YAML입니다.', 'shop이라는 이름으로 만들어질 YAML을 보세요.', 'helm template shop kac/web', (st) => saw(st, /# Source: web\/templates\/deployment\.yaml[\s\S]*name: shop-web|name: shop-web[\s\S]*# Source: web/)),
      step('설치하기', '설치한 것 하나하나를 release라고 합니다. 같은 Chart를 다른 이름으로 여러 번 설치할 수 있습니다.', 'kac/web을 shop이라는 이름으로, 개수 2로 설치하세요.', 'helm install shop kac/web --set replicaCount=2', (st) => get(st.w, 'deployments', 'default', 'shop-web')?.status?.readyReplicas === 2),
      step('잘못된 값으로 올리기', 'upgrade는 새 이력을 만듭니다. 없는 태그를 넣어도 Helm은 성공했다고 합니다. Pod가 뜨는지까지 보려면 --wait가 필요합니다.', '이미지 태그를 9.9로 올리고 Pod가 어떻게 되는지 보세요.', 'helm upgrade shop kac/web --set replicaCount=2 --set image.tag=9.9', (st) => pods(st.w, 'shop-web').some((p) => /ErrImagePull|ImagePullBackOff/.test(podView(p).status))),
      step('되돌리기', '이력에서 잘 되던 번호를 찾아 돌아갑니다. 되돌린 것도 새 이력(3번)으로 남습니다.', 'shop을 1번 이력으로 되돌리고 2개가 모두 Ready가 되게 하세요.', 'helm rollback shop 1', (st) => { const r = st.w.releases.filter((x: any) => x.name === 'shop'), p = pods(st.w, 'shop-web'); return r.length >= 3 && p.length === 2 && p.every(ready); }),
    ],
    myths: [['helm upgrade가 성공하면 앱도 잘 돈다.', 'API Server가 YAML을 받아들였다는 뜻일 뿐입니다. --wait를 쓰거나 rollout status를 확인하세요.'], ['Helm으로 설치한 것을 kubectl edit로 고쳐도 된다.', '다음 upgrade에서 덮어쓰거나 어긋날 수 있습니다. 바꿀 것은 values에 적어 upgrade하세요.']],
    card: ['Chart(틀 + 기본값) + 내 값 → YAML → 클러스터.', 'release = 설치한 것 하나, 고칠 때마다 이력 번호가 늘어납니다.', '보기: helm template / helm get manifest', '되돌리기: helm history → helm rollback 이름 번호'],
  },
];

export const KUBE_QUIZ: Record<string, Quiz[]> = {
  configmap: [
    { q: 'ConfigMap을 환경 변수로 넣은 앱에 새 값을 주려면?', options: ['ConfigMap만 고치면 곧 바뀐다', 'Pod를 새로 만든다(rollout restart)', 'Service를 다시 만든다'], answer: 1, why: '환경 변수는 컨테이너가 시작할 때 정해집니다. 볼륨으로 넣은 파일만 스스로 바뀝니다.' },
    { q: 'ConfigMap에 넣으면 안 되는 것은?', options: ['로그 수준', '데이터베이스 비밀번호', '기능 켜기/끄기'], answer: 1, why: 'ConfigMap은 비밀을 지키지 않습니다. 비밀번호는 Secret에 두고 권한을 좁힙니다.' },
  ],
  secret: [
    { q: 'Secret의 data 값은 어떤 상태인가?', options: ['열쇠가 있어야 풀 수 있다', 'base64로 적혀 있어 누구나 되돌릴 수 있다', '해시라 되돌릴 수 없다'], answer: 1, why: 'base64는 표기법입니다. 지키는 것은 권한과 저장 시 암호화입니다.' },
    { q: 'Secret을 읽을 권한이 없는 사용자가 값을 볼 수 있는 길은?', options: ['그 Namespace에 Pod를 만들 수 있으면 붙여서 읽는다', '전혀 없다', 'describe로 볼 수 있다'], answer: 0, why: 'Pod를 만들 수 있으면 Secret을 환경 변수나 볼륨으로 붙여 읽을 수 있습니다.' },
  ],
  probes: [
    { q: 'Running인데 READY가 0/1이다. Service는?', options: ['그 Pod로 요청을 보낸다', '그 Pod를 빼고 보낸다', 'Pod를 다시 시작한다'], answer: 1, why: 'readiness가 실패한 Pod는 준비된 주소에서 빠집니다. 다시 시작하는 것은 liveness입니다.' },
    { q: '켜지는 데 2분 걸리는 앱이 계속 다시 시작된다. 먼저 볼 것은?', options: ['startupProbe를 넣는다', 'replicas를 늘린다', 'Service의 포트를 바꾼다'], answer: 0, why: 'startupProbe가 성공할 때까지 liveness가 쉬므로 켜지는 중에 죽지 않습니다.' },
  ],
  qos: [
    { q: '컨테이너가 메모리 한도를 넘으면?', options: ['느려진다', 'OOMKilled로 끝난다', '다른 노드로 옮겨 간다'], answer: 1, why: '느려지는 것은 CPU입니다. 메모리는 커널이 프로세스를 죽이고 종료 코드 137이 남습니다.' },
    { q: 'requests와 limits가 전혀 없는 Pod의 등급은?', options: ['Guaranteed', 'Burstable', 'BestEffort'], answer: 2, why: 'BestEffort이며, 노드의 자원이 모자랄 때 먼저 밀려납니다.' },
  ],
  'init-sidecar': [
    { q: 'STATUS가 Init:1/2라면?', options: ['컨테이너 하나가 죽었다', 'init 컨테이너 둘 중 하나가 끝났다', '본 앱이 반쯤 켜졌다'], answer: 1, why: '앞의 수가 끝난 init 컨테이너의 수입니다. 사이드카는 시작되면 끝난 것으로 셉니다.' },
    { q: '사이드카를 initContainers에 쓰고 restartPolicy: Always를 주는 까닭은?', options: ['본 앱보다 먼저 시작하고, Job이 끝나는 것을 막지 않게', '이미지를 더 빨리 받으려고', 'CPU를 덜 쓰려고'], answer: 0, why: '시작과 종료의 순서가 정해지고, Job은 본 컨테이너가 끝나면 완료됩니다.' },
  ],
  statefulset: [
    { q: 'StatefulSet의 Pod db-1을 지우면?', options: ['새 이름의 Pod가 생긴다', '같은 이름으로 다시 생기고 같은 PVC를 쓴다', 'PVC도 함께 지워진다'], answer: 1, why: '이름과 PVC가 짝지어 남습니다.' },
    { q: 'Headless Service가 하는 일은?', options: ['요청을 골고루 나눈다', 'Pod마다 DNS 이름을 준다', '밖에서 들어오는 문을 연다'], answer: 1, why: 'clusterIP: None이면 대표 주소 없이 Pod의 주소를 DNS로 알려 줍니다.' },
  ],
  daemonset: [
    { q: '워커 5대, 컨트롤 플레인 1대. toleration 없는 DaemonSet의 Pod는 몇 개?', options: ['1개', '5개', '6개'], answer: 1, why: '컨트롤 플레인의 taint를 견디지 못해 워커에만 뜹니다.' },
    { q: 'drain할 때 --ignore-daemonsets가 필요한 까닭은?', options: ['DaemonSet Pod는 지워도 바로 그 노드에 다시 생기기 때문', 'DaemonSet이 가장 중요하기 때문', '자료가 없기 때문'], answer: 0, why: 'DaemonSet 컨트롤러는 unschedulable 표시를 무시하므로 내보내도 다시 만듭니다. 그래서 건너뜁니다.' },
  ],
  logs: [
    { q: '컨테이너가 다시 시작된 뒤, 죽기 전의 로그를 보려면?', options: ['kubectl logs --previous', 'kubectl describe', 'kubectl top'], answer: 0, why: '--previous(-p)가 바로 전 컨테이너의 로그를 보여 줍니다.' },
    { q: 'kubectl top이 보여 주는 것은?', options: ['지난 한 달의 추세', 'metrics-server가 모은 지금의 사용량', 'requests의 합'], answer: 1, why: '지금 값만 있습니다. 추세를 보려면 따로 모아야 합니다.' },
  ],
  job: [
    { q: 'completions 6, parallelism 3인 Job은?', options: ['Pod 3개가 계속 돈다', '한 번에 3개까지 돌며 모두 6번 성공하면 끝난다', '6개가 한꺼번에 돈다'], answer: 1, why: 'parallelism은 한꺼번에 도는 수, completions는 성공할 횟수입니다.' },
    { q: 'CronJob의 일은 어떻게 만들어야 안전한가?', options: ['두 번 돌아도 결과가 같게', '꼭 한 번만 돈다고 믿고', 'restartPolicy: Always로'], answer: 0, why: '드물게 두 번 돌거나 빠질 수 있으므로 멱등하게 만드는 것이 좋습니다.' },
  ],
  snapshot: [
    { q: '스냅숏에서 되살리는 방법은?', options: ['원본 PVC에 덮어쓴다', 'dataSource로 스냅숏을 가리키는 새 PVC를 만든다', 'Pod를 다시 시작한다'], answer: 1, why: '되살리기는 새 PVC를 만들고 앱이 그것을 쓰게 하는 일입니다.' },
    { q: 'VolumeSnapshot을 쓰려면 필요한 것은?', options: ['아무것도 없다', 'CRD, 스냅숏 컨트롤러, 지원하는 CSI 드라이버', 'metrics-server'], answer: 1, why: '핵심 API가 아니라 CRD이고, 실제로 찍는 것은 CSI 드라이버입니다.' },
  ],
  spread: [
    { q: 'hostname 기준 required podAntiAffinity, 워커 3대, replicas 5. 결과는?', options: ['5개가 고르게 뜬다', '3개만 뜨고 2개는 Pending', '모두 Pending'], answer: 1, why: '노드마다 하나만 되므로 남은 둘은 갈 곳이 없습니다.' },
    { q: 'maxSkew: 1의 뜻은?', options: ['구역마다 1개만', '가장 많은 구역과 가장 적은 구역의 차이를 1까지', '구역은 1개만'], answer: 1, why: '차이를 제한하는 것이라 전체 개수는 얼마든지 늘 수 있습니다.' },
  ],
  priority: [
    { q: '우선순위가 높은 Pod가 갈 자리가 없으면?', options: ['낮은 Pod를 내보내 자리를 만들 수 있다', '새 노드를 만든다', '언제나 Pending으로 남는다'], answer: 0, why: '선점입니다. 노드를 늘리는 것은 Cluster Autoscaler 같은 다른 도구입니다.' },
    { q: '줄은 앞에 서되 남을 밀어내지 않게 하려면?', options: ['value를 0으로', 'preemptionPolicy: Never', 'PDB를 만든다'], answer: 1, why: 'Never면 대기 줄에서는 앞에 서지만 돌고 있는 Pod를 내보내지 않습니다.' },
  ],
  dns: [
    { q: 'shop Namespace의 api를 default의 Pod에서 부르는 이름은?', options: ['api', 'api.shop', 'shop.api'], answer: 1, why: '이름.Namespace 순서입니다. 짧은 이름은 같은 Namespace에서만 통합니다.' },
    { q: '모든 앱이 "이름을 찾을 수 없다"고 한다. 먼저 볼 곳은?', options: ['각 앱의 코드', 'kube-system의 CoreDNS Pod', 'PV'], answer: 1, why: '한꺼번에 생긴 이름 문제는 CoreDNS나 53번 포트를 막은 정책을 먼저 봅니다.' },
  ],
  ingress: [
    { q: 'Ingress를 만들었는데 ADDRESS가 비어 있다. 까닭으로 알맞은 것은?', options: ['Pod가 적다', '이 Ingress를 맡을 컨트롤러가 없다(클래스가 다르다)', 'DNS가 느리다'], answer: 1, why: 'Ingress는 규칙일 뿐이라, 맡는 컨트롤러가 있어야 주소가 생깁니다.' },
    { q: 'Ingress로 요청했더니 503이 온다. 볼 곳은?', options: ['host 이름', 'Service 뒤의 준비된 Pod', 'etcd'], answer: 1, why: '규칙은 맞았고 보낼 곳이 없다는 뜻입니다.' },
  ],
  gateway: [
    { q: '앱 개발자가 주로 만드는 것은?', options: ['GatewayClass', 'Gateway', 'HTTPRoute'], answer: 2, why: '문(Gateway)은 운영자가, 길(HTTPRoute)은 앱 개발자가 맡도록 나뉘어 있습니다.' },
    { q: '새 버전에 요청의 10%만 보내려면?', options: ['backendRefs의 weight를 90과 10으로', 'replicas를 10으로', 'Service를 지운다'], answer: 0, why: 'weight의 비율대로 나뉩니다.' },
  ],
  serviceaccount: [
    { q: 'default ServiceAccount에 권한을 주면 안 좋은 까닭은?', options: ['느려진다', '같은 Namespace의, 신분을 정하지 않은 모든 Pod가 그 권한을 갖는다', '토큰이 사라진다'], answer: 1, why: '앱마다 전용 ServiceAccount를 만들어야 권한이 섞이지 않습니다.' },
    { q: 'API를 부르지 않는 앱에 할 일은?', options: ['cluster-admin 주기', 'automountServiceAccountToken: false', '토큰을 이미지에 넣기'], answer: 1, why: '쓰지 않는 토큰은 넣지 않는 것이 안전합니다.' },
  ],
  'pod-security': [
    { q: '기존 Namespace에 restricted를 적용하려 한다. 먼저 할 일은?', options: ['바로 enforce', 'warn과 audit으로 무엇이 걸리는지 본다', 'Namespace를 지운다'], answer: 1, why: 'warn과 audit은 막지 않고 알려 주므로 영향을 먼저 볼 수 있습니다.' },
    { q: 'enforce를 켠 Namespace의 Deployment가 0/1이다. 까닭은 어디에?', options: ['ReplicaSet의 FailedCreate 이벤트', 'Service의 Endpoints', 'kubectl top'], answer: 0, why: '거절은 Pod를 만드는 ReplicaSet이 받습니다.' },
  ],
  quota: [
    { q: 'requests.cpu에 quota가 있는데 requests 없는 Pod를 만들면?', options: ['0으로 세어 만들어진다', '거절된다(LimitRange 기본값이 없다면)', '한도까지 자동으로 준다'], answer: 1, why: '얼마인지 셀 수 없어 거절합니다. LimitRange가 기본값을 채워 주면 통과합니다.' },
    { q: 'quota를 지금 쓰는 양보다 낮추면?', options: ['돌던 Pod가 꺼진다', '돌던 것은 그대로, 새로 만드는 것만 막힌다', 'quota를 바꿀 수 없다'], answer: 1, why: 'quota는 만들거나 바꿀 때만 검사합니다.' },
  ],
  kustomize: [
    { q: 'configMapGenerator가 이름에 꼬리를 붙이는 까닭은?', options: ['이름이 겹치지 않게 장식으로', '값이 바뀌면 이름이 바뀌어 Pod가 새로 뜨게', '암호화하려고'], answer: 1, why: '이름이 바뀌면 Pod 템플릿이 바뀌므로 롤링 업데이트가 저절로 일어납니다.' },
    { q: '적용하지 않고 합친 결과만 보는 명령은?', options: ['kubectl kustomize 폴더', 'kubectl apply -k 폴더', 'kubectl get -k 폴더'], answer: 0, why: '결과를 먼저 보고 apply -k로 적용하는 습관이 좋습니다.' },
  ],
  helm: [
    { q: 'helm rollback shop 1을 하면 이력은?', options: ['1번만 남는다', '새 번호의 이력이 더해진다', '모두 지워진다'], answer: 1, why: '1번의 내용으로 새 이력을 만듭니다.' },
    { q: 'helm upgrade가 성공했다는 말의 뜻은?', options: ['Pod가 모두 Ready다', 'API Server가 바뀐 YAML을 받아들였다', '이미지를 받았다'], answer: 1, why: 'Ready까지 기다리려면 --wait가 필요합니다.' },
  ],
};
