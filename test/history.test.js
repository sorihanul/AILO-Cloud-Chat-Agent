'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {fixture,s,mock}=require('./survival-lab')
const connect=require('../cloud-agent-portable')
const query={...s,revisions:[1]}
const compare=connect.compareHistory
async function setup(layout='tree'){
 const x=await fixture(layout)
 const r=await x.write({...x.q,data:{status:'blocked',decision:'need proof'}})
 await x.write({...x.q,guard:r.guard,data:{status:'active',next:'old'},unset:['decision']})
 return x
}
for(const layout of ['tree','flat','partitioned'])
 test('equal endpoints do not erase a stop and restart: '+layout,async()=>{
   const {io,folder}=await setup(layout),n=io.counter
   const read=connect(mock(io),folder)
   const v=await compare(read,query)
   assert.deepEqual(v.comparisons,[{from:1,to:3,omittedRevisions:1,differingFields:[]}])
   assert.equal(v.previous[0].verification,'linked')
   for(const full of [false,true]){
    const w=await compare(read,{...query,revisions:[2,1],full})
    assert.equal(w.authority,false)
    assert.deepEqual(w.previous.map(x=>x.recordedNext),['old',null])
    assert.equal(w.previous[1].decision,'need proof')
    assert.equal(w.previous[0].verification,full?'full-history':'linked')
    assert.equal(w.current.revision,3)
    assert.equal(w.current.recordedNext,'old')
    assert.deepEqual(w.comparisons[1].differingFields,['status','decision','recordedNext'])
   }
   assert.equal(io.counter,n)
 })
test('unexpected keys and invalid ranges cannot request a full archive',async()=>{
 const {run}=await setup()
 let backups=0
 const read=q=>{if(q.op==='backup')backups++;return run(q)}
 for(const data of [{revisions:[0]},{revisions:[]},{revisions:[1,1]},{revisions:[3]},
   {revisions:['1']},{revisions:Array(9).fill(1)},{thread:'memo'},{full:'yes'},
   {allowWrite:true},{task:'../'}, {op:'backup'}])
   await assert.rejects(compare(read,{...query,full:true,...data}),/BAD_HISTORY_QUERY|BAD_REVISION/)
 assert.equal(backups,0)
})
for(const full of [false,true])test('newer head defeats in-flight history comparison: '+full,async()=>{
 const {run,write}=await setup()
 const read=async q=>{
   const v=await run(q)
   if(q.op!=='boot'){
     const {guard}=await run({op:'boot',...s})
     await write({op:'save',...s,guard,data:{decision:'changed'}})
   }
   return v
 }
 await assert.rejects(compare(read,{...query,full}),/STALE_CONTEXT/)
})
test('missing or damaged historical source does not become an absent finding',async()=>{
 const {io,run}=await setup()
 const old=[...io.files.values()].find(x=>x.title.startsWith('CCA1.live.p.sample.t.item0.1.'))
 assert.ok(old)
 old.raw+=' '
 for(const full of [false,true])await assert.rejects(compare(run,{...query,full}))
})
