import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import test from 'node:test';
import { differences, diagnostics, sdkLinks } from '../scripts/check-install.mjs';
import { syncInstall } from '../scripts/sync-install.mjs';

test('same-version drift: deliberate repair preserves old bytes and refuses extra local files', {tags:['install-drift']}, t=>{
  const base=mkdtempSync(join(tmpdir(),'intent-drift-'));
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  mkdirSync(join(base,'skills'));
  const source=resolve('skills/fabric-intent'), target=join(base,'skills/fabric-intent');
  assert.throws(()=>syncInstall(base),/Expected an existing/);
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
  assert.deepEqual(diagnostics(source,target),[]);
  writeFileSync(join(target,'pi/version.mjs'), 'throw Error("must not load")');
  writeFileSync(join(target,'programs/reviews.ts'), 'changed');
  writeFileSync(join(target,'programs.bak'), 'stray');
  const [report]=diagnostics(source,target);
  assert.match(report,/extension version/);assert.match(report,/guest program/);assert.match(report,/skill/);
  rmSync(join(target,'programs.bak'));
  // CRLF SKILL.md should be recognized as an existing installation for repair.
  writeFileSync(join(target,'SKILL.md'), readFileSync(join(source,'SKILL.md'),'utf8').replace(/\n/g,'\r\n'));
  const crlfBackup=syncInstall(base);
  assert(crlfBackup);
  assert.deepEqual(differences(source,target),[]);
  // Top-level file targets and symlinks must be reported as different, not followed or throwing ENOTDIR.
  const fileTarget=join(base,'not-a-dir');
  writeFileSync(fileTarget,'plain');
  assert.deepEqual(differences(source,fileTarget),['different: .']);
  const linkTarget=join(base,'symlink-target');
  symlinkSync(source,linkTarget,'dir');
  assert.deepEqual(differences(source,linkTarget),['different: .']);
  // sdkLinks requires valid package.json matching @earendil-works/<pkg> (not dangling or spoofed).
  const fakeSdk=join(base,'fake-sdk'), goodPkg=join(fakeSdk,'pi-ai'), badPkg=join(fakeSdk,'other');
  mkdirSync(goodPkg,{recursive:true}); mkdirSync(badPkg,{recursive:true});
  writeFileSync(join(goodPkg,'package.json'),JSON.stringify({name:'@earendil-works/pi-ai'}));
  writeFileSync(join(badPkg,'package.json'),JSON.stringify({name:'spoofed'}));
  const modDir=join(base,'mod'), scopeDir=join(modDir,'@earendil-works');
  mkdirSync(scopeDir,{recursive:true});
  symlinkSync(goodPkg,join(scopeDir,'pi-ai'),'dir');
  assert.equal(sdkLinks(modDir),true);
  symlinkSync(badPkg,join(scopeDir,'pi-tui'),'dir');
  assert.equal(sdkLinks(modDir),false);
});
