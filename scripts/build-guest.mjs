// Fabric native mode runs an unmodified JavaScript async function body.
// Generate it from the type-checked source, not a second workflow implementation.
import { stripTypeScriptTypes } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';

export function nativeGuest(source) {
  const start = 'async function reviews() {\n';
  const end = '\n}';
  const normalized = source.replace(/\r\n/g, '\n');
  const stripped = stripTypeScriptTypes(start + normalized + end, { mode: 'strip' });
  if (!stripped.startsWith(start) || !stripped.endsWith(end)) throw Error('Unexpected TypeScript build output');
  // Stock 0.154.3 prepends `const input: any` to every saved TS program,
  // including native JS. This artifact is a trusted top-level body instead.
  return '// Generated from reviews.ts by npm run build:guest. Do not edit.\n' +
    'const input = JSON.parse(π.request);\n' +
    stripped.slice(start.length, -end.length).replace(/[ \t]+$/gm, '').replace(/\n{3,}/g, '\n\n');
}

if (import.meta.main) {
  const dir = new URL('../skills/fabric-intent/programs/', import.meta.url);
  const source = readFileSync(new URL('reviews.ts', dir), 'utf8');
  writeFileSync(new URL('reviews.native.js', dir), nativeGuest(source));
}
