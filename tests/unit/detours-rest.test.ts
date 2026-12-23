import { detours } from './detours.ts';
detours((id) => !['taints-affinity', 'scheduling', 'pdb', 'drain'].includes(id));
