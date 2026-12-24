// Offline Pi integration: queue messages, never start a model turn.
import assert from 'node:assert/strict';
import { copyFileSync, cpSync, mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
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
    // The host expands the core, not the engineering guide, even for a repair.
    const repair = await expand('/skill:fabric-intent Fix the report.');
    const [, location] = repair.match(/^<skill name="fabric-intent" location="([^"]+)">/);
    const [, guide] = repair.match(/\[engineering workflow\]\((references\/engineering\.md)\)/);
    const body = readFileSync(join(dirname(location), guide), 'utf8');
    assert.match(body, /^# Engineering workflow/);
    for (const prompt of [standalone, repair]) assert.doesNotMatch(prompt, /^# Engineering workflow/m);
  }));

test('/intent preserves explicit programmatic requests, including images, through Pi', t => withPi(t,
  agentDir => {
    mkdirSync(agentDir, { recursive: true });
    writeFileSync(join(agentDir, 'settings.json'), JSON.stringify({ packages: [root] }));
  },
  async (session, expand) => {
    const image = { type: 'image', mimeType: 'image/png', data: 'AA==' };
    const args = 'Keep "quotes" and\n  indentation. Leave $1 unchanged.';
    const direct = await expand(`/skill:fabric-intent ${args}`);
    assert.ok(direct.endsWith(`</skill>\n\n${args}`));
    // Exercise sendUserMessage's actual expansion option. Queue rather than start a model turn.
    t.mock.getter(session, 'isStreaming', () => true);
    const delivered = t.mock.method(session.agent, 'steer', () => {});
    const send = async (text, options) => {
      const before = delivered.mock.callCount();
      await session.sendUserMessage([{ type: 'text', text }, image], { deliverAs: 'steer', ...options });
      assert.equal(delivered.mock.callCount(), before + 1);
      const [message] = delivered.mock.calls.at(-1).arguments;
      assert.deepEqual(message.content.slice(1), [image]);
      return message.content[0].text;
    };
    assert.equal(await send(`/intent ${args}`, { expandPromptTemplates: true }), direct);
    assert.equal(await send('/intent version', { expandPromptTemplates: true }), await expand('/skill:fabric-intent version'));
    for (const options of [undefined, { expandPromptTemplates: false }]) {
      const plain = await send(`/intent ${args}`, options);
      assert.ok(!plain.includes('<skill ') && plain.endsWith(args));
    }
    const follow = t.mock.method(session.agent, 'followUp', () => {});
    for (const source of ['interactive', 'rpc', 'extension']) {
      assert.equal(await session.followUp(`/intent ${args}`, [image], { source }), 'queued');
      assert.equal(session.getFollowUpMessages().at(-1), direct);
      assert.deepEqual(follow.mock.calls.at(-1).arguments[0].content, [{ type: 'text', text: direct }, image]);
      await session.steer(`/intent ${args}`, [image], { source });
      assert.equal(session.getSteeringMessages().at(-1), direct);
      for (const text of ['/intentional version', 'Explain /intent', '`/intent version`']) {
        await session.steer(text, undefined, { source });
        assert.equal(session.getSteeringMessages().at(-1), text);
      }
    }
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
