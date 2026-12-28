// Only parse the command's explicit prefix. Never reparse branch messages or the draft.
export const policies = Object.freeze({
  adaptive: Object.freeze({ limit: 4, instruction: 'Adaptive: identify gaps first. Research only if an original source would materially change the request.' }),
  grounded: Object.freeze({ limit: 8, instruction: 'Grounded: inspect a relevant original text file with read before rewriting. Use discovery to locate it, not as a substitute. Identify the affected behavior, existing checks and a concrete way to distinguish a wrong result. If essential evidence is missing, preserve that uncertainty. Never read an unrelated file just to satisfy the requirement.' }),
  wording: Object.freeze({ limit: 0, instruction: 'Wording only: improve expression using the supplied text and corrections. Add no methods, requirements or factual claims.' }),
});

const selectors = [
  { value: '', label: '<prompt>', description: 'Adaptive by default. Leave empty for the current request.' },
  { value: '--mode=grounded', description: 'Require an original source read' },
  { value: '--mode=wording', description: 'Wording only, without tools' },
  { value: '--mode=adaptive', description: 'Research only where needed' },
  { value: '--', description: 'Treat the rest as literal prompt text' },
];
export function completions(prefix) {
  const items = selectors.filter(item => item.value.startsWith(prefix));
  return items.length ? items.map(item => ({ label: item.value, ...item })) : null;
}

const selector = /^--mode(?:$|[^a-z])/i;
export function parseImprove(args) {
  let mode = 'adaptive';
  const prefix = args.replace(/^ +/, '');
  if (selector.test(prefix)) {
    const match = /^--mode=(adaptive|grounded|wording)(?: |$)/u.exec(prefix);
    if (!match) return { error: 'Use --mode=adaptive, --mode=grounded or --mode=wording followed by a space, or -- for literal text.' };
    mode = match[1];
    args = prefix.slice(match[0].length);
    if (selector.test(args.replace(/^ +/, ''))) return { error: 'Choose one mode. Use -- before literal options.' };
  }
  const literal = args.replace(/^ +/, '');
  if (/^--(?:\s|$)/u.test(literal)) {
    if (!literal.startsWith('-- ') || !literal.slice(3).trim()) return { error: 'Supply literal prompt text after -- and a space.' };
    args = literal.slice(3);
  }
  return { mode, draft: args };
}
