// The address bar is typed in too: a cut or mistyped address must open a window, not an empty page that stays empty after a reload.
import { beforeAll, expect, it } from 'vitest';
import { renderToString } from 'react-dom/server';
import { createElement as h } from 'react';

beforeAll(() => {
  const g = globalThis as any, kept = new Map<string, string>(); g.location = { hash: '', host: '127.0.0.1:8003', hostname: '127.0.0.1', search: '' }; g.matchMedia = () => ({ matches: false, addEventListener() {}, removeEventListener() {} });
  g.document ??= { visibilityState: 'visible', documentElement: { dataset: {} } }; g.localStorage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, v), removeItem: (k: string) => void kept.delete(k) };
});
it.each(['', '#/map', '#/%', '#/learn/%E0%A4%A', '#/o/%zz/%'])('the address "%s" opens a window', async (hash) => {
  const { App } = await import('../../apps/web/src/App.tsx'); (globalThis as any).location.hash = hash; expect(() => renderToString(h(App))).not.toThrow();
});
