'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {lab}=require('./work-cases')
const connect=require('../cloud-agent')
async function setup(){
  const x=await lab([{goal:'first',next:'N1',status:'active'}])
  const {io,project,folder}=x,meta=io.meta.bind(io)
  const opts={checksum:true}
  io.meta=id=>{
    const m=meta(id),f=io.files.get(id)
    if(opts.checksum && f.raw)m.sha256_checksum=io.sha256(f.raw)
    return m
  }
  const read=connect(io.connector(),folder)
  const browse=async()=>{
    io.stats.reads.length=0
    const r=await read({op:'browse',project,details:true})
    const gets=io.stats.reads.map(id=>io.files.get(id).title)
    return {r,pages:gets.filter(t=>t.startsWith('CCA3.')),live:gets.filter(t=>t.startsWith('CCA1.'))}
  }
  return {...x,opts,browse,read}
}
test('reader saves only index fetches, fresh parses and explicit clear',async()=>{
  const x=await setup()
  const a=await x.browse()
  assert.ok(a.pages.length>0)
  a.r.tasks.candidates[0].hint='corrupt'
  const b=await x.browse()
  assert.equal(b.pages.length,0)
  assert.deepEqual(b.live,a.live)
  assert.equal(b.live.length,2)
  assert.match(b.r.tasks.candidates[0].hint,/first/)
  x.read.clearIndex()
  assert.deepEqual((await x.browse()).pages,a.pages)
  x.opts.checksum=false
  assert.deepEqual((await x.browse()).pages,a.pages)
  const second=connect(x.io.connector(),x.folder)
  x.opts.checksum=true
  x.io.stats.reads.length=0
  await second({op:'browse',project:x.project,details:true})
  assert.equal(x.io.stats.reads.length,a.pages.length+a.live.length)
})
test('warm reader refuses shared, moved and changed pages',async()=>{
  for(const change of ['shared','parent','corrupt']){
    const x=await setup()
    await x.browse()
    const f=[...x.io.files.values()].find(v=>v.title.startsWith('CCA3.base.'))
    if(change==='shared')f.shared=true
    if(change==='parent')f.parent_ids=['elsewhere']
    if(change==='corrupt')f.raw+=' '
    await assert.rejects(x.browse,/PRIVATE|PARENT|INDEX_|WRONG_/)
  }
})
test('new change is visible and a stale selection fails even with warm pages',async()=>{
  const x=await setup(),project=x.project,task='item0'
  const old=(await x.browse()).r.tasks.candidates[0]
  const b=await x.run({op:'boot',project,task})
  await x.write({op:'save',project,task,guard:b.guard,data:{next:'N2'}})
  const row=(await x.browse()).r.tasks.candidates[0]
  assert.notEqual(row.hash,old.hash)
  await assert.rejects(x.read({op:'boot',project,task,expectedHash:old.hash}),/STALE_CANDIDATE/)
  assert.equal((await x.read({op:'boot',project,task,expectedHash:row.hash})).task.next,'N2')
})
