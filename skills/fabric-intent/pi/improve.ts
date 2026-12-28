import { checkRelease } from './release.mjs';
import { version } from './version.mjs';
import { completions, parseImprove, policies } from './improve-policy.mjs';
import { progress } from './improve-progress.mjs';
import { research, windowMs } from './improve-research.mjs';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { registerImproveRun, releaseImproveRun } from './improve-runs.mjs';
import { finalText, hasText, visibleText } from './text.mjs';

const name = 'intent-improve';
const missing = 'No current request to improve.';
// Match whole programs, not keywords in arbitrary code. Only the separate string
// payloads vary. Pi and Fabric still apply their normal tool and approval policies.
const typescript = {
  read: 'return await pi.read({path:π.path,offset:Number(π.offset),limit:160})',
  grep: 'return await pi.grep({path:π.path,pattern:π.pattern,limit:20})',
  find: 'return await pi.find({path:π.path,pattern:π.pattern,limit:20})',
  ls: 'return await pi.ls(π.path)',
};
const python = {
  read: 'return await pi.read(path=π.path,offset=int(π.offset),limit=160)',
  grep: 'return await pi.grep(path=π.path,pattern=π.pattern,limit=20)',
  find: 'return await pi.find(path=π.path,pattern=π.pattern,limit=20)',
  ls: typescript.ls,
};

// Ask only for the mode. Fabric may mount individual tools lazily on first use
// and always checks their actual availability and permissions on dispatch.
function lookupsFor(pi: ExtensionAPI): Record<string, string> {
  if (!pi.getActiveTools().includes('fabric_exec')) return {};
  let fullCode = false, kernel: string | undefined;
  pi.events.emit('pi-fabric:tool-placement:v1', {
    tools: [], reply(result: { version: number; mode: string; kernel?: string }) {
      kernel = result?.kernel;
      fullCode = result?.version === 1 && (result.mode === 'full-code' || result.mode === 'enforce');
    },
  });
  if (!fullCode) return {};
  if (kernel !== undefined) return kernel === 'typescript' ? typescript : kernel === 'python' ? python : {};
  const schema = pi.getAllTools().find(t => t.name === 'fabric_exec')?.parameters as
    { properties?: { code?: { description?: string } } } | undefined;
  const description = schema?.properties?.code?.description;
  return description?.startsWith('TypeScript function body.') ? typescript
    : description?.startsWith('Python async function body') ? python : {};
}

function request(args: string, lookups: Record<string, string>, policy: { instruction: string; limit: number }) {
  const guide = readFileSync(new URL('../references/prompts.md', import.meta.url), 'utf8');
  const programs = Object.values(lookups).join('\n');
  return `As Main, rewrite for the editor. Output only the editable prompt.
${guide}
${policy.instruction}
${programs ? `At most ${policy.limit} lookup attempts within ${windowMs / 1000} seconds of the first. Failures count. Stop at the limit. For necessary authorized lookups only, use fabric_exec with one of the following exact code strings and separate string payloads for path, pattern or offset (1-based) as needed. No other tools or programs.
${programs}` : 'No lookups are available. Improve wording only using existing context. Do not call any tools.'}
${args ? `Draft as a JSON string: ${JSON.stringify(args)}` : `Improve the current user request on this branch, including all corrections. Do not pick an unrelated older task. If none is identifiable, return exactly: ${missing}`}`;
}

const lookupFields = new Set(['code', 'payloads', 'timeout_ms', 'background', 'display']);
function validDisplay(display: unknown) {
  if (display === undefined) return true;
  if (typeof display === 'string') return display.length <= 512 && display.isWellFormed();
  if (!display || typeof display !== 'object' || Array.isArray(display) ||
      Object.getPrototypeOf(display) !== Object.prototype) return false;
  return Object.entries(display).every(([key, value]) =>
    (key === 'name' || key === 'description') && typeof value === 'string' && value.length <= 512 && value.isWellFormed());
}
function reader(input: Record<string, unknown>, lookups: Record<string, string>) {
  if (!input || typeof input !== 'object' || Array.isArray(input) || input.background || typeof input.code !== 'string' ||
      !Object.keys(input).every(k => lookupFields.has(k)) || !validDisplay(input.display)) return;
  const code = input.code.trim().replace(/;$/, '');
  const tool = Object.entries(lookups).find(([, source]) => code === source)?.[0];
  const data = input.payloads as Record<string, string> | undefined;
  if (!tool || !data || typeof data !== 'object' || Array.isArray(data) || !hasText(data.path) ||
      Object.values(data).some(value => typeof value !== 'string')) return;
  if (tool === 'read' && !/^[1-9]\d{0,8}$/.test(data.offset)) return;
  if ((tool === 'find' || tool === 'grep') && !hasText(data.pattern)) return;
  return tool;
}

function copyRewrite(ctx: ExtensionContext, expectedId: string, skipText?: string) {
  const refuse = (why: string) => ctx.ui.notify(why, 'warning');
  if (ctx.mode !== 'tui' || !ctx.hasUI) return refuse('Copying a reply requires the interactive terminal.');
  if (!ctx.isIdle() || ctx.hasPendingMessages()) return refuse('Wait until the conversation is idle.');
  const entry = ctx.sessionManager.getLeafEntry();
  if (entry?.id !== expectedId) return refuse('The conversation changed. Nothing copied.');
  const reply = entry.type === 'message' ? entry.message : undefined;
  if (reply?.role !== 'assistant' || reply.stopReason !== 'stop' ||
      reply.content.some(part => part.type !== 'text' && part.type !== 'thinking')) {
    return refuse('The current entry is not a completed text reply.');
  }
  const text = finalText(reply.content);
  if (skipText !== undefined && text.trim() === skipText) return ctx.ui.notify('No current, completed rewrite. Editor unchanged.', 'info');
  // A TUI or transcript may replace unpaired UTF-16 with U+FFFD. Never change
  // the reply text during transfer; valid multilingual text round-trips exactly.
  if (!text.isWellFormed()) return refuse('The reply contains invalid Unicode. Copy it manually after review.');
  if (!visibleText(text)) return refuse('The current reply has no visible text.');
  // Pi interprets these prefixes as commands on Enter, not as literal prompts.
  // Also reject terminal controls, BiDi override/isolate controls and Unicode Tags.
  if (/^\s*[!/]/u.test(text) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u061c\u200e\u200f\u202a-\u202e\u2066-\u2069\u{E0000}-\u{E007F}]/u.test(text)) {
    return refuse('The reply starts with a command or contains terminal controls. Copy it manually after review.');
  }
  const existing = ctx.ui.getEditorText();
  const proposed = existing ? `${text}\n\n${existing}` : text;
  // Both supported Pi editors normalize CR and tabs on setText. Never write
  // an already-known lossy combination, including a previously typed draft.
  if (/[\r\t]/.test(proposed) || !proposed.isWellFormed())
    return refuse('The editor would change literal text. Draft unchanged. Copy the original from the conversation.');
  try {
    ctx.ui.setEditorText(proposed);
    if (ctx.ui.getEditorText() === proposed) {
      ctx.ui.notify(`Reply copied${existing ? ' above your draft' : ''}. Review before sending.`, 'info');
      return;
    }
  } catch { /* Verify restoration rather than claiming the draft is safe. */ }
  try {
    if (ctx.ui.getEditorText() !== existing) ctx.ui.setEditorText(existing);
    if (ctx.ui.getEditorText() === existing)
      return refuse('Editor transfer failed. Original draft restored. Copy the reply from the conversation.');
  } catch { /* The editor is not responding. */ }
  return refuse('Could not verify the editor. Check your draft and copy the reply from the conversation.');
}

export default function improve(pi: ExtensionAPI) {
  checkRelease();
  type Run = {
    id: string; session: string; owner: ExtensionContext['sessionManager']; status: ReturnType<typeof progress>;
    implicit: boolean; phase: 'pending' | 'request' | 'startup' | 'running';
    discarded?: boolean; answer?: string; grounded: boolean; research: ReturnType<typeof research>; lookups: Record<string, string>;
  };
  let active: Run | undefined;
  const sameSession = (run: Run, ctx: ExtensionContext) =>
    ctx.sessionManager === run.owner && ctx.sessionManager.getSessionId() === run.session;
  function clear() {
    const run = active;
    active = undefined;
    if (run) {
      releaseImproveRun(run.id);
      run.status.clear();
    }
  }

  // Navigation can be cancelled by another extension. Invalidate the handoff
  // immediately, but keep the read-only guard until the run actually ends.
  function invalidate() {
    if (!active || active.discarded) return;
    active.discarded = true;
    active.status.show('Result discarded');
  }

  pi.registerCommand(name, {
    description: `Intent ${version} · Improve a prompt or the current request on Main and put it in the editor without sending it`,
    getArgumentCompletions: completions,
    async handler(args, ctx) {
      const refuse = (why: string) => ctx.ui.notify(why, 'warning');
      if (ctx.mode !== 'tui' || !ctx.hasUI) return refuse('/intent-improve requires the interactive terminal.');
      if (active || !ctx.isIdle() || ctx.hasPendingMessages()) return refuse('Wait until the conversation is idle.');
      if (!ctx.model) return refuse('Select a model first.');
      const parsed = parseImprove(args);
      if (parsed.error) return refuse(parsed.error);
      args = parsed.draft;
      if (!args.trim()) {
        args = '';
        if (!ctx.sessionManager.buildSessionProjection().messages.some(m => m.role === 'user' ||
            m.role === 'compactionSummary' || (m.role === 'custom' && m.customType === name))) {
          return refuse('No current request. Use /intent-improve <prompt>.');
        }
      } else if (!visibleText(args) || !args.isWellFormed()) return refuse('Give a prompt with visible text.');
      const lookups = parsed.mode === 'wording' ? {} : lookupsFor(pi);
      const grounded = parsed.mode === 'grounded';
      const available = Object.keys(lookups).length > 0;
      if (grounded && !available) return refuse('Grounded mode needs read-only Fabric lookups. Enable Fabric or choose --mode=wording.');
      if (!available && parsed.mode !== 'wording') ctx.ui.notify('Fabric lookups unavailable. Wording only, using existing context.', 'info');
      const policy = available ? policies[parsed.mode] : policies.wording;
      const content = request(args, lookups, policy);
      const ledger = research(policy.limit);
      const run: Run = { id: randomUUID(), owner: ctx.sessionManager, session: ctx.sessionManager.getSessionId(),
        implicit: !args, phase: 'pending', grounded, research: ledger, lookups, status: progress(ctx.ui, name, ledger) };
      registerImproveRun(run.id);
      active = run;
      try {
        // Custom messages bypass command, template and input expansion. Only the
        // rewrite request starts a turn. The resulting prompt is never submitted.
        pi.sendMessage({ customType: name, details: run.id, content, display: false }, { triggerTurn: true });
        await ctx.waitForIdle();
      } finally {
        // A startup failure before agent_start has no agent_settled event.
        if (active === run) clear();
      }
    },
  });

  pi.on('before_agent_start', event => {
    if (!active) return;
    if (event.messageType === 'custom' && event.message.customType === name && event.message.details === active.id) {
      active.phase = 'request';
    } else if (active.phase === 'pending') {
      // An intervening turn ran ahead of our queued custom message; mark our
      // rewrite discarded without dropping its read-only guard once it starts.
      invalidate();
    } else clear();
  });
  pi.on('input', ({ text, source }, ctx) => {
    invalidate();
    // Pi parses command arguments at a literal space. Other separators fall through to chat.
    if (source === 'interactive' && ctx.mode === 'tui' && /^\/intent-improve[^\S ]/u.test(text)) {
      try { ctx.ui.notify('Nothing sent. Put a space after the command, even before a newline.', 'warning'); }
      catch { /* Pi treats a throwing input hook as ordinary model input. */ }
      return { action: 'handled' };
    }
  });
  pi.on('message_start', ({ message }) => {
    if (!active || active.phase === 'pending') return;
    if (active.phase === 'request' && message.role === 'custom' && message.customType === name && message.details === active.id) {
      active.phase = 'startup';
      return;
    }
    // Pi appends Fabric's hidden proxy reminder immediately after our request.
    // A later custom message, even one of the same type, can change the task.
    if (active.phase === 'startup') {
      active.phase = 'running';
      if (message.role === 'custom' && message.customType === 'pi-fabric-proxy' && message.display === false) {
        const details = message.details as { origin?: string; names?: string[] } | undefined;
        if (details?.origin === 'skill' && Array.isArray(details.names) && details.names.length &&
            details.names.every(hasText)) return;
      }
    }
    if (message.role === 'user' || message.role === 'custom') invalidate();
  });
  pi.on('turn_start', () => active?.research.nextTurn());
  pi.on('tool_call', event => {
    if (!active || active.phase === 'pending') return;
    if (active.discarded) return { block: true, reason: 'The rewrite is no longer current. Stop without further lookups.' };
    const ledger = active.research;
    if (event.parentToolCallId !== undefined) {
      if (ledger.child(event)) return;
      return { block: true, reason: 'Only the requested nested read-only Fabric lookup may run.' };
    }
    const input = event.input as Record<string, unknown>;
    const tool = event.toolName === 'fabric_exec' && reader(input, active.lookups);
    if (!tool) return { block: true, reason: 'Prompt improvement allows only the exact read-only Fabric lookups in the request.' };
    const reason = ledger.admit(event.toolCallId, tool, input);
    if (reason) {
      const counts = ledger.snapshot();
      if (counts.limited) active.status.show(counts.active ? 'Reading sources' : 'Checking constraints');
      return { block: true, reason };
    }
    active.status.show('Reading sources');
  });
  pi.on('tool_execution_end', event => {
    if (!active || active.discarded || !active.research.finish(event)) return;
    active.status.show(active.research.snapshot().active ? 'Reading sources' : 'Checking constraints');
  });
  pi.on('message_update', event => {
    if (active && active.phase !== 'pending' && !active.discarded && event.assistantMessageEvent.type === 'text_delta')
      active.status.show('Drafting');
  });
  pi.on('turn_end', ({ outcome, message, messageEntryId }) => {
    if (active && active.phase !== 'pending') active.answer = outcome === 'completed' && message.role === 'assistant' && message.stopReason === 'stop'
      ? messageEntryId : undefined;
  });
  pi.on('agent_settled', (event, ctx) => {
    const run = active;
    if (!run) return;
    if (run.phase === 'pending') {
      // An abort can discard queued follow-ups before their turn starts.
      if (!sameSession(run, ctx) || (event.aborted && !ctx.hasPendingMessages())) clear();
      return;
    }
    clear();
    if (!sameSession(run, ctx)) return;
    if (run.phase !== 'running' || run.discarded || event.aborted || !run.answer) {
      return ctx.ui.notify('No current, completed rewrite. Editor unchanged.', 'info');
    }
    const evidence = run.research.snapshot();
    if (run.grounded && !evidence.source)
      return ctx.ui.notify('No successful nonblank text read confirmed. Grounded draft not copied. Check the source or use --mode=wording.', 'warning');
    if (evidence.failed || evidence.unknown || evidence.active || evidence.limited)
      ctx.ui.notify('Research incomplete. Review the draft against the original sources.', 'warning');
    copyRewrite(ctx, run.answer, run.implicit ? missing : undefined);
  });
  pi.on('session_before_tree', invalidate);
  pi.on('session_before_fork', invalidate);
  pi.on('session_before_switch', invalidate);
  pi.on('session_shutdown', clear);
}
