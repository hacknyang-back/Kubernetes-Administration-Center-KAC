import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import { kacAddress } from '../server/lib/address.ts';

// Dev: web on 5174 (DAC uses 5173), API proxied to the KAC server.
const target = `http://${kacAddress().host}:${process.env.KAC_PORT || 8003}`;
export default defineConfig({
  root: resolve(import.meta.dirname),
  plugins: [react()],
  build: { outDir: resolve(import.meta.dirname, '../../dist/web'), emptyOutDir: true, chunkSizeWarningLimit: 2000 },
  server: { host: '127.0.0.1', port: 5174, proxy: { '/api': { target, changeOrigin: false }, '/auth': { target, changeOrigin: false } }, // keep Host: requests are signed for the address that the page has, and KAC must see localhost to move it to 127.0.0.1
    fs: { allow: ['.', '../../packages', '../../node_modules'] } }, // never the repo root: the data dir there holds the access token
});
