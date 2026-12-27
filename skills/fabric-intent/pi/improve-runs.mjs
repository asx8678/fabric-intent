// In-memory run IDs minted by /intent-improve in this host process.
// Public customType strings alone must never suppress engineering verification.
const active = new Set();

export const registerImproveRun = id => { active.add(id); };
export const releaseImproveRun = id => { active.delete(id); };
export const isImproveRun = id => typeof id === 'string' && active.has(id);
