// Run with npm run test:sdk -- /absolute/path/to/node_modules
import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

if (!process.argv[2]) throw new Error('Provide a fixture node_modules directory with Pi, Pi Fabric and GDP-wired')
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

const read = { code: "return await pi.read({path: 'probe.txt'})" }
function run(t, name, prompt, options = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'intent-pi-'))
  t.after(() => rmSync(dir, {recursive: true, force: true}))
  const cwd = join(dir, 'work'), home = join(dir, 'home'), capture = join(dir, 'capture.jsonl')
  mkdirSync(cwd)
  mkdirSync(home)
  const nonce = randomUUID()
  writeFileSync(join(cwd, 'probe.txt'), nonce)
  const args = [cli, '--no-session', '-ne', '-e', fabric, '-e', provider]
  options.setup?.({args, home, cwd})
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
      PI_OFFLINE: '1', CAPTURE: capture, FIXTURE_PROGRAM: options.code ?? ''}
  })
  const records = readFileSync(capture, 'utf8').trim().split('\n').map(line => JSON.parse(line))
  assert.equal(records.length, options.code ? 2 : 1)
  const {last, system, tools} = records[0]
  assert.equal(last.role, 'user')
  assert.ok(!JSON.stringify(records[0]).includes(nonce))
  assert.ok(!system.includes('fabric-intent'))
  assert.deepEqual(tools.map(t => t.name), ['fabric_exec'])
  if (options.code) {
    const result = records[1].last
    assert.equal(result.role, 'toolResult')
    assert.equal(result.toolCallId, 'probe')
    assert.equal(result.toolName, 'fabric_exec')
    assert.equal(result.isError, options.error ?? false, content(result))
    if (options === read) assert.ok(content(result).includes(nonce), content(result))
    options.check?.(content(result), cwd, capture)
  }
  return {input:content(last), location, system:system.replaceAll(dir, '<tmp>'), tools}
}

test('the skill leaves idle prompts and tools alone and Fabric can read before and after activation', t => {
  const bare = run(t, 'absent', request, read)
  const idle = run(t, 'direct', request)
  const active = run(t, 'direct', command + request, read)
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

test('native turn-scoped reasoning respects the effective Fabric bound', t => {
  run(t, 'direct', command + 'Compare the alternatives.', {
    setup({home}) {
      writeFileSync(join(home, 'fabric.json'), JSON.stringify({thinking: {bounds: {max: 'high'}}}))
    },
    code: `const before = await thinking.status()
      const after = await thinking.set({level:'xhigh', scope:'turn'})
      return JSON.stringify([before.level, after.level, after.baseline, after.override?.scope, after.clamped])`,
    check(text, _cwd, capture) {
      assert.deepEqual(JSON.parse(text), ['medium', 'high', 'medium', 'turn', true])
      assert.equal(readFileSync(capture + '.effort', 'utf8'), 'medium')
    }
  })
})

test('the active Python kernel can read evidence and inspect effort', t => {
  run(t, 'direct', command + request, {
    setup({home}) {
      writeFileSync(join(home, 'fabric.json'), JSON.stringify({executor: {kernel: 'python'}}))
    },
    code: 'status = await thinking.status()\nreturn (await pi.read("probe.txt")) + "/" + status["level"]',
    check(text, cwd) {
      assert.equal(text, readFileSync(join(cwd, 'probe.txt'), 'utf8') + '/medium')
    }
  })
})

const overflow = value => JSON.stringify({overflow: value})
for (const [scenario, policy, requireProof, to, expected] of [
  ['file postcondition alone is sufficient in stock Schema', 'none', false, 'clamp', 'committed'],
  ['registration alone cannot enforce a check', 'disabled', false, 'clamp', 'committed'],
  ['an unconfigured command rolls back a valid edit', 'missing', true, 'reject', 'rolled_back'],
  ['policy rejects omitted proof before writing', 'strict', false, 'clamp', 'denied'],
  ['a failed GDP transition law restores the original file', 'strict', true, 'clamp', 'rolled_back'],
  ['the checked repair and consumer control commit', 'strict', true, 'reject', 'committed']
]) {
  test(scenario, t => {
    const from = to === 'reject' ? 'clamp' : 'reject'
    const condition = requireProof ? {kind: 'trusted_command', name: 'intent-gdp'} :
      {kind: 'file_exists', path: 'quota.json'}
    run(t, 'direct', command + 'Change the quota policy in this fixture.', {
      setup({home, cwd, args}) {
        execFileSync('git', ['init', '-q'], {cwd})
        writeFileSync(join(cwd, '.gitignore'), '.pi/\n')
        writeFileSync(join(cwd, 'quota.json'), overflow(from))
        if (policy !== 'none') args.push('-e', join(root, 'integrations/require-gdp.mjs'))
        const verifier = join(home, 'verify.mjs')
        cpSync(join(root, 'integrations/quota-example.mjs'), verifier)
        symlinkSync(sdk, join(home, 'node_modules'), 'dir')
        const check = {command: process.execPath, args: [verifier], shell: false, timeoutMs: 30000}
        writeFileSync(join(home, 'fabric.json'), JSON.stringify({
          approvals: {policyHooks: policy !== 'disabled'},
          schema: {mode: 'enforce', trustedCommands: policy === 'missing' ? {} : {'intent-gdp': check}}
        }))
      },
      code: `const status = await schema.status()
        if (status.mode !== 'enforce') throw new Error('expect enforce mode')
        const h = await schema.hypothesize({label:'quota', summary:'Change the overflow policy',
          evidence:[{kind:'file_exists',path:'quota.json'}]})
        const v = await schema.verify({hypothesisId:h.hypothesisId})
        const hash = v.results[0].observedSha256
        if (!v.verified || !v.certificate || !hash) throw new Error('missing file evidence')
        const result = await schema.commit({hypothesisId:h.hypothesisId, certificate:v.certificate,
          operations:[{kind:'edit',path:'quota.json',oldText:'${from}',newText:'${to}',expectedSha256:hash}],
          postconditions:[${JSON.stringify(condition)}]})
        return JSON.stringify(result)`,
      error: expected === 'denied',
      check(text, cwd) {
        assert.equal(readFileSync(join(cwd, 'quota.json'), 'utf8'), overflow(expected === 'committed' ? to : from))
        if (expected === 'denied') return assert.match(text, /denied.*fabric-intent\/require-gdp/)
        const result = JSON.parse(text)
        assert.equal(result.outcome, expected, text)
        if (expected === 'rolled_back') assert.match(result.error, /postconditions were not all confirmed/)
        // Fabric hides failed command output on rollback. Check the same rejected input directly.
        if (expected === 'rolled_back' && to === 'clamp') {
          const replay = join(cwd, '..', 'replay')
          mkdirSync(replay)
          writeFileSync(join(replay, 'quota.json'), overflow(to))
          const child = spawnSync(process.execPath, [join(cwd, '..', 'home', 'verify.mjs')], {cwd: replay, encoding:'utf8'})
          assert.equal(child.status, 1)
          const {verdict, cpu, gpu} = JSON.parse(child.stdout)
          assert.deepEqual([cpu, gpu], [1, 0])
          assert.equal(verdict.proven, false)
          assert.match(verdict.goal, /reject preserves usage/)
          assert.ok(verdict.run.trace.length)
        }
        if (expected === 'committed' && requireProof) {
          const report = JSON.parse(result.postconditions[0].output)
          assert.deepEqual(report, {overflow: to, verdict: {proven: true, checked: true}, cpu: 2, gpu: 0})
        }
      }
    })
  })
}
