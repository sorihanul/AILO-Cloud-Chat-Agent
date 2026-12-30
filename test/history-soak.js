'use strict'
const assert=require('node:assert/strict')
const {fixture,s,mock,c}=require('./survival-lab')
const connect=require('../cloud-agent-portable')
async function soak(layout){
 const {io,folder,write,q}=await fixture(layout)
 const api=mock(io),read=connect(api,folder)
 let guard=q.guard
 for(let i=1;i<=500;i++){
   const status=['active','blocked','active','cancelled','open','done'][i%6]
   const state=['absent','present','unknown'][i%3]
   const finding={subject:'file '+i,state,...(state!=='unknown'?{source:'copy '+i}:{})}
   const r=await write({...q,guard,data:{status,next:'step '+i,decision:'decision '+i,finding}})
   assert.ok(r.confirmed)
   guard=r.guard
 }
 const revisions=[1,2,101,400,401,499,500],query={...s,revisions}
 const h=await connect.compareHistory(read,query)
 assert.deepEqual(h.previous.map(x=>x.verification),revisions.map(n=>501-n>100?'snapshot-only':'linked'))
 const full=await connect.compareHistory(read,{...query,full:true})
 function facts(v){return [...v.previous,v.current].map(({hash,verification,...fields})=>fields)}
 assert.deepEqual(facts(h),facts(full))
 assert.equal(full.current.revision,501)
 assert.equal(full.current.recordedNext,'step 500')
 for(const old of full.previous){
   assert.equal(old.verification,'full-history')
   assert.equal(old.decision,old.revision===1?null:'decision '+(old.revision-1))
   if(old.state!=='open')assert.equal(old.recordedNext,null)
 }
 const ticket=await connect.handoff(read,c).send()
 const b=await read({op:'backup'})
 const target=io.mkdir('root','copy')
 const dest=r=>require('../cca')({...r,folder:target},io)
 const job={op:'restoreBackup',targetLayout:layout==='flat'?'partitioned':layout,confirmFolder:target,allowWrite:true,
   archive:b.archive,expectedDigest:b.digest}
 const first=await dest(job),again=await dest({...job,resume:true})
 assert.equal(first.written,1005)
 assert.equal(again.reused,1005)
 assert.equal(again.written,0)
 const copy=connect(api,target),peer=connect.handoff(copy,c)
 await assert.rejects(peer.receive(ticket),/HANDOFF_CHANGED/)
 assert.deepEqual((await peer.receive(await peer.send())).record(),
   (await connect.handoff(read,c).receive(ticket)).record())
 const restored=await connect.compareHistory(copy,{...query,full:true})
 assert.deepEqual(facts(restored),facts(full))
 assert.notEqual(restored.current.hash,full.current.hash)
 const old=[...io.files.values()].find(x=>x.title.startsWith('CCA1.live.p.sample.t.item0.150.'))
 assert.ok(old)
 old.raw+=' '
 await assert.rejects(connect.compareHistory(read,{...query,full:true}))
 assert.deepEqual(facts(await connect.compareHistory(copy,{...query,full:true})),facts(full))
 return {layout,target:job.targetLayout,updates:500,checkedPoints:8,restored:first.written,reused:again.reused,
   repeatWrites:again.written,sourceCorruptionBlocked:true,restoredPointsMatch:true,oldTicketRejected:true}
}
module.exports=soak
if(require.main===module)(async()=>{
 for(const l of ['flat','partitioned','tree'])console.log(JSON.stringify(await soak(l)))
})().catch(e=>{console.error(e);process.exitCode=1})
