import { readFileSync } from 'node:fs';
import { version } from './version.mjs';

// Pi can reload a TypeScript entry while Node retains its imported modules.
// Check the installed skill each time an extension is registered.
export function checkRelease() {
  let skill;
  try { skill = readFileSync(new URL('../SKILL.md', import.meta.url), 'utf8'); }
  catch (error) {
    // Standalone extensions can be installed without a parent skill.
    if (error.code === 'ENOENT') return;
    throw error;
  }
  if (!skill.split(/\r?\n/).includes('# Fabric Intent v' + version))
    throw Error('Fabric Intent versions differ. Restart Pi with the matching skill and extensions.');
}
