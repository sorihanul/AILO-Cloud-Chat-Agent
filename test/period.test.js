'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {fixture,s,c,mock}=require('./survival-lab')
const connect=require('../cloud-agent-portable')
const at=d=>'2026-10-'+String(d).padStart(2,'0')+'T00:00:00.000Z'
const fact=(more={})=>({subject:'appendix',state:'present',scope:'edition B',source:'archive',
  validFrom:at(2),validUntil:at(5),...more})
async function setup(){
 const {write,q,io,folder}=await fixture('tree')
 let guard=q.guard
 const put=async finding=>{
   const r=await write({...q,guard,data:{finding}})
   assert.ok(r.confirmed)
   guard=r.guard
 }
 return {read:connect(mock(io),folder),put,io}
}
test('compare independently varied subject, scope, source and half-open interval',async()=>{
 const {put,read}=await setup()
 for(const f of [{subject:'other'},{scope:'other'},{validFrom:at(5),validUntil:at(8)},
      {source:'other'},{},{state:'absent'},{validFrom:at(4),validUntil:at(6)}])await put(fact(f))
 await put(fact({state:'absent'}))
 const result=await connect.compareFindings(read,{...s,revisions:[1,2,3,4,5,6,7,8]})
 assert.equal(result.authority,false)
 assert.deepEqual(result.pairs.map(p=>p.result),['unresolved','different-subject','different-scope',
  'different-period','opposed','opposed','consistent','opposed'])
 assert.equal(result.pairs[4].source,'different')
 assert.equal(result.pairs[5].source,'same')
 assert.equal(result.pairs[7].period,'overlap')
})
test('missing context is not a conflict or an implicit time window',async()=>{
 const {put,read}=await setup()
 await put({subject:'appendix',state:'absent',source:'legacy'})
 await put({subject:'appendix',state:'unknown'})
 await put(fact())
 const {pairs}=await connect.compareFindings(read,{...s,revisions:[2,3],full:true})
 assert.deepEqual(pairs.map(p=>p.result),['needs-context','unresolved'])
 assert.equal(pairs[0].period,'unspecified')
})
test('invalid dates or scopes cannot be stored',async()=>{
 const {put,io}=await setup()
 const n=io.counter
 for(const f of [{validUntil:at(2)},{validUntil:at(1)},{validFrom:at(32)},{validUntil:null},
     {validFrom:'2026-02-29T00:00:00.000Z'},{validFrom:'not a time'},
     {validFrom:at(2).replace('Z','+00:00')},{scope:' '},{state:'unknown'},{validUntil:4}]){
   await assert.rejects(put(fact(f)),/BAD_INTERVAL|BAD_TEXT/)
 }
 const m=fact()
 delete m.validUntil
 await assert.rejects(put(m),/BAD_INTERVAL/)
 assert.equal(io.counter,n)
})
test('period and scope survive both handoff formats and old receipt cannot validate a shift',async()=>{
 const {put,read}=await setup(),p=connect.handoff(read,c)
 await put(fact())
 const t=await p.send(),v=await p.receive(t)
 assert.ok(v.modelInput.handoff.includes(at(5)))
 assert.deepEqual((await p.receive(t,{format:'json'})).modelInput.memory.task.finding,fact())
 const answer=v.record()
 assert.equal(v.checkReport({...answer,finding:fact({scope:'elsewhere'})}).match,false)
 await put(fact({validUntil:at(4)}))
 await assert.rejects(v.verifyReport(answer),/HANDOFF_CHANGED/)
 const r=await connect.decisionChanges(read,{...s,fields:['finding']})
 assert.equal(r.changes.at(-1).delta.finding.before.validUntil,at(5))
 assert.equal(r.changes.at(-1).delta.finding.after.validUntil,at(4))
})
