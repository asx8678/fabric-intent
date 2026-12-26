import { isDeepStrictEqual } from 'node:util';
import type { ExtensionContext, ExtensionFactory, ToolCallEvent } from '@earendil-works/pi-coding-agent';
import { evaluate, proofSpec, runProofs } from './decision.mjs';

type Contract = {
  plan: { revision: string; [key: string]: unknown };
  jobs: Parameters<typeof proofSpec>[0][];
  receipt?: unknown;
  current(receipt: unknown): { revision: string; rows: unknown[] };
};

// The trusted Pi host selects the engineering session, contract and finalizers.
// Never infer authority, obligations or proof results from assistant text.
export function engineering(
  prepare: (ctx: ExtensionContext, tool?: ToolCallEvent) => Contract | Promise<Contract>,
  finalizers: readonly string[] = [],
): ExtensionFactory {
  return pi => {
    async function verify(ctx: ExtensionContext, tool?: ToolCallEvent) {
      const current = () => ctx.isProjectTrusted() && process.cwd() === ctx.cwd &&
        pi.getActiveTools().includes('fabric_exec') && !ctx.signal?.aborted && !ctx.hasPendingMessages();
      try {
        if (!current()) return 'HOLD';
        const input = tool && structuredClone(tool.input);
        const contract = await prepare(ctx, tool);
        const { plan, jobs } = contract;
        if (!current()) return 'HOLD';
        const target = { ...plan, engineering: true, proofs: jobs.map(proofSpec) };
        // Only the trusted host can offer a prior receipt. Finalizers always reprove.
        const receipt = await runProofs(JSON.stringify(target), jobs, tool ? undefined : contract.receipt);
        if (receipt.status !== 'PROVEN' || !current()) return 'HOLD';
        const live = contract.current(receipt);
        return live.revision === target.revision && current() && (!tool || isDeepStrictEqual(input, tool.input))
          ? evaluate(target, live.rows, receipt) : 'HOLD';
      } catch { return 'HOLD'; }
    }

    pi.on('tool_call', async (tool, ctx) => {
      if (!finalizers.includes(tool.toolName)) return;
      const verdict = await verify(ctx, tool);
      if (verdict !== 'ACCEPT')
        return { block: true, reason: `Intent ${verdict} — local GDP-wired and current independent evidence required.` };
    });

    let editor = false;
    pi.on('before_agent_start', e => {
      editor = e.messageType === 'custom' && e.message.customType === 'intent-improve';
    });
    pi.on('message_start', ({ message }) => { if (message.role === 'user') editor = false; });
    pi.on('message_end', async ({ message }, ctx) => {
      if (editor || message.role !== 'assistant' || message.stopReason !== 'stop' ||
          message.content.some(part => part.type === 'toolCall')) return;
      const verdict = await verify(ctx);
      if (verdict === 'ACCEPT') return;
      const reason = verdict === 'REVISE' ? 'Independent evidence disagrees.' :
        'Required local GDP-wired proof or current independent evidence unavailable.';
      // Preserve findings while making the host verdict authoritative in the finalized transcript.
      const text = `**Intent ${verdict}** — ${reason} Main’s response below is unverified.\n\n`;
      return { message: { ...message, content: [{ type: 'text', text }, ...message.content] } };
    });
  };
}
