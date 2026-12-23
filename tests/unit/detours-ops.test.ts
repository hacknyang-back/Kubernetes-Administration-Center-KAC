import { detours } from './detours.ts';
detours((id) => ['scheduling', 'pdb', 'drain'].includes(id));
