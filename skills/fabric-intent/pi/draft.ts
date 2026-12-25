import type { ExtensionAPI } from '@earendil-works/pi-coding-agent';
import { hasText } from './decision.mjs';

// Deliberately separate from the worker extension. No turn hooks, saved draft,
// transcript search or model call: the user selects the current reply by hand.
export default function draft(pi: ExtensionAPI) {
  pi.registerCommand('intent-draft', {
    description: 'Copy the current completed reply into the editor without sending it (TUI only)',
    async handler(args, ctx) {
      const refuse = (why: string) => ctx.ui.notify(why, 'warning');
      if (ctx.mode !== 'tui' || !ctx.hasUI) return refuse('/intent-draft requires the interactive terminal.');
      if (args.trim()) return refuse('Use /skill:fabric-intent Improve this prompt: … first, then /intent-draft alone.');
      if (!ctx.isIdle() || ctx.hasPendingMessages()) return refuse('Wait until the conversation is idle.');

      // Never fall back to an earlier tool turn, another branch or a previous answer.
      const entry = ctx.sessionManager.getLeafEntry();
      const reply = entry?.type === 'message' ? entry.message : undefined;
      if (reply?.role !== 'assistant' || reply.stopReason !== 'stop' ||
          reply.content.some(part => part.type !== 'text' && part.type !== 'thinking')) {
        return refuse('The current entry is not a completed text reply.');
      }
      const text = reply.content.filter(part => part.type === 'text').map(part => part.text).join('\n');
      if (!hasText(text)) return refuse('The current reply has no visible text.');
      // Pi interprets these prefixes as commands on Enter, not as literal prompts.
      if (/^\s*[!/]/u.test(text) || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f]/u.test(text)) {
        return refuse('The reply starts with a command or contains terminal controls. Copy it manually after review.');
      }
      const existing = ctx.ui.getEditorText();
      ctx.ui.setEditorText(existing ? `${text}\n\n${existing}` : text);
      ctx.ui.notify(`Reply copied${existing ? ' above your draft' : ''}. Review before sending.`, 'info');
    },
  });
}
