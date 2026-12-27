// Compare bytes, not the displayed release number. Never rewrite a live extension.
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

// A manual Pi installation can have local bindings to the pre-existing host
// SDK. Only these named links are outside the release tree. Never follow them.
export function sdkLinks(dir) {
  if (!lstatSync(dir,{throwIfNoEntry:false})?.isDirectory()) return false;
  const group = join(dir, '@earendil-works');
  if (readdirSync(dir).length !== 1 || !lstatSync(group,{throwIfNoEntry:false})?.isDirectory()) return false;
  const names = readdirSync(group);
  return names.length > 0 && names.every(n => ['pi-ai','pi-coding-agent','pi-tui'].includes(n) &&
    lstatSync(join(group,n)).isSymbolicLink());
}

export function differences(source, target, prefix = '') {
  const dir = path => existsSync(path) ? readdirSync(path) : [];
  const changes = [];
  for (const name of new Set([...dir(source), ...dir(target)])) {
    const a = join(source, name), b = join(target, name), file = prefix + name;
    const x = lstatSync(a, { throwIfNoEntry: false }), y = lstatSync(b, { throwIfNoEntry: false });
    if (file === 'pi/node_modules' && !x && sdkLinks(b)) continue;
    if (!x || !y) changes.push(`${x ? 'missing' : 'extra'}: ${file}`);
    else if (x.isDirectory() && y.isDirectory()) changes.push(...differences(a, b, file + '/'));
    else if (!x.isFile() || !y.isFile() || !readFileSync(a).equals(readFileSync(b))) changes.push(`different: ${file}`);
  }
  return changes.sort();
}
if (import.meta.main) {
  const target = process.argv[2] ?? join(homedir(), '.agents/skills/fabric-intent');
  const diff = differences(resolve(import.meta.dirname, '../skills/fabric-intent'), target);
  console.log(diff.length ? diff.join('\n') : `Matches checkout: ${target}`);
  if (diff.length) process.exitCode = 1;
}
