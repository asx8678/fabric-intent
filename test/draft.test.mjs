import assert from 'node:assert/strict';
import test from 'node:test';
import draft from '../skills/fabric-intent/pi/draft.ts';

const text = value => ({ type: 'text', text: value });
const reply = (value, stopReason = 'stop') => ({ type: 'message',
  message: { role: 'assistant', stopReason, content: [text(value)] } });

// No model, message, history navigation, worker or filesystem API is provided.
function fixture(existing = '') {
  const writes = [], notices = [];
  let handler, editor = existing;
  draft({ registerCommand(name, command) {
    assert.equal(name, 'intent-draft');
    assert.equal(handler, undefined);
    handler = command.handler;
  } });
  const run = (leaf, overrides = {}, args = '') => handler(args, {
    mode: 'tui', hasUI: true, isIdle: () => true, hasPendingMessages: () => false,
    sessionManager: { getLeafEntry: () => leaf },
    ui: { getEditorText: () => editor, setEditorText: value => { editor = value; writes.push(value); },
      notify: (message, level) => notices.push({ message, level }) },
    ...overrides,
  });
  return { run, writes, notices };
}

test('draft copies visible text only, preserving the full existing draft and literals', { tags: ['draft'] }, async () => {
  for (const existing of ['', '  ', '  my draft\n\n']) {
    const f = fixture(existing);
    const leaf = reply('Check {previous} literally.');
    leaf.message.content.push({ type: 'thinking', thinking: 'not visible' }, text('No edits. 🧑‍💻'));
    await f.run(leaf);
    const prompt = 'Check {previous} literally.\nNo edits. 🧑‍💻';
    assert.deepEqual(f.writes, [existing ? `${prompt}\n\n${existing}` : prompt]);
    assert.equal(f.notices[0].level, 'info');
  }
});

test('draft never promotes an intermediate or earlier reply after an empty or incomplete stop', async () => {
  const f = fixture('pending');
  await f.run(reply('good'));
  const mixed = reply('partial');
  mixed.message.content.push({ type: 'toolCall', name: 'not a prompt' });
  for (const leaf of [reply('intermediate', 'toolUse'), reply(''), reply('\u200b\n'), null,
    { type: 'custom' }, { type: 'message', message: { role: 'user', content: 'not a reply' } }, mixed,
    ...['pending', 'aborted', 'length', 'error', 'deferred'].map(reason => reply('partial', reason)),
    reply(' \n!ls'), reply('/reload'), reply('a\x1b[0m')]) {
    await f.run(leaf);
    assert.equal(f.notices.at(-1).level, 'warning');
  }
  assert.deepEqual(f.writes, ['good\n\npending']);
});

test('draft is explicit, idle and TUI only', async () => {
  const f = fixture();
  for (const overrides of [{ mode: 'rpc' }, { mode: 'json' }, { mode: 'print' }, { hasUI: false },
    { isIdle: () => false }, { hasPendingMessages: () => true }]) await f.run(reply('do not copy'), overrides);
  await f.run(reply('do not copy'), {}, 'unexpected argument');
  assert.deepEqual(f.writes, []);
  assert.equal(f.notices.length, 7);
});

const proof = await import('gdp-wired').catch(e => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; });

test('GDP: only a fresh completed reply can enter an idle editor; stale fallback is refuted', {
  tags: ['gdp-draft'], skip: proof ? false : 'HOLD: local GDP-wired required',
}, async () => {
  const { rule, bool, all, any, no, proveSteps, auditRule, replayRefutation } = proof;
  // Presence and editor eligibility are observations, not a proof of Pi or the text parser.
  const good = { tui: 1, explicit: 1, idle: 1, queued: 0, assistant: 1, stop: 1, safe: 1, visible: 1 };
  for (const defect of ['none', 'fallback', 'busy', 'length', 'always_refuse']) {
    const r = rule(`draft_${defect}`)
      .inputs({ tui: bool, explicit: bool, idle: bool, queued: bool, assistant: bool, stop: bool, safe: bool, visible: bool })
      .state({ copied: bool.from(false) })
      .step(x => {
        const ready = defect === 'busy' ? x.idle : all(x.idle, x.queued.not());
        const current = defect === 'length' ? x.assistant : all(x.assistant, x.stop);
        const visible = defect === 'fallback' ? any(x.visible, x.copied) : x.visible;
        return { copied: defect === 'always_refuse' ? no : all(x.tui, x.explicit, ready, current, x.safe, visible) };
      });
    const laws = [
      r.stepLaw('idle_terminal_only', (x, y) => y.copied.not(), x => any(x.tui.not(), x.explicit.not(), x.idle.not(), x.queued)),
      r.stepLaw('current_complete_only', (x, y) => y.copied.not(), x => any(x.assistant.not(), x.stop.not(), x.safe.not(), x.visible.not())),
      r.stepLaw('copy_when_ready', (x, y) => y.copied,
        x => all(x.tui, x.explicit, x.idle, x.queued.not(), x.assistant, x.stop, x.safe, x.visible)),
    ];
    const verdict = proveSteps(r, [], laws, { from: 'any' });
    const change = { fallback: { visible: 0 }, busy: { queued: 1 }, length: { stop: 0 } }[defect];
    const trace = change ? [good, { ...good, ...change }] : [good];
    const refuted = replayRefutation(r, [], laws, {}, trace, 1);
    if (defect === 'none') {
      assert(verdict.checked === true && verdict.proven === true && !verdict.assumes && !refuted);
      assert(auditRule(r, [], { stepLaws: laws }).clean);
      // Replay a good copy, each guard failing in isolation, and recovery on the real command.
      const f = fixture(), model = r.interpreter();
      let state = model.init({});
      for (const x of [good, ...Object.keys(good).map(k => ({ ...good, [k]: 1 - good[k] })), good]) {
        state = model.step({}, state, x);
        const before = f.writes.length;
        const leaf = x.assistant ? reply(!x.safe ? '/reload' : x.visible ? 'Draft' : '', x.stop ? 'stop' : 'length') : null;
        await f.run(leaf, { mode: x.tui ? 'tui' : 'rpc', isIdle: () => !!x.idle, hasPendingMessages: () => !!x.queued },
          x.explicit ? '' : 'argument');
        assert.equal(f.writes.length - before, Number(r.decode(state).copied), JSON.stringify(x));
      }
    } else assert(!verdict.proven && refuted, defect);
  }
});
