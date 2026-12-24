import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './App.tsx';
import { takeKey } from './lib/key.ts';

takeKey();
createRoot(document.getElementById('root')!).render(<App />);
