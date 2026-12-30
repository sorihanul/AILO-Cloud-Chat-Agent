'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {fixture,s,mock}=require('./survival-lab')
const connect=require('../cloud-agent-portable')
const {compareHistory}=connect
async function many(layout='tree',n=4){
  const {io,folder,write,t,run}=await fixture(layout)
  let guard=t.guard
  for(let i=2;i<=n+1;i++){
    const r=await write({op:'save',...s,guard,data:{next:'step '+i}})
    guard=r.guard
  }
  const find=(rev)=>[...io.files.values()].find(v=>v.title.startsWith('CCA1.live.p.sample.t.item0.'+rev+'.'))
  return {io,folder,find,run,read:connect(mock(io),folder)}
}
for(const layout of ['flat','partitioned','tree'])test('one verified traversal for overlapping points: '+layout,async()=>{
  const {io,read,find}=await many(layout)
  const steps=[],n=io.counter
  io.stats.reads.length=0
  const r=await compareHistory(q=>{steps.push(q.op);return read(q)},{...s,revisions:[4,1,2,3]})
  assert.deepEqual(steps,['boot','inspect','boot'])
  assert.deepEqual(r.previous.map(x=>x.revision),[1,2,3,4])
  for(let i=1;i<=4;i++)assert.equal(io.stats.reads.filter(k=>k===find(i).id).length,1)
  for(const id of io.stats.reads)assert.ok(!io.files.get(id).title.includes('.t.item1.'))
  assert.equal(io.counter,n)
})
test('a skipped but linked revision is checked and an out-of-scope one is not fetched',async()=>{
  const {find,read,io}=await many()
  const file=find(3)
  file.raw+=' '
  io.stats.reads.length=0
  await compareHistory(read,{...s,revisions:[4]})
  assert.ok(!io.stats.reads.includes(file.id))
  await assert.rejects(compareHistory(read,{...s,revisions:[1,4]}),/CORRUPT_RECORD/)
})
test('distant snapshots share a listing and preserve the linked boundary',async()=>{
  const {io,find,read}=await many('partitioned',104)
  const dir=find(1).parent_ids[0]
  let scans=0
  const list=io.list.bind(io)
  io.list=(id,...args)=>{if(id===dir)scans++;return list(id,...args)}
  const q={...s,revisions:[2,4,5,103]}
  const a=await compareHistory(read,q)
  assert.equal(scans,1)
  assert.deepEqual(a.previous.map(x=>x.verification),['snapshot-only','snapshot-only','linked','linked'])
  io.add(dir,find(4).title,find(4).raw)
  await assert.rejects(compareHistory(read,q),/ARCHIVE_CONFLICT/)
})
test('malformed or partial batches never fall back to one point',async()=>{
  const {read}=await many()
  for(const revisions of [[1,1],[1,5],[2,1],[1,'3'],[],[1,null],new Array(2)])
    await assert.rejects(read({op:'inspect',...s,revisions}))
  await assert.rejects(compareHistory(async q=>{
    const r=await read(q)
    if(q.op==='inspect')r.entries.pop()
    return r
  },{...s,revisions:[1,3]}),/BAD_HISTORY_RESULT/)
})
