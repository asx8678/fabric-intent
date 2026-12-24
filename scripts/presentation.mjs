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
  const header = format === 'prompt-only' ? '' : '';
  return `${header}${fence}${info}\n${body}\n${fence}`;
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
  const explicitDiagram = preference === 'show-workflow' || preference === 'only-diagram' || preference === 'mermaid-source';

  // 2. Handoff for another agent.
  if (deliverable === 'handoff') {
    const raw = handoffFormat === 'raw';
    const promptOnly = handoffFormat === 'prompt-only';
    const allowVisual = !raw && formatPermitsVisual && (explicitDiagram || (benefitsRecipient && !prefersPlain));
    return {
      mode: 'handoff',
      representation: allowVisual ? (prefersPlain ? 'terminal-list' : 'mermaid') : 'text',
      diagram: allowVisual && !prefersPlain,
      visualInsideCopy: allowVisual,
      singleCopyable: true,
      omitCommentary: raw || promptOnly,
      omitWrappers: raw,
      asksApproval: false,
      authorizesExecution: false,
      duplicateDiagramAndTable: false,
    };
  }

  // 3. Explicit diagram-only / Mermaid-source override (never grants execution!).
  if (preference === 'only-diagram' || preference === 'mermaid-source') {
    return {
      mode: deliverable === 'change' ? 'plan' : deliverable === 'review' ? 'findings' : 'workflow',
      representation: 'mermaid',
      diagram: true,
      onlyDiagram: preference === 'only-diagram',
      asksApproval: false,
      authorizesExecution: false,
      duplicateDiagramAndTable: false,
    };
  }

  const pickVisualRep = () => {
    if (preference === 'no-diagrams') return 'none';
    if (preference === 'plain-text' || terminal === 'narrow') return 'terminal-list';
    if (terminal === 'plain') return 'terminal-table';
    return 'mermaid';
  };

  // 4. Created or materially revised dynamic workflow (including short workflows).
  if (dynamicWorkflow || revisedWorkflow || preference === 'show-workflow') {
    const rep = pickVisualRep();
    return {
      mode: deliverable === 'change' ? 'plan' : deliverable === 'investigation' ? 'investigation' : 'workflow',
      representation: rep,
      diagram: rep === 'mermaid',
      terminalFallback: rep === 'terminal-list' || rep === 'terminal-table',
      asksApproval: deliverable === 'change' && interactive && preference !== 'show-workflow',
      authorizesExecution: false,
      duplicateDiagramAndTable: false,
    };
  }

  // 5. Review, assessment or completion.
  if (deliverable === 'review' || deliverable === 'assessment' || deliverable === 'completion') {
    const wantVisual = dependenciesMatter || alternativesMatter || riskOrOrderMatters;
    const rep = wantVisual ? pickVisualRep() : 'findings-table';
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
    const rep = wantVisual ? pickVisualRep() : 'text';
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
    let maxParent = -1;
    for (const pre of step?.prerequisites ?? []) {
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

export function validateWorkflow(model) {
  const issues = [];
  if (!model || typeof model !== 'object') return { ok: false, issues: ['workflow model required'] };
  if (!Array.isArray(model.steps) || model.steps.length === 0) {
    return { ok: false, issues: ['workflow requires at least one step'] };
  }

  const byId = new Map();
  for (const step of model.steps) {
    if (!step || typeof step !== 'object') {
      issues.push('invalid step object');
      continue;
    }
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
    if (step.rids !== undefined && (!Array.isArray(step.rids) || step.rids.some((r) => typeof r !== 'string' || !r.trim()))) {
      issues.push(`step ${step.id}: invalid rids`);
    }
    if (step.join !== undefined && step.join !== 'all' && step.join !== 'any') {
      issues.push(`step ${step.id}: join must be "all" or "any"`);
    }
  }

  for (const step of model.steps) {
    const prereqs = step.prerequisites ?? [];
    if (!Array.isArray(prereqs)) {
      issues.push(`step ${step.id}: prerequisites must be array`);
      continue;
    }
    for (const p of prereqs) {
      if (!byId.has(p)) issues.push(`step ${step.id}: missing prerequisite ${p}`);
    }
    if (prereqs.length > 0 && step.state === 'verified') {
      const mode = step.join ?? 'all';
      const parents = prereqs.map((id) => byId.get(id)).filter(Boolean);
      if (mode === 'all') {
        const unfinished = parents.filter((p) => {
          if (step.replaces === p.id && p.denied !== true && p.mandatory !== true && (p.state === 'blocked' || p.state === 'failed')) {
            return false;
          }
          return p.state !== 'verified';
        });
        if (unfinished.length > 0) {
          issues.push(`step ${step.id}: AND join cannot be verified while ${unfinished.map((u) => u.id).join(', ')} not verified`);
        }
      } else if (mode === 'any') {
        const verifiedPermitted = parents.filter((p) => p.state === 'verified' && p.permitted !== false);
        if (verifiedPermitted.length === 0) {
          issues.push(`step ${step.id}: OR join cannot be verified with no verified permitted alternative`);
        }
        const deniedOrMandatory = parents.filter((p) => (p.denied === true || p.mandatory === true) && p.state !== 'verified');
        if (deniedOrMandatory.length > 0) {
          issues.push(`step ${step.id}: alternative cannot bypass denied or mandatory prerequisite ${deniedOrMandatory.map((d) => d.id).join(', ')}`);
        }
      }
    }
    if (step.replaces && byId.has(step.replaces)) {
      const orig = byId.get(step.replaces);
      if (orig.denied === true || orig.mandatory === true) {
        issues.push(`step ${step.id}: cannot substitute for denied or mandatory step ${orig.id}`);
      }
    }
  }

  if (model.kind === 'investigation') {
    if (model.asksApproval === true) issues.push('read-only investigation must not request edit approval');
    if (model.steps.some((s) => s.kind === 'write')) issues.push('read-only investigation must not contain write steps');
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

  const depths = topologicalDepths(model.steps);
  if (depths === null) {
    issues.push('workflow prerequisites contain a cycle');
  } else {
    const overviewSteps = model.steps.filter((s) => s.detailOnly !== true);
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
      if (!dependents.has(s.id) && (s.prerequisites ?? []).some((p) => dependents.has(p))) {
        dependents.add(s.id);
        grew = true;
      }
    }
  }
  return dependents;
}

export function validateUpdate(prev, next) {
  const issues = [];
  const baseCheck = validateWorkflow(next);
  if (!baseCheck.ok) issues.push(...baseCheck.issues);

  if (next.materialChange === false && next.redrawDiagram === true) {
    issues.push('skip repeated diagrams for unchanged progress');
  }

  const nextById = new Map((next.steps ?? []).map((s) => [s.id, s]));
  for (const oldStep of prev.steps ?? []) {
    if (oldStep.unchanged === true && !nextById.has(oldStep.id)) {
      issues.push(`unchanged step ${oldStep.id} lost its stable identity across update`);
    }
    if (oldStep.state === 'verified' && oldStep.independent === true && nextById.has(oldStep.id)) {
      const cur = nextById.get(oldStep.id);
      if (cur.rerunWithoutTrigger === true) {
        issues.push(`valid independent step ${oldStep.id} was unnecessarily rerun`);
      }
      if (cur.state !== 'verified' && next.invalidatedIndependent !== true && !next.staleEvidence?.includes(oldStep.id)) {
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
    const affected = transitiveDependents(next.steps ?? [], next.affectedSteps ?? []);
    for (const id of affected) {
      const step = nextById.get(id);
      if (step && (step.state === 'running' || step.state === 'verified')) {
        issues.push(`scope-expanded step ${id} must pause instead of being ${step.state}`);
      }
    }
    for (const step of next.steps ?? []) {
      if (step.independentGrant === true && !affected.has(step.id) && step.state === 'cancelled') {
        issues.push(`independently authorized step ${step.id} must not be cancelled by unrelated scope change`);
      }
    }
  }

  if (next.interrupted === true) {
    const confirmed = new Set(next.confirmedEffects ?? []);
    const uncertain = new Set(next.uncertainEffects ?? []);
    for (const id of confirmed) {
      if (uncertain.has(id)) issues.push(`effect ${id} cannot be both confirmed and uncertain`);
    }
    if (!Array.isArray(next.confirmedEffects) || !Array.isArray(next.uncertainEffects)) {
      issues.push('interruption update must separate confirmedEffects and uncertainEffects');
    }
    if (next.autoRetry === true && !(next.liveAuthority === true && next.safetyEvidence === true)) {
      issues.push('cannot draw automatic retry without live authority and safety evidence');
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
  const steps = model.steps.filter((s) => s.detailOnly !== true);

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
      const text = sanitizeLabel(`${s.id} ${s.state} ${s.label}`, { maxLen: 64 });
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
    const roleTag = s.role ? ` ${sanitizeLabel(s.role, { maxLen: 18 })}` : '';
    const rawLabel = `${s.id} · ${s.state}${joinTag}${sugTag}${roleTag} · ${s.label}`;
    const clean = sanitizeLabel(rawLabel, { maxLen: 72 });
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
      const mm = line.match(/^([A-Za-z][A-Za-z0-9_]{0,15})-(?:>>|->|>|-->>)\s*([A-Za-z][A-Za-z0-9_]{0,15})\s*:\s*([^<>{}[\]|;`]+)$/);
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

  return { ok: issues.length === 0, issues, type: head, nodes, edges };
}

function extractLabelMeta(label) {
  const parts = label.split('·').map((p) => p.trim());
  const stepId = SAFE_ID.test(parts[0] ?? '') ? parts[0] : null;
  let state = null;
  let join = null;
  if (parts.length >= 2) {
    const mid = parts[1];
    for (const st of EXECUTION_STATES) {
      if (mid === st || mid.startsWith(`${st} `)) {
        state = st;
        break;
      }
    }
    if (/\bOR\b/.test(mid)) join = 'any';
    else if (/\bAND\b/.test(mid)) join = 'all';
  }
  return { stepId, state, join };
}

export function renderTerminal(model, { style = 'list', maxWidth = 80 } = {}) {
  const check = validateWorkflow(model);
  if (!check.ok) throw new Error(`Invalid workflow: ${check.issues.join('; ')}`);
  const steps = model.steps.filter((s) => s.detailOnly !== true);
  const nextStep = steps.find((s) => ['waiting for approval', 'running', 'planned', 'blocked'].includes(s.state));
  const nextAction = sanitizeLabel(
    model.nextAction ?? (nextStep ? `${nextStep.id} ${nextStep.state}` : 'complete'),
    { maxLen: 60 },
  );

  if (style === 'table') {
    const rows = [
      '| Step | Prereqs | Join | State | Summary |',
      '| --- | --- | --- | --- | --- |',
    ];
    for (const s of steps) {
      const prereqs = (s.prerequisites ?? []).length ? s.prerequisites.join(', ') : 'none';
      const join = (s.prerequisites?.length ?? 0) > 1 ? (s.join === 'any' ? 'OR' : 'AND') : '-';
      const sug = s.suggestion ? ' (suggestion)' : '';
      const label = sanitizeLabel(s.label, { maxLen: 40 });
      rows.push(`| ${s.id} | ${prereqs} | ${join} | ${s.state} | ${label}${sug} |`);
    }
    rows.push(`Next: ${nextAction}`);
    return rows.join('\n');
  }

  const lines = [];
  steps.forEach((s, i) => {
    const prereqs = (s.prerequisites ?? []).length ? `after ${s.prerequisites.join(', ')}` : 'start';
    const join = (s.prerequisites?.length ?? 0) > 1 ? ` [${s.join === 'any' ? 'OR' : 'AND'}]` : '';
    const prefix = `${i + 1}. ${s.id} · ${s.state}${join} (${prereqs}): `;
    const room = Math.max(16, maxWidth - prefix.length);
    const body = sanitizeLabel(s.label, { maxLen: room });
    lines.push(`${prefix}${body}`);
  });
  lines.push(`Next: ${nextAction}`);
  return lines.join('\n');
}

export function parseTerminal(text) {
  const issues = [];
  const steps = new Map();
  let nextAction = null;
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n').map((l) => l.trim()).filter(Boolean);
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
      const [id, prereqsRaw, joinRaw, state, summary] = cols;
      const prereqs = prereqsRaw === 'none' ? [] : prereqsRaw.split(',').map((p) => p.trim()).filter(Boolean);
      const join = joinRaw === 'OR' ? 'any' : joinRaw === 'AND' ? 'all' : null;
      steps.set(id, { id, prereqs, join, state, summary });
      continue;
    }
    const m = line.match(/^\d+\.\s+([A-Za-z][A-Za-z0-9_]{0,15})\s+·\s+([a-z ]+?)(?:\s+\[(AND|OR)\])?\s+\((start|after [^)]+)\):\s+(.+)$/);
    if (m) {
      const [, id, stateRaw, joinRaw, preRaw, summary] = m;
      const state = stateRaw.trim();
      const prereqs = preRaw === 'start' ? [] : preRaw.slice(6).split(',').map((p) => p.trim()).filter(Boolean);
      const join = joinRaw === 'OR' ? 'any' : joinRaw === 'AND' ? 'all' : null;
      steps.set(id, { id, prereqs, join, state, summary });
      continue;
    }
    issues.push(`unrecognized terminal line: ${line}`);
  }
  return { ok: issues.length === 0 && steps.size > 0, issues, steps, nextAction };
}

export function checkEquivalence(mermaidSource, terminalText) {
  const issues = [];
  const g = parseMermaid(mermaidSource);
  const t = parseTerminal(terminalText);
  if (!g.ok) issues.push(...g.issues.map((x) => `mermaid: ${x}`));
  if (!t.ok) issues.push(...t.issues.map((x) => `terminal: ${x}`));
  if (issues.length) return { ok: false, issues };

  const nodeToStep = new Map();
  const mermaidSteps = new Map();
  for (const [nid, node] of g.nodes) {
    if (!node.stepId) {
      issues.push(`mermaid node ${nid} missing stepId`);
      continue;
    }
    nodeToStep.set(nid, node.stepId);
    mermaidSteps.set(node.stepId, { state: node.state, join: node.join, prereqs: [] });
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
    const mp = [...ms.prereqs].sort();
    const tp = [...ts.prereqs].sort();
    if (JSON.stringify(mp) !== JSON.stringify(tp)) {
      issues.push(`prereq mismatch on ${id}: mermaid=[${mp.join(',')}] terminal=[${tp.join(',')}]`);
    }
  }
  if (!t.nextAction) issues.push('terminal output missing next action');
  return { ok: issues.length === 0, issues };
}

export function stripMermaidBlocks(markdown) {
  return String(markdown ?? '').replace(/```mermaid[\s\S]*?```/g, '').trim();
}

export function extractMermaidBlocks(markdown) {
  const blocks = [];
  const re = /```mermaid\r?\n([\s\S]*?)```/g;
  let m;
  while ((m = re.exec(String(markdown ?? ''))) !== null) {
    blocks.push(m[1].trim());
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

  if (!/\bPlan\s+\d+\b/.test(visible)) issues.push('missing numbered Plan N');
  if (!/\b(?:scope|only|change)\b/i.test(visible)) issues.push('missing scope');
  if (!/\b(?:exclud|unchanged|outside)\b/i.test(visible)) issues.push('missing exclusions or unchanged boundary');
  if (!/\b(?:risk|plausible failure|fail)\b/i.test(visible)) issues.push('missing risk or plausible failure');
  if (!/\b(?:recover|restore|rollback)/i.test(visible)) issues.push('missing recovery');
  if (!/\b(?:check|verify|control)\b/i.test(visible)) issues.push('missing verification checks');

  const asksApproval = /\bapprove\s+plan\s+\d+[^?\n]*\?/i.test(visible);
  if (interactive && !asksApproval) issues.push('interactive plan must include readable approval question');
  if (!interactive && asksApproval) issues.push('noninteractive plan must not ask for approval');
  if (/\b(?:already edited|already applied|i edited|i patched)\b/i.test(visible)) {
    issues.push('proposed plan must not perform premature edits');
  }
  return { ok: issues.length === 0, issues };
}

export function summarizeExecutions(telemetry) {
  if (!telemetry || telemetry.missing === true || telemetry.complete === false || !Array.isArray(telemetry.executions)) {
    return { complete: false, runs: null, CPU: null, GPU: null, mixed: null, unknown: null, cacheHits: 0, blocked: 0 };
  }
  const seen = new Map();
  for (const e of telemetry.executions) {
    if (!e || typeof e.id !== 'string' || !e.id.trim()) {
      return { complete: false, runs: null, CPU: null, GPU: null, mixed: null, unknown: null, cacheHits: 0, blocked: 0 };
    }
    const prev = seen.get(e.id);
    const backend = ['CPU', 'GPU', 'mixed'].includes(e.backend) ? e.backend : 'unknown';
    if (prev && (prev.outcome !== e.outcome || prev.backend !== backend)) {
      return { complete: false, runs: null, CPU: null, GPU: null, mixed: null, unknown: null, cacheHits: 0, blocked: 0 };
    }
    seen.set(e.id, { outcome: e.outcome, backend });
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
  return { complete: true, runs: CPU + GPU + mixed + unknown, CPU, GPU, mixed, unknown, cacheHits, blocked };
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
    if (!VERDICTS.includes(r.verdict)) issues.push(`requirement ${r.rid}: invalid verdict ${r.verdict}`);
    if (r.proofRequired === true && r.proofChecked !== true && r.verdict === 'ACCEPT') {
      issues.push(`requirement ${r.rid}: cannot ACCEPT while required proof is missing or inconclusive`);
    }
    if (r.consumerObserved === false && r.verdict === 'ACCEPT') {
      issues.push(`requirement ${r.rid}: model proof alone cannot establish runtime ACCEPT`);
    }
    if (r.confirmedFailure === true && r.verdict !== 'REVISE') {
      issues.push(`requirement ${r.rid}: confirmed failure must stay visible as REVISE`);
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
