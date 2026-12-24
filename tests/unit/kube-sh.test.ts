import { describe, expect, it } from 'vitest';
import { compile, start, step, Unsupported, type Env } from '../../packages/core/kube/sh.ts';

/** Runs a script to its end; sleeps cost nothing. */
function run(src: string, files: Record<string, string> = {}, more: Env['run'] = () => null) {
  const e: Env = { env: { NAME: 'cube' }, run: more, read: (p) => files[p] ?? null, write: (p, t, add) => { files[p] = (add ? files[p] ?? '' : '') + t; return null; }, notFound: (n) => `sh: ${n}: not found\n` };
  const steps = compile(src), at = start(); let out = '', slept = 0;
  for (let n = 0; n < 500; n++) { const r = step(steps, at, e); out += r.out; slept += r.sleep ?? 0; if (r.done) return { out, rc: r.exit!, slept, files }; if (r.hang) return { out, rc: -1, slept, files }; }
  return { out, rc: -2, slept, files };
}
describe('the small shell', () => {
  it('words, quotes, variables and commands in commands', () => {
    expect(run(`echo "a  b" 'c $NAME' $NAME "\${NAME}s" $(echo x y)`).out).toBe('a  b c $NAME cube cubes x y\n');
    expect(run('A=1; B="$A 2"; echo $B $?').out).toBe('1 2 0\n');
  });
  it('and, or, not, exit codes', () => { expect(run('false && echo a || echo b; ! false && echo c').out).toBe('b\nc\n'); expect(run('echo x; exit 3; echo y')).toMatchObject({ out: 'x\n', rc: 3 }); expect(run('false').rc).toBe(1); });
  it('pipes and files', () => {
    const r = run('echo one > /f; echo two >> /f; cat /f | grep -v one | tr a-z A-Z; wc -l < /f; cat /none 2>/dev/null || echo gone', {}); expect(r.files['/f']).toBe('one\ntwo\n'); expect(r.out).toContain('2\n'); expect(r.out).toContain('gone\n');
    expect(run('echo aGk= | base64 -d').out).toBe('hi'); expect(run('seq 1 5 | tail -n 2 | head -1').out).toBe('4\n'); expect(run("echo 'a b c' | awk '{print $2}'").out).toBe('b\n');
  });
  it('loops wait and go on', () => {
    let n = 0; const r = run('until check; do echo wait; sleep 2; done; echo ready', {}, (a) => (a[0] === 'check' ? { rc: ++n > 3 ? 0 : 1 } : null)); expect(r).toMatchObject({ out: 'wait\nwait\nwait\nready\n', rc: 0, slept: 6 });
    expect(run('for i in 1 2 3; do echo n$i; done').out).toBe('n1\nn2\nn3\n'); expect(run('if [ "$NAME" = cube ]; then echo yes; else echo no; fi').out).toBe('yes\n'); expect(run('if false; then echo a; elif true; then echo b; fi').out).toBe('b\n');
  });
  it('a heredoc is input', () => expect(run('cat <<EOF | grep k\nkind: Pod\nx: $NAME\nEOF\necho end').out).toBe('kind: Pod\nend\n'));
  it('what it cannot do is said, a command that is not there is not found', () => { for (const s of ['sleep 1 &', '(echo a)', 'echo "a', 'while true; do echo']) expect(() => run(s), s).toThrow(Unsupported); expect(run('nope')).toMatchObject({ rc: 127, out: 'sh: nope: not found\n' }); });
});
