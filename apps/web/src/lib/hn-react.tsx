// Copied from HSF 1.3.0 examples/reference-react/src/hn-react.tsx; only the import below differs.
// HackNyang Shared Foundation for React: the frame, the look and timers as components and hooks. Copy this file into the product and
// change the import below to where the product keeps the vendored files. React 18.3 or 19; nothing else is needed.
//
// The one rule behind it: the foundation owns the elements of the frame, React owns what is inside them. createShell() moves elements,
// so an element that React rendered must never be given to it. React draws through portals into elements that the frame already has.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import * as HN from '../../public/hn/dist/hn-foundation.esm.js';

export { HN };

export interface HnShellProps extends Omit<HN.Adapter, 'main' | 'routing' | 'onRoute' | 'actions' | 'status' | 'user' | 'navigate'> {
  /** The page. */
  children: ReactNode;
  /** id of the open page. The product's router decides; the frame only shows it. */
  active: string | null;
  /** The product's router: plain clicks on the menu end here. */
  navigate: (href: string) => void;
  /** Language of the page (<html lang>). The words of the frame follow it. */
  lang: string;
  badges?: Record<string, number | string | null>;
  /** The product's own parts of the top bar, the bar at the bottom and the account area. */
  actions?: ReactNode; status?: ReactNode; account?: ReactNode;
  /** The page takes the whole window (terminal, map, wallboard). It must offer a way back itself. */
  immersive?: boolean;
}

interface Built { shell: HN.Shell; actions: HTMLElement; status: HTMLElement; account: HTMLElement }

const shown = (node: ReactNode) => node !== undefined && node !== null && typeof node !== 'boolean';

/** Keep nav, brand, target and search stable (module constants or useMemo): a new object on every render is work on every render. */
export function HnShell({ children, active, navigate, lang, badges, actions, status, account, immersive = false, brand, nav, target, search, can, storagePrefix, lookPicker }: HnShellProps) {
  const place = useRef<HTMLDivElement>(null), [built, setBuilt] = useState<Built | null>(null);
  const live = useRef({ navigate, search, target });          // the newest handlers, without building anything again
  useLayoutEffect(() => { live.current = { navigate, search, target }; });
  const hasStatus = shown(status), hasAccount = shown(account);
  const picker = lookPicker !== false, system = typeof lookPicker === 'object' && !!lookPicker.system;

  // Layout effects: the frame is there before the first paint, and it is taken down BEFORE React removes its own elements.
  useLayoutEffect(() => {
    const slot = () => { const e = document.createElement('div'); e.style.display = 'contents'; return e; };          // the frame lays out what is in it
    const own = { actions: slot(), status: slot(), account: slot() };
    const shell = HN.createShell(place.current!, {
      brand, nav, can, active, target, storagePrefix, lookPicker: picker && { system }, actions: [own.actions], user: hasAccount ? own.account : null, status: hasStatus ? own.status : null,
      navigate: href => live.current.navigate(href), search: search && { ...search, onOpen: () => live.current.search?.onOpen() },
    });
    setBuilt({ shell, ...own });
    return () => { setBuilt(null); shell.destroy(); };
    // What changes later goes through update() below; only the storage keys and the picker need a new frame.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [storagePrefix, picker, system]);

  useLayoutEffect(() => {
    built?.shell.update({ brand, nav, can, target, search: search && { ...search, onOpen: () => live.current.search?.onOpen() } });
  }, [built, brand, nav, can, target, search, lang]);
  useLayoutEffect(() => { built?.shell.setStatus(hasStatus ? built.status : null); }, [built, hasStatus]);
  useLayoutEffect(() => { built?.shell.setUser(hasAccount ? built.account : null); }, [built, hasAccount]);
  useLayoutEffect(() => { built?.shell.setActive(active); }, [built, active]);
  useLayoutEffect(() => {
    for (const [id, value] of Object.entries(badges ?? {})) built?.shell.setBadge(id, value);
    return () => { for (const id of Object.keys(badges ?? {})) built?.shell.setBadge(id, null); };          // one that is no longer in badges goes away
  }, [built, badges]);
  useLayoutEffect(() => { built?.shell.setImmersive(immersive); }, [built, immersive]);

  return <>
    <div ref={place} />
    {built && <>
      {createPortal(children, built.shell.main)}
      {createPortal(actions, built.actions)}
      {createPortal(status, built.status)}
      {createPortal(account, built.account)}
    </>}
  </>;
}

const onLook = (changed: () => void) => { window.addEventListener('hn:theme', changed); return () => window.removeEventListener('hn:theme', changed); };
/** Layout and brightness as React state. 'hn:theme' comes after every change of either. */
export function useLook() {
  const design = useSyncExternalStore(onLook, HN.getDesign, () => 'ember' as const), theme = useSyncExternalStore(onLook, HN.HNTheme.current, () => 'light' as const);
  const choice = useSyncExternalStore(onLook, HN.getThemeChoice, () => 'system' as const);
  return { design, theme, choice, setDesign: HN.setDesign, setTheme: HN.setTheme };
}

/** HN.every() for the life of a component: stops with the tab, is not asked twice, always runs the newest fn. */
export function useEvery(ms: number, fn: () => unknown, options?: { stuckAfter?: number }) {
  const newest = useRef(fn), stuckAfter = options?.stuckAfter;
  useLayoutEffect(() => { newest.current = fn; });
  useEffect(() => HN.every(ms, () => newest.current(), stuckAfter === undefined ? {} : { stuckAfter }), [ms, stuckAfter]);
}

/** Parts of the foundation (metrics, verdict, freshness …) for the life of a component. null until they exist. Made in an effect, not in useMemo:
 *  React may run a render twice or throw it away, and only effects are always undone. */
export function useParts<T>(make: () => T, end: (parts: T) => void, deps: readonly unknown[]): T | null {
  const [parts, setParts] = useState<T | null>(null);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { const made = make(); setParts(made); return () => end(made); }, deps);
  return parts;
}

/** An element of the foundation inside React. */
export function HnElement({ el, className }: { el: Element; className?: string }) {
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => { box.current!.append(el); return () => el.remove(); }, [el]);
  return <div ref={box} className={className} />;
}
