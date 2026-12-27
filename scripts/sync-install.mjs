// Explicit, offline maintenance only. Never run from activation, the host or a test hook.
import { cpSync, lstatSync, mkdtempSync, readdirSync, readFileSync, readlinkSync, renameSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { differences, sdkLinks } from './check-install.mjs';

const source = resolve(import.meta.dirname, '../skills/fabric-intent');
export function syncInstall(base) {
  const target = join(base, 'skills/fabric-intent');
  if (![base, join(base, 'skills'), target].every(p => lstatSync(p, { throwIfNoEntry: false })?.isDirectory()) ||
      !lstatSync(join(target, 'SKILL.md'), { throwIfNoEntry: false })?.isFile() ||
      !/^name: fabric-intent\r?$/m.test(readFileSync(join(target, 'SKILL.md'), 'utf8')))
    throw Error('Expected an existing, non-symlink manual Fabric Intent installation.');
  const changes = differences(source, target);
  if (!changes.length) return;
  const modules = join(target,'pi/node_modules');
  const linked = sdkLinks(modules);
  const plainTree = dir => readdirSync(dir,{recursive:true,withFileTypes:true}).every(e =>
    e.isDirectory() || e.isFile() || (linked && e.parentPath === join(modules,'@earendil-works') && e.isSymbolicLink()));
  if (changes.some(line=>line.startsWith('extra:')) || !plainTree(target) || !plainTree(source) ||
      lstatSync(join(source,'pi/node_modules'),{throwIfNoEntry:false}))
    throw Error('Unexpected files or links. Review the installation manually.');
  // Stage beside (not inside) the searchable skills directory. Keep the previous
  // tree, including local edits, intact even if a final verification fails.
  const staging = mkdtempSync(join(base, '.fabric-intent-update-'));
  const old = join(staging, 'previous'), next = join(staging, 'next');
  cpSync(source, next, { recursive:true, errorOnExist:true, force:false });
  if (differences(source, next).length) throw Error(`Staging verification failed: ${staging}`);
  if (linked) {
    // A relative SDK link can resolve differently outside skills/. Verify
    // the link text here and the package names at the actual install path.
    const before = join(modules, '@earendil-works');
    const after = join(next, 'pi/node_modules/@earendil-works');
    const targets = dir => readdirSync(dir).sort().map(name => [name, readlinkSync(join(dir, name))]);
    const expected = targets(before);
    cpSync(before, after, { recursive: true, verbatimSymlinks: true });
    if (!isDeepStrictEqual(expected, targets(after))) throw Error(`SDK links changed during staging: ${staging}`);
  }
  renameSync(target, old);
  try { renameSync(next, target); }
  catch (error) {
    if (!lstatSync(target,{throwIfNoEntry:false})) renameSync(old, target);
    throw Error(`Update interrupted. Inspect ${staging} before continuing.`, {cause:error});
  }
  if (differences(source, target).length) throw Error(`Installed files changed. Previous copy: ${old}`);
  return old;
}

if (import.meta.main) {
  if (process.argv.length !== 3 || process.argv[2] !== '--apply')
    throw Error('Check drift and stop active extensions first. For a manual installation only: npm run sync:install -- --apply');
  const old = syncInstall(join(homedir(), '.agents'));
  console.log(old ? `Installed files verified. Previous copy: ${old}` : 'Already matches checkout.');
}
