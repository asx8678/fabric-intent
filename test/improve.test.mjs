import assert from 'node:assert/strict';
import test from 'node:test';
import { text, fixture } from './improve-fixture.mjs';

test('literal TSV, Make recipes, CRLF, invisible replies and lossy editor transfers preserve drafts', {tags:['literal-editor']}, async () => {
  for (const [reply,draft] of [['a\tb','draft'],['all:\n\techo ok','draft'],['a\r\nb','draft'],['a\rb','draft'],
    ['\u0301\ufe0f','draft'], ['ready','saved\tnote']]) {
    const f=fixture(), work=f.start(); f.state.draft=draft; f.answer(reply); f.settle(); await work;
    assert.deepEqual(f.editor,[]); assert.equal(f.ctx.ui.getEditorText(),draft);
  }
  const f=fixture(),work=f.start(); f.state.draft='keep';
  f.ctx.ui.setEditorText = value => f.editor.push(value.replace('answer','modified'));
  f.answer('answer'); f.settle(); await work;
  assert.equal(f.ctx.ui.getEditorText(),'keep'); assert.match(f.notices.at(-1),/restored/);
});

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

test('reject lossy editor replies while preserving complete Unicode above a draft', async () => {
  for (const reply of ['\ud800', 'note\udfff', '\ud800\ud800\udc00', 'مراجعة 😀 日本語']) {
    const f = fixture(), running = f.start('Review the wording.');
    f.state.draft = 'Keep this note.';
    f.answer(reply); f.settle(); await running;
    const lossless = Buffer.from(reply, 'utf8').toString('utf8') === reply;
    assert.deepEqual(f.editor, lossless ? [`${reply}\n\n${f.state.draft}`] : []);
    if (!lossless) assert.match(f.notices.at(-1), /Unicode/);
    assert.equal(f.requests.length, 1);
  }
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

test('current-request mode checks the actual settled reply before copying', async () => {
  const f = fixture();
  f.state.messages.push({ role: 'user', content: 'Thanks.' });
  const running = f.start('');
  f.answer('Draft');
  f.state.leaf.message.content = [text('  No current request to improve.\n')];
  f.settle(); await running;
  assert.deepEqual(f.editor, []);
});

test('no model turn from a busy, noninteractive, queued or model-free request', async () => {
  for (const change of [{ mode: 'rpc' }, { mode: 'print' }, { mode: 'json' }, { hasUI: false }, { model: undefined },
    { isIdle: () => false }, { hasPendingMessages: () => true }]) {
    const f = fixture(); Object.assign(f.ctx, change);
    await f.start(); assert.deepEqual(f.requests, []); assert.deepEqual(f.status, []);
  }
});

test('the typo guard applies only to interactive TUI commands', () => {
  const f = fixture();
  const input = text => f.emit('input', { text, source: 'interactive' });
  for (const text of ['/intent-improve\nAudit', '/intent-improve\r\nAudit', '/intent-improve\tAudit',
    '/intent-improve\u00a0Audit']) {
    assert.deepEqual(input(text), { action: 'handled' });
    assert.match(f.notices.at(-1), /space after the command/);
    for (const source of ['extension', 'rpc']) assert.equal(f.emit('input', { source, text }), undefined);
  }
  for (const text of ['Explain /intent-improve\nAudit', '/intent-improvement\nAudit', 'April instead.'])
    assert.equal(input(text), undefined);
  f.ctx.ui.notify = () => { throw Error('UI unavailable'); };
  assert.equal(input('/intent-improve\nAudit').action, 'handled');
  f.ctx.mode = 'print';
  assert.equal(input('/intent-improve\nAudit'), undefined);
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

test('discarded rewrites block further lookups until Pi settles', async () => {
  for (const cause of ['input', 'session_before_tree', 'session_before_fork', 'session_before_switch']) {
    const f = fixture(), running = f.start();
    const lookup = { toolCallId: 'r', toolName: 'fabric_exec', input: { code: 'return await pi.ls(π.path)', payloads: { path: '.' } } };
    assert.equal(f.emit('tool_call', lookup), undefined);
    f.emit(cause);
    assert.match(f.status.at(-1), /Result discarded/);
    assert(f.emit('tool_call', { ...lookup, toolCallId: 'later' }).block);
    assert(f.emit('tool_call', { parentToolCallId: 'r', toolName: 'ls' }).block);
    f.answer('Stale'); f.settle(); await running;
    assert.deepEqual(f.editor, []); assert.equal(f.status.at(-1), undefined);
    assert.equal(f.emit('tool_call', { toolName: 'write' }), undefined);
  }
});

test('Pi interrupt discards even a completed answer and permits a fresh rewrite', { tags: ['improve-interrupt'] }, async () => {
  const f = fixture(), running = f.start();
  f.state.draft = 'Keep this.';
  f.answer('Interrupted'); f.settle(true); await running;
  assert.deepEqual(f.editor, []);
  assert.equal(f.status.at(-1), undefined);
  const next = f.start('Try again');
  f.answer('Fresh'); f.settle(); await next;
  assert.deepEqual(f.editor, ['Fresh\n\nKeep this.']);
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
  for (const profile of ['TypeScript', 'Monty', 'CPython', 'unknown', 'orchestration', 'missing', 'structured', 'unsupported']) {
    const f = fixture();
    if (profile === 'Monty' || profile === 'CPython') f.state.description = `Python async function body executed by ${profile}.`;
    if (profile === 'CPython') f.state.placement.mode = 'enforce';
    if (profile === 'structured') f.state.placement.kernel = 'python';
    if (profile === 'unsupported') f.state.placement.kernel = 'unknown';
    if (profile === 'unknown') f.state.description = 'Unknown kernel';
    if (profile === 'orchestration') f.state.placement.mode = 'orchestration';
    if (profile === 'missing') f.state.placement = undefined;
    const running = f.start(), content = f.requests[0].content;
    const allow = profile === 'TypeScript' ? ts : ['Monty', 'CPython', 'structured'].includes(profile) ? py : [];
    const payloads = { path: 'src', offset: '1', pattern: 'test' };
    let sequence = 0;
    function blocked(code, data = payloads) {
      const input = { code, payloads: data };
      const result = f.emit('tool_call', { toolName: 'fabric_exec', toolCallId: 'r' + sequence++, input });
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
  for (const cause of ['input', 'user', 'custom', 'aborted', 'queued', 'session_before_tree', 'session_before_fork',
    'session_before_switch', 'session_shutdown', 'session', 'leaf', 'length', 'blank', 'missing', 'shell', 'command', 'control']) {
    const f = fixture();
    f.state.messages.push({ role: 'user', content: 'Thanks.' });
    const running = f.start(cause === 'missing' ? '' : 'Test');
    f.answer(({ shell: ' !ls', command: '/reload', control: 'a\x1b[0m', blank: '\u200b', missing: 'No current request to improve.' })[cause] ?? 'Prompt',
      cause === 'length' ? 'length' : 'stop');
    if (cause === 'queued') f.ctx.hasPendingMessages = () => true;
    if (cause === 'input' || cause.startsWith('session_')) f.emit(cause);
    if (cause.startsWith('session_before_')) {
      // Even if another handler cancels navigation the original turn is still read-only.
      assert(f.emit('tool_call', { toolName: 'write', input: {}, toolCallId: 'unsafe' }).block);
    }
    if (cause === 'session') f.ctx.sessionManager = { ...f.ctx.sessionManager };
    if (cause === 'leaf') f.state.leaf.id = 'other';
    if (cause === 'user' || cause === 'custom') f.emit('message_start', { message: { role: cause } });
    f.settle(cause === 'aborted'); await running;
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
  assert.equal(call('fabric_exec', { code: read, payloads, extra: true }).block, true);
  f.emit('tool_execution_end', { toolCallId: 't' }); assert.match(f.status.at(-1), /Reading sources/);
  f.emit('tool_execution_end', { toolCallId: 'b' }); assert.match(f.status.at(-1), /Checking constraints/);
  f.emit('message_update', { assistantMessageEvent: { type: 'text_delta', delta: '(4) private' } });
  assert.match(f.status.at(-1), /Drafting.*\ds$/); assert.doesNotMatch(f.status.join(' '), /private/);
  f.settle(); await running;
  assert.equal(call('bash', {}), undefined);
});

test('improve rejects BiDi/Tag spoofing, lone-surrogate args, editor write throws, and preserves guard across intervening pending turns', async () => {
  // Reject BiDi override/isolate controls and Unicode Tags in rewrite replies.
  for (const unsafe of ['Check \u202ereversed', 'Check \u2066isolated', 'Check \u{E0001}tag']) {
    const f = fixture(), work = f.start();
    f.answer(unsafe); f.settle(); await work;
    assert.deepEqual(f.editor, []);
    assert.match(f.notices.at(-1), /terminal controls/);
  }
  // Reject lone-surrogate and mark-only explicit /intent-improve arguments.
  for (const bad of ['\ud800', '\u0301\ufe0f', '\u2800']) {
    const f = fixture();
    await f.start(bad);
    assert.deepEqual(f.requests, []);
    assert.match(f.notices.at(-1), /visible text/);
  }
  // Structured kernel='typescript' overrides a Python description.
  const kt = fixture();
  kt.state.description = 'Python async function body executed by CPython.';
  kt.state.placement.kernel = 'typescript';
  const ktWork = kt.start();
  assert(kt.requests[0].content.includes('offset:Number(π.offset)'));
  kt.answer('Done'); kt.settle(); await ktWork;
  assert.deepEqual(kt.editor, ['Done']);
  // Throwing setEditorText that cannot be verified reports editor unverifiable.
  const broken = fixture(), bWork = broken.start();
  let reads = 0;
  broken.ctx.ui.getEditorText = () => { if (++reads === 1) return 'keep'; throw Error('editor dead'); };
  broken.ctx.ui.setEditorText = () => { throw Error('editor dead'); };
  broken.answer('Answer'); broken.settle(); await bWork;
  assert.match(broken.notices.at(-1), /Could not verify the editor/);
  // Unpaired surrogate in existing draft prevents lossy write.
  const surr = fixture(), sWork = surr.start();
  surr.state.draft = 'bad\ud800draft';
  surr.answer('Clean'); surr.settle(); await sWork;
  assert.deepEqual(surr.editor, []);
  assert.match(surr.notices.at(-1), /literal text/);
  // An intervening unrelated before_agent_start while pending marks our queued rewrite discarded without dropping its read-only guard.
  const { default: improve } = await import('../skills/fabric-intent/pi/improve.ts');
  const handlers = {};
  let queued, cmd, settleIdle;
  const ctx = {
    isIdle: () => true, hasPendingMessages: () => false, mode: 'tui', hasUI: true, model: { id: 'm' },
    waitForIdle: () => new Promise(r => { settleIdle = r; }),
    sessionManager: { getSessionId: () => 'r', getLeafEntry: () => ({ id: 'leaf', type: 'message', message: { role: 'assistant', stopReason: 'stop', content: [text('ok')] } }),
      buildSessionProjection: () => ({ messages: [] }) },
    ui: { notify() {}, setStatus() {}, getEditorText: () => '', setEditorText() { assert.fail('must not write editor'); } },
  };
  improve({
    registerCommand(_, c) { cmd = c.handler; },
    on(name, fn) { handlers[name] = fn; },
    getActiveTools: () => ['fabric_exec'], getAllTools: () => [],
    events: { emit() {} },
    sendMessage(message) { queued = message; },
  });
  const pending = cmd('Fix wording', ctx);
  handlers.before_agent_start({ messageType: 'user', message: { role: 'user', content: 'other' } }, ctx);
  assert.equal(handlers.tool_call({ toolName: 'write', input: {}, toolCallId: 'other' }, ctx), undefined);
  handlers.agent_settled({ aborted: false }, ctx); // unrelated turn settles without clearing our queued rewrite
  handlers.before_agent_start({ messageType: 'custom', message: queued }, ctx);
  assert.equal(handlers.tool_call({ toolName: 'write', input: {}, toolCallId: 'ours' }, ctx)?.block, true);
  handlers.agent_settled({ aborted: false }, ctx);
  settleIdle(); await pending;

  // A dropped queued command must release its run before waitForIdle returns.
  const { isImproveRun } = await import('../skills/fabric-intent/pi/improve-runs.mjs');
  const cancelled = cmd('Cancelled wording', ctx);
  assert.equal(isImproveRun(queued.details), true);
  handlers.before_agent_start({ messageType: 'user', message: { role: 'user', content: 'other' } }, ctx);
  handlers.agent_settled({ aborted: true }, ctx);
  assert.equal(isImproveRun(queued.details), false);
  settleIdle(); await cancelled;
});

test('engineering proof gate ignores forged intent-improve custom messages and resets on intervening custom messages', async () => {
  const { engineering } = await import('../skills/fabric-intent/pi/engineering.ts');
  const { registerImproveRun, releaseImproveRun } = await import('../skills/fabric-intent/pi/improve-runs.mjs');
  const handlers = {};
  const ext = engineering(() => { throw Error('verify ran'); });
  ext({
    on(name, fn) { handlers[name] = fn; },
    getActiveTools: () => ['fabric_exec'],
  });
  const ctx = { isProjectTrusted: () => true, cwd: process.cwd(), hasPendingMessages: () => false };
  const reply = { role: 'assistant', stopReason: 'stop', content: [text('ACCEPT.')] };
  // Forged customType without a registered improve run ID must NOT bypass verification.
  handlers.before_agent_start({ messageType: 'custom', message: { customType: 'intent-improve', details: 'forged' } });
  const forged = await handlers.message_end({ message: reply }, ctx);
  assert.match(forged.message.content[0].text, /Intent HOLD/);
  // Genuine registered run suppresses message_end, but an intervening non-proxy custom message re-enables verification.
  registerImproveRun('real-run');
  try {
    handlers.before_agent_start({ messageType: 'custom', message: { customType: 'intent-improve', details: 'real-run' } });
    handlers.message_start({ message: { role: 'custom', customType: 'intent-improve', details: 'real-run' } });
    assert.equal(await handlers.message_end({ message: reply }, ctx), undefined);
    handlers.message_start({ message: { role: 'custom', customType: 'other', details: {} } });
    const afterCustom = await handlers.message_end({ message: reply }, ctx);
    assert.match(afterCustom.message.content[0].text, /Intent HOLD/);
    for (const action of ['tree', 'fork', 'switch']) {
      handlers.before_agent_start({ messageType: 'custom', message: { customType: 'intent-improve', details: 'real-run' } });
      handlers['session_before_' + action]?.({}, ctx);
      assert.equal(await handlers.message_end({ message: reply }, ctx), undefined, 'cancelled ' + action);
      handlers[action === 'tree' ? 'session_tree' : 'session_start']({}, ctx);
      const afterNavigation = await handlers.message_end({ message: reply }, ctx);
      assert.match(afterNavigation.message.content[0].text, /Intent HOLD/);
    }
  } finally { releaseImproveRun('real-run'); }
});

test('lookup allowlist accepts valid display metadata and rejects malformed display values', { tags: ['improve-lookups'] }, async () => {
  const f = fixture(), running = f.start('Improve this prompt.');
  const read = 'return await pi.read({path:π.path,offset:Number(π.offset),limit:160})';
  const payloads = { path: 'src/index.ts', offset: '1' };
  const call = (input, id = 'd') => f.emit('tool_call', { toolName: 'fabric_exec', toolCallId: id, input });
  for (const [i, display] of [
    { name: 'Read prompt context', description: 'Inspect lines 1-160' },
    { name: 'Read context' },
    { description: 'Check constraints' },
    'Read source file',
  ].entries()) {
    const input = { code: read, payloads, display };
    assert.equal(call(input, 'ok-' + i), undefined, JSON.stringify(display));
    assert.equal(input.timeout_ms, 30000);
  }
  for (const display of [
    { name: 'ok', extra: 'nope' }, { name: 42 }, { description: null },
    [], null, 123, true, 'x'.repeat(513), { name: 'bad\ud800surrogate' },
  ]) {
    assert.equal(call({ code: read, payloads, display }, 'bad')?.block, true, JSON.stringify(display));
  }
  assert.equal(call({ code: read, payloads, agentBudget: 1 })?.block, true);
  f.answer('Improved prompt.'); f.settle(); await running;
  assert.deepEqual(f.editor, ['Improved prompt.']);
});
