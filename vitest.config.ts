import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const here = dirname(fileURLToPath(import.meta.url));
const core = join(here, '..', 'js', 'src', 'index.ts');
// test/room.test.tsx runs the real Web SDK against its scripted server, which
// is in the main repository only; the rest runs anywhere.
const inRepo = existsSync(core);

export default defineConfig({
  ...(inRepo ? { resolve: { alias: { '@purpleume/rtc': core } } } : {}),
  test: {
    environment: 'jsdom',
    include: ['test/**/*.test.tsx'],
    exclude: inRepo ? [] : ['test/room.test.tsx'],
  },
});
