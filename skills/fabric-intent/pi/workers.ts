import { version } from './version.mjs';
import { getAgentDir, type ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { roleReader } from './worker-roles.mjs';
import { createWorkerHost, fabricProfile } from './worker-host.mjs';

// Public pi-fabric/protocol v1 event names. A skill-folder installation does not
// necessarily have pi-fabric on its own Node module resolution path.
export default function workers(pi: ExtensionAPI) {
  // Fabric 0.154.3 serializes while comparing replacement content. Neither
  // that preview nor this hook is a delivery acknowledgement. Retain only a
  // predicate on the original event; the guest must confirm in the same root.
  const forwarded = new WeakMap<object, () => boolean>();
  const host = createWorkerHost({ profile: fabricProfile(pi), readPolicy: roleReader(pi, getAgentDir()),
    canDeliver: (row: object) => forwarded.get(row)?.() === true });
  pi.on('tool_result', event => {
    if (event.isError || (event.toolName !== 'intent.assign' && event.toolName !== 'intent.recover')) return;
    const { details, content } = event;
    const row = (details as { result?: object } | undefined)?.result;
    const part = content[0];
    if (!row || typeof row !== 'object' || content.length !== 1 || part?.type !== 'text') return;
    const original = part.text;
    // Earlier hooks may already have substituted content while retaining details.
    if (original !== JSON.stringify(row)) return;
    const text = (row as {text?: unknown}).text;
    const readText = Object.getOwnPropertyDescriptor(row, 'text')?.get;
    forwarded.set(row, () => !event.isError && event.details === details && event.content === content &&
      (details as { result?: object }).result === row && content.length === 1 && content[0] === part && part.text === original &&
      !!readText && Object.getOwnPropertyDescriptor(row, 'text')?.get === readText && readText.call(row) === text);
  });
  pi.events.on('pi-model-roles:changed:v1', event => { void host.policyChanged(event); });
  pi.registerCommand('intent-workers', {
    description: `Intent ${version} · Session reviewers: enable [task [provider/id [effort]]] [--max-requests N] | status | explain | refresh | disable`,
    handler: host.command,
  });
  pi.events.on('pi-fabric:provider:discover:v1', event => {
    const discovery = event as { version?: number; register?: (provider: typeof host.provider) => void };
    if (discovery?.version === 1) discovery.register?.(host.provider);
  });
  pi.events.on('pi-fabric:provider:withdraw:v1', event => {
    if ((event as { name?: string })?.name === 'intent') void host.revoke();
  });
  // Main discovers the live grant through intent.workers. Toggling access
  // never replaces the session's leading system prompt.
  // While Main compacts, the TUI holds submissions outside hasPendingMessages().
  // Even an unchanged brief must wait for a new Main message and a fresh root.
  // The terminal hooks also cover an earlier extension cancelling compaction.
  let awaitingMain = false;
  function compacting() {
    awaitingMain = true;
    host.invalidateBriefs();
  }
  pi.on('session_before_compact', compacting);
  pi.on('session_compact', compacting);
  pi.on('session_compact_failed', compacting);
  pi.on('input', host.input);
  pi.on('message_start', ({ message }) => {
    if (message.role === 'user') host.invalidateBriefs();
    if (message.role === 'user' || message.role === 'assistant') awaitingMain = false;
  });
  pi.on('tool_call', (event, ctx) => host.begin(event, ctx, awaitingMain));
  pi.on('session_start', host.start);
  pi.on('model_select', host.revalidate);
  pi.on('session_before_tree', host.revoke);
  pi.on('session_before_switch', host.revoke);
  pi.on('session_before_fork', host.revoke);
  pi.on('session_shutdown', host.revoke);
}
