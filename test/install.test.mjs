import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { differences } from '../scripts/check-install.mjs';
import { syncInstall } from '../scripts/sync-install.mjs';

test('same-version drift: deliberate repair preserves old bytes and refuses extra local files', {tags:['install-drift']}, t=>{
  const base=mkdtempSync(join(tmpdir(),'intent-drift-'));
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  mkdirSync(join(base,'skills'));
  const source=resolve('skills/fabric-intent'), target=join(base,'skills/fabric-intent');
  cpSync(source,target,{recursive:true});
  const host='pi/worker-host.mjs', local=join(target,'custom');
  writeFileSync(join(target,host),'previous');
  assert.deepEqual(differences(source,target),['different: '+host]);
  writeFileSync(local,'local notes');
  assert.throws(()=>syncInstall(base),/Unexpected/);
  assert.equal(readFileSync(local,'utf8'),'local notes');
  rmSync(local);
  const backup=syncInstall(base);
  assert.equal(readFileSync(join(backup,host),'utf8'),'previous');
  assert.deepEqual(differences(source,target),[]);
  assert.equal(syncInstall(base),undefined);
});
