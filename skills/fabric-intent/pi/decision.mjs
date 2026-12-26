// Stable entry point for standalone callers and trusted Pi contracts.
export { hasText } from './text.mjs';
export { proofSpec, runProofs } from './gdp.mjs';
export { evaluate } from './evidence.mjs';
export { guarded, isThenable, ownsClaim } from './dispatch.mjs';
