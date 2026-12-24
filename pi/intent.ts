import { verifier, createSessionState, disabledResult } from './verifier.mjs';
import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';

type SessionState = ReturnType<typeof createSessionState>;

type BindPayload = {
  session?: string;
  binding?: any;
  enabled?: boolean;
  ack?: (reply: { ok: boolean; reason: string | null; session: string | null; enabled: boolean; operations: string[] }) => void;
};

const VERSION = '6.0.0';

function hasBindingInterface(value: any): boolean {
  return value !== null && typeof value === 'object' && typeof value.get === 'function' && typeof value.keys === 'function';
}

function sendAck(payload: BindPayload, ok: boolean, reason: string | null, session: string | null, enabled: boolean, operations: string[] = []) {
  if (typeof payload?.ack === 'function') {
    try { payload.ack({ ok, reason, session, enabled, operations }); } catch {}
  }
}

export default function (pi: ExtensionAPI) {
  // Only installed, trusted host code can supply a binding. Pi's event bus does
  // not authenticate senders; install only trusted extensions in that profile.
  let gate: ReturnType<typeof verifier> | undefined;
  let binding: any;
  let session: string | undefined;
  let sessionState: SessionState | undefined;
  let pendingBind: BindPayload | undefined;
  let registered = false;

  function stop() {
    gate?.close();
    gate = undefined;
  }

  function enable(prepared?: ReturnType<typeof verifier>) {
    if (!binding || !session || gate) return;
    gate = prepared ?? verifier(binding, session, sessionState);
    if (registered) return;
    registered = true;
    pi.registerTool({
      name: 'fi_verify',
      label: 'FI verification',
      promptSnippet: 'List, check, or dispatch host-bound verified operations',
      description: 'List visible operations with {action:"list"}. Check or dispatch with {action,operation}. A check grants no authority.',
      parameters: {
        type: 'object',
        properties: {
          operation: { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,80}$' },
          action: { type: 'string', enum: ['list', 'check', 'dispatch'] },
        },
        required: ['action'],
        additionalProperties: false,
      } as any,
      async execute(_id, args, signal, _progress, ctx) {
        const action = args && typeof args === 'object' && 'action' in args ? String((args as any).action) : 'invalid';
        const result = gate && session === ctx.sessionManager.getSessionId()
          ? await gate.invoke(args, signal)
          : disabledResult(action);
        return { content: [{ type: 'text' as const, text: JSON.stringify(result) }], details: result };
      },
    });
  }

  function applyBind(value: BindPayload) {
    if (!session || value?.session !== session) {
      sendAck(value, false, 'session mismatch', session ?? null, !!gate);
      return;
    }
    if (binding) {
      sendAck(value, false, 'already bound', session, !!gate, gate ? [...gate.operations] : []);
      return;
    }
    if (!hasBindingInterface(value?.binding)) {
      sendAck(value, false, 'invalid binding', session, !!gate);
      return;
    }
    let candidate: ReturnType<typeof verifier>;
    try {
      candidate = verifier(value.binding, session, sessionState);
    } catch {
      sendAck(value, false, 'invalid binding', session, !!gate);
      return;
    }
    binding = value.binding;
    const ops = [...candidate.operations];
    if (value.enabled === true) enable(candidate);
    else candidate.close();
    sendAck(value, true, null, session, !!gate, ops);
  }

  pi.on('session_start', (_e, ctx) => {
    stop();
    session = ctx.sessionManager.getSessionId();
    binding = undefined;
    sessionState = createSessionState();
    const queued = pendingBind;
    pendingBind = undefined;
    if (queued) {
      if (queued.session === session) applyBind(queued);
      else sendAck(queued, false, 'session mismatch', session, false);
    }
    pi.events.emit('fi:ready:v2', { session, bound: !!binding, enabled: !!gate, version: VERSION });
  });

  pi.on('session_shutdown', () => {
    stop();
    if (pendingBind) {
      sendAck(pendingBind, false, 'session shutdown', null, false);
      pendingBind = undefined;
    }
    session = undefined;
    binding = undefined;
    sessionState = undefined;
  });

  // Compaction and /fi-verify off/on drop cached check evidence while preserving
  // session-scoped operation state and proof contradictions.
  pi.on('session_compact', () => {
    const active = !!gate;
    stop();
    if (active) enable();
  });

  pi.events.on('fi:ready:query:v2', (reply: any) => {
    if (typeof reply === 'function') {
      reply({ ready: !!session, session: session ?? null, bound: !!binding, enabled: !!gate, version: VERSION });
    }
  });

  pi.events.on('fi:bind:v2', (value: BindPayload) => {
    if (!value || typeof value !== 'object') return;
    if (!session) {
      if (pendingBind) {
        sendAck(value, false, 'already bound', null, false);
        return;
      }
      if (typeof value.session !== 'string' || !value.session.trim() || !hasBindingInterface(value.binding)) {
        sendAck(value, false, 'invalid binding', null, false);
        return;
      }
      try {
        verifier(value.binding, value.session).close();
      } catch {
        sendAck(value, false, 'invalid binding', null, false);
        return;
      }
      pendingBind = value;
      return;
    }
    applyBind(value);
  });

  pi.events.on('fi:status:v2', (reply: any) => {
    if (typeof reply === 'function') {
      reply({ ready: !!session, bound: !!binding, enabled: !!gate, operations: gate ? [...gate.operations] : [], version: VERSION });
    }
  });

  pi.registerCommand('fi-verify', {
    description: 'Host-bound operations only: on, status or off',
    handler: async (args, ctx) => {
      const sub = args.trim();
      if (sub === 'off') stop();
      else if (sub === 'on') enable();
      else if (sub !== '' && sub !== 'status') {
        ctx.ui.notify('Usage: /fi-verify [on|off|status]', 'warning');
        return;
      }
      ctx.ui.notify(
        gate
          ? `FI host checks on: ${gate.operations.join(', ')}`
          : binding
            ? 'FI host checks off (bound)'
            : 'FI host checks off or unbound',
        'info',
      );
    },
  });

  // Rewrite the exact alias before Pi's template parser can join or unquote
  // arguments. Pi alone decides whether to expand it: sendUserMessage callers
  // must opt in with expandPromptTemplates. Never load a skill in this hook.
  pi.on('input', (event) => {
    if (!/^\/intent(?:\s|$)/.test(event.text)) return;
    const request = event.text.slice('/intent'.length).trimStart();
    return {
      action: 'transform',
      text: request ? `/skill:fabric-intent ${request}` : '/skill:fabric-intent',
      images: event.images,
    };
  });
}
