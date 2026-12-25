import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { createWorkerHost, fabricProfile } from './worker-host.mjs';

// Public pi-fabric/protocol v1 event names. A skill-folder installation does not
// necessarily have pi-fabric on its own Node module resolution path.
export default function workers(pi: ExtensionAPI) {
  const host = createWorkerHost({ profile: fabricProfile(pi) });
  pi.registerCommand('intent-workers', {
    description: 'Session reviewers: enable [task [provider/id [effort]]] | status | refresh | disable',
    handler: host.command,
  });
  pi.events.on('pi-fabric:provider:discover:v1', event => {
    const discovery = event as { version?: number; register?: (provider: typeof host.provider) => void };
    if (discovery?.version === 1) discovery.register?.(host.provider);
  });
  pi.events.on('pi-fabric:provider:withdraw:v1', event => {
    if ((event as { name?: string })?.name === 'intent') void host.revoke();
  });
  pi.on('before_agent_start', event => {
    if (!host.enabled()) return;
    return { systemPrompt: event.systemPrompt + '\nFor authorized Fabric Intent work only: a worker grant exists but may have no eligible routes. When useful, check intent.workers for the task, model and effort before intent.assign via fabric_exec (see references/workers.md). Do not substitute another worker path. This does not activate Intent or authorize sharing data.' };
  });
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
  pi.on('input', host.invalidateBriefs);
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
