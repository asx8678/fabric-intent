import assert from 'node:assert/strict';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readlinkSync, realpathSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join, relative, resolve } from 'node:path';
import test from 'node:test';
import { differences, diagnostics, requireInstallerNode, sdkLinks } from '../scripts/check-install.mjs';
import { syncInstall } from '../scripts/sync-install.mjs';
import { isCompatibleGDPVersion, localGDP } from '../skills/fabric-intent/pi/gdp.mjs';

test('installer entry points require a supported Node runtime', () => {
  for (const version of ['20.19.0', '24.0.0', '26.1.1']) assert.throws(() => requireInstallerNode(version), /26.2.0/);
  for (const version of ['26.2.0', '26.15.0', '27.0.0']) requireInstallerNode(version);
});

test('a local GDP manifest cannot borrow a missing entry point from an ancestor', { tags: ['gdp-binding'] }, async t => {
  const base = mkdtempSync(join(tmpdir(), 'intent-binding-'));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const project = join(base, 'child');
  for (const dir of [base, project]) {
    const pkg = join(dir, 'node_modules', 'gdp-wired');
    mkdirSync(pkg, { recursive: true });
    writeFileSync(join(pkg, 'package.json'), JSON.stringify({ name: 'gdp-wired', version: '0.75.1' }));
    if (dir === base) writeFileSync(join(pkg, 'index.js'), 'throw Error("ancestor entry executed");');
  }
  await assert.rejects(localGDP(project), /outside the local package/);
  for (const v of ['0.75.1', '0.75.2', '0.75.10']) assert.equal(isCompatibleGDPVersion(v), true, v);
  for (const v of ['0.75.0', '0.76.0', '0.74.9', '0.75.1-beta.1', '1.0.0', '', null])
    assert.equal(isCompatibleGDPVersion(v), false, String(v));
});

test('same-version drift: deliberate repair preserves old bytes and refuses extra local files', {tags:['install-drift']}, t=>{
  const base=mkdtempSync(join(tmpdir(),'intent-drift-'));
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  function linkDirectory(from, to) {
    if (process.env.INTENT_TEST_CORE) {
      assert.equal(tmpdir(), process.env.HOME);
      assert.match(basename(tmpdir()), /^intent-host-/);
      renameSync(join(tmpdir(), 'install', 'links', basename(to)), to);
    } else symlinkSync(relative(dirname(to), from), to, 'dir');
    assert.equal(realpathSync(to), realpathSync(from));
  }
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
  // This link is valid at the install location but not under the staging directory.
  const sdk = join(base, 'skills/host/pi-coding-agent');
  const link = 'pi/node_modules/@earendil-works/pi-coding-agent';
  mkdirSync(sdk, { recursive: true });
  writeFileSync(join(sdk, 'package.json'), JSON.stringify({ name: '@earendil-works/pi-coding-agent' }));
  mkdirSync(dirname(join(target, link)), { recursive: true });
  linkDirectory(sdk, join(target, link));
  const sdkPath = readlinkSync(join(target, link));
  const crlfBackup=syncInstall(base);
  assert(crlfBackup);
  assert.equal(readlinkSync(join(crlfBackup, link)), sdkPath);
  assert.equal(readlinkSync(join(target, link)), sdkPath);
  assert.equal(realpathSync(join(target, link)), realpathSync(sdk));
  assert.equal(syncInstall(base), undefined);
  assert.deepEqual(differences(source,target),[]);
  // Top-level file targets and symlinks must be reported as different, not followed or throwing ENOTDIR.
  const fileTarget=join(base,'not-a-dir');
  writeFileSync(fileTarget,'plain');
  assert.deepEqual(differences(source,fileTarget),['different: .']);
  const linkTarget=join(base,'symlink-target');
  linkDirectory(target,linkTarget);
  assert.deepEqual(differences(source,linkTarget),['different: .']);
  // sdkLinks requires valid package.json matching @earendil-works/<pkg> (not dangling or spoofed).
  const fakeSdk=join(base,'fake-sdk'), goodPkg=join(fakeSdk,'pi-ai'), badPkg=join(fakeSdk,'other');
  mkdirSync(goodPkg,{recursive:true}); mkdirSync(badPkg,{recursive:true});
  writeFileSync(join(goodPkg,'package.json'),JSON.stringify({name:'@earendil-works/pi-ai'}));
  writeFileSync(join(badPkg,'package.json'),JSON.stringify({name:'spoofed'}));
  const modDir=join(base,'mod'), scopeDir=join(modDir,'@earendil-works');
  mkdirSync(scopeDir,{recursive:true});
  linkDirectory(goodPkg,join(scopeDir,'pi-ai'));
  assert.equal(sdkLinks(modDir),true);
  const manifest = join(goodPkg, 'package.json');
  const original = readFileSync(manifest);
  writeFileSync(manifest, original + ' '.repeat(2_000_000));
  assert.equal(sdkLinks(modDir),false);
  rmSync(manifest);
  assert.equal(sdkLinks(modDir),false);
  writeFileSync(manifest, original);
  assert.equal(sdkLinks(modDir),true);
  linkDirectory(badPkg,join(scopeDir,'pi-tui'));
  assert.equal(sdkLinks(modDir),false);
});

test('an in-place upgrade refuses mixed cached and installed skill versions', {tags:['install-drift']}, async t => {
  const root = mkdtempSync(join(tmpdir(), 'release-check-'));
  t.after(() => rmSync(root, {recursive:true,force:true}));
  const source = new URL('../skills/fabric-intent/',import.meta.url);
  for(const name of ['SKILL.md','pi/version.mjs','pi/release.mjs'])
    cpSync(new URL(name,source),join(root,name));
  const {pathToFileURL} = await import('node:url');
  const {checkRelease} = await import(pathToFileURL(join(root,'pi/release.mjs')));
  checkRelease();
  const file = join(root,'SKILL.md'), original=readFileSync(file,'utf8');
  writeFileSync(file,original.replace('# Fabric Intent v','# Fabric Intent vold-'));
  assert.throws(checkRelease,/Restart Pi/);
  writeFileSync(file,original.replace(/\r?\n/g,'\r\n'));
  checkRelease();
  rmSync(file);
  checkRelease(); // Standalone extension, no installed skill to compare.
});
