// An accelerated, synthetic sequence, not a measure of elapsed service life.
const assert=require('node:assert/strict')
const {fixture,mock,c,s}=require('./survival-lab')
const connect=require('../cloud-agent-recovery')
async function soak(layout,n){
 const {io,folder,write,q,intact,t}=await fixture(layout)
 const tools=mock(io),backups=io.mkdir('root','sets'),receipts=io.mkdir('root','proofs')
 const p=connect.protect(tools,folder,{receipts,backups})
 const destination=io.mkdir('root','restore')
 let guard=q.guard,previous=null,digest
 const checkpoints=[]
 for(let i=1;i<=n;i++){
   const a=await write({...q,guard,data:{next:'step'+i},memo:{note:'note'+i}})
   assert.ok(a.confirmed)
   guard=a.guard
   if(i!==1&&i!==Math.floor(n/2)&&i!==n)continue
   const v=await p.verify(previous)
   assert.equal(v.state,previous?'changed':'unanchored')
   digest=v.current.digest
   assert.equal(v.current.revisions,5+2*i)
   const yes={digest,previous,approved:true,reviewedChange:true}
   const issued=await p.issue(yes)
   previous=issued.receipt.pin
   checkpoints.push(issued.receipt.revisions)
 }
 const total=5+2*n
 io.pageSize=23
 assert.equal((await p.check('history')).checked,total)
 const saved=await p.storeBackup({pin:previous,approved:true})
 assert.ok(saved.confirmed && saved.revisions===total)
 assert.ok(intact())
 const old=[...io.files.values()].find(f=>f.title.startsWith('CCA1.live.p.sample.t.item0.1.')&&f.title.includes(t.guard.task))
 const raw=old.raw
 old.raw+=' '
 assert.equal((await p.check('current')).state,'ok')
 const health=await p.check('history')
 assert.equal(health.state,'blocked')
 assert.ok(health.problems.some(x=>x.code==='CORRUPT_RECORD'))
 await assert.rejects(p.verify(previous),/CORRUPT_RECORD/)
 io.files.get(folder).shared=true
 io.files.get(receipts).shared=true
 const opts={digest,approved:true,destination,confirmFolder:destination}
 const r=await p.restore(opts)
 assert.equal(r.written,total)
 const replay=await p.restore({...opts,resume:true})
 assert.equal(replay.written,0)
 assert.equal(replay.reused,total)
 const reader=connect(tools,destination)
 const current=await reader({op:'resume',...c,format:'json'})
 assert.equal(current.candidate,'step'+n)
 assert.equal(current.modelInput.memory.conversation.note,'note'+n)
 for(const revision of [1,Math.floor(n/2)+1,n]){
   const sample=await reader({op:'inspect',...s,revision})
   assert.equal(sample.historical.next,revision===1?'old':'step'+(revision-1))
 }
 const full=await connect.protect(tools,destination).check('history')
 assert.equal(full.state,'ok');assert.equal(full.checked,total)
 assert.equal(old.raw,raw+' ')
 return {layout,updates:n,checkpoints,lateCorruption:health.state,parts:saved.parts,
   restored:r.written,reused:replay.reused,repeatWrites:replay.written,full:full.state}
}
if(require.main===module)(async()=>{
 for(const layout of ['partitioned','flat'])console.log(JSON.stringify(await soak(layout,500)))
})().catch(e=>{console.error(e);process.exitCode=1})
module.exports=soak
