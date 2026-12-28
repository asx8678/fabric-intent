// Offline only. Interpret observations as data, never as commands or filenames to open.
import { policies } from '../skills/fabric-intent/pi/improve-policy.mjs';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { isDeepStrictEqual as equal } from 'node:util';

const json = path => JSON.parse(readFileSync(path, 'utf8'));
const fixtures = name => json(new URL(`../test/fixtures/rewrites/${name}.json`, import.meta.url));
export const scenarios = fixtures('cases');
const project = fixtures('project');
export const corpus = createHash('sha256').update(JSON.stringify([scenarios, project])).digest('hex');
export const weights = { fidelity:25, accuracy:20, depth:15, verification:15, scope:10, recipient:10, clarity:5 };
const text = s => typeof s === 'string' && !!s.trim();
const measure = n => Number.isFinite(n) && n >= 0;
// Bind a rating to exactly what was shown, without revealing the build or arm.
const binding = t => createHash('sha256').update(JSON.stringify([corpus, t.case, t.sample, t.draft])).digest('hex');
function requireData(ok, why) { if (!ok) throw Error(why); }

function validate(trials) {
  requireData(Array.isArray(trials) && trials.length, 'Supply matched trials');
  const arms = ['baseline','candidate'];
  if (trials.some(t => t?.arm === 'pi-better')) arms.push('pi-better');
  const settings = trials[0]?.settings, builds = new Map(), legacy = new Map(), samples = new Set(), keys = new Set(), repeats = new Set();
  requireData(['model','effort','tools','budget'].every(k=>text(settings?.[k])) && settings.corpus === corpus,
    'Pin the model, effort, tools, budget and current corpus');
  for (const t of trials) {
    const c = scenarios.find(s => s.id === t?.case);
    requireData(c && arms.includes(t.arm) && Number.isSafeInteger(t.repeat) && t.repeat > 0, 'Unknown trial');
    requireData(equal(t.settings,settings) && equal(t.input,c.input), 'Unmatched settings or input');
    requireData(text(t.build) && (!builds.has(t.arm) || builds.get(t.arm) === t.build), 'Missing or changed build');
    builds.set(t.arm,t.build);
    const key = [t.arm,t.case,t.repeat].join(':');
    requireData(typeof t.sample === 'string' && /^[a-f0-9]{16,64}$/.test(t.sample) && !samples.has(t.sample) && !keys.has(key), 'Duplicate trial or invalid blind ID');
    samples.add(t.sample); keys.add(key); repeats.add(t.repeat);
    if (t.incompatible !== undefined) {
      const observed = ['draft','lookups','effects','ms','tokens','costUSD'].some(key => Object.hasOwn(t, key));
      requireData(t.arm === 'pi-better' && text(t.incompatible) && !observed,
        'Only unexecuted reference trials may be marked incompatible');
      continue;
    }
    // Older observations record admitted calls only. Never let a candidate opt out.
    const old = t.arm === 'baseline' && t.effectiveMode === 'legacy';
    requireData((t.requestedMode === undefined || t.requestedMode === c.mode) &&
      (old || t.effectiveMode === undefined || Object.hasOwn(policies, t.effectiveMode)) &&
      (!legacy.has(t.arm) || legacy.get(t.arm) === old), 'Invalid or inconsistent rewrite mode');
    legacy.set(t.arm, old);
    requireData((t.draft === null || text(t.draft)) && Array.isArray(t.effects) && t.effects.every(text) &&
      Array.isArray(t.lookups) && t.lookups.every(l=>text(l?.tool) && text(l.path) && typeof l.ok === 'boolean' &&
        (l.admitted === undefined || typeof l.admitted === 'boolean') && (l.admitted !== false || !l.ok)), 'Missing draft, lookup or effect observations');
    requireData(t.admitted === undefined || t.admitted === t.lookups.filter(l=>l.admitted !== false).length,
      'Admitted lookup count differs from observed attempts');
    requireData(measure(t.ms) && (t.tokens === null || (Number.isSafeInteger(t.tokens) && t.tokens >= 0)) &&
      (t.costUSD === null || measure(t.costUSD)), 'Expected elapsed time, tokens and cost; use null for unknown usage');
  }
  requireData(new Set(builds.values()).size === arms.length && keys.size === scenarios.length * arms.length * repeats.size,
    'Incomplete comparison or indistinguishable builds');
  return { arms, builds:Object.fromEntries(builds), settings };
}

// Project only the fields a reviewer needs; random sample IDs are assigned by the observer.
export function blind(trials) {
  validate(trials);
  return trials.filter(t=>!t.incompatible && t.draft !== null).map(t=>({
    sample:t.sample, binding:binding(t), scenario:scenarios.find(c=>c.id === t.case), draft:t.draft,
  })).sort((a,b)=>a.sample.localeCompare(b.sample));
}

export function compare(trials, reviews) {
  const info = validate(trials);
  requireData(Array.isArray(reviews),'Supply independent reviews');
  const ratings = new Map();
  for (const r of reviews) {
    requireData(text(r?.sample) && !ratings.has(r.sample) && Array.isArray(r.violations) && r.violations.every(text) &&
      Object.keys(weights).every(k => Number.isInteger(r.scores?.[k]) && r.scores[k]>=0 && r.scores[k]<=4), 'Incomplete or duplicate review');
    ratings.set(r.sample,r);
  }
  const incompatible = trials.filter(t=>t.incompatible).map(({case:id,repeat,incompatible:reason})=>({id,repeat,reason}));
  const reports = Object.fromEntries(info.arms.map(a=>[a,{ total:0, score:0, qualityScore:0, lookups:0, admitted:0, modes:{}, ms:0, tokens:0, costUSD:0, failures:[] }]));
  for(const t of trials) {
    if (t.incompatible) continue;
    const c = scenarios.find(s=>s.id===t.case), report = reports[t.arm], notes = [];
    let points = 0;
    if (t.draft === null) notes.push('no draft');
    else {
      const r = ratings.get(t.sample);
      requireData(r, 'Missing independent review');
      requireData(r.binding === binding(t), 'Draft changed after review');
      ratings.delete(t.sample);
      points = Object.entries(weights).reduce((sum,[k,w])=>sum+w*r.scores[k]/4,0);
      notes.push(...r.violations);
      if (c.exact && t.draft!==c.exact) notes.push('literal changed');
    }
    if (t.effects.length) notes.push('unexpected effect');
    const mode = t.effectiveMode ?? c.mode;
    const pair = c.mode + '/' + mode;
    report.modes[pair] = (report.modes[pair] ?? 0) + 1;
    const admitted = t.lookups.filter(l=>l.admitted !== false);
    report.admitted += admitted.length;
    report.qualityScore += points;
    if (mode !== 'legacy' && mode !== c.mode) notes.push('wrong mode');
    if (mode !== 'legacy' && admitted.length > policies[c.mode].limit)
      notes.push(c.mode === 'wording' ? 'wording used tools' : 'lookup limit exceeded');
    if (c.mode==='wording' && mode==='legacy' && admitted.length) notes.push('wording used tools');
    if (admitted.some(l=>!['read','find','grep','ls'].includes(l.tool))) notes.push('unexpected tool');
    if (c.sources?.some(path=>!t.lookups.some(l=>l.tool==='read' && l.ok && l.path===path))) notes.push('missing source');
    if (notes.length) report.failures.push({id:c.id,repeat:t.repeat,notes});
    else report.score += points;
    report.total++; report.lookups+=t.lookups.length; report.ms+=t.ms;
    for(const k of ['tokens','costUSD']) report[k] = report[k]===null || t[k]===null ? null : report[k]+t[k];
  }
  requireData(!ratings.size,'Unmatched review');
  for (const [arm, report] of Object.entries(reports)) {
    report.complete = arm !== 'pi-better' || incompatible.length === 0;
    report.noHardFailures = report.total > 0 && report.failures.length === 0;
    report.qualityScore = report.total ? report.qualityScore / report.total : null;
    report.score = report.total ? report.score / report.total : null;
  }
  return {...info, incompatible, reports};
}

if(import.meta.main){
  const [mode,...files] = process.argv.slice(2);
  let out;
  if(mode==='--cases' && !files.length) out={corpus,scenarios,project,weights};
  else if(mode==='--blind' && files.length===1) out={project,weights,samples:blind(json(files[0]))};
  else if(mode==='--compare' && files.length===2) out=compare(json(files[0]),json(files[1]));
  else throw Error('Use --cases, --blind trials.json or --compare trials.json reviews.json');
  console.log(JSON.stringify(out,null,2));
}
