const test=require('node:test')
const assert=require('node:assert/strict')
const {lab}=require('./work-cases')
async function fixture(checksum){
  const x=await lab([{goal:'A',next:'B',status:'active',evidence:['keep']}])
  const w={project:x.project,task:'item0'},before=await x.run({op:'boot',...w})
  if(checksum){
    const meta=x.io.meta
    x.io.meta=function(id){
      const m=meta.call(this,id),raw=this.files.get(id)?.raw
      if(raw)m.sha256_checksum=this.sha256(raw)
      return m
    }
  }
  x.io.stats.reads=[]
  return {...x,w,before,save:()=>x.write({op:'save',...w,guard:before.guard,data:{next:'C'}})}
}
for(const flag of [true,false])test('guarded save with provider checksum '+flag,async()=>{
  const {io,w,save,run,before}=await fixture(flag)
  const r=await save()
  const previous=io.stats.reads.filter(id=>io.files.get(id).title.includes(before.guard.task))
  assert.equal(previous.length,flag?1:2)
  assert.equal(r.revision,2)
  assert.equal((await run({op:'inspect',...w,revision:1})).historicalHash,before.guard.task)
  assert.deepEqual((await run({op:'boot',...w})).task.evidence,['keep'])
})
for(const flag of [true,false])test('a change to the predecessor after upload prevents its move '+flag,async()=>{
  const {io,save,before}=await fixture(flag)
  const upload=io.upload
  io.upload=function(parent,name,body){
    const id=upload.call(this,parent,name,body)
    if(name.startsWith('CCA1.live.'))this.find(parent,'CCA1.live.p.sample.t.item0.1.').raw+=' '
    return id
  }
  await assert.rejects(save(),/CORRUPT_RECORD/)
  assert.equal(io.stats.moves,0)
})
test('unchanged readback avoids only the duplicate digest',async()=>{
  const {io,save}=await fixture(true),seen=[]
  const sha=io.sha256.bind(io)
  io.meta=function(id){this.stats.metas++;const m=this.info(id),body=this.files.get(id)?.raw
    if(body)m.sha256_checksum=sha(body)
    return m}
  io.sha256=raw=>{seen.push(raw);return sha(raw)}
  await save()
  assert.equal(seen.length,new Set(seen).size)
  assert.equal(io.stats.uploads>0,true)
})
