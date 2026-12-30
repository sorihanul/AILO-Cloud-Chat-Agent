'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {fixture,c,mock}=require('./survival-lab')
const reader=require('../cloud-agent-reader')
const scope='edition',subject='appendix',source='inspection'
const a='2026-10-02T00:00:00.000Z',b='2026-10-05T00:00:00.000Z'
const fact={scope,subject,source,state:'absent',validFrom:a,validUntil:b}
async function setup(){
  const {write,folder,q,io}=await fixture('tree')
  const peer=reader.handoff(reader(mock(io),folder),c)
  let guard=q.guard
  async function view(finding){
    if(finding){
      const v=await write({...q,guard,data:{finding}})
      assert.ok(v.confirmed)
      guard=v.guard
    }
    return peer.receive(await peer.send())
  }
  return {view,io}
}
test('a fresh ticket may describe an expired or not yet applicable statement',async()=>{
 const {view,io}=await setup(),v=await view(fact)
 const n=io.counter
 v.finding.validUntil='3000-01-01T00:00:00.000Z'
 for(const [at,reason] of [['2026-10-01T23:59:59.999Z','not-yet-valid'],[a,'in-window'],
   ['2026-10-04T23:59:59.999Z','in-window'],[b,'expired']]){
   const r=await v.reviewFinding({at,subject,scope})
   assert.deepEqual(r,{authority:false,at,reason,reviewRequired:reason!=='in-window',
      recordedState:'absent',applicableState:reason==='in-window'?'absent':null})
 }
 assert.equal(io.counter,n)
})
test('no implicit scope, implicit date, or inferred absence',async()=>{
 const {view}=await setup()
 for(const [f,reason] of [[undefined,'unrecorded'],[{subject,state:'unknown'},'unknown'],
   [{subject,source,state:'absent'},'scope-unspecified'],[{scope,subject,source,state:'present'},'period-unspecified'],
   [{...fact,subject:'other'},'different-subject'],[{...fact,scope:'other'},'different-scope']]){
    const v=await view(f),r=await v.reviewFinding({subject,scope,at:a})
    assert.equal(r.reason,reason)
    assert.equal(r.applicableState,null)
    assert.ok(r.reviewRequired)
 }
})
test('a new observation invalidates a time review even in the original window',async()=>{
 const {view}=await setup(),v=await view(fact)
 const x=await view({...fact,state:'present'})
 await assert.rejects(v.reviewFinding({subject,scope,at:a}),/HANDOFF_CHANGED/)
 assert.equal((await x.reviewFinding({subject,scope,at:a})).applicableState,'present')
})
test('invalid inputs make no requests and an inaccessible source cannot pass',async()=>{
 const {view,io}=await setup(),v=await view(fact)
 const n=io.stats.metas
 for(const opts of [{},{subject,at:a},{subject,scope,at:'now'},{subject,scope,at:'2026-02-29T00:00:00.000Z'},
  {subject:'',scope,at:b},{subject,scope,at:a,approved:true}])
 await assert.rejects(v.reviewFinding(opts),/BAD_REVIEW/)
 assert.equal(io.stats.metas,n)
 io.meta=()=>{throw Error('UNAVAILABLE')}
 await assert.rejects(v.reviewFinding({subject,scope,at:a}))
})
