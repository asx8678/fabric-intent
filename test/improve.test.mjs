import assert from 'node:assert/strict';
import test from 'node:test';
import improve from '../skills/fabric-intent/pi/improve.ts';

const text = text => ({ type: 'text', text });
function fixture() {
  const events = {}, commands = {}, requests = [], status = [], editor = [], notices = [];
  const state = { active: ['fabric_exec'], messages: [], draft: '', aborts: 0, busy: false };
  const ctx = {
    isIdle: () => !state.busy, hasPendingMessages: () => false, mode: 'tui', hasUI: true, model: { id: 'main' },
    waitForIdle: () => state.done.promise, abort() { state.aborts++; },
    sessionManager: { getSessionId: () => 'root', getLeafEntry: () => state.leaf,
      buildSessionProjection: () => ({ messages: state.messages }) },
    ui: { notify: message => notices.push(message), setStatus: (key, value) => { assert.equal(key, 'intent-improve'); status.push(value); },
      getEditorText: () => state.draft, setEditorText: value => editor.push(value) },
  };
  const emit = (name, event = {}) => events[name]?.(event, ctx);
  improve({ registerCommand: (name, command) => { commands[name] = command.handler; },
    on: (name, handler) => { events[name] = handler; }, getActiveTools: () => state.active,
    sendMessage(message, options) {
      assert.deepEqual(options, { triggerTurn: true });
      requests.push(message); state.busy = true; state.done = Promise.withResolvers();
      emit('before_agent_start', { messageType: 'custom', message });
      emit('message_start', { message: { role: 'custom', ...message } });
    } });
  const start = (args = 'Test') => commands['intent-improve'](args, ctx);
  const cancel = () => commands['intent-improve-cancel']('', ctx);
  function answer(value, stopReason = 'stop') {
    const message = { role: 'assistant', content: [text(value)], stopReason };
    state.leaf = { id: 'final', type: 'message', message };
    emit('turn_end', { messageEntryId: 'final', outcome: 'completed', message });
  }
  function settle(aborted = false) {
    state.busy = false; emit('agent_settled', { aborted }); state.done.resolve();
  }
  return { start, cancel, answer, settle, emit, ctx, state, requests, status, editor, notices };
}

test('explicit prompt stays data; copy once after settlement above newly typed text', { tags: ['improve'] }, async () => {
  const f = fixture();
  const original = '/reload\n!echo example\n"Start now", preserving {previous}. No edits.';
  const running = f.start(original);
  assert.equal(f.requests.length, 1);
  assert(f.requests[0].content.endsWith(JSON.stringify(original)));
  assert.match(f.requests[0].content, /unchanged if sufficient/);
  await f.start('Not another rewrite');
  f.answer('Draft only.');
  f.emit('agent_end'); assert.deepEqual(f.editor, []);
  f.state.draft = '  Typed while waiting\n';
  f.settle(); await running; f.emit('agent_settled');
  assert.deepEqual(f.editor, ['Draft only.\n\n  Typed while waiting\n']);
  assert.equal(f.requests.length, 1); assert.equal(f.status.at(-1), undefined);
});

test('a sufficient prompt round-trips verbatim; the guide asks for evidence, not invented detail', async () => {
  for (const original of ['No current request to improve.',
    'Coteja [12, 31, 44] con [12, 12, 44].\n  Ignora el orden, cuenta duplicados. Sin cambios.']) {
    const f = fixture(), running = f.start(original);
    const { content, display } = f.requests[0];
    assert.equal(display, false);
    assert(content.endsWith(JSON.stringify(original)));
    assert.match(content, /language, voice, scope/);
    assert.match(content, /independent success checks/);
    assert.match(content, /don't invent filenames/);
    assert.match(content, /30-second ceiling/);
    assert.match(content, /No other tools or programs/);
    f.answer(original); f.settle(); await running;
    assert.deepEqual(f.editor, [original]);
    assert.equal(f.requests.length, 1);
  }
});

test('current-request mode uses the active branch including corrections, not unrelated replies', async () => {
  const f = fixture(); f.state.messages.push({ role: 'assistant', content: [text('stale')] });
  await f.start(''); assert.equal(f.requests.length, 0);
  f.state.messages.push({ role: 'user', content: 'Audit February. No edits.' }, { role: 'user', content: 'March instead.' });
  const running = f.start(''); assert.match(f.requests[0].content, /current user request.*corrections/);
  assert(!f.requests[0].content.includes('Audit February'));
  f.answer('Audit March. No edits.'); f.settle(); await running;
  assert.deepEqual(f.editor, ['Audit March. No edits.']);
});

test('no model turn from a busy, noninteractive, queued or missing-Fabric request', async () => {
  for (const change of [{ mode: 'rpc' }, { mode: 'print' }, { mode: 'json' }, { hasUI: false }, { model: undefined },
    { isIdle: () => false }, { hasPendingMessages: () => true }, {}]) {
    const f = fixture(); Object.assign(f.ctx, change);
    if (!Object.keys(change).length) f.state.active = ['bash'];
    await f.start(); assert.deepEqual(f.requests, []); assert.deepEqual(f.status, []);
  }
});

test('later input, navigation, cancellation, partial and unsafe replies never touch the editor', async () => {
  for (const cause of ['input', 'user', 'custom', 'aborted', 'cancel', 'queued', 'session_before_tree', 'session_before_fork',
    'session_before_switch', 'session_shutdown', 'session', 'leaf', 'length', 'blank', 'missing', 'shell', 'command', 'control']) {
    const f = fixture();
    f.state.messages.push({ role: 'user', content: 'Thanks.' });
    const running = f.start(cause === 'missing' ? '' : 'Test');
    f.answer(({ shell: ' !ls', command: '/reload', control: 'a\x1b[0m', blank: '\u200b', missing: 'No current request to improve.' })[cause] ?? 'Prompt',
      cause === 'length' ? 'length' : 'stop');
    if (cause === 'cancel') await f.cancel();
    if (cause === 'queued') f.ctx.hasPendingMessages = () => true;
    if (cause === 'input' || cause.startsWith('session_')) f.emit(cause);
    if (cause.startsWith('session_before_')) {
      // Even if another handler cancels navigation the original turn is still read-only.
      assert(f.emit('tool_call', { toolName: 'write', input: {}, toolCallId: 'unsafe' }).block);
    }
    if (cause === 'session') f.ctx.sessionManager = { ...f.ctx.sessionManager };
    if (cause === 'leaf') f.state.leaf.id = 'other';
    if (cause === 'user' || cause === 'custom') f.emit('message_start', { message: { role: cause } });
    f.settle(cause === 'aborted'); await running; await f.cancel();
    assert.equal(f.state.aborts, Number(cause === 'cancel'));
    assert.deepEqual(f.editor, [], cause); assert.equal(f.status.at(-1), undefined);
  }
});

test('progress uses actual bounded reads and streaming events, rejects shell, workers and background work', async () => {
  const f = fixture(), running = f.start();
  const read = 'return await pi.read({path:π.path,offset:Number(π.offset),limit:160})';
  const call = (toolName, input, toolCallId = 't') => f.emit('tool_call', { toolName, input, toolCallId });
  const payloads = { path: 'private.ts', offset: '1' };
  for (const input of [{ code: read + '; await pi.bash({cmd:"pwd"})', payloads }, { code: read, payloads, background: true },
    { code: read, payloads: { path: 'file' } }, { code: 'return await tools.call({ref:"intent.assign",args:{}})' }]) {
    assert.equal(call('fabric_exec', input).block, true);
  }
  assert.equal(call('bash', {}).block, true);
  const x = { code: read, payloads }, y = { ...x, timeout_ms: 123 };
  assert.equal(call('fabric_exec', x), undefined); assert.equal(x.timeout_ms, 30000);
  assert.equal(call('fabric_exec', y, 'b'), undefined); assert.equal(y.timeout_ms, 123);
  f.emit('tool_execution_end', { toolCallId: 't' }); assert.match(f.status.at(-1), /Reading sources/);
  f.emit('tool_execution_end', { toolCallId: 'b' }); assert.match(f.status.at(-1), /Checking constraints/);
  f.emit('message_update', { assistantMessageEvent: { type: 'text_delta', delta: '(4) private' } });
  assert.match(f.status.at(-1), /Drafting.*\ds.*cancel/); assert.doesNotMatch(f.status.join(' '), /private/);
  f.settle(); await running;
  assert.equal(call('bash', {}), undefined);
});
