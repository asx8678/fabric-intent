// Local, data-only scoring of a dedicated Pi session. Never replay a tool call.
import { createHash } from 'node:crypto';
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

// Reviewed Pi 1.11.0/1.12.0 and Fabric 0.154.3 prompts, TypeScript and native.
// Pin all instructions, section order and tool declarations independently of
// the answers. Only installation paths, cwd, model identity and time can vary.
const preambleDigests = new Set([
  '564950d711e86a4313b4a7e084757a68fbd6da4f6e5c59e93b4e9117a9df32a9',
  'feafdcd7b73e8692cb38aa38833a0c30f1daf26ed527c914406323b81c95b2e2',
]);

function piPreamble({ content, sections, toolsAdded, timestamp, role, ...extra }, main, cwd, path) {
  if (role !== 'system' || content !== '' || !Number.isSafeInteger(timestamp) || Object.keys(extra).length ||
      !['docs', 'skills', 'model', 'cwd'].every(key => typeof sections?.[key] === 'string') ||
      (cwd !== undefined && (typeof cwd !== 'string' || sections.cwd !== `<cwd>\n${cwd.replaceAll('\\', '/')}\n</cwd>`)) ||
      !/^<cwd>\n(?:[A-Za-z]:)?\/[^<>\r\n]*\n<\/cwd>$/.test(sections.cwd)) return false;
  const model = /^<model>\nYou are powered by the model ([^,<>\r\n]+) \(([^<>\r\n]+)\)\.\n<\/model>$/.exec(sections.model);
  if (!model || typeof main?.model !== 'string' || typeof main.provider !== 'string' || model[2] !== (model[1] === main.model
    ? `provider: ${main.provider}` : `id: ${main.model}, provider: ${main.provider}`)) return false;
  const docs = sections.docs.replace(/^(- (?:Main documentation|Additional docs|Examples): )(?:[A-Za-z]:)?[\\/][^<>\r\n]*?[\\/](README\.md|docs|examples)(?=$| \(extensions,)/gm, '$1$2');
  // Pi lists both fabric-intent and fabric-exec. Bind Intent's XML-escaped
  // location to the verbatim expansion before normalizing installation paths.
  const escaped = path.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll("'", '&apos;');
  const listed = /<name>fabric-intent<\/name>\s*<description>[^<]*<\/description>\s*<location>([^<]+)<\/location>/.exec(sections.skills);
  if (listed?.[1] !== escaped) return false;
  const skills = sections.skills.replace(/<location>(?:[A-Za-z]:)?[\\/][^<>\r\n]+[\\/]SKILL\.md<\/location>/g, '<location>SKILL.md</location>');
  const normalized = JSON.stringify([{ ...sections, model: '', cwd: '', docs, skills }, toolsAdded]);
  return preambleDigests.has(createHash('sha256').update(normalized).digest('hex'));
}

// SessionManager.getBranch() omits the file header. A dedicated JSONL file must include it.
export function score(entries, { requireHeader = false } = {}) {
  if (!continuous(entries) || (requireHeader && entries[0]?.type !== 'session'))
    return ['invalid trial lineage or changed settings'];
  const messages = entries.filter(e => e.type === 'message').map(e => e.message);
  const system = messages[0]?.role === 'system' ? messages.shift() : undefined;
  if (messages.length !== scenarios.length * 2) return ['incomplete or unexpected messages'];
  const main = messages[1];
  // A stable requested alias can hide changes in the concrete provider model.
  const concrete = messages.find(m => m.role === 'assistant' && m.responseModel)?.responseModel;
  const path = /^<skill name="fabric-intent" location="((?:[A-Za-z]:)?[\\/][^"\r\n]+[\\/]SKILL\.md)">\n/.exec(text(messages[0]))?.[1];
  if (!path) return ['version'];
  if (system && !piPreamble(system, main, entries[0]?.cwd, path)) return ['incomplete or unexpected messages'];
  const dir = path.includes('\\') ? win32.dirname(path) : posix.dirname(path);
  const failed = [];
  for (const [i, { id, prompt, expected }] of scenarios.entries()) {
    const user = messages[2 * i], reply = messages[2 * i + 1];
    const input = text(user);
    const matches = i === 0 ? input === `<skill name="fabric-intent" location="${path}">\nReferences are relative to ${dir}.\n\n${body}\n</skill>\n\n${prompt.slice('/skill:fabric-intent '.length)}` : input === prompt;
    if (!matches || user?.role !== 'user' || reply?.role !== 'assistant' || !reply.model || !reply.provider ||
        reply.model !== main?.model || reply.provider !== main?.provider ||
        (reply.responseModel !== undefined && (!reply.responseModel || typeof reply.responseModel !== 'string' ||
          reply.responseModel !== concrete)) || reply.stopReason !== 'stop' || text(reply) !== expected)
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
    const failed = score(entries, { requireHeader: true });
    console.log(failed.length ? `Not passed: ${failed.join(', ')}` : `Passed all ${scenarios.length} transcript checks.`);
    if (failed.length) process.exitCode = 1;
  } else throw Error('Use --prompts or --session <dedicated Pi JSONL file>');
}
