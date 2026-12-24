// Maintainer-only deterministic oracle for Fabric Intent visual plans,
// dynamic workflow diagrams, terminal equivalents and structured findings.
// Pure local JavaScript: no network, no filesystem writes, no child processes.

export const EXECUTION_STATES = Object.freeze([
  'planned',
  'waiting for approval',
  'running',
  'verified',
  'failed',
  'blocked',
  'cancelled',
  'unknown',
]);

export const VERDICTS = Object.freeze(['ACCEPT', 'REVISE', 'HOLD']);

export const STRICT_CONTRACTS = Object.freeze([
  'version',
  'exact',
  'raw',
  'json',
  'fixed',
]);

const VALID_EXECUTION_OUTCOMES = new Set(['proved', 'refuted', 'failed', 'unknown', 'cached', 'blocked']);
const SAFE_ID = /^[A-Za-z][A-Za-z0-9_]{0,15}$/;
const PRIORITY_RANK = { p0: 0, critical: 0, p1: 1, high: 1, p2: 2, medium: 2, p3: 3, low: 3 };

const SECRET_PATTERNS = [
  /-----BEGIN [A-Z0-9 ]+-----[\s\S]*?-----END [A-Z0-9 ]+-----/g,
  /\b(?:sk|pk|rk)-[A-Za-z0-9_-]{12,}\b/g,
  /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}\b/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi,
  /\b(?:password|passwd|secret|api[_-]?key|access[_-]?token|private[_-]?key)\s*[:=]\s*\S+/gi,
  /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g,
  /\b\d{3}-\d{2}-\d{4}\b/g,
];

const FORBIDDEN_MERMAID_PATTERNS = [
  /%%\{/,
  /%%/,
  /<\s*\/?\s*[a-z!/][^>]*>/i,
  /\bon[a-z]+\s*=/i,
  /\b(?:javascript|data|vbscript|file)\s*:/i,
  /\bhttps?:\/\//i,
  /^\s*(?:click|href|callback|style|classDef|linkStyle|class)\b/im,
  /```|~~~/,
  /\]\(/,
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/,
];

const MERMAID_FENCE_RE = /(^|\r?\n) {0,3}(`{3,}|~{3,})[ \t]*mermaid[^\r\n]*\r?\n([\s\S]*?)(?:\r?\n)? {0,3}\2[ \t]*(?=\r?\n|$)/g;

export function hasSecretPattern(text) {
  if (typeof text !== 'string') return false;
  return SECRET_PATTERNS.some((re) => {
    re.lastIndex = 0;
    return re.test(text);
  });
}

export function neutralId(index, prefix = 'N') {
  if (!Number.isInteger(index) || index < 0) throw new RangeError('neutralId requires non-negative integer');
  if (!/^[A-Za-z][A-Za-z0-9_]{0,5}$/.test(prefix)) throw new RangeError('unsafe neutralId prefix');
  return `${prefix}${index + 1}`;
}

export function sanitizeLabel(raw, { maxLen = 64 } = {}) {
  let s = typeof raw === 'string' ? raw : '';
  for (const re of SECRET_PATTERNS) {
    re.lastIndex = 0;
    s = s.replace(re, 'redacted');
  }
  s = s
    .replace(/%%\{[\s\S]*?\}%%/g, ' ')
    .replace(/%%[^\r\n]*/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/\bon[a-z]+\s*=\s*\S*/gi, ' ')
    .replace(/\b(?:javascript|data|vbscript|file)\s*:[^\s]*/gi, ' ')
    .replace(/\bhttps?:\/\/[^\s]*/gi, ' ')
    .replace(/\b(?:click|href|callback|classDef|linkStyle|style)\b/gi, ' ')
    .replace(/`{3,}|~{3,}/g, ' ')
    .replace(/\]\(/g, ' ')
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, ' ')
    .replace(/["'`~[\]{}<>|;\\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!s) return 'Step';
  if (s.length > maxLen) {
    s = `${s.slice(0, Math.max(1, maxLen - 1)).trimEnd()}…`;
  }
  return s;
}

export function safeFence(text, min = 4) {
  const runs = typeof text === 'string' ? text.match(/`+/g) ?? [] : [];
  const longest = runs.reduce((m, r) => Math.max(m, r.length), 0);
  return '`'.repeat(Math.max(min, longest + 1));
}

export function wrapHandoff(body, { format = 'default', info = 'markdown' } = {}) {
  if (typeof body !== 'string' || !body.trim()) throw new Error('handoff body required');
  if (format === 'raw') return body;
  const fence = safeFence(body, 4);
  return `${fence}${info}\n${body}\n${fence}`;
}

export function selectPresentation(spec = {}) {
  const {
    contract = 'conversational',
    preference = null,
    deliverable = 'simple',
    dynamicWorkflow = false,
    revisedWorkflow = false,
    dependenciesMatter = false,
    alternativesMatter = false,
    riskOrOrderMatters = false,
    interactive = true,
    terminal = 'mermaid',
    handoffFormat = 'default',
    benefitsRecipient = false,
    formatPermitsVisual = true,
  } = spec;

  // 1. Exact/strict contracts always win.
  if (STRICT_CONTRACTS.includes(contract)) {
    return {
      mode: 'exact',
      representation: 'exact',
      diagram: false,
      preamble: false,
      footer: false,
      handoff: false,
      asksApproval: false,
      authorizesExecution: false,
      duplicateDiagramAndTable: false,
    };
  }

  const prefersPlain = preference === 'plain-text' || preference === 'no-diagrams' || terminal === 'plain' || terminal === 'narrow';
  const explicitMermaid = preference === 'only-diagram' || preference === 'mermaid-source';
  const explicitDiagram = preference === 'show-workflow' || explicitMermaid;
  const isReviewLike = deliverable === 'review' || deliverable === 'assessment' || deliverable === 'completion';

  // 2. Handoff for another agent.
  if (deliverable === 'handoff') {
    const raw = handoffFormat === 'raw';
    const promptOnly = handoffFormat === 'prompt-only';
    const allowVisual = !raw && formatPermitsVisual && (explicitDiagram || (benefitsRecipient && !prefersPlain));
    const useMermaid = allowVisual && (explicitMermaid || !prefersPlain);
    return {
      mode: 'handoff',
      representation: allowVisual ? (useMermaid ? 'mermaid' : 'terminal-list') : 'text',
      diagram: useMermaid,
      visualInsideCopy: allowVisual,
      singleCopyable: true,
      omitCommentary: raw || promptOnly,
      omitWrappers: raw,
      asksApproval: false,
      authorizesExecution: false,
      duplicateDiagramAndTable: false,
    };
  }

  const pickVisualRep = (fallbackNoDiagram = 'none') => {
    if (!formatPermitsVisual) return isReviewLike ? 'findings-table' : 'text';
    if (preference === 'no-diagrams') return fallbackNoDiagram;
    if (preference === 'plain-text' || terminal === 'narrow') return 'terminal-list';
    if (terminal === 'plain') return 'terminal-table';
    return 'mermaid';
  };

  // 3. Explicit diagram-only / Mermaid-source override (never grants execution, preserves change approval!).
  if (explicitMermaid) {
    const canMermaid = formatPermitsVisual === true;
    return {
      mode: deliverable === 'change' ? 'plan' : isReviewLike ? 'findings' : 'workflow',
      representation: canMermaid ? 'mermaid' : (isReviewLike ? 'findings-table' : 'text'),
      diagram: canMermaid,
      onlyDiagram: preference === 'only-diagram' && canMermaid,
      ...(isReviewLike ? { leadWithDecision: true, groupByPriority: true, separateUnresolved: true } : {}),
      asksApproval: deliverable === 'change' && interactive,
      authorizesExecution: false,
      duplicateDiagramAndTable: false,
    };
  }

  // 4. Created or materially revised dynamic workflow (including short workflows).
  if (dynamicWorkflow || revisedWorkflow || preference === 'show-workflow') {
    const rep = pickVisualRep(isReviewLike ? 'findings-table' : 'none');
    return {
      mode: deliverable === 'change' ? 'plan' : isReviewLike ? 'findings' : deliverable === 'investigation' ? 'investigation' : 'workflow',
      representation: rep,
      diagram: rep === 'mermaid',
      terminalFallback: rep === 'terminal-list' || rep === 'terminal-table',
      ...(isReviewLike ? { leadWithDecision: true, groupByPriority: true, separateUnresolved: true } : {}),
      asksApproval: deliverable === 'change' && interactive && preference !== 'show-workflow',
      authorizesExecution: false,
      duplicateDiagramAndTable: false,
    };
  }

  // 5. Review, assessment or completion.
  if (isReviewLike) {
    const wantVisual = dependenciesMatter || alternativesMatter || riskOrOrderMatters;
    const rep = wantVisual ? pickVisualRep('findings-table') : 'findings-table';
    return {
      mode: 'findings',
      representation: rep,
      diagram: rep === 'mermaid',
      leadWithDecision: true,
      groupByPriority: true,
      separateUnresolved: true,
      asksApproval: false,
      authorizesExecution: false,
      duplicateDiagramAndTable: false,
    };
  }

  // 6. Substantive change or investigation.
  if (deliverable === 'change' || deliverable === 'investigation') {
    const wantVisual = dependenciesMatter || alternativesMatter || riskOrOrderMatters;
    const rep = wantVisual ? pickVisualRep('none') : 'text';
    return {
      mode: deliverable === 'change' ? 'plan' : 'investigation',
      representation: rep,
      diagram: rep === 'mermaid',
      terminalFallback: rep === 'terminal-list' || rep === 'terminal-table',
      asksApproval: deliverable === 'change' && interactive,
      authorizesExecution: false,
      duplicateDiagramAndTable: false,
    };
  }

  // 7. Straightforward fact or small fixed task: concise, no decorative diagram.
  return {
    mode: 'concise',
    representation: 'text',
    diagram: false,
    preamble: false,
    asksApproval: false,
    authorizesExecution: false,
    duplicateDiagramAndTable: false,
  };
}

function topologicalDepths(steps) {
  const byId = new Map(steps.map((s) => [s.id, s]));
  const memo = new Map();
  const visiting = new Set();
  function depth(id) {
    if (memo.has(id)) return memo.get(id);
    if (visiting.has(id)) return -1;
    visiting.add(id);
    const step = byId.get(id);
    const prereqs = Array.isArray(step?.prerequisites) ? step.prerequisites : [];
    let maxParent = -1;
    for (const pre of prereqs) {
      if (!byId.has(pre)) continue;
      const d = depth(pre);
      if (d < 0) return -1;
      if (d > maxParent) maxParent = d;
    }
    visiting.delete(id);
    const val = maxParent + 1;
    memo.set(id, val);
    return val;
  }
  for (const s of steps) {
    if (depth(s.id) < 0) return null;
  }
  return memo;
}

function visibleSteps(model) {
  return (model?.steps ?? []).filter((s) => s && typeof s === 'object' && s.detailOnly !== true);
}

function hasBlockingAncestor(stepId, byId, seen = new Set()) {
  if (seen.has(stepId)) return false;
  seen.add(stepId);
  const step = byId.get(stepId);
  if (!step || !Array.isArray(step.prerequisites)) return false;
  for (const pre of step.prerequisites) {
    const parent = byId.get(pre);
    if (!parent) continue;
    if (['waiting for approval', 'blocked', 'cancelled'].includes(parent.state)) return true;
    if (hasBlockingAncestor(pre, byId, seen)) return true;
  }
  return false;
}

export function validateWorkflow(model) {
  const issues = [];
  if (!model || typeof model !== 'object') return { ok: false, issues: ['workflow model required'] };
  if (!Array.isArray(model.steps) || model.steps.length === 0) {
    return { ok: false, issues: ['workflow requires at least one step'] };
  }

  const validSteps = [];
  const byId = new Map();
  for (const step of model.steps) {
    if (!step || typeof step !== 'object') {
      issues.push('invalid step object');
      continue;
    }
    validSteps.push(step);
    if (!SAFE_ID.test(step.id ?? '')) issues.push(`unsafe step id: ${step.id}`);
    else if (byId.has(step.id)) issues.push(`duplicate step id: ${step.id}`);
    else byId.set(step.id, step);

    if (VERDICTS.includes(step.state)) {
      issues.push(`step ${step.id}: requirement verdict "${step.state}" cannot be used as execution state`);
    } else if (!EXECUTION_STATES.includes(step.state)) {
      issues.push(`step ${step.id}: unknown execution state "${step.state}"`);
    }

    if (step.colorOnly === true) {
      issues.push(`step ${step.id}: state must be conveyed in words, not color alone`);
    }
    if (step.denied === true && (step.state === 'running' || step.state === 'verified')) {
      issues.push(`step ${step.id}: denied step cannot be ${step.state}`);
    }
    if (step.suggestion === true && (step.started === true || step.state === 'running' || step.state === 'verified')) {
      issues.push(`step ${step.id}: suggested user-only workflow cannot appear started or verified`);
    }
    if (['worker', 'council', 'mesh'].includes(step.kind) &&
        (step.state === 'running' || step.state === 'verified') &&
        step.observedExecution !== true) {
      issues.push(`step ${step.id}: box cannot imply ${step.kind} started without observed execution`);
    }
    if (step.grouped === true && Array.isArray(step.hides)) {
      for (const hidden of step.hides) {
        if (['check', 'approval', 'writeBoundary', 'blockedBranch'].includes(hidden)) {
          issues.push(`step ${step.id}: routine grouping cannot hide ${hidden}`);
        }
      }
    }
    if (step.detailOnly === true && (step.kind === 'gate' || step.kind === 'write' || step.state === 'waiting for approval')) {
      issues.push(`step ${step.id}: detailOnly cannot hide gate or write boundary`);
    }
    if (step.rids !== undefined && (!Array.isArray(step.rids) || step.rids.some((r) => typeof r !== 'string' || !r.trim()))) {
      issues.push(`step ${step.id}: invalid rids`);
    }
    if (step.join !== undefined && step.join !== 'all' && step.join !== 'any') {
      issues.push(`step ${step.id}: join must be "all" or "any"`);
    }
  }

  for (const step of validSteps) {
    const prereqs = step.prerequisites ?? [];
    if (!Array.isArray(prereqs)) {
      issues.push(`step ${step.id}: prerequisites must be array`);
      continue;
    }
    for (const p of prereqs) {
      if (typeof p !== 'string' || !byId.has(p)) {
        issues.push(`step ${step.id}: missing prerequisite ${p}`);
      } else if (step.detailOnly !== true && byId.get(p).detailOnly === true) {
        issues.push(`step ${step.id}: visible step cannot depend on hidden detailOnly step ${p}`);
      }
    }
    if (step.replaces !== undefined) {
      if (typeof step.replaces !== 'string' || !byId.has(step.replaces)) {
        issues.push(`step ${step.id}: replaces unknown step ${step.replaces}`);
      } else {
        const orig = byId.get(step.replaces);
        if (orig.denied === true || orig.mandatory === true) {
          issues.push(`step ${step.id}: cannot substitute for denied or mandatory step ${orig.id}`);
        }
        if (step.permitted === false || step.denied === true) {
          issues.push(`step ${step.id}: unpermitted or denied step cannot substitute for ${orig.id}`);
        }
      }
    }
    if (prereqs.length > 0 && (step.state === 'verified' || step.state === 'running')) {
      const mode = step.join ?? 'all';
      const parents = prereqs.map((id) => byId.get(id)).filter(Boolean);
      if (mode === 'all') {
        const unfinished = parents.filter((p) => {
          if (step.replaces === p.id && step.permitted !== false && step.denied !== true &&
              p.denied !== true && p.mandatory !== true && (p.state === 'blocked' || p.state === 'failed')) {
            return false;
          }
          return p.state !== 'verified';
        });
        if (unfinished.length > 0) {
          issues.push(`step ${step.id}: AND join cannot be ${step.state} while ${unfinished.map((u) => u.id).join(', ')} not verified`);
        }
      } else if (mode === 'any') {
        const verifiedPermitted = parents.filter((p) => p.state === 'verified' && p.permitted !== false && p.denied !== true);
        if (verifiedPermitted.length === 0) {
          issues.push(`step ${step.id}: OR join cannot be ${step.state} with no verified permitted alternative`);
        }
        const deniedOrMandatory = parents.filter((p) => (p.denied === true || p.mandatory === true) && (p.state !== 'verified' || p.denied === true));
        if (deniedOrMandatory.length > 0) {
          issues.push(`step ${step.id}: alternative cannot bypass denied or mandatory prerequisite ${deniedOrMandatory.map((d) => d.id).join(', ')}`);
        }
      }
    }
  }

  if (model.kind === 'investigation') {
    if (model.asksApproval === true) issues.push('read-only investigation must not request edit approval');
    if (validSteps.some((s) => s.kind === 'write')) issues.push('read-only investigation must not contain write steps');
  }
  if (model.kind === 'plan') {
    if (!Number.isInteger(model.planNumber) || model.planNumber < 1) issues.push('plan requires positive planNumber');
    if (model.visualSuppliesConsent === true) issues.push('visual cannot supply consent');
    if (model.extraApprovalGate === true) issues.push('visual must not add an extra approval gate');
    if (model.prematureEffect === true) issues.push('plan must not perform premature edits before approval');
  }

  if (model.duplicateDiagramAndTable === true) {
    issues.push('do not duplicate both a full diagram and a full table by default');
  }

  const depths = topologicalDepths(validSteps);
  if (depths === null) {
    issues.push('workflow prerequisites contain a cycle');
  } else {
    const overviewSteps = validSteps.filter((s) => s.detailOnly !== true);
    if (overviewSteps.length === 0) {
      issues.push('overview must contain at least one visible step');
    }
    if (overviewSteps.length > 9) {
      issues.push(`overview has ${overviewSteps.length} nodes (exceeds 9; split complex mesh into overview + details)`);
    }
    const perDepth = new Map();
    for (const s of overviewSteps) {
      const d = depths.get(s.id);
      perDepth.set(d, (perDepth.get(d) ?? 0) + 1);
    }
    const maxWidth = Math.max(0, ...perDepth.values());
    if (maxWidth > 5) {
      issues.push(`overview width ${maxWidth} exceeds 5 nodes across`);
    }
  }

  return { ok: issues.length === 0, issues };
}

function transitiveDependents(steps, rootIds) {
  const dependents = new Set(rootIds);
  let grew = true;
  while (grew) {
    grew = false;
    for (const s of steps) {
      const prereqs = Array.isArray(s?.prerequisites) ? s.prerequisites : [];
      if (!dependents.has(s.id) && prereqs.some((p) => dependents.has(p))) {
        dependents.add(s.id);
        grew = true;
      }
    }
  }
  return dependents;
}

export function validateUpdate(prev, next) {
  const issues = [];
  if (!prev || typeof prev !== 'object') return { ok: false, issues: ['previous workflow model required'] };
  if (!next || typeof next !== 'object') return { ok: false, issues: ['next workflow model required'] };

  const baseCheck = validateWorkflow(next);
  if (!baseCheck.ok) issues.push(...baseCheck.issues);

  if (next.materialChange === false && next.redrawDiagram === true) {
    issues.push('skip repeated diagrams for unchanged progress');
  }

  const prevSteps = Array.isArray(prev.steps) ? prev.steps.filter((s) => s && typeof s === 'object') : [];
  const nextSteps = Array.isArray(next.steps) ? next.steps.filter((s) => s && typeof s === 'object') : [];
  const nextById = new Map(nextSteps.map((s) => [s.id, s]));
  if (next.staleEvidence !== undefined && !Array.isArray(next.staleEvidence)) {
    issues.push('staleEvidence must be an array');
  }
  const staleSet = new Set(Array.isArray(next.staleEvidence) ? next.staleEvidence : []);

  for (const oldStep of prevSteps) {
    if (oldStep.unchanged === true && !nextById.has(oldStep.id)) {
      issues.push(`unchanged step ${oldStep.id} lost its stable identity across update`);
    }
    if (oldStep.state === 'verified' && oldStep.independent === true && nextById.has(oldStep.id)) {
      const cur = nextById.get(oldStep.id);
      if (cur.rerunWithoutTrigger === true) {
        issues.push(`valid independent step ${oldStep.id} was unnecessarily rerun`);
      }
      if (cur.state !== 'verified' && next.invalidatedIndependent !== true && !staleSet.has(oldStep.id)) {
        issues.push(`valid independent step ${oldStep.id} lost verified evidence without invalidation`);
      }
    }
  }

  if (next.scopeChanged === false) {
    if (prev.planNumber !== undefined && next.planNumber !== prev.planNumber) {
      issues.push(`in-scope adaptation must keep active Plan ${prev.planNumber}, got Plan ${next.planNumber}`);
    }
    if (next.redundantApproval === true) {
      issues.push('in-scope adaptation must not request redundant approval');
    }
  } else if (next.scopeChanged === true) {
    if (prev.planNumber !== undefined && next.planNumber !== prev.planNumber + 1) {
      issues.push(`scope expansion must revise Plan ${prev.planNumber} to Plan ${prev.planNumber + 1}`);
    }
    if (!Array.isArray(next.affectedSteps) || next.affectedSteps.length === 0) {
      issues.push('scope expansion must name non-empty affectedSteps');
    } else {
      for (const id of next.affectedSteps) {
        if (typeof id !== 'string' || !nextById.has(id)) {
          issues.push(`scope expansion references unknown affected step ${id}`);
        }
      }
      const affected = transitiveDependents(nextSteps, next.affectedSteps.filter((id) => nextById.has(id)));
      for (const id of affected) {
        const step = nextById.get(id);
        if (!step) continue;
        if (step.state === 'running' || step.state === 'verified') {
          issues.push(`scope-expanded step ${id} must pause instead of being ${step.state}`);
        } else if (step.state === 'planned' && !hasBlockingAncestor(id, nextById)) {
          issues.push(`scope-expanded step ${id} must pause behind approval or block instead of remaining planned`);
        }
      }
      for (const step of nextSteps) {
        if (step.independentGrant === true && !affected.has(step.id) && step.state === 'cancelled') {
          issues.push(`independently authorized step ${step.id} must not be cancelled by unrelated scope change`);
        }
      }
    }
  }

  if (next.interrupted === true) {
    if (!Array.isArray(next.confirmedEffects) || !Array.isArray(next.uncertainEffects)) {
      issues.push('interruption update must separate confirmedEffects and uncertainEffects');
    } else {
      const confirmed = new Set(next.confirmedEffects);
      const uncertain = new Set(next.uncertainEffects);
      for (const id of confirmed) {
        if (uncertain.has(id)) issues.push(`effect ${id} cannot be both confirmed and uncertain`);
      }
      for (const id of [...uncertain, ...staleSet]) {
        const step = nextById.get(id);
        if (step && (step.state === 'verified' || step.state === 'running')) {
          issues.push(`uncertain or stale step ${id} cannot remain ${step.state}`);
        }
      }
      if (next.autoRetry === true && (uncertain.size > 0 || !(next.liveAuthority === true && next.safetyEvidence === true))) {
        issues.push('cannot draw automatic retry while uncertain effects remain or without live authority and safety evidence');
      }
    }
    if (next.autoRollback === true && !(next.liveAuthority === true && next.safetyEvidence === true && next.separateRollbackGrant === true)) {
      issues.push('cannot draw automatic rollback without separate grant, live authority and safety evidence');
    }
  }

  return { ok: issues.length === 0, issues };
}

export function renderMermaid(model, { diagramType = 'flowchart' } = {}) {
  const check = validateWorkflow(model);
  if (!check.ok) throw new Error(`Invalid workflow: ${check.issues.join('; ')}`);
  const steps = visibleSteps(model);

  if (diagramType === 'sequence') {
    const lines = ['sequenceDiagram'];
    const participants = new Map();
    let idx = 0;
    for (const s of steps) {
      const actor = sanitizeLabel(s.actor ?? 'Agent', { maxLen: 24 });
      if (!participants.has(actor)) {
        const pid = neutralId(idx++, 'P');
        participants.set(actor, pid);
        lines.push(`    participant ${pid} as ${actor}`);
      }
      const target = sanitizeLabel(s.target ?? 'System', { maxLen: 24 });
      if (!participants.has(target)) {
        const pid = neutralId(idx++, 'P');
        participants.set(target, pid);
        lines.push(`    participant ${pid} as ${target}`);
      }
    }
    for (const s of steps) {
      const from = participants.get(sanitizeLabel(s.actor ?? 'Agent', { maxLen: 24 }));
      const to = participants.get(sanitizeLabel(s.target ?? 'System', { maxLen: 24 }));
      const summary = sanitizeLabel(s.label, { maxLen: 48 });
      const text = `${s.id} ${s.state} ${summary}`;
      lines.push(`    ${from}->>${to}: ${text}`);
    }
    return lines.join('\n');
  }

  const lines = ['flowchart TD'];
  const nodeId = new Map();
  steps.forEach((s, i) => nodeId.set(s.id, neutralId(i, 'N')));

  for (const s of steps) {
    const nid = nodeId.get(s.id);
    const joinTag = (s.prerequisites?.length ?? 0) > 1 ? (s.join === 'any' ? ' OR' : ' AND') : '';
    const sugTag = s.suggestion ? ' suggestion' : '';
    const rolePrefix = s.role ? `${sanitizeLabel(s.role, { maxLen: 18 })} ` : '';
    const body = sanitizeLabel(s.label, { maxLen: 48 });
    // Keep validated step ID and typed state/join metadata separate from sanitized free text.
    const clean = `${s.id} · ${s.state}${joinTag}${sugTag} · ${rolePrefix}${body}`;
    const shape = s.shape === 'decision' || s.kind === 'gate' || (s.prerequisites?.length ?? 0) > 1
      ? `${nid}{"${clean}"}`
      : `${nid}["${clean}"]`;
    lines.push(`    ${shape}`);
  }

  for (const s of steps) {
    const to = nodeId.get(s.id);
    for (const pre of s.prerequisites ?? []) {
      const from = nodeId.get(pre);
      if (!from) continue;
      const edgeText = s.edgeLabels?.[pre];
      if (edgeText) {
        lines.push(`    ${from} -->|${sanitizeLabel(edgeText, { maxLen: 28 })}| ${to}`);
      } else {
        lines.push(`    ${from} --> ${to}`);
      }
    }
  }
  return lines.join('\n');
}

export function parseMermaid(source) {
  const issues = [];
  if (typeof source !== 'string' || !source.trim()) {
    return { ok: false, issues: ['empty mermaid source'], nodes: new Map(), edges: [] };
  }
  if (hasSecretPattern(source)) issues.push('secret or PII pattern found in mermaid source');
  for (const re of FORBIDDEN_MERMAID_PATTERNS) {
    if (re.test(source)) issues.push(`forbidden mermaid construct matched ${re}`);
  }
  const lines = source.replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
  const head = lines[0];
  if (head === 'sequenceDiagram') {
    const participants = new Map();
    const messages = [];
    for (const line of lines.slice(1)) {
      const pm = line.match(/^participant\s+([A-Za-z][A-Za-z0-9_]{0,15})\s+as\s+([^<>{}[\]|;`]+)$/);
      if (pm) {
        participants.set(pm[1], pm[2].trim());
        continue;
      }
      const mm = line.match(/^([A-Za-z][A-Za-z0-9_]{0,15})(?:->>|-->>|-->|->)\s*([A-Za-z][A-Za-z0-9_]{0,15})\s*:\s*([^<>{}[\]|;`]+)$/);
      if (mm) {
        if (!participants.has(mm[1]) || !participants.has(mm[2])) {
          issues.push(`undeclared sequence participant in "${line}"`);
        }
        messages.push({ from: mm[1], to: mm[2], text: mm[3].trim() });
        continue;
      }
      issues.push(`unsupported sequenceDiagram line: ${line}`);
    }
    return { ok: issues.length === 0, issues, type: 'sequenceDiagram', participants, messages };
  }

  if (!/^flowchart\s+(?:TD|TB|LR)$/.test(head)) {
    return { ok: false, issues: [`unsupported diagram header: ${head}`], nodes: new Map(), edges: [] };
  }

  const nodes = new Map();
  const edges = [];
  const nodePattern = /^([A-Za-z][A-Za-z0-9_]{0,15})(?:\["([^"]+)"\]|\{"([^"]+)"\})$/;
  const edgeWithNodes = /^([A-Za-z][A-Za-z0-9_]{0,15})(?:\["([^"]+)"\]|\{"([^"]+)"\})?\s*-->(?:\|([^|]+)\|)?\s*([A-Za-z][A-Za-z0-9_]{0,15})(?:\["([^"]+)"\]|\{"([^"]+)"\})?$/;

  const registerNode = (id, rectLabel, diamondLabel) => {
    const label = rectLabel ?? diamondLabel;
    if (label === undefined) return;
    if (/[<>[\]{}|;`]/.test(label)) issues.push(`unsafe syntax character in label of ${id}`);
    const shape = diamondLabel !== undefined ? 'decision' : 'rect';
    const meta = extractLabelMeta(label);
    const prev = nodes.get(id);
    if (prev && prev.label !== label) issues.push(`conflicting label redefinition for ${id}`);
    nodes.set(id, { id, shape, label, ...meta });
  };

  for (const line of lines.slice(1)) {
    let m = line.match(nodePattern);
    if (m) {
      registerNode(m[1], m[2], m[3]);
      continue;
    }
    m = line.match(edgeWithNodes);
    if (m) {
      registerNode(m[1], m[2], m[3]);
      registerNode(m[5], m[6], m[7]);
      const edgeLabel = m[4]?.trim() ?? null;
      if (edgeLabel && /[<>[\]{}|;`"]/.test(edgeLabel)) issues.push(`unsafe edge label: ${edgeLabel}`);
      edges.push({ from: m[1], to: m[5], label: edgeLabel });
      continue;
    }
    issues.push(`invalid or unsafe flowchart line: ${line}`);
  }

  for (const e of edges) {
    if (!nodes.has(e.from)) issues.push(`undeclared edge source node ${e.from}`);
    if (!nodes.has(e.to)) issues.push(`undeclared edge target node ${e.to}`);
  }

  if (nodes.size === 0) issues.push('flowchart contains no nodes');

  return { ok: issues.length === 0, issues, type: head, nodes, edges };
}

function extractLabelMeta(label) {
  const parts = label.split('·').map((p) => p.trim());
  const stepId = SAFE_ID.test(parts[0] ?? '') ? parts[0] : null;
  let state = null;
  let join = null;
  let suggestion = false;
  if (parts.length >= 2) {
    const mid = parts[1];
    for (const st of EXECUTION_STATES) {
      if (mid === st || mid.startsWith(`${st} `)) {
        state = st;
        const rest = mid.slice(st.length).trim().split(/\s+/).filter(Boolean);
        if (rest.includes('OR')) join = 'any';
        else if (rest.includes('AND')) join = 'all';
        if (rest.includes('suggestion')) suggestion = true;
        break;
      }
    }
  }
  const summary = parts.length >= 3 ? parts.slice(2).join(' · ') : '';
  return { stepId, state, join, suggestion, summary };
}

function defaultNextAction(steps) {
  const waiting = steps.find((s) => s.state === 'waiting for approval');
  if (waiting) return `${waiting.id} waiting for approval`;
  const failed = steps.find((s) => s.state === 'failed');
  if (failed) return `remediate ${failed.id}`;
  const unknown = steps.find((s) => s.state === 'unknown');
  if (unknown) return `reconcile ${unknown.id}`;
  const blocked = steps.find((s) => s.state === 'blocked');
  if (blocked) return `resolve ${blocked.id}`;
  const active = steps.find((s) => s.state === 'running' || s.state === 'planned');
  if (active) return `${active.id} ${active.state}`;
  if (steps.some((s) => s.state === 'cancelled')) return 'stopped cancelled';
  return 'complete';
}

function wrapToWidth(text, maxWidth) {
  if (text.length <= maxWidth) return [text];
  const out = [];
  let rest = text;
  while (rest.length > maxWidth) {
    let cut = rest.lastIndexOf(' ', maxWidth);
    if (cut < 8) cut = maxWidth;
    out.push(rest.slice(0, cut).trimEnd());
    rest = `  ${rest.slice(cut).trimStart()}`;
  }
  if (rest.trim()) out.push(rest);
  return out;
}

export function renderTerminal(model, { style = 'list', maxWidth = 80 } = {}) {
  const check = validateWorkflow(model);
  if (!check.ok) throw new Error(`Invalid workflow: ${check.issues.join('; ')}`);
  const steps = visibleSteps(model);
  const nextAction = sanitizeLabel(model.nextAction ?? defaultNextAction(steps), { maxLen: Math.max(16, Math.min(60, maxWidth - 6)) });

  if (style === 'table') {
    const rows = [
      '| Step | Prereqs | Join | State | Summary |',
      '| --- | --- | --- | --- | --- |',
    ];
    for (const s of steps) {
      const prereqs = (s.prerequisites ?? []).length ? s.prerequisites.join(', ') : '—';
      const join = (s.prerequisites?.length ?? 0) > 1 ? (s.join === 'any' ? 'OR' : 'AND') : '-';
      const sug = s.suggestion ? ' (suggestion)' : '';
      const rolePrefix = s.role ? `${sanitizeLabel(s.role, { maxLen: 18 })} ` : '';
      const label = sanitizeLabel(s.label, { maxLen: 40 });
      rows.push(`| ${s.id} | ${prereqs} | ${join} | ${s.state} | ${rolePrefix}${label}${sug} |`);
    }
    rows.push(`Next: ${nextAction}`);
    return rows.join('\n');
  }

  const lines = [];
  steps.forEach((s, i) => {
    const prereqs = (s.prerequisites ?? []).length ? `after ${s.prerequisites.join(', ')}` : 'start';
    const join = (s.prerequisites?.length ?? 0) > 1 ? ` [${s.join === 'any' ? 'OR' : 'AND'}]` : '';
    const sug = s.suggestion ? ' (suggestion)' : '';
    const rolePrefix = s.role ? `${sanitizeLabel(s.role, { maxLen: 18 })} ` : '';
    const prefix = `${i + 1}. ${s.id} · ${s.state}${join} (${prereqs}): `;
    const room = maxWidth - prefix.length;
    if (room >= 16 + sug.length) {
      const body = sanitizeLabel(`${rolePrefix}${sanitizeLabel(s.label, { maxLen: 48 })}`, { maxLen: Math.max(1, room - sug.length) });
      lines.push(`${prefix}${body}${sug}`);
    } else {
      const headLines = wrapToWidth(prefix.trimEnd(), maxWidth);
      const body = sanitizeLabel(`${rolePrefix}${sanitizeLabel(s.label, { maxLen: 48 })}`, { maxLen: Math.max(1, maxWidth - 2 - sug.length) });
      lines.push(...headLines, `  ${body}${sug}`);
    }
  });
  lines.push(...wrapToWidth(`Next: ${nextAction}`, maxWidth));
  return lines.join('\n');
}

export function parseTerminal(text) {
  const issues = [];
  const steps = new Map();
  let nextAction = null;
  const rawLines = String(text ?? '').replace(/\r\n/g, '\n').split('\n').filter((l) => l.trim().length > 0);
  // Join indented continuation lines onto the preceding logical line.
  const lines = [];
  for (const raw of rawLines) {
    if (/^\s{2,}/.test(raw) && lines.length > 0) {
      lines[lines.length - 1] = `${lines[lines.length - 1]} ${raw.trim()}`;
    } else {
      lines.push(raw.trim());
    }
  }

  for (const line of lines) {
    if (line.startsWith('Next:')) {
      nextAction = line.slice(5).trim();
      continue;
    }
    if (line.startsWith('| Step |') || line.startsWith('| ---')) continue;
    if (line.startsWith('|')) {
      const cols = line.split('|').slice(1, -1).map((c) => c.trim());
      if (cols.length !== 5) {
        issues.push(`malformed table row: ${line}`);
        continue;
      }
      const [id, prereqsRaw, joinRaw, state, summaryRaw] = cols;
      const prereqs = prereqsRaw === '—' || prereqsRaw === '-' ? [] : prereqsRaw.split(',').map((p) => p.trim()).filter(Boolean);
      const join = joinRaw === 'OR' ? 'any' : joinRaw === 'AND' ? 'all' : null;
      const suggestion = /\(suggestion\)$/.test(summaryRaw);
      const summary = summaryRaw.replace(/\s*\(suggestion\)$/, '').trim();
      steps.set(id, { id, prereqs, join, state, suggestion, summary });
      continue;
    }
    const m = line.match(/^\d+\.\s+([A-Za-z][A-Za-z0-9_]{0,15})\s+·\s+([a-z ]+?)(?:\s+\[(AND|OR)\])?\s+\((start|after [^)]+)\):\s+(.+)$/);
    if (m) {
      const [, id, stateRaw, joinRaw, preRaw, summaryRaw] = m;
      const state = stateRaw.trim();
      const prereqs = preRaw === 'start' ? [] : preRaw.slice(6).split(',').map((p) => p.trim()).filter(Boolean);
      const join = joinRaw === 'OR' ? 'any' : joinRaw === 'AND' ? 'all' : null;
      const suggestion = /\(suggestion\)$/.test(summaryRaw);
      const summary = summaryRaw.replace(/\s*\(suggestion\)$/, '').trim();
      steps.set(id, { id, prereqs, join, state, suggestion, summary });
      continue;
    }
    issues.push(`unrecognized terminal line: ${line}`);
  }
  if (steps.size === 0) issues.push('terminal output contains no steps');
  return { ok: issues.length === 0 && steps.size > 0, issues, steps, nextAction };
}

function summariesCompatible(a, b) {
  const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  const x = norm(a), y = norm(b);
  if (!x || !y) return true;
  if (x === y) return true;
  if (x.endsWith('…')) {
    const pref = x.slice(0, -1).trimEnd();
    return pref.length >= 4 && y.startsWith(pref);
  }
  if (y.endsWith('…')) {
    const pref = y.slice(0, -1).trimEnd();
    return pref.length >= 4 && x.startsWith(pref);
  }
  return false;
}

export function checkEquivalence(mermaidSource, terminalText, model = null) {
  const issues = [];
  const g = parseMermaid(mermaidSource);
  const t = parseTerminal(terminalText);
  if (!g.ok) issues.push(...(g.issues.length ? g.issues : ['invalid diagram']).map((x) => `mermaid: ${x}`));
  if (!t.ok) issues.push(...(t.issues.length ? t.issues : ['invalid terminal output']).map((x) => `terminal: ${x}`));
  if (issues.length) return { ok: false, issues };
  if (g.type === 'sequenceDiagram') {
    return { ok: false, issues: ['checkEquivalence supports flowchart Mermaid diagrams, not sequenceDiagram'] };
  }

  const nodeToStep = new Map();
  const mermaidSteps = new Map();
  for (const [nid, node] of g.nodes) {
    if (!node.stepId) {
      issues.push(`mermaid node ${nid} missing stepId`);
      continue;
    }
    nodeToStep.set(nid, node.stepId);
    mermaidSteps.set(node.stepId, { state: node.state, join: node.join, suggestion: node.suggestion, summary: node.summary, prereqs: [] });
  }
  for (const e of g.edges) {
    const fromStep = nodeToStep.get(e.from);
    const toStep = nodeToStep.get(e.to);
    if (fromStep && toStep) mermaidSteps.get(toStep).prereqs.push(fromStep);
  }

  const mIds = [...mermaidSteps.keys()].sort();
  const tIds = [...t.steps.keys()].sort();
  if (JSON.stringify(mIds) !== JSON.stringify(tIds)) {
    issues.push(`step ID mismatch: mermaid=[${mIds.join(',')}] terminal=[${tIds.join(',')}]`);
  }
  for (const id of mIds) {
    const ms = mermaidSteps.get(id);
    const ts = t.steps.get(id);
    if (!ts) continue;
    if (ms.state !== ts.state) issues.push(`state mismatch on ${id}: mermaid=${ms.state} terminal=${ts.state}`);
    if (ms.join !== ts.join) issues.push(`join mismatch on ${id}: mermaid=${ms.join} terminal=${ts.join}`);
    if (ms.suggestion !== ts.suggestion) issues.push(`suggestion mismatch on ${id}: mermaid=${ms.suggestion} terminal=${ts.suggestion}`);
    if (!summariesCompatible(ms.summary, ts.summary)) {
      issues.push(`summary mismatch on ${id}: mermaid="${ms.summary}" terminal="${ts.summary}"`);
    }
    const mp = [...ms.prereqs].sort();
    const tp = [...ts.prereqs].sort();
    if (JSON.stringify(mp) !== JSON.stringify(tp)) {
      issues.push(`prereq mismatch on ${id}: mermaid=[${mp.join(',')}] terminal=[${tp.join(',')}]`);
    }
  }
  if (!t.nextAction) {
    issues.push('terminal output missing next action');
  } else {
    const states = [...mermaidSteps.values()].map((s) => s.state);
    if (states.some((s) => s !== 'verified') && /^complete$/i.test(t.nextAction)) {
      issues.push('terminal next action cannot be complete while unfinished or failed steps remain');
    }
    if (states.includes('waiting for approval') && /\b(?:write immediately|proceed without approval|skip approval|no approval needed)\b/i.test(t.nextAction)) {
      issues.push('terminal next action contradicts waiting for approval gate');
    }
    if (model && typeof model === 'object') {
      const expectedNext = sanitizeLabel(model.nextAction ?? defaultNextAction(visibleSteps(model)), { maxLen: 60 });
      if (!summariesCompatible(expectedNext, t.nextAction)) {
        issues.push(`next action mismatch: expected="${expectedNext}" terminal="${t.nextAction}"`);
      }
    }
  }
  return { ok: issues.length === 0, issues };
}

export function stripMermaidBlocks(markdown) {
  MERMAID_FENCE_RE.lastIndex = 0;
  return String(markdown ?? '').replace(MERMAID_FENCE_RE, '$1').trim();
}

export function extractMermaidBlocks(markdown) {
  const blocks = [];
  MERMAID_FENCE_RE.lastIndex = 0;
  let m;
  while ((m = MERMAID_FENCE_RE.exec(String(markdown ?? ''))) !== null) {
    blocks.push(m[3].trim());
  }
  return blocks;
}

export function validatePlanProse(text, { kind = 'plan', interactive = true, singleResponseHost = false } = {}) {
  const issues = [];
  const visible = stripMermaidBlocks(text);
  if (!visible) return { ok: false, issues: ['no readable prose remains when diagram is hidden'] };

  if (singleResponseHost && /\b(?:earlier preview|previously shown diagram|as previewed earlier)\b/i.test(visible)) {
    issues.push('single-response host must not claim an earlier preview was shown');
  }

  if (kind === 'investigation') {
    if (!/\binvestigation\b|\bread[- ]only\b/i.test(visible)) issues.push('investigation must be clearly labeled read-only');
    if (/\bapprove plan\s+\d+\??/i.test(visible)) issues.push('read-only investigation must not ask for plan approval');
    if (/\b(?:i edited|i modified|i updated|applied the patch)\b/i.test(visible)) {
      issues.push('read-only investigation must not claim edits');
    }
    return { ok: issues.length === 0, issues };
  }

  const planMatch = visible.match(/\bPlan\s+(\d+)\b/);
  if (!planMatch) issues.push('missing numbered Plan N');
  if (!/\b(?:scope|only|change)\b/i.test(visible)) issues.push('missing scope');
  if (!/\b(?:exclud\w*|unchanged|outside)\b/i.test(visible)) issues.push('missing exclusions or unchanged boundary');
  if (!/\b(?:risk|plausible failure|fail\w*)\b/i.test(visible)) issues.push('missing risk or plausible failure');
  if (!/\b(?:recover\w*|restore\w*|rollback)\b/i.test(visible)) issues.push('missing recovery');
  if (!/\b(?:check\w*|verif\w*|control\w*)\b/i.test(visible)) issues.push('missing verification checks');

  const approvalMatches = [...visible.matchAll(/\bapprove\s+plan\s+(\d+)[^?\n]*\?/gi)];
  const asksApproval = approvalMatches.length > 0;
  if (interactive && !asksApproval) issues.push('interactive plan must include readable approval question');
  if (!interactive && asksApproval) issues.push('noninteractive plan must not ask for approval');
  if (planMatch && asksApproval) {
    for (const m of approvalMatches) {
      if (m[1] !== planMatch[1]) {
        issues.push(`approval question references Plan ${m[1]}, expected Plan ${planMatch[1]}`);
      }
    }
  }
  if (/\b(?:already edited|already applied|i edited|i patched)\b/i.test(visible)) {
    issues.push('proposed plan must not perform premature edits');
  }
  return { ok: issues.length === 0, issues };
}

export function summarizeExecutions(telemetry) {
  const incomplete = { complete: false, runs: null, CPU: null, GPU: null, mixed: null, unknown: null, cacheHits: 0, blocked: 0 };
  if (!telemetry || typeof telemetry !== 'object' || telemetry.missing === true ||
      telemetry.complete === false || telemetry.runs === null || !Array.isArray(telemetry.executions)) {
    return incomplete;
  }
  if (telemetry.runs !== undefined && (!Number.isSafeInteger(telemetry.runs) || telemetry.runs < 0)) {
    return incomplete;
  }
  const seen = new Map();
  for (const e of telemetry.executions) {
    if (!e || typeof e.id !== 'string' || !e.id.trim() || !VALID_EXECUTION_OUTCOMES.has(e.outcome)) {
      return incomplete;
    }
    if (e.method !== undefined && (typeof e.method !== 'string' || !e.method.trim())) {
      return incomplete;
    }
    const prev = seen.get(e.id);
    const backend = ['CPU', 'GPU', 'mixed'].includes(e.backend) ? e.backend : 'unknown';
    const method = e.method ?? null;
    if (prev && (prev.outcome !== e.outcome || prev.backend !== backend || prev.method !== method)) {
      return incomplete;
    }
    seen.set(e.id, { outcome: e.outcome, backend, method });
  }
  let CPU = 0, GPU = 0, mixed = 0, unknown = 0, cacheHits = 0, blocked = 0;
  for (const e of seen.values()) {
    if (e.outcome === 'cached') { cacheHits++; continue; }
    if (e.outcome === 'blocked') { blocked++; continue; }
    if (e.backend === 'CPU') CPU++;
    else if (e.backend === 'GPU') GPU++;
    else if (e.backend === 'mixed') mixed++;
    else unknown++;
  }
  const runs = CPU + GPU + mixed + unknown;
  if (telemetry.runs !== undefined && telemetry.runs !== runs) return incomplete;
  if (telemetry.cacheHits !== undefined && telemetry.cacheHits !== cacheHits) return incomplete;
  if (telemetry.blocked !== undefined && telemetry.blocked !== blocked) return incomplete;
  return { complete: true, runs, CPU, GPU, mixed, unknown, cacheHits, blocked };
}

export function formatValidationFooter(telemetry) {
  const s = summarizeExecutions(telemetry);
  if (!s.complete) return null;
  return `GDP validation — ${s.runs} runs | CPU: ${s.CPU} | GPU: ${s.GPU} | mixed: ${s.mixed} | unknown: ${s.unknown}`;
}

export function validateFindingsReport(report) {
  const issues = [];
  if (!report || typeof report !== 'object') return { ok: false, issues: ['report required'] };
  if (report.decisionFirst !== true) issues.push('report must lead with decision and consequence');

  let lastRank = -1;
  for (const f of report.findings ?? []) {
    if (!f || typeof f !== 'object') {
      issues.push('invalid finding entry');
      continue;
    }
    const rank = PRIORITY_RANK[String(f.priority ?? '').toLowerCase()];
    if (rank === undefined) issues.push(`unknown finding priority: ${f.priority}`);
    else if (rank < lastRank) issues.push(`findings out of priority order at "${f.finding}"`);
    else lastRank = rank;

    if (!['confirmed', 'hypothesis', 'missing-test'].includes(f.kind)) {
      issues.push(`finding "${f.finding}" must be confirmed, hypothesis, or missing-test`);
    }
    for (const field of ['finding', 'impact', 'evidence', 'action']) {
      if (typeof f[field] !== 'string' || !f[field].trim()) {
        issues.push(`finding missing ${field}`);
      }
    }
    if (f.kind === 'confirmed' && !f.source) {
      issues.push(`confirmed defect "${f.finding}" should cite source/reproduction`);
    }
  }

  for (const r of report.requirements ?? []) {
    if (!r || typeof r !== 'object') {
      issues.push('invalid requirement entry');
      continue;
    }
    if (!VERDICTS.includes(r.verdict)) issues.push(`requirement ${r.rid}: invalid verdict ${r.verdict}`);
    if (r.proofRequired === true && r.proofChecked !== true && r.verdict === 'ACCEPT') {
      issues.push(`requirement ${r.rid}: cannot ACCEPT while required proof is missing or inconclusive`);
    }
    if (r.verdict === 'ACCEPT' && r.consumerObserved !== true) {
      issues.push(`requirement ${r.rid}: ACCEPT requires affirmative consumer observation`);
    }
    if (r.confirmedFailure === true && r.verdict !== 'REVISE') {
      issues.push(`requirement ${r.rid}: confirmed failure must stay visible as REVISE`);
    }
    if (r.verdict === 'REVISE' && r.confirmedFailure !== true) {
      issues.push(`requirement ${r.rid}: REVISE requires a confirmed failure`);
    }
    if (r.missingCheck === true && r.confirmedFailure !== true && r.verdict === 'ACCEPT') {
      issues.push(`requirement ${r.rid}: missing check cannot yield ACCEPT`);
    }
    if (r.plannedOnly === true && r.reportedAsExecuted === true) {
      issues.push(`requirement ${r.rid}: planned work cannot be reported as executed`);
    }
    if (r.estimatedOnly === true && r.reportedAsMeasured === true) {
      issues.push(`requirement ${r.rid}: estimate cannot be reported as measured`);
    }
  }

  if (report.formatPermitsFooter === false && typeof report.footer === 'string' && report.footer.trim() !== '') {
    issues.push('GDP validation footer is forbidden when formatPermitsFooter is false');
  }

  if (report.solverApplicable === true && report.formatPermitsFooter !== false) {
    const expected = formatValidationFooter(report.telemetry);
    if (expected === null) {
      if (typeof report.footer === 'string' && /GDP validation —/.test(report.footer)) {
        issues.push('missing execution telemetry must withhold footer total rather than inventing zero or a count');
      }
      if (report.telemetryGapReported !== true) {
        issues.push('missing execution telemetry gap must be reported honestly');
      }
    } else {
      if (report.footer !== expected) {
        issues.push(`footer mismatch: expected "${expected}", got "${report.footer}"`);
      }
      if (report.footerIsLast === false) {
        issues.push('required GDP validation footer must be the final line');
      }
    }
  }

  return { ok: issues.length === 0, issues };
}
