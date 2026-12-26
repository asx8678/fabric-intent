import assert from 'node:assert/strict';
import improve from '../skills/fabric-intent/pi/improve.ts';

export const text = text => ({ type: 'text', text });
export function fixture() {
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
