import { checkRelease } from './release.mjs';
import { isDeepStrictEqual } from 'node:util';
import type { ExtensionContext, ExtensionFactory, ToolCallEvent } from '@earendil-works/pi-coding-agent';
import { discardAsyncObservation } from './dispatch.mjs';
import { evaluate, indexChecks } from './evidence.mjs';
import { lossless, proofSpec, runProofs, validProofs } from './gdp.mjs';
import { isImproveRun } from './improve-runs.mjs';
import { hasText } from './text.mjs';

type Execution = { id: string; method: string; version: string; backend: string; outcome: string };

export type GroundTruth = {
  authority: string;
  revision: string;
  observerRevision: string;
  checks: readonly { rid: string; id: string; source: string; expected: string }[];
};

type Contract = {
  plan: { revision: string; groundTruth?: GroundTruth; [key: string]: unknown };
  jobs: Parameters<typeof proofSpec>[0][];
  receipt?: unknown;
  account?(executions: readonly Readonly<Execution>[]): void | Promise<void>;
  current(receipt: unknown, proof: 'fresh' | 'reused'): { revision: string; rows: unknown[]; groundTruth?: GroundTruth };
};

// The trusted Pi host selects the engineering session, contract and finalizers.
// Never infer authority, obligations or proof results from assistant text.
export function engineering(
  prepare: (ctx: ExtensionContext, tool?: ToolCallEvent) => Contract | Promise<Contract>,
  finalizers: readonly string[] = [],
  { requireGroundTruth = false }: { requireGroundTruth?: boolean } = {},
): ExtensionFactory {
  return pi => {
    checkRelease();
    const hold = (reason: string) => ({ verdict: 'HOLD', reason });
    const stale = hold('The project, request or target is no longer current.');
    async function verify(ctx: ExtensionContext, tool?: ToolCallEvent) {
      const current = () => ctx.isProjectTrusted() && process.cwd() === ctx.cwd &&
        pi.getActiveTools().includes('fabric_exec') && !ctx.signal?.aborted && !ctx.hasPendingMessages();
      let phase = 'prepare';
      try {
        if (!current()) return stale;
        const input = tool && structuredClone(tool.input);
        const contract = await prepare(ctx, tool);
        const { plan, jobs } = contract;
        if (!current()) return stale;
        // Check descriptors before spreading or serializing any host plan.
        if (!lossless(plan)) return hold('Expected a plain JSON verification plan.');
        let proofs;
        try { proofs = jobs.map(proofSpec); }
        catch { return hold('Invalid GDP proof specification. Check the laws and inputs.'); }
        const target = { ...plan, engineering: true, proofs };
        if ((requireGroundTruth && !target.groundTruth) || !indexChecks(target)) {
          if (!validProofs(proofs)) return hold('Invalid GDP proof specification. Check the laws and inputs.');
          return hold(requireGroundTruth || target.groundTruth !== undefined
            ? 'Missing or invalid ground truth or consumer checks for this plan.'
            : 'Invalid or incomplete consumer checks for this plan.');
        }
        phase = 'proof';
        // Only the trusted host can offer a prior receipt. Finalizers always reprove.
        const prior = tool ? undefined : contract.receipt;
        const receipt = await runProofs(JSON.stringify(target), jobs, prior);
        // Execution accounting is independent of evidence and finalization.
        // Never hand a logger a live receipt, private proof labels or inputs.
        phase = 'account';
        const account = receipt !== prior && receipt.telemetry.executions.length ? contract.account : undefined;
        if (account !== undefined) {
          const batch = receipt.telemetry.executions.map(({ id, method, version, backend, outcome }) =>
            Object.freeze({ id, method, version, backend, outcome }));
          await account.call(contract, Object.freeze(batch));
        }
        if (receipt.status !== 'PROVEN') return hold(receipt.reason);
        if (!current()) return stale;
        phase = 'observe';
        const live = contract.current(receipt, receipt === prior ? 'reused' : 'fresh');
        if (discardAsyncObservation(live)) return hold('Host observations must be synchronous.');
        if (live.revision !== target.revision || !current() || (tool && !isDeepStrictEqual(input, tool.input)))
          return stale;
        const verdict = evaluate(target, live.rows, receipt, live.groundTruth);
        if (verdict === 'HOLD') return hold('Missing or stale independent evidence for this plan.');
        if (verdict === 'REVISE') return { verdict, reason: 'Independent evidence disagrees.' };
        if (verdict === 'ACCEPT') return;
      } catch { /* Never include private contract or exception text in a reply. */ }
      return hold(`The project verification contract could not be checked (${phase}).`);
    }

    pi.on('tool_call', async (tool, ctx) => {
      if (!finalizers.includes(tool.toolName)) return;
      const blocked = await verify(ctx, tool);
      if (blocked) return { block: true, reason: `Intent ${blocked.verdict} — ${blocked.reason}` };
    });

    let editor: string | undefined;
    let proxyAllowed = false;
    const clearEditor = () => { editor = undefined; proxyAllowed = false; };
    pi.on('before_agent_start', e => {
      const id = e.messageType === 'custom' && e.message.customType === 'intent-improve' ? e.message.details : undefined;
      editor = isImproveRun(id) ? (id as string) : undefined;
      proxyAllowed = false;
    });
    pi.on('message_start', ({ message }) => {
      if (!editor) return;
      if (message.role === 'custom' && message.customType === 'intent-improve' && message.details === editor) {
        proxyAllowed = true;
        return;
      }
      if (proxyAllowed) {
        proxyAllowed = false;
        if (message.role === 'custom' && message.customType === 'pi-fabric-proxy' && message.display === false) {
          const details = message.details as { origin?: string; names?: string[] } | undefined;
          if (details?.origin === 'skill' && Array.isArray(details.names) && details.names.length &&
              details.names.every(hasText)) return;
        }
      }
      if (message.role === 'user' || message.role === 'custom') clearEditor();
    });
    pi.on('agent_settled', clearEditor);
    // A cancelled navigation leaves the read-only rewrite in progress.
    pi.on('session_tree', clearEditor);
    pi.on('session_start', clearEditor);
    pi.on('session_shutdown', clearEditor);
    pi.on('message_end', async ({ message }, ctx) => {
      if (editor || message.role !== 'assistant') return;
      const complete = message.stopReason === 'stop';
      if ((complete || message.stopReason === 'toolUse') && message.content.some(p => p.type === 'toolCall')) return;
      if (!complete && !message.content.some(p => p.type === 'text' && p.text.trim())) return;
      const blocked = complete ? await verify(ctx) : hold('The reply is incomplete.');
      if (!blocked) return;
      // Preserve findings while making the host verdict authoritative in the finalized transcript.
      const text = `**Intent ${blocked.verdict}** — ${blocked.reason} Main’s response below is unverified.\n\n`;
      return { message: { ...message, content: [{ type: 'text', text }, ...message.content] } };
    });
  };
}
