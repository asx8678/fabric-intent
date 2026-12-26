import { version } from './version.mjs';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { hasText } from './text.mjs';

// Both commands use the same final checks. Never search for an earlier answer.
export function copyReply(ctx: ExtensionContext, expectedId?: string, skipText?: string) {
  const refuse = (why: string) => ctx.ui.notify(why, 'warning');
  if (ctx.mode !== 'tui' || !ctx.hasUI) return refuse('Copying a reply requires the interactive terminal.');
  if (!ctx.isIdle() || ctx.hasPendingMessages()) return refuse('Wait until the conversation is idle.');
  const entry = ctx.sessionManager.getLeafEntry();
  if (expectedId !== undefined && entry?.id !== expectedId) return refuse('The conversation changed. Nothing copied.');
  const reply = entry?.type === 'message' ? entry.message : undefined;
  if (reply?.role !== 'assistant' || reply.stopReason !== 'stop' ||
      reply.content.some(part => part.type !== 'text' && part.type !== 'thinking')) {
    return refuse('The current entry is not a completed text reply.');
  }
  const text = reply.content.filter(part => part.type === 'text').map(part => part.text).join('\n');
  if (skipText !== undefined && text.trim() === skipText) return ctx.ui.notify('No current, completed rewrite. Editor unchanged.', 'info');
  if (!hasText(text)) return refuse('The current reply has no visible text.');
  // Pi interprets these prefixes as commands on Enter, not as literal prompts.
  if (/^\s*[!/]/u.test(text) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/u.test(text)) {
    return refuse('The reply starts with a command or contains terminal controls. Copy it manually after review.');
  }
  const existing = ctx.ui.getEditorText();
  ctx.ui.setEditorText(existing ? `${text}\n\n${existing}` : text);
  ctx.ui.notify(`Reply copied${existing ? ' above your draft' : ''}. Review before sending.`, 'info');
}

// No turn hooks, saved draft, transcript search or model call.
export default function draft(pi: ExtensionAPI) {
  pi.registerCommand('intent-draft', {
    description: `Intent ${version} · Copy the current completed reply into the editor without sending it (TUI only)`,
    async handler(args, ctx) {
      if (args.trim()) return ctx.ui.notify('Use /skill:fabric-intent Improve this prompt: … first, then /intent-draft alone.', 'warning');
      copyReply(ctx);
    },
  });
}
