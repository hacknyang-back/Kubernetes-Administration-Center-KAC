"""What packages/core/kube/apps.ts says these programs do, done for real: when they start, what they need, what they answer, how much memory they take."""
import json, os, re, signal, socket, ssl, sys, time, urllib.error, urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

name, tag, env = sys.argv[1], os.environ.get('KAC_TAG', ''), os.environ
signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
TOKEN = '/var/run/secrets/kubernetes.io/serviceaccount'


def end(text):
    print(text, flush=True)
    sys.exit(1)


def dial(host, port):
    """None when it answers, otherwise the reason in the words of a Go program."""
    try:
        address = socket.getaddrinfo(host, port, socket.AF_INET)[0][4]
    except socket.gaierror as e:
        return f'dial tcp: lookup {host} on 10.96.0.10:53: ' + ('read udp: i/o timeout' if e.errno == socket.EAI_AGAIN else 'no such host')
    try:
        socket.create_connection(address, 3).close()
    except ConnectionRefusedError:
        return f'dial tcp {host}:{port}: connect: connection refused'
    except OSError:
        return f'dial tcp {host}:{port}: i/o timeout'
    return None


def login(host, port, user, password):
    """The first words of the PostgreSQL protocol with SCRAM: enough to learn whether the password is right."""
    import base64, hashlib, hmac, struct
    s = socket.create_connection((host, port), 5)
    body = struct.pack('!i', 196608) + b'user\0' + user.encode() + b'\0database\0postgres\0\0'
    s.sendall(struct.pack('!i', len(body) + 4) + body)

    def read():
        kind = s.recv(1)
        if not kind:
            return b'', b''
        size = struct.unpack('!i', s.recv(4))[0] - 4
        data = b''
        while len(data) < size:
            data += s.recv(size - len(data))
        return kind, data

    def send(data):
        s.sendall(b'p' + struct.pack('!i', len(data) + 4) + data)
    kind, data = read()
    if kind != b'R':
        return False
    if data[:4] == b'\0\0\0\0':
        return True
    nonce = base64.b64encode(os.urandom(18)).decode()
    first = f'n=,r={nonce}'
    m = ('n,,' + first).encode()
    send(b'SCRAM-SHA-256\0' + struct.pack('!i', len(m)) + m)
    kind, data = read()
    if kind != b'R':
        return False
    server = data[4:].decode()
    f = dict(x.split('=', 1) for x in server.split(','))
    salted = hashlib.pbkdf2_hmac('sha256', password.encode(), base64.b64decode(f['s']), int(f['i']))
    client = hmac.new(salted, b'Client Key', 'sha256').digest()
    last = f'c=biws,r={f["r"]}'
    sign = hmac.new(hashlib.sha256(client).digest(), f'{first},{server},{last}'.encode(), 'sha256').digest()
    proof = base64.b64encode(bytes(a ^ b for a, b in zip(client, sign))).decode()
    send(f'{last},p={proof}'.encode())
    kind, _ = read()
    return kind == b'R'


def database():
    if 'DB_HOST' in env or env.get('DB_REQUIRED') == 'true':
        for k in ('DB_HOST', 'DB_PASSWORD'):
            if not env.get(k):
                end(f'panic: required environment variable {k} is not set')
    if not env.get('DB_HOST'):
        return
    host, port = env['DB_HOST'], int(env['DB_PORT']) if env.get('DB_PORT', '').isdigit() else 5432  # a Service named db sets DB_PORT=tcp://...
    why = dial(host, port)
    if why:
        end(f'shop-api: cannot connect to database: {why}')
    if not login(host, port, env.get('DB_USER', 'postgres'), env['DB_PASSWORD']):
        end('shop-api: cannot connect to database: FATAL: password authentication failed for user "postgres" (SQLSTATE 28P01)')


port, hold = 8080, []
if name == 'shop-api':
    conf = env.get('CONFIG_FILE')
    if conf:
        try:
            text = open(conf).read()
        except OSError:
            end(f'shop-api: open {conf}: no such file or directory')
        for i, l in enumerate(text.split('\n')):
            if l.strip() and not re.match(r'^\s*(#|[\w.-]+:(\s|$)|- )', l):
                end(f"shop-api: {conf}: yaml: line {i + 1}: could not find expected ':'")
        m = re.search(r'^port:\s*(\d+)', text, re.M)
        port = int(m[1]) if m else port
    elif env.get('PORT', '').isdigit():
        port = int(env['PORT'])
    database()
    hold.append(b'x' * (72 << 20))  # about 90 MiB with the interpreter
    time.sleep(25 if 'slow' in tag else 3)
elif name == 'shop-worker' and env.get('REDIS_HOST'):
    why = dial(env['REDIS_HOST'], 6379)
    if why:
        end(f'shop-worker: cannot reach queue: {why}')
elif name == 'pod-watcher':
    try:
        token, ns = open(f'{TOKEN}/token').read(), open(f'{TOKEN}/namespace').read()
    except OSError:
        end(f'pod-watcher: open {TOKEN}/token: no such file or directory')
    try:
        urllib.request.urlopen(urllib.request.Request(f'https://kubernetes.default.svc/api/v1/namespaces/{ns}/pods', headers={'Authorization': f'Bearer {token}'}), timeout=5, context=ssl.create_default_context(cafile=f'{TOKEN}/ca.crt'))
    except urllib.error.HTTPError as e:
        end(f'pod-watcher: failed to list pods: {json.load(e)["message"]}')
    except OSError as e:
        end(f'pod-watcher: failed to list pods: {e}')
if name == 'shop-worker':
    print('shop-worker: waiting for orders', flush=True)
    while True:
        time.sleep(60)


class Page(BaseHTTPRequestHandler):
    def do_GET(self):
        good = ('/healthz',) if name == 'shop-web' else ('/healthz', '/ready')
        hello = f' · {env["GREETING"]}' if env.get('GREETING') else ''
        ok = self.path in good or name == 'pod-watcher'
        home = self.path == '/' or (name == 'shop-api' and self.path.startswith('/api'))
        body = 'ok\n' if ok else f'{name} {tag}{hello} ({socket.gethostname()})\n' if home else 'not found\n'
        self.send_response(200 if ok or home else 404)
        self.send_header('Content-Length', str(len(body.encode())))
        self.end_headers()
        self.wfile.write(body.encode())
        if 'leak' in tag:
            hold.append(b'x' * (4 << 20))

    def log_message(self, *_):
        pass


print(f'{name}: listening on :{port}' if name != 'pod-watcher' else 'pod-watcher: watching pods', flush=True)
if 'leak' in tag:
    import threading

    def leak():
        while True:
            hold.append(b'x' * (9 << 20))
            time.sleep(1)
    threading.Thread(target=leak, daemon=True).start()
ThreadingHTTPServer(('', port), Page).serve_forever()
