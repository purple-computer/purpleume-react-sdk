// Build @purpleume/react: JavaScript with tsup, declarations with tsc.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const dist = join(root, 'dist');
const cli = { tsup: 'node_modules/tsup/dist/cli-default.js', tsc: 'node_modules/typescript/bin/tsc' };
const run = (name, args) => execFileSync(process.execPath, [join(root, cli[name]), ...args], { cwd: root, stdio: 'inherit' });

// A stale dist must never pass for a fresh one.
rmSync(dist, { recursive: true, force: true });
run('tsup', []);
run('tsc', ['-p', 'tsconfig.build.json']);

// Frameworks with server components (Next.js) need the directive as the very
// first statement; the bundler drops it from the sources.
for (const f of ['index.js', 'index.cjs']) {
  const code = readFileSync(join(dist, f), 'utf8').replace(/^(?:"use strict";|'use strict';)\s*/, '');
  writeFileSync(join(dist, f), `'use client';\n${f.endsWith('.cjs') ? "'use strict';\n" : ''}${code}`);
}

// Declarations of modules that no public one refers to.
rmSync(join(dist, 'layout.d.ts'));
for (const f of ['session.d.ts', 'store.d.ts']) {
  const used = readdirSync(dist).some((n) => n.endsWith('.d.ts') && !['session.d.ts', 'store.d.ts'].includes(n) && readFileSync(join(dist, n), 'utf8').includes(`./${f.replace('.d.ts', '.js')}`));
  if (!used) rmSync(join(dist, f));
}

// The declarations again for `require`: the same text, naming .cjs files.
for (const f of readdirSync(dist).filter((n) => n.endsWith('.d.ts'))) {
  const text = readFileSync(join(dist, f), 'utf8');
  writeFileSync(join(dist, f.replace(/\.d\.ts$/, '.d.cts')), text.replace(/(from\s+['"]\.\/[^'"]+)\.js(['"])/g, '$1.cjs$2'));
}

// What went wrong before it is published.
const names = [
  'AudioTrack', 'RoomAudio', 'RoomProvider', 'VideoTrack', 'useCamera', 'useLocalParticipant', 'useMediaDevices', 'useMessages', 'useMicrophone', 'useModeration',
  'useParticipants', 'usePlaybackBlocked', 'useRemoteParticipants', 'useRoom', 'useRoomEvent', 'useRoomStats', 'useScreenShare', 'useTracks',
];
const same = (mod, file) => {
  const got = Object.keys(mod).filter((k) => k !== 'default' && k !== 'module.exports').sort();
  if (JSON.stringify(got) !== JSON.stringify(names)) throw new Error(`${file} exports ${JSON.stringify(got)}, expected ${JSON.stringify(names)}`);
};
// Loading it in Node also shows that it touches nothing of a browser on import.
same(await import(pathToFileURL(join(dist, 'index.js')).href), 'index.js');
same(createRequire(import.meta.url)(join(dist, 'index.cjs')), 'index.cjs');
for (const f of ['index.js', 'index.cjs']) {
  const code = readFileSync(join(dist, f), 'utf8');
  if (!code.startsWith("'use client';\n")) throw new Error(`${f} does not start with 'use client'`);
  const from = [...code.matchAll(/(?:from\s*|require\()["']([^"']+)["']/g)].map((m) => m[1]);
  const other = from.filter((m) => !['react', 'react/jsx-runtime', '@purpleume/rtc'].includes(m));
  if (other.length > 0) throw new Error(`${f} imports ${other.join(', ')}`);
  if (/RTCPeerConnection|new WebSocket/.test(code)) throw new Error(`${f} contains a copy of @purpleume/rtc`);
}

console.log('\nbuilt:');
for (const f of readdirSync(dist).sort()) console.log(`  ${f.padEnd(24)} ${statSync(join(dist, f)).size} B`);
console.log(`index.js: ${gzipSync(readFileSync(join(dist, 'index.js'))).length} B gzip`);
