// Archive an already validated synthetic rehearsal without staging examiner files in Pi.
import {readFileSync,readdirSync,mkdirSync,writeFileSync} from 'node:fs'
import {gzipSync,gunzipSync} from 'node:zlib'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {json,root,sha} from './lab.mjs'
import {report,label,hash} from './study.mjs'
const [command,location]=process.argv.slice(2)
const dest=join(root,'docs/synthetic')
const render=md=>md.replace('(events)','(events.jsonl.gz)').replace('(aggregate.json)','(aggregate.json.gz)')
if(command==='save'){
  const plan=json(join(location,'manifest.json')),folder=join(location,'events')
  assert.equal(plan.kind,'synthetic');assert.equal(plan.notice,label)
  const rows=readdirSync(folder).sort().map(k=>json(join(folder,k)))
  const {rollup,md}=report(plan,rows)
  assert(rollup.complete);assert.deepEqual(rollup,json(join(location,'aggregate.json')));assert.equal(md,readFileSync(join(location,'report.md'),'utf8'))
  mkdirSync(dest)
  for(const [key,value] of Object.entries({'manifest.json':JSON.stringify(plan,null,2)+'\n','events.jsonl.gz':gzipSync(rows.map(x=>JSON.stringify(x)).join('\n')+'\n'),'report.md':render(md),'aggregate.json.gz':gzipSync(JSON.stringify(rollup))}))writeFileSync(join(dest,key),value,{flag:'wx'})
}else assert.equal(command,'verify')
const manifest=json(join(dest,'manifest.json'))
assert.equal(manifest.kind,'synthetic');assert.equal(manifest.notice,label)
assert.equal(hash(manifest),'2046a512f708d0a7addac77e603d1be2f544fef4ab862446c73d22ef8d4eee6e','wrong frozen study')
assert.equal(manifest.packages.D,json(join(root,'docs/context.json')).candidate.package)
for(const [base,digest] of Object.entries(manifest.files))assert.equal(sha(readFileSync(join(root,'scripts',base+'.mjs'))),digest,'protocol drift')
const events=gunzipSync(readFileSync(join(dest,'events.jsonl.gz'))).toString().trim().split('\n').map(l=>JSON.parse(l))
const {rollup,md}=report(manifest,events)
assert.equal(render(md),readFileSync(join(dest,'report.md'),'utf8'))
assert.deepEqual(rollup,JSON.parse(gunzipSync(readFileSync(join(dest,'aggregate.json.gz')))))
assert(rollup.complete);assert.equal(rollup.runs.length,128)
console.log(label,hash(manifest),'replayed',rollup.runs.length,'rows; live calls',events.reduce((n,e)=>n+(e.host?.liveCalls??0),0))
