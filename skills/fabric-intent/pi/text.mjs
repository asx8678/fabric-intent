// Keep the editor and worker paths independent of the optional proof adapter.
export function hasText(value) {
  return typeof value === 'string' && /[^\s\p{Cc}\p{Cf}]/u.test(value);
}

// Require at least one visible base, not just marks, fillers or format controls.
// Do not normalize, segment or strip the original multilingual content.
export function visibleText(value) {
  return typeof value === 'string' && /[^\s\p{Cc}\p{Cf}\p{Cs}\p{M}\p{Default_Ignorable_Code_Point}\u2800]/u.test(value);
}
