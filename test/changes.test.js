'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {fixture,mock,s}=require('./survival-lab')
const {decisionChanges}=require('../cloud-agent-portable')
async function history(layout){
 const {run,write,t,io,folder}=await fixture(layout)
 let guard=t.guard
 const put=async data=>{
   const r=await write({op:'save',...s,guard,data})
   assert.equal(r.confirmed,true)
   guard=r.guard
 }
 return {io,run,put,folder,read:require('../cloud-agent-portable')(mock(io),folder)}
}
for(const layout of ['tree','partitioned','flat'])test('catch reversals and omit notes on '+layout,async()=>{
 const {read,put,io}=await history(layout)
 const focus={...s,fields:['decision']}
 const start=await decisionChanges(read,focus)
 assert.equal(start.changes.length,0)
 await put({decision:'A'})
 await put({summary:'typing'})
 const mark=await decisionChanges(read,focus)
 await put({decision:'B'})
 await put({decision:'A'})
 await put({summary:'done typing'})
 io.stats.reads.length=0
 const second=await decisionChanges(read,{...focus,since:mark.cursor})
 assert.equal(second.authority,false)
 assert.equal(second.from,3)
 assert.deepEqual(second.changes.map(e=>[e.to,e.delta.decision.after]),[[4,'B'],[5,'A']])
 assert.equal(io.stats.reads.filter(id=>io.files.get(id).title.includes('.t.item0.3.')).length,1)
 assert.ok(io.stats.reads.every(id=>!io.files.get(id).title.includes('.t.item0.2.')))
 const same=await decisionChanges(read,{...focus,since:second.cursor})
 assert.deepEqual(same.changes,[])
 assert.equal(same.from,6)
})
test('old, future and foreign cursors cannot be silently replaced',async()=>{
 const {run,put}=await history('flat')
 const a=await decisionChanges(run,s)
 await assert.rejects(decisionChanges(run,{...s,task:'item1',since:a.cursor}),/ANCHOR_CHANGED/)
 await assert.rejects(decisionChanges(run,{...s,since:{...a.cursor,revision:2}}),/ANCHOR_CHANGED/)
 for(let i=0;i<101;i++)await put({summary:'change '+i})
 const d=await decisionChanges(run,s)
 assert.equal(d.from,2)
 assert.equal(d.earlierUnexamined,1)
 assert.equal(d.changes.length,0)
 await assert.rejects(decisionChanges(run,{...s,since:a.cursor}),/WINDOW_EXCEEDED/)
})
test('even a note-only revision must still verify',async()=>{
 const {put,run,io}=await history('tree')
 await put({summary:'only note'})
 await put({summary:'more'})
 const old=[...io.files.values()].find(v=>v.title.startsWith('CCA1.live.p.sample.t.item0.2.'))
 old.raw+=' '
 await assert.rejects(decisionChanges(run,{...s,fields:['status']}),/CORRUPT_RECORD/)
})
test('unsupported filters and flags stop before reading',async()=>{
 let calls=0
 for(const e of [{full:true},{fields:['a']},{fields:[]},{fields:['status','status']},{since:null},{since:{revision:1}}])
    await assert.rejects(decisionChanges(()=>{calls++},{...s,...e}),/BAD_HISTORY/)
 assert.equal(calls,0)
})
