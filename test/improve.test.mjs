import assert from 'node:assert/strict';
import test from 'node:test';
import improve from '../skills/fabric-intent/pi/improve.ts';

const text = text => ({ type: 'text', text });
function fixture() {
  const events = {}, commands = {}, requests = [], status = [], editor = [], notices = [];
  const state = { active: ['fabric_exec'], messages: [], draft: '', aborts: 0, busy: false,
    description: 'TypeScript function body. Top-level await and return are supported.',
    placement: { version: 1, mode: 'full-code', tools: {} } };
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
    getAllTools: () => [{ name: 'fabric_exec', parameters: { properties: { code: { description: state.description } } } }],
    events: { emit(channel, { tools, reply }) {
      assert.equal(channel, 'pi-fabric:tool-placement:v1');
      assert.deepEqual(tools, []);
      if (state.placement) reply(state.placement);
    } },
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
    emit('message_start', { message });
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
    assert.match(content, /independent check/);
    assert.match(content, /Never invent files/);
    assert.match(content, /30 seconds per lookup/);
    assert.doesNotMatch(content, /## Handoff|outer fence/);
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

test('no model turn from a busy, noninteractive, queued or model-free request', async () => {
  for (const change of [{ mode: 'rpc' }, { mode: 'print' }, { mode: 'json' }, { hasUI: false }, { model: undefined },
    { isIdle: () => false }, { hasPendingMessages: () => true }]) {
    const f = fixture(); Object.assign(f.ctx, change);
    await f.start(); assert.deepEqual(f.requests, []); assert.deepEqual(f.status, []);
  }
});

test('only malformed command prefixes are intercepted on the ordinary input path', () => {
  const f = fixture();
  for (const text of ['/intent-improve\nAudit', '/intent-improve\r\nAudit', '/intent-improve\tAudit',
    '/intent-improve\u00a0Audit', '/intent-improve-cancel\nAudit']) {
    assert.deepEqual(f.emit('input', { text }), { action: 'handled' });
    assert.match(f.notices.at(-1), /space after the command/);
  }
  for (const text of ['Explain /intent-improve\nAudit', '/intent-improvement\nAudit', 'April instead.'])
    assert.equal(f.emit('input', { text }), undefined);
  f.ctx.ui.notify = () => { throw Error('UI unavailable'); };
  assert.equal(f.emit('input', { text: '/intent-improve\nAudit' }).action, 'handled');
  assert.deepEqual(f.requests, []);
});

test('without Fabric the editor rewrites wording with all tools blocked for that turn only', async () => {
  const f = fixture();
  f.state.active = ['read', 'bash'];
  const running = f.start('Audit March. No edits.');
  assert.match(f.notices[0], /Wording only/);
  assert.match(f.requests[0].content, /Do not call any tools/);
  const input = { code: 'return await pi.ls(π.path)', payloads: { path: '.' } };
  for (const toolName of ['read', 'bash', 'fabric_exec'])
    assert.equal(f.emit('tool_call', { toolName, input, toolCallId: 't' }).block, true);
  f.answer('Audit March. No edits.'); f.settle(); await running;
  assert.deepEqual(f.editor, ['Audit March. No edits.']);
  assert.equal(f.emit('tool_call', { toolName: 'read', input, toolCallId: 'r' }), undefined);
});

test('only the owning session can still cancel a discarded rewrite, once', { tags: ['improve-cancel'] }, async () => {
  for (const cause of ['input', 'session_before_tree', 'session_before_fork', 'session_before_switch']) {
    const f = fixture(), running = f.start();
    const lookup = { toolCallId: 'r', toolName: 'fabric_exec', input: { code: 'return await pi.ls(π.path)', payloads: { path: '.' } } };
    assert.equal(f.emit('tool_call', lookup), undefined);
    f.emit(cause);
    assert.match(f.status.at(-1), /intent-improve-cancel/);
    assert(f.emit('tool_call', { ...lookup, toolCallId: 'later' }).block);
    assert(f.emit('tool_call', { parentToolCallId: 'r', toolName: 'ls' }).block);
    const owner = f.ctx.sessionManager;
    f.ctx.sessionManager = { ...owner };
    await f.cancel(); assert.equal(f.state.aborts, 0);
    f.ctx.sessionManager = owner;
    await f.cancel(); await f.cancel(); assert.equal(f.state.aborts, 1);
    f.answer('Stale'); f.settle(); await running;
    assert.deepEqual(f.editor, []); assert.equal(f.status.at(-1), undefined);
  }
  const f = fixture(), running = f.start();
  f.emit('before_agent_start', { messageType: 'user' });
  await f.cancel(); assert.equal(f.state.aborts, 0);
  f.settle(); await running;
});

test('only the initial hidden Fabric proxy reminder preserves a rewrite', { tags: ['improve-context'] }, async () => {
  const proxy = { role: 'custom', display: false, customType: 'pi-fabric-proxy', details: { origin: 'skill', names: ['project_docs'] } };
  for (const cause of ['startup', 'visible', 'other', 'malformed', 'late', 'duplicate', 'correction']) {
    const f = fixture(), running = f.start();
    if (cause === 'late') f.emit('message_start', { message: { role: 'assistant' } });
    const message = cause === 'visible' ? { ...proxy, display: true } : cause === 'other' ? { ...proxy, customType: 'other' }
      : cause === 'malformed' ? { ...proxy, details: {} } : proxy;
    f.emit('message_start', { message });
    if (cause === 'duplicate') f.emit('message_start', { message });
    if (cause === 'correction') f.emit('message_start', { message: { role: 'user', content: 'April instead.' } });
    f.answer('March'); f.settle(); await running;
    assert.deepEqual(f.editor, cause === 'startup' ? ['March'] : [], cause);
  }
});

test('only exact bounded programs for the active Fabric kernel are available', { tags: ['improve-lookups'] }, async () => {
  const ts = ['return await pi.read({path:π.path,offset:Number(π.offset),limit:160})',
    ...['grep', 'find'].map(tool => `return await pi.${tool}({path:π.path,pattern:π.pattern,limit:20})`)];
  const py = ['return await pi.read(path=π.path,offset=int(π.offset),limit=160)',
    ...['grep', 'find'].map(tool => `return await pi.${tool}(path=π.path,pattern=π.pattern,limit=20)`)];
  for (const profile of ['TypeScript', 'Monty', 'CPython', 'unknown', 'orchestration', 'missing']) {
    const f = fixture();
    if (profile === 'Monty' || profile === 'CPython') f.state.description = `Python async function body executed by ${profile}.`;
    if (profile === 'CPython') f.state.placement.mode = 'enforce';
    if (profile === 'unknown') f.state.description = 'Unknown kernel';
    if (profile === 'orchestration') f.state.placement.mode = 'orchestration';
    if (profile === 'missing') f.state.placement = undefined;
    const running = f.start(), content = f.requests[0].content;
    const allow = profile === 'TypeScript' ? ts : ['Monty', 'CPython'].includes(profile) ? py : [];
    const payloads = { path: 'src', offset: '1', pattern: 'test' };
    function blocked(code, data = payloads) {
      const input = { code, payloads: data };
      const result = f.emit('tool_call', { toolName: 'fabric_exec', toolCallId: 'r', input });
      if (!result?.block) assert.equal(input.timeout_ms, 30000);
      return !!result?.block;
    }
    for (const code of [...ts, ...py, 'return await pi.ls(π.path)']) {
      const expected = allow.includes(code) || (allow.length > 0 && code.includes('pi.ls'));
      assert.equal(content.includes(code), expected, profile);
      assert.equal(blocked(code), !expected, profile);
      assert(blocked(code + '\nreturn 1'));
    }
    if (allow.length) {
      assert(blocked(allow[0], { path: '.', offset: '0' }));
      assert(blocked(allow[1], { path: '.', pattern: '' }));
    } else assert.match(content, /Improve wording only/);
    f.answer('Draft'); f.settle(); await running;
    assert.deepEqual(f.editor, ['Draft']);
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
  for (const timeout_ms of [NaN, Infinity, -1, 0, null, 'bad', 1.5])
    assert(call('fabric_exec', { code: read, payloads, timeout_ms }).block);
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
