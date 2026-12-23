// Offline Pi integration: queue messages, never start a model turn.
import assert from 'node:assert/strict';
import { copyFileSync, cpSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));

async function withPi(t, prepare, check) {
  const cwd = mkdtempSync(join(tmpdir(), 'fabric-intent-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const agentDir = join(cwd, '.pi', 'agent');
  prepare(agentDir);
  Object.assign(process.env, { HOME: cwd, USERPROFILE: cwd, PI_CODING_AGENT_DIR: agentDir, PI_OFFLINE: '1' });
  const { createAgentSession, SessionManager } = await import(
    process.env.PI_SDK_PATH || '@earendil-works/pi-coding-agent'
  );
  const { session } = await createAgentSession({ cwd, agentDir, sessionManager: SessionManager.inMemory(), noTools: true });
  try {
    await session.bindExtensions({});
    assert.ok(!session.getActiveToolNames().includes('fabric_exec'));
    async function expand(text) {
      assert.equal(await session.steer(text), 'queued');
      return session.getSteeringMessages().at(-1);
    }
    await check(session, expand);
  } finally {
    session.dispose();
  }
}

test('standalone skill loads without Fabric or the Pi shortcut', t => withPi(t,
  agentDir => {
    const dir = join(agentDir, 'skills', 'fabric-intent');
    mkdirSync(dir, { recursive: true });
    copyFileSync(join(root, 'SKILL.md'), join(dir, 'SKILL.md'));
    cpSync(join(root, 'references'), join(dir, 'references'), { recursive: true });
  },
  async (session, expand) => {
    assert.ok(!session.promptTemplates.some(({ name }) => name === 'intent'));
    assert.equal(await expand('/intent version'), '/intent version');
    const standalone = await expand('/skill:fabric-intent version');
    assert.match(standalone, /^<skill name="fabric-intent"/);
    assert.match(standalone, /<\/skill>\n\nversion$/);
    assert.doesNotMatch(standalone, /nativeDiscovery|fabric[.]tools[.]search/);
  }));

test('/intent loads Fabric Intent even alongside the original intent skill', t => withPi(t,
  agentDir => {
    const legacy = join(agentDir, 'skills', 'intent');
    mkdirSync(legacy, { recursive: true });
    writeFileSync(join(legacy, 'SKILL.md'), '---\nname: intent\ndescription: Old skill\n---\n# Legacy Intent\n');
    writeFileSync(join(agentDir, 'settings.json'), JSON.stringify({ packages: [root] }));
  },
  async (session, expand) => {
    assert.ok(session.promptTemplates.some(({ name }) => name === 'intent'));
    assert.match(await expand('/skill:intent version'), /# Legacy Intent/);
    for (const args of ['', 'version', 'Keep "quotes" and\n  indentation. Leave $1 and /intent unchanged.']) {
      const result = await expand(`/intent ${args}`.trim());
      assert.match(result, /^<skill name="fabric-intent"/);
      assert.equal(result, await expand(`/skill:fabric-intent ${args}`.trim()));
    }
    for (const text of ['/intentional', '/intent-extra', 'Explain /intent', '`/intent`', '/fi']) {
      assert.equal(await expand(text), text);
    }
  }));
