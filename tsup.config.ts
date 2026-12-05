import { defineConfig } from 'tsup';

// JavaScript only; tsc emits the declarations (scripts/build.mjs).
export default defineConfig({
  entry: { index: 'src/index.ts' },
  format: ['esm', 'cjs'],
  target: 'es2022',
  platform: 'browser',
  splitting: false,
  treeshake: true,
  clean: false,
  dts: false,
  minify: false,
  external: ['react', 'react/jsx-runtime', '@purpleume/rtc'],
});
