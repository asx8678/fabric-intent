import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { test } from 'node:test'
import { requireGdp } from '../integrations/require-gdp.mjs'

const read = path => readFileSync(path, 'utf8')
const pkg = JSON.parse(read('package.json'))
const lock = JSON.parse(read('package-lock.json'))
const dir = 'skills/fabric-intent'
const instructions = read(dir + '/SKILL.md')
const [start, metadata, body] = instructions.split(/^---\r?\n/m)

test('package, lock, skill, version reply and changelog agree', () => {
  assert.equal(start, '')
  assert.equal(pkg.name, 'fabric-intent')
  assert.match(pkg.version, /^7\.\d+\.\d+$/)
  assert.equal(lock.name, pkg.name)
  assert.equal(lock.version, pkg.version)
  assert.equal(lock.packages[''].version, pkg.version)
  assert.equal(metadata.match(/^name: (.+)$/m)?.[1], pkg.name)
  assert.equal(metadata.match(/^  version: "(.+)"$/m)?.[1], pkg.version)
  const label = 'Fabric Intent v' + pkg.version
  assert.equal(body.trim().split(/\r?\n/)[0], '# ' + label)
  assert.ok(body.includes('reply exactly `' + label + '`'))
  assert.ok(read('README.md').includes('Expect `' + label + '`'))
  assert.ok(read('CHANGELOG.md').startsWith('# Changelog'))
  assert.equal(read('CHANGELOG.md').match(/^## \[([^\]]+)\]/m)?.[1], pkg.version)
})

test('explicit, self-contained skill with no executable dependency', () => {
  assert.match(metadata, /^disable-model-invocation: true$/m)
  assert.match(metadata, /^description: \S.+$/m)
  assert.doesNotMatch(body, /\]\(|\b(?:references|programs|pi|scripts)\//)
  assert.deepEqual(pkg.pi, { skills: ['./' + dir] })
  assert.deepEqual(Object.keys(lock.packages), [''])
  for (const group of ['dependencies', 'optionalDependencies', 'peerDependencies'])
    assert.deepEqual(Object.keys(pkg[group] ?? {}), [])
  assert.deepEqual(readdirSync(dir).sort(), ['LICENSE', 'SKILL.md', 'agents', 'assets'])
})

test('agent metadata, license and documentation links resolve', () => {
  const agent = read(dir + '/agents/openai.yaml')
  assert.match(agent, /^  allow_implicit_invocation: false$/m)
  assert.match(agent, /\$fabric-intent\b/)
  const icons = [...agent.matchAll(/icon_(?:small|large): "(.+)"/g)]
  assert.equal(icons.length, 2)
  for (const [, icon] of icons) assert.ok(existsSync(dir + '/' + icon))
  assert.equal(read(dir + '/LICENSE'), read('LICENSE'))
  for (const [, path] of read('README.md').matchAll(/\]\(([^)#]+)(?:#[^)]*)?\)/g))
    if (!path.startsWith('https://')) assert.ok(existsSync(path), path)
})

test('only the skill, metadata, documentation and two opt-in integration files ship', () => {
  const [pack] = JSON.parse(execFileSync('npm', ['pack', '--offline', '--ignore-scripts', '--dry-run', '--json']))
  assert.equal(pack.version, pkg.version)
  assert.deepEqual(pack.files.map(f => f.path).sort(), [
    'CHANGELOG.md', 'EVALUATION.md', 'LICENSE', 'README.md', 'assets/intent-loom.svg', 'package.json',
    'integrations/README.md', 'integrations/require-gdp.mjs', 'integrations/quota-example.mjs',
    dir + '/LICENSE', dir + '/SKILL.md', dir + '/agents/openai.yaml', dir + '/assets/icon.svg'
  ].sort())
})

test('the opt-in policy only denies Schema commits that lack the exact trusted check', () => {
  const check = {kind: 'trusted_command', name: 'intent-gdp'}
  for (const risk of ['write', 'execute']) {
    const action = {ref: 'schema.commit', risk}
    const evaluate = postconditions => requireGdp({action, args: {evidence: [check], postconditions}})
    for (const missing of [undefined, [], [null], [{kind: 'file_exists', name: 'intent-gdp'}],
      [{...check, name: 'another-check'}], [JSON.stringify(check)]]) {
      assert.equal(evaluate(missing).decision, 'deny')
    }
    assert.equal(evaluate([{kind:'file_exists', path:'config'}, check]), undefined)
  }
  for (const ref of ['schema.verify', 'pi.read', 'thinking.status', 'schema.status']) {
    assert.equal(requireGdp({action:{ref}, args:{}}), undefined)
  }
})
