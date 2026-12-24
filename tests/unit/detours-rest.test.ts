import { detours } from './detours.ts';
import { LESSONS } from '../../packages/core/lessons.ts';
detours((id) => LESSONS.find((l) => l.id === id)!.engine !== 'kube' && !['taints-affinity', 'scheduling', 'pdb', 'drain'].includes(id));
