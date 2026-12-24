// Frozen replay only. Legacy live/driver sources are inert text, never imported.
import {readFileSync} from 'node:fs'
import {gunzipSync} from 'node:zlib'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {json,root,sha} from './lab.mjs'
assert.deepEqual(process.argv.slice(2),['verify'])
const dest=join(root,'docs/synthetic')
const render=md=>md.replace('(events)','(events.jsonl.gz)').replace('(aggregate.json)','(aggregate.json.gz)')
const manifest=json(join(dest,'manifest.json'))
assert.equal(sha(JSON.stringify(manifest)),'2046a512f708d0a7addac77e603d1be2f544fef4ab862446c73d22ef8d4eee6e','wrong frozen study')
assert.equal(manifest.packages.D,json(join(root,'docs/context.json')).candidate.package)
for(const [base,digest] of Object.entries(manifest.files)){
  const suffix=['lab','study','workload'].includes(base)?'.mjs':'.mjs.txt'
  assert.equal(sha(readFileSync(join(root,'scripts/v1',base+suffix))),digest,'v1 protocol drift')
}
const {report,label,hash}=await import('./v1/study.mjs')
assert.equal(manifest.kind,'synthetic');assert.equal(manifest.notice,label)
const events=gunzipSync(readFileSync(join(dest,'events.jsonl.gz'))).toString().trim().split('\n').map(l=>JSON.parse(l))
const {rollup,md}=report(manifest,events)
assert.equal(render(md),readFileSync(join(dest,'report.md'),'utf8'))
assert.deepEqual(rollup,JSON.parse(gunzipSync(readFileSync(join(dest,'aggregate.json.gz')))))
assert(rollup.complete);assert.equal(rollup.runs.length,128)
console.log(label,hash(manifest),'replayed',rollup.runs.length,'rows; live calls',events.reduce((n,e)=>n+(e.host?.liveCalls??0),0))
