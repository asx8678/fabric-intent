// Compare bytes, not the displayed release number. Never rewrite a live extension.
import { lstatSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

// Also runs when sync-install imports this module. Older runtimes can treat
// import.meta.main as undefined and silently skip the whole command.
export function requireInstallerNode(version) {
  const [major, minor] = version.split('.').map(Number);
  if (!(major > 26 || (major === 26 && minor >= 2))) throw Error('Installer commands require Node >=26.2.0.');
}
requireInstallerNode(process.versions.node);

// A manual Pi installation can have local bindings to the pre-existing host
// SDK. Read only the linked package manifests to check the package names.
export function sdkLinks(dir) {
  if (!lstatSync(dir, { throwIfNoEntry: false })?.isDirectory()) return false;
  const group = join(dir, '@earendil-works');
  if (readdirSync(dir).length !== 1 || !lstatSync(group, { throwIfNoEntry: false })?.isDirectory()) return false;
  const names = readdirSync(group);
  return names.length > 0 && names.every(n => {
    if (!['pi-ai', 'pi-coding-agent', 'pi-tui'].includes(n)) return false;
    const link = join(group, n);
    if (!lstatSync(link).isSymbolicLink()) return false;
    try {
      const manifest = join(link, 'package.json');
      const stat = lstatSync(manifest);
      if (!stat.isFile() || stat.size > 2_000_000) return false;
      const pkg = JSON.parse(readFileSync(manifest, 'utf8'));
      return pkg?.name === `@earendil-works/${n}`;
    } catch { return false; }
  });
}

export function differences(source, target, prefix = '') {
  if (!prefix) {
    const stat = lstatSync(target, { throwIfNoEntry: false });
    if (stat && !stat.isDirectory()) return ['different: .'];
  }
  const dir = path => {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    return stat?.isDirectory() ? readdirSync(path) : [];
  };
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

// Compare data only. Do not import an installed extension to learn its version.
export function diagnostics(source, target) {
  const diff = differences(source, target);
  if (!diff.length) return [];
  const scopes = new Set(diff.map(line => {
    const file = line.slice(line.indexOf(': ') + 2);
    if (file === 'pi/version.mjs' || file === 'pi') return 'extension version';
    if (file.startsWith('pi/')) return 'extension';
    if (file === 'programs' || file.startsWith('programs/')) return 'guest program';
    return 'skill';
  }));
  return [`Mismatch in ${[...scopes].join(', ')}: ${target}`, ...diff,
    'Check the skill and every loaded extension path. Save recovery IDs and stop affected sessions before updating.'];
}
if (import.meta.main) {
  const source = resolve(import.meta.dirname, '../skills/fabric-intent');
  const targets = process.argv.slice(2);
  if (!targets.length) targets.push(join(homedir(), '.agents/skills/fabric-intent'));
  for (const target of targets) {
    const report = diagnostics(source, target);
    console.log(report.length ? report.join('\n') : `Matches checkout: ${target}`);
    if (report.length) process.exitCode = 1;
  }
}
