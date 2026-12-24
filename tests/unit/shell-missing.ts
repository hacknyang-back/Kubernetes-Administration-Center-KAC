import { enter } from '../../packages/core/kube/desk.ts';
import type { World } from '../../packages/core/kube/world.ts';
/** What the bench says it does not build in this line, tried on a copy. */
export const shellMissing = (w: World, line: string): string[] => enter(structuredClone(w), line).missing;
