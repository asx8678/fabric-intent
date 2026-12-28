// New unit tests run by default. Only explicitly classified host suites
// require an isolated Pi/Fabric installation and the full release runner.
import { globSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { prepareLinks, runTests } from './run-suites.mjs';

const root = resolve(import.meta.dirname, '..');
const files = new Set(globSync('test/**/*.test.mjs', { cwd: root }));
function take(names) {
  return names.map(name => {
    const file = join('test', `${name}.test.mjs`);
    if (!files.delete(file)) throw Error(`Missing or duplicate suite: ${file}`);
    return file;
  });
}
take(['automatic-reviews', 'behavior', 'compatibility', 'confirmed-reviews', 'continuation', 'engineering',
  'escalation', 'independent-reviews', 'integrity', 'intent-boundaries', 'model-roles', 'planner-integration',
  'profile-routing', 'program', 'program-delivery', 'program-final', 'program-input', 'program-recovery-677',
  'reply-unicode', 'worker-integration', 'worker-policy', 'workflow-races', 'workflow-reliability', 'workflows']);
const fixtures = take(['baseline', 'contract', 'ground-truth', 'install']);
if (!files.size) throw Error('No unit tests discovered.');

const home = mkdtempSync(join(realpathSync(tmpdir()), 'intent-host-'));
try {
  runTests(home, 'unit', [...files].sort());
  prepareLinks(home);
  runTests(home, 'fixtures', fixtures, { INTENT_TEST_CORE: join(root, 'skills/fabric-intent') });
} finally {
  rmSync(home, { recursive: true, force: true });
}
