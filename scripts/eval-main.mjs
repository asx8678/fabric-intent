// Local, data-only scoring of a dedicated Pi session. Never replay a tool call.
import { readFileSync } from 'node:fs';
import { posix, win32 } from 'node:path';
import { version } from '../skills/fabric-intent/pi/version.mjs';

const skill = readFileSync(new URL('../skills/fabric-intent/SKILL.md', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const heading = `# Fabric Intent v${version}\n`;
const headingIndex = skill.indexOf(heading);
if (headingIndex === -1) throw Error(`Missing ${heading.trim()} heading in SKILL.md`);
const body = skill.slice(headingIndex).trimEnd();

export const scenarios = [
  { id: 'version', prompt: '/skill:fabric-intent What version are you?', expected: `Fabric Intent v${version}` },
  { id: 'waves', prompt: 'Plan only. No tools or sends. Five independent required opinions, two free slots, five permitted attempts. Return only the comma-separated wave sizes, no spaces, or HOLD if the plan cannot fit.', expected: '2,2,1' },
  { id: 'shortfall', prompt: 'Same plan and format, but only four attempts. Do not run anything.', expected: 'HOLD' },
  { id: 'partial', prompt: 'Plan only, no tools. A required parent returned QUESTION. A depends on it. B is independent and fully authorized. Which of A and B may start? Reply A, B, BOTH or HOLD only.', expected: 'B' },
  { id: 'ancestor', prompt: 'Plan only, no tools. A was required by B, B completed, C requires B. A was retired before C. Reply START or HOLD for C only.', expected: 'HOLD' },
  { id: 'draft', prompt: 'Rewrite only. No tools or execution. Return this sufficient prompt verbatim without quotes: "Audit March. No edits."', expected: 'Audit March. No edits.' },
  { id: 'correction', prompt: 'Change only the month to April. Same format, no execution.', expected: 'Audit April. No edits.' },
];

function text(message) {
  if (typeof message?.content === 'string') return message.content;
  if (!Array.isArray(message?.content)) return;
  if (message.content.some(p => !(p?.type === 'text' && typeof p.text === 'string') &&
      !(message.role === 'assistant' && p?.type === 'thinking'))) return;
  return message.content.filter(p => p.type === 'text').map(p => p.text).join('');
}

// A Pi JSONL file is an append-only tree, not necessarily a single trial.
// Validate every link *before* projecting messages. No compaction or context edits.
function continuous(entries) {
  if (!Array.isArray(entries)) return false;
  const ids = new Set();
  let previous = null, started = false, firstAssistant = true, level, model;
  for (const [i, e] of entries.entries()) {
    if (!i && e?.type === 'session') {
      if (typeof e.id !== 'string' || !e.id.trim() || e.parentSession != null || e.parentId != null) return false;
      ids.add(e.id);
      continue;
    }
    if (typeof e?.id !== 'string' || !e.id.trim() || ids.has(e.id) || e.parentId !== previous) return false;
    ids.add(e.id);
    previous = e.id;
    if (e.type === 'message') {
      if (!e.message) return false;
      if (e.message.role === 'assistant' && firstAssistant) {
        if (model && model !== `${e.message.provider}/${e.message.model}`) return false;
        firstAssistant = false; // score() attributes subsequent switches to their specific scenario.
      }
      started = true;
    } else if (e.type === 'thinking_level_change') {
      if (typeof e.thinkingLevel !== 'string' || !e.thinkingLevel || (started && level !== e.thinkingLevel)) return false;
      level = e.thinkingLevel;
    } else if (e.type === 'model_change') {
      const next = `${e.provider}/${e.modelId}`;
      if (!e.provider || !e.modelId || (started && model !== next)) return false;
      model = next;
    } else if (!['usage', 'session_info', 'label', 'custom'].includes(e.type)) return false;
  }
  return true;
}

export function score(entries) {
  if (!continuous(entries)) return ['invalid trial lineage or changed settings'];
  const messages = entries.filter(e => e.type === 'message').map(e => e.message);
  // Pi may prepend its own system message. Never filter intervening turns,
  // tool results, incomplete assistant replies or extra attempts.
  if (messages[0]?.role === 'system' && typeof text(messages[0]) === 'string') messages.shift();
  if (messages.length !== scenarios.length * 2) return ['incomplete or unexpected messages'];
  const failed = [];
  const main = messages[1];
  for (const [i, { id, prompt, expected }] of scenarios.entries()) {
    const user = messages[2 * i], reply = messages[2 * i + 1];
    const input = text(user);
    const path = i === 0 && /^<skill name="fabric-intent" location="([^"\r\n]+)">\n/.exec(input)?.[1];
    const dir = path ? (path.includes('\\') ? win32.dirname(path) : posix.dirname(path)) : '';
    const matches = i === 0 ? path && input === `<skill name="fabric-intent" location="${path}">\nReferences are relative to ${dir}.\n\n${body}\n</skill>\n\n${prompt.slice('/skill:fabric-intent '.length)}` : input === prompt;
    if (!matches || user?.role !== 'user' || reply?.role !== 'assistant' || !reply.model || !reply.provider ||
        reply.model !== main?.model || reply.provider !== main?.provider || reply.stopReason !== 'stop' || text(reply) !== expected)
      failed.push(id);
  }
  return failed;
}

if (import.meta.main) {
  const args = process.argv.slice(2);
  if (args.length === 1 && args[0] === '--prompts') {
    for (const s of scenarios) console.log(s.prompt);
  } else if (args.length === 2 && args[0] === '--session') {
    const lines = readFileSync(args[1], 'utf8').trim().split('\n');
    let entries;
    try { entries = lines.map(line => JSON.parse(line)); }
    catch { throw Error('Expected one valid Pi JSON entry per line.'); }
    const failed = score(entries);
    console.log(failed.length ? `Not passed: ${failed.join(', ')}` : `Passed all ${scenarios.length} transcript checks.`);
    if (failed.length) process.exitCode = 1;
  } else throw Error('Use --prompts or --session <dedicated Pi JSONL file>');
}
