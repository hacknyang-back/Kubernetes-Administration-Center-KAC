import { detours } from './detours.ts';
import { KUBE_LESSONS } from '../../packages/core/lessons-kube.ts';
detours((id) => KUBE_LESSONS.findIndex((l) => l.id === id) % 2 === 0);
