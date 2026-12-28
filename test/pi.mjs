// Run with npm run test:sdk -- /absolute/path/to/node_modules
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

if (!process.argv[2]) throw new Error('Provide a Pi and Pi Fabric node_modules directory')
const sdk = resolve(process.argv[2])
const root = fileURLToPath(new URL('../', import.meta.url))
const skill = join(root, 'skills/fabric-intent')
const file = join(skill, 'SKILL.md')
const body = readFileSync(file, 'utf8').split(/^---\r?\n/m).at(-1).trim()
const cli = join(sdk, '@earendil-works/pi-coding-agent/dist/bundle/cli.js')
const fabric = join(sdk, 'pi-fabric/dist/extension-bootstrap.js')
const provider = join(root, 'test/provider.ts')
const command = '/skill:fabric-intent '
const request = 'Review probe.txt. No edits.\nPreserve all rows.'
const content = m => typeof m.content === 'string' ? m.content : m.content.map(c => c.text).join('')
const prefix = path => `<skill name="fabric-intent" location="${join(path, 'SKILL.md')}">\nReferences are relative to ${path}.\n\n${body}\n</skill>\n\n`

function run(t, name, prompt, read = false) {
  const dir = mkdtempSync(join(tmpdir(), 'intent-pi-'))
  t.after(() => rmSync(dir, {recursive: true, force: true}))
  const cwd = join(dir, 'work'), home = join(dir, 'home'), capture = join(dir, 'capture.jsonl')
  mkdirSync(cwd)
  mkdirSync(home)
  const nonce = randomUUID()
  writeFileSync(join(cwd, 'probe.txt'), nonce)
  const args = [cli, '--no-session', '-ne', '-e', fabric, '-e', provider]
  let location = skill
  if (name === 'package') {
    writeFileSync(join(home, 'settings.json'), JSON.stringify({packages: [root]}))
  } else if (name === 'project' || name === 'untrusted') {
    location = join(cwd, '.pi/skills/fabric-intent')
    cpSync(skill, location, {recursive: true})
    args.push(name === 'project' ? '--approve' : '--no-approve')
  } else {
    args.push('--no-skills')
    if (name !== 'absent') args.push('--skill', skill)
  }
  execFileSync(process.execPath, [...args, '--provider', 'fixture', '--model', 'capture', '-p', prompt], {
    cwd, timeout: 60000, encoding: 'utf8',
    env: {PATH: process.env.PATH, HOME: home, TMPDIR: dir, PI_CODING_AGENT_DIR: home,
      PI_OFFLINE: '1', CAPTURE: capture, READ_FIXTURE: read ? 'yes' : 'no'}
  })
  const records = readFileSync(capture, 'utf8').trim().split('\n').map(line => JSON.parse(line))
  assert.equal(records.length, read ? 2 : 1)
  const {last, system, tools} = records[0]
  assert.equal(last.role, 'user')
  assert.ok(!JSON.stringify(records[0]).includes(nonce))
  assert.ok(!system.includes('fabric-intent'))
  assert.deepEqual(tools.map(t => t.name), ['fabric_exec'])
  if (read) {
    const result = records[1].last
    assert.equal(result.role, 'toolResult')
    assert.equal(result.toolCallId, 'probe')
    assert.equal(result.toolName, 'fabric_exec')
    assert.equal(result.isError, false, content(result))
    assert.ok(content(result).includes(nonce), content(result))
  }
  return {input:content(last), location, system:system.replaceAll(dir, '<tmp>'), tools}
}

test('the skill leaves idle prompts and tools alone and Fabric can read before and after activation', t => {
  const bare = run(t, 'absent', request, true)
  const idle = run(t, 'direct', request)
  const active = run(t, 'direct', command + request, true)
  assert.equal(bare.input, request)
  assert.deepEqual(idle, bare)
  assert.deepEqual(active, {...bare, input:prefix(skill) + request})
})

for (const [name, mode, prompt, expands] of [
  ['quoted mention', 'direct', 'Explain "' + command + 'version" without acting.', false],
  ['missing installation', 'absent', command + request, false],
  ['untrusted project', 'untrusted', command + request, false],
  ['trusted project', 'project', command + request, true],
  ['local package', 'package', command + request, true],
  ['version request', 'direct', command + 'version', true],
]) {
  test(name, t => {
    const {input, location} = run(t, mode, prompt)
    assert.equal(input, expands ? prefix(location) + prompt.slice(command.length) : prompt)
  })
}
