// Keep the editor and worker paths independent of the optional proof adapter.
export function hasText(value) {
  return typeof value === 'string' && /[^\s\p{Cc}\p{Cf}]/u.test(value);
}
