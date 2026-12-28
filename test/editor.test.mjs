import assert from 'node:assert/strict';
import test from 'node:test';
import { fixture, text } from './improve-fixture.mjs';

test('the editor receives only visible rewrite text, preserving existing input and literals', { tags: ['editor'] }, async () => {
  for (const existing of ['', '  ', '  my draft\n\n']) {
    const f = fixture(), running = f.start();
    f.state.draft = existing;
    f.answer('Check {previous} literally.');
    f.state.leaf.message.content.push({ type: 'thinking', thinking: 'not visible' }, text('No edits. 🧑‍💻'));
    f.settle(); await running;
    const prompt = 'Check {previous} literally.\nNo edits. 🧑‍💻';
    assert.deepEqual(f.editor, [existing ? `${prompt}\n\n${existing}` : prompt]);
    assert.equal(f.requests.length, 1);
  }
});

test('the final editor check never falls back to a previous or incomplete reply', async () => {
  const f = fixture(), first = f.start();
  f.answer('Good'); f.settle(); await first;
  const reply = (value, stopReason = 'stop') => ({ id: 'final', type: 'message',
    message: { role: 'assistant', stopReason, content: [text(value)] } });
  const mixed = reply('partial');
  mixed.message.content.push({ type: 'toolCall', name: 'not a prompt' });
  for (const leaf of [null, { id: 'final', type: 'custom' }, { id: 'final', type: 'message', message: { role: 'user' } }, mixed,
    ...['toolUse', 'pending', 'aborted', 'length', 'error', 'deferred'].map(reason => reply('partial', reason)),
    reply(''), reply('\u200b\n'), reply(' \n!ls'), reply('/reload'), reply('a\x1b[0m')]) {
    const running = f.start();
    f.answer('Before settlement');
    f.state.leaf = leaf;
    f.settle(); await running;
  }
  assert.deepEqual(f.editor, ['Good']);
});

test('the editor must still be interactive and idle at settlement', async () => {
  for (const overrides of [{ mode: 'rpc' }, { mode: 'json' }, { mode: 'print' }, { hasUI: false },
    { isIdle: () => false }, { hasPendingMessages: () => true }]) {
    const f = fixture(), running = f.start();
    f.answer('Do not copy');
    Object.assign(f.ctx, overrides);
    f.settle(); await running;
    assert.deepEqual(f.editor, []);
  }
});

const proof = await import('gdp-wired').catch(e => { if (e.code !== 'ERR_MODULE_NOT_FOUND') throw e; });

test('GDP: only a fresh completed reply can enter an idle editor; stale fallback is refuted', {
  tags: ['gdp-editor'], skip: proof ? false : 'HOLD: local GDP-wired required',
}, async () => {
  const { rule, bool, all, any, no, proveSteps, auditRule, replayRefutation } = proof;
  // Presence and editor eligibility are observations, not a proof of Pi or the text parser.
  const good = { tui: 1, matching: 1, aborted: 0, idle: 1, queued: 0, assistant: 1, stop: 1, safe: 1, visible: 1 };
  for (const defect of ['none', 'fallback', 'busy', 'length', 'interrupted', 'always_refuse']) {
    const r = rule(`editor_${defect}`)
      .inputs({ tui: bool, matching: bool, aborted: bool, idle: bool, queued: bool, assistant: bool, stop: bool, safe: bool, visible: bool })
      .state({ copied: bool.from(false) })
      .step(x => {
        const ready = defect === 'busy' ? x.idle : all(x.idle, x.queued.not());
        const current = defect === 'length' ? x.assistant : all(x.assistant, x.stop);
        const visible = defect === 'fallback' ? any(x.visible, x.copied) : x.visible;
        const fresh = defect === 'interrupted' ? x.matching : all(x.matching, x.aborted.not());
        return { copied: defect === 'always_refuse' ? no : all(x.tui, fresh, ready, current, x.safe, visible) };
      });
    const laws = [
      r.stepLaw('idle_terminal_only', (x, y) => y.copied.not(), x => any(x.tui.not(), x.matching.not(), x.aborted, x.idle.not(), x.queued)),
      r.stepLaw('current_complete_only', (x, y) => y.copied.not(), x => any(x.assistant.not(), x.stop.not(), x.safe.not(), x.visible.not())),
      r.stepLaw('copy_when_ready', (x, y) => y.copied,
        x => all(x.tui, x.matching, x.aborted.not(), x.idle, x.queued.not(), x.assistant, x.stop, x.safe, x.visible)),
    ];
    const verdict = proveSteps(r, [], laws, { from: 'any' });
    const change = { fallback: { visible: 0 }, busy: { queued: 1 }, length: { stop: 0 }, interrupted: { aborted: 1 } }[defect];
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
        const before = f.editor.length, running = f.start();
        f.answer(!x.safe ? '/reload' : x.visible ? 'Draft' : '');
        if (!x.assistant) f.state.leaf.message.role = 'user';
        if (!x.stop) f.state.leaf.message.stopReason = 'length';
        if (!x.matching) f.state.leaf.id = 'other';
        const original = { mode: f.ctx.mode, isIdle: f.ctx.isIdle, hasPendingMessages: f.ctx.hasPendingMessages };
        Object.assign(f.ctx, { mode: x.tui ? 'tui' : 'rpc', isIdle: () => !!x.idle, hasPendingMessages: () => !!x.queued });
        f.settle(!!x.aborted); await running;
        Object.assign(f.ctx, original);
        assert.equal(f.editor.length - before, Number(r.decode(state).copied), JSON.stringify(x));
      }
    } else assert(!verdict.proven && refuted, defect);
  }
});

test('editor and workers use labelled final answers and preserve literal fragments', {tags:['editor']},async()=>{
  const { finalText }=await import('../skills/fabric-intent/pi/text.mjs');
  const { outcome }=await import('../skills/fabric-intent/pi/worker-policy.mjs');
  const part=(phase,value)=>({...text(value),textSignature:JSON.stringify({v:1,id:'msg_'+phase,phase})});
  const note=part('commentary','READY_FOR_REVIEW: Looking.');
  const final=value=>part('final_answer',value);
  assert.equal(outcome(finalText([note,final('BLOCKED: Missing file.')])).status,'BLOCKED');
  assert.equal(outcome(finalText([part('commentary','Checking.'),final('READY_FOR_REVIEW: OK')])).status,'READY_FOR_REVIEW');
  for(const [content,want] of [
    [[note,final('Review.')],['Review.']],
    [[note,final('No current request to improve.')],[]],
    [[note],[]], [[note,final('/command')],[]],
    [[text('Review run-'),text('2026.md')],['Review run-2026.md']],
    [[{...text('Draft.'),textSignature:'{opaque'}],['Draft.']],
  ]){
    const f=fixture();f.state.messages=[{role:'user',content:'Hello'}];
    const work=f.start('');f.answer('');f.state.leaf.message.content=content;
    f.settle();await work;assert.deepEqual(f.editor,want);
  }
});
