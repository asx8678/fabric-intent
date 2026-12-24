import { verifier } from './verifier.mjs';
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

type SessionState = {
  busy: Map<string, symbol>;
  uncertain: Set<string>;
  committed: Set<string>;
  proofs: Map<string, string | null>;
};

export default function (pi: ExtensionAPI) {
  // Only installed, trusted host code can supply a binding. User/model payloads
  // cannot select executables, expectations, proof providers or effect handlers.
  let gate: ReturnType<typeof verifier> | undefined;
  let binding: any;
  let session: string | undefined;
  let sessionState: SessionState | undefined;
  let registered = false;
  function stop() { gate?.close(); gate = undefined; }
  function enable(prepared?: ReturnType<typeof verifier>) {
    if (!binding || !session || gate) return;
    gate = prepared ?? verifier(binding, session, sessionState);
    if (registered) return;
    registered = true;
    pi.registerTool({
      name: 'fi_verify', label: 'FI verification',
      description: 'List visible operations with {action:"list"}. Check or dispatch with {action,operation}. A check grants no authority.',
      parameters: { type: 'object', properties: {
        operation: { type: 'string', pattern: '^[a-zA-Z0-9_-]{1,80}$' },
        action: { type: 'string', enum: ['list', 'check', 'dispatch'] },
      }, required: ['action'], additionalProperties: false } as any,
      async execute(_id, args, signal, _progress, ctx) {
        const disabled = args && typeof args === 'object' && 'action' in args && args.action === 'check'
          ? { admission: 'HOLD', reason: 'disabled', failed: [], telemetry: { runs: 0, cacheHits: 0, blocked: 0, executions: [] } }
          : { admission: 'HOLD', reason: 'disabled', failed: [] };
        const result = gate && session === ctx.sessionManager.getSessionId()
          ? await gate.invoke(args, signal) : disabled;
        return {content: [{type: 'text' as const, text: JSON.stringify(result)}], details: result};
      },
    });
  }
  pi.on('session_start', (_e, ctx) => {
    stop();
    session = ctx.sessionManager.getSessionId();
    binding = undefined;
    sessionState = { busy: new Map(), uncertain: new Set(), committed: new Set(), proofs: new Map() };
  });
  pi.on('session_shutdown', () => {
    stop();
    session = undefined;
    binding = undefined;
    sessionState = undefined;
  });
  // Compaction and /fi-verify off/on drop cached check evidence while preserving
  // session-scoped operation state and proof contradictions.
  pi.on('session_compact', () => { const active = !!gate; stop(); if (active) enable(); });
  pi.events.on('fi:bind:v1', (value: any) => {
    if (!session || value?.session !== session || binding || typeof value?.binding?.get !== 'function') return;
    const candidate = verifier(value.binding, session, sessionState);
    binding = value.binding;
    if (value.enabled === true) enable(candidate);
    else candidate.close();
  });
  pi.events.on('fi:status:v1', (reply: any) => {
    if (typeof reply === 'function') reply({ enabled: !!gate, operations: gate?.operations ?? [] });
  });
  pi.registerCommand('fi-verify', {
    description: 'Host-bound operations only: on, status or off',
    handler: async (args, ctx) => {
      if (args.trim() === 'off') stop();
      else if (args.trim() === 'on') enable();
      ctx.ui.notify(gate ? `FI host checks on: ${gate.operations.join(', ')}` : 'FI host checks off or unbound', 'info');
    },
  });
  // Rewrite the exact alias before Pi's template parser can join or unquote
  // arguments. Pi alone decides whether to expand it: sendUserMessage callers
  // must opt in with expandPromptTemplates. Never load a skill in this hook.
  pi.on("input", (event) => {
    if (!/^\/intent(?:\s|$)/.test(event.text)) return;
    const request = event.text.slice("/intent".length).trimStart();
    return {
      action: "transform",
      text: request ? `/skill:fabric-intent ${request}` : "/skill:fabric-intent",
      images: event.images,
    };
  });
}
