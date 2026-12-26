import { createRoot } from 'react-dom/client';
import './kac.brand.css';
import './styles.css';
import { App } from './App.tsx';
import { HN } from './lib/hn-react.tsx';
import { ICONS } from './lib/nav.ts';
import { takeKey } from './lib/key.ts';

// nothing typed in the practice cluster can reach what all objects share: no new names, and no changes to the functions behind the old ones
Object.preventExtensions(Object.prototype);
for (const [name, d] of Object.entries(Object.getOwnPropertyDescriptors(Object.prototype))) if (name !== 'constructor' && typeof d.value === 'function') Object.freeze(d.value);
HN.initLook({ prefix: 'kac', skins: '/hn/dist/skins/{}.css' }); // as in index.html
HN.registerIcons(ICONS);
takeKey().finally(() => createRoot(document.getElementById('root')!).render(<App />));
