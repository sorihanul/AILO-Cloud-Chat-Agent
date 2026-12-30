'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {fixture,c,s}=require('./survival-lab')
const reader=require('../cloud-agent-reader')
const portable=require('../cloud-agent-portable')
const subject='Appendix B in copy 4',source='review page 12'
const found=state=>({state,subject,...(state==='unknown'?{}:{source})})
for(const layout of ['flat','partitioned','tree'])test('bounded finding, both formats and prior versions: '+layout,async()=>{
  const {io,folder,q,write,run}=await fixture(layout)
  const peer=()=>reader.handoff(reader(io.connector(),folder),c)
  const ticket=await peer().send()
  const initial=await peer().receive(ticket)
  assert.deepEqual(initial.finding,{state:'unrecorded'})
  let guard=q.guard
  for(const state of ['unknown','absent','present']){
    const finding=found(state)
    const v=await write({...q,guard,data:{finding}})
    assert.ok(v.confirmed)
    guard=v.guard
    const handoff=await peer().send()
    const view=await peer().receive(handoff)
    assert.deepEqual(view.finding,finding)
    assert.ok(view.modelInput.handoff.includes(JSON.stringify(finding)))
    const j=await peer().receive(handoff,{format:'json'})
    assert.deepEqual(j.modelInput.memory.task.finding,finding)
    j.finding.state='changed'
    assert.deepEqual(j.modelInput.memory.task.finding,finding)
    await assert.rejects(peer().receive(ticket),/HANDOFF_CHANGED/)
  }
  const v=await write({...q,guard,data:{summary:'kept'},unset:['finding']})
  assert.ok(v.confirmed)
  assert.deepEqual((await peer().receive(await peer().send())).finding,{state:'unrecorded'})
  assert.deepEqual((await run({op:'inspect',...s,revision:3})).historical.finding,found('absent'))
})
test('no implicit absence or unscoped finding on invalid or secret input',async()=>{
  const {write,io,q}=await fixture()
  const n=io.counter
  for(const finding of [null,'absent',[],{subject,state:'absent'},{subject,state:'present'},
    {state:'unknown'},{subject,source,state:'unrecorded'},{subject:'  ',source,state:'absent'},
    {subject,source:[],state:'present'},{subject,state:'present',source:'  '},
    {subject,state:'unknown',next:'execute'},{subject,source:'password=foo',state:'absent'}])
      await assert.rejects(write({...q,data:{finding}}),/BAD_FINDING|BAD_TEXT|POSSIBLE_SECRET/)
  assert.equal(io.counter,n)
})
test('a change of state never inherits an old source',async()=>{
  const {write,q}=await fixture()
  const v=await write({...q,data:{finding:found('absent')}})
  await assert.rejects(write({...q,guard:v.guard,data:{finding:{subject,state:'present'}}}),/BAD_FINDING/)
  const u=await write({...q,guard:v.guard,data:{finding:found('unknown')}})
  assert.equal(u.confirmed,true)
})
test('move a recorded absence without changing the old memory or its meaning',async()=>{
  const {write,run,q,io}=await fixture()
  assert.ok((await write({...q,data:{finding:found('absent')}})).confirmed)
  const b=await run({op:'backup'}),folder=io.mkdir('root','new')
  const v=await require('../cca')({op:'restoreBackup',folder,confirmFolder:folder,allowWrite:true,
    archive:b.archive,expectedDigest:b.digest,targetLayout:'tree'},io)
  assert.ok(v.confirmed)
  const copy=portable(io.connector(),folder)
  assert.deepEqual((await copy({op:'resume',...c})).finding,found('absent'))
  assert.equal(Object.hasOwn((await copy({op:'inspect',...s,revision:1})).historical,'finding'),false)
})

test('conflict review retains a consciously reselected next action and its finding',async()=>{
  const {write,run,q,io,folder}=await fixture()
  const {guard}=await write({op:'save',...s,guard:q.guard,data:{status:'blocked'}})
  const p=require('../cloud-agent-recovery').protect(require('./survival-lab').mock(io),folder)
  const change={...s,guard,data:{status:'active',next:'old',finding:found('unknown')}}
  const v=await p.reviewConflict(change)
  const resolved=await p.resolveConflict(change,{approved:true,token:v.token})
  assert.equal(resolved.written,true)
  const state=await run({op:'resume',...s})
  assert.equal(state.candidate,'old')
  assert.deepEqual(state.finding,found('unknown'))
})
