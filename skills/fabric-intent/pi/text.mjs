// Keep the editor and worker paths independent of the optional proof adapter.
export function hasText(value) {
  return typeof value === 'string' && /[^\s\p{Cc}\p{Cf}]/u.test(value);
}

// Require at least one visible base, not just marks, fillers or format controls.
// Do not normalize, segment or strip the original multilingual content.
export function visibleText(value) {
  return typeof value === 'string' && /[^\s\p{Cc}\p{Cf}\p{Cs}\p{M}\p{Default_Ignorable_Code_Point}\u2800]/u.test(value);
}

// Pi Responses can emit commentary and a final answer in the same message.
// Preserve adjacent fragments verbatim. Thinking blocks separate visible paragraphs.
export function finalText(content) {
  let final = false, gap = false, text = '';
  for (const part of content) {
    if (part.type !== 'text') { gap = true; continue; }
    let phase;
    if (typeof part.textSignature === 'string' && part.textSignature.startsWith('{')) {
      try {
        const sig = JSON.parse(part.textSignature);
        if (sig.v === 1) phase = sig.phase;
      } catch { /* Other providers use opaque signatures. */ }
    }
    if (phase === 'commentary' || (final && phase !== 'final_answer')) continue;
    if (phase === 'final_answer' && !final) { text = ''; final = true; }
    if (gap && text) text += '\n';
    text += part.text;
    gap = false;
  }
  return text;
}
