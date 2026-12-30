const test=require('node:test'),assert=require('node:assert/strict')
const connect=require('../cloud-agent-recovery')
const {fixture,mock,s}=require('./survival-lab')
async function setup(layout){
  const x=await fixture(layout)
  const p=connect.protect(mock(x.io),x.folder)
  const q={...s,guard:x.t.guard,data:{next:'mine',decision:'add'}}
  const edit=(data,guard=x.t.guard)=>x.write({op:'save',...s,guard,data})
  return {...x,p,q,edit}
}
for(const layout of ['partitioned','flat']){
 test('host chooses the overlap and preserves unrelated fields in '+layout,async()=>{
   const {edit,p,q,run,intact}=await setup(layout)
   await edit({next:'theirs',summary:'keep'})
   const v=await p.reviewConflict(q)
   assert.equal(v.state,'overlap')
   assert.equal(v.fields.find(f=>f.field==='decision').base.absent,true)
   const yes={token:v.token,approved:true}
   for(const choices of [{},{next:'unknown'},{next:'latest',summary:'latest'}])
     await assert.rejects(p.resolveConflict(q,{...yes,choices}),/CHOICE_REQUIRED/)
   const result=await p.resolveConflict(q,{...yes,choices:{next:'latest'}})
   assert.equal(result.state,'saved')
   const r=await run({op:'boot',...s})
   assert.equal(r.task.next,'theirs');assert.equal(r.task.summary,'keep')
   assert.equal(r.task.decision,'add');assert.ok(intact())
 })
 test('concurrent siblings copied only to a new name in '+layout,async()=>{
   const {io,edit,t,p,q,run,intact}=await setup(layout)
   let count=0,release
   const barrier=new Promise(r=>{release=r}),up=io.upload.bind(io)
   io.upload=async (...args)=>{
     if(args[1].startsWith('CCA1.live.')){
       if(++count===2) release()
       await barrier
     }
     return up(...args)
   }
   const both=await Promise.allSettled([edit({next:'left'}),edit({next:'right'})])
   assert.ok(both.every(x=>x.reason?.message==='CONFLICT'))
   const v=await p.reviewConflict(q)
   assert.equal(v.state,'fork');assert.equal(v.variants.length,3)
   const a={token:v.token,approved:true,newTask:'separate',variant:v.variants.find(x=>x.body.next==='right').hash}
   for(const opts of [{newTask:s.task},{variant:t.guard.task},{variant:'missing'}])
     await assert.rejects(p.resolveConflict(q,{...a,...opts}),/BAD_RESOLUTION/)
   assert.equal((await p.resolveConflict(q,a)).state,'copied')
   assert.equal((await run({op:'boot',...s,task:a.newTask})).task.next,'right')
   await assert.rejects(p.resolveConflict(q,a),/ALREADY_EXISTS/)
   const next=await p.reviewConflict(q)
   assert.equal(v.token,next.token);assert.ok(intact())
 })
}
test('latest, input and approval are separate prerequisites',async()=>{
 const {edit,p,q,io}=await setup()
 const a=await edit({next:'from peer'})
 const {token}=await p.reviewConflict(q)
 const yes={token,approved:true,choices:{next:'proposed'}}
 await assert.rejects(p.resolveConflict(q,{...yes,approved:false}),/APPROVAL_REQUIRED/)
 await assert.rejects(p.resolveConflict({...q,data:{decision:'new'}},yes),/STALE_REVIEW/)
 await assert.rejects(p.reviewConflict({...q,op:'save'}),/BAD_RESOLUTION/)
 await edit({summary:'third'},a.guard)
 const count=io.counter
 await assert.rejects(p.resolveConflict(q,yes),/STALE_REVIEW/)
 assert.equal(io.counter,count)
})
test('explicitly preserve an absence or apply a removal',async()=>{
 const {edit,p,q,run}=await setup()
 await edit({evidence:['replacement']})
 q.data={};q.unset=['evidence']
 const {fields,token}=await p.reviewConflict(q)
 assert.equal(fields.find(f=>f.field==='evidence').proposed.absent,true)
 const decide=evidence=>p.resolveConflict(q,{token,approved:true,choices:{evidence}})
 assert.equal((await decide('latest')).written,false)
 assert.equal((await decide('proposed')).written,true)
 assert.equal((await run({op:'boot',...s})).task.evidence,undefined)
})
test('a confirmed independent change is not saved twice',async()=>{
 const {edit,p,q}=await setup()
 await edit({summary:'keep'})
 for(const written of [true,false]){
   const {token}=await p.reviewConflict(q)
   assert.equal((await p.resolveConflict(q,{token,approved:true})).written,written)
 }
})
