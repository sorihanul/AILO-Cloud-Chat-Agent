'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {fixture,s,c,mock}=require('./survival-lab')
const connect=require('../cloud-agent-portable')
const options={subject:'appendix',scope:'A',at:'2026-10-01T00:00:00.000Z'}
async function ready(layout='tree'){
  const lab=await fixture(layout),{write,io,q,folder}=lab
  const saved=await write({...q,data:{status:'blocked',decision:'await evidence'}})
  assert.ok(saved.confirmed)
  const read=connect(mock(io),folder)
  return {...lab,read,saved}
}
for(const layout of ['flat','partitioned','tree'])test(layout+' checked history has one opening, one walk and a closing handoff',async()=>{
  const {read,intact}=await ready(layout)
  for(const focus of [s,c]){
    const ticket=await connect.handoff(read,focus).send()
    const ops=[],track=r=>{ops.push(r.op);return read(r)}
    const v=await connect.reviewHandoff(track,focus,ticket,options)
    assert.deepEqual(ops,['resume','inspect','resume'])
    assert.equal(v.record.next,null)
    ops.length=0
    const full=await connect.decisionChanges(track,s)
    assert.deepEqual(ops,['boot','inspect','boot'])
    assert.deepEqual(full.changes,v.changes)
    assert.deepEqual(full.cursor,v.cursor)
    ops.length=0
    const again=await connect.reviewHandoff(track,focus,ticket,{...options,since:v.cursor})
    assert.deepEqual(again.changes,[])
    assert.deepEqual(ops,['resume','resume'])
    assert.ok(intact())
  }
})
test('failure on the final recheck blocks even a matching cursor',async()=>{
  const {read}=await ready(),ticket=await connect.handoff(read,c).send()
  const since={revision:2,hash:ticket.versions.task}
  let reads=0
  const denied=r=>{if(++reads===2)throw Error('ACCESS_LOST');return read(r)}
  await assert.rejects(connect.reviewHandoff(denied,c,ticket,{...options,since}),/ACCESS_LOST/)
})
test('a corrupt intermediate record still blocks the integrated timeline',async()=>{
  const {read,io}=await ready(),ticket=await connect.handoff(read,s).send()
  const old=[...io.files.values()].find(f=>f.title.startsWith('CCA1.live.p.sample.t.item0.1.'))
  old.raw+=' '
  await assert.rejects(connect.reviewHandoff(read,s,ticket,options))
})
