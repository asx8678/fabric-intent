import test from 'node:test';
import assert from 'node:assert/strict';
import { fixture } from './improve-fixture.mjs';

const call = f => f.emit('tool_call', { toolName: 'fabric_exec', toolCallId: 'r',
  input: { code: 'return await pi.ls(π.path)', payloads: { path: '.' } } });

test('rewrite modes parse only explicit selectors, with literal escape and no history reparse', { tags: ['rewrite-modes'] }, async () => {
  const f = fixture();
  assert.deepEqual(f.complete('--mode=g').map(x => x.value), ['--mode=grounded']);
  assert(f.complete('').some(x => x.value === '--mode=wording'));
  assert.equal(f.complete('A draft --mode='), null);
  for (const [args, draft] of [['-- --mode=grounded', '--mode=grounded'],
    ['--mode=adaptive -- --mode=wording note', '--mode=wording note'],
    ['--mode=adaptive  Line one\n  Line two. ', ' Line one\n  Line two. '],
    ['Keep --mode=grounded literally.', 'Keep --mode=grounded literally.'],
    ['\n--mode=wording example', '\n--mode=wording example'],
    ['--model=X', '--model=X']]) {
    const run = f.start(args);
    assert(f.requests.at(-1).content.endsWith(JSON.stringify(draft)));
    f.answer('Prompt'); f.settle(); await run;
  }
  f.state.messages.push({ role: 'user', content: '--mode=grounded Audit March.' }, { role: 'user', content: 'April. No edits.' });
  const run = f.start('--mode=wording');
  assert.match(f.requests.at(-1).content, /current user request.*corrections/);
  assert(call(f)?.block); f.answer('Audit April. No edits.'); f.settle(); await run;
  assert.match(f.editor.at(-1), /^Audit April\. No edits\./);
});

test('wording disables all tools on a compatible host and does not change later runs', async () => {
  const f = fixture(), run = f.start('--mode=wording Fix grammar.');
  assert.match(f.requests[0].content, /Do not call any tools/);
  assert(!f.requests[0].content.includes('pi.read('));
  assert(call(f)?.block);
  for (const toolName of ['bash','read','write','intent.assign']) assert(f.emit('tool_call',{toolName, input:{}, toolCallId:'n'})?.block);
  f.answer('Fix the grammar.'); f.settle(); await run;
  const next = f.start('Investigate exports.');
  assert.equal(call(f), undefined); f.settle(true); await next;
});

test('malformed options, absent grounding support and empty literal drafts never start a turn', async () => {
  for (const args of ['--mode', '--mode=', '--mode=invalid text', '--mode=wording\nAudit', '--mode=wording --mode=grounded text', '--', '--mode=adaptive --  ', '--mode=grounded', '--mode=wording']) {
    const f = fixture(), work = f.start(args);
    assert.equal(f.requests.length, 0, args); await work;
    assert(f.notices.length); assert.deepEqual(f.status, []);
  }
  for (const mode of ['missing','orchestration','unknown']) {
    const f = fixture();
    if (mode === 'missing') f.state.active = [];
    if (mode === 'orchestration') f.state.placement.mode = mode;
    if (mode === 'unknown') f.state.placement.kernel = mode;
    const work = f.start('--mode=grounded Audit.'); assert.equal(f.requests.length, 0); await work;
    assert.match(f.notices.at(-1), /grounded/i); assert.deepEqual(f.editor, []);
  }
});
