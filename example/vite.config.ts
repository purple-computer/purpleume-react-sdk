import process from 'node:process';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  // `file:..` links to the package, which has a React of its own for its tests.
  resolve: { dedupe: ['react', 'react-dom', '@purpleume/rtc'] },
  // The token server (README.md).
  server: { host: '127.0.0.1', port: 5173, proxy: { '/api': process.env.TOKEN_SERVER ?? 'http://127.0.0.1:3000' } },
});
