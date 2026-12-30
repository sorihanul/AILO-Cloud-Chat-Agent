'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {fixture,c,s}=require('./survival-lab')
const {lab}=require('./work-cases')
for(const [layout,status] of [['flat','blocked'],['partitioned','cancelled'],['tree','done']])
 test('status-only reopen never revives an action: '+status,async()=>{
  const {run,write,q,io}=await fixture(layout)
  const v=await write({...q,data:{status}})
  const blocked=await run({op:'resume',...c})
  assert.equal(blocked.candidate,undefined)
  const n=io.counter
  for(const status of ['open','active']){
    const e={...q,guard:v.guard,data:{status}}
    await assert.rejects(write(e),/REOPEN_NEXT_REQUIRED/)
    await assert.rejects(write({op:'save',...s,guard:v.guard,data:{status}}),/REOPEN_NEXT_REQUIRED/)
  }
  assert.equal(io.counter,n)
  assert.deepEqual((await run({op:'resume',...c})).guard,v.guard)
  const e={...q,guard:v.guard,data:{status:'active',next:'old'}}
  assert.equal((await write(e)).confirmed,true)
  const count=io.counter
  assert.equal((await write({...e,resume:true})).confirmed,true)
  assert.equal(io.counter,count)
  assert.equal((await run({op:'resume',...c})).candidate,'old')
 })
test('repeated holds, closures and resumes follow only the newly selected action',async()=>{
  const {write,q,run}=await fixture('tree')
  let guard=q.guard
  for(const status of ['blocked','active','cancelled','open','done','active']){
    const next={active:'review',open:'new'}[status]
    const v=await write({...q,guard,data:next?{status,next}:{status}})
    assert.ok(v.confirmed)
    guard=v.guard
    const r=await run({op:'resume',...c})
    assert.equal(r.candidate,next)
    assert.deepEqual(r.guard,guard)
  }
})
test('batch preflight checks every reactivation before any mutation',async()=>{
  const {write,run,io}=await lab([{goal:'one',status:'open'},{goal:'two',status:'blocked'}])
  const items=[]
  for(const task of ['item0','item1']){
    const {guard}=await run({op:'boot',project:s.project,task})
    items.push({task,guard,data:{status:'active',summary:'change'}})
  }
  const n=io.counter
  await assert.rejects(write({op:'saveBatch',project:s.project,items}),/REOPEN_NEXT_REQUIRED/)
  assert.equal(io.counter,n)
})
test('a reconciliation suggestion keeps an explicitly reselected next step',async()=>{
  const {write,run,q}=await fixture()
  const {guard}=await write({op:'save',...s,guard:q.guard,data:{status:'blocked'}})
  const a=await run({op:'reconcile',...s,guard,data:{status:'active',next:'old'}})
  assert.equal(a.state,'review')
  assert.equal(a.suggestion.data.next,'old')
  assert.equal((await write({op:'save',...s,...a.suggestion,guard:a.guard})).confirmed,true)
})
