'use strict'
const test=require('node:test'),assert=require('node:assert/strict')
const {fixture,mock,c,s,task}=require('./survival-lab')
const samples=require('./handoff-fixture')
const reader=require('../cloud-agent-reader')
const answer={task,state:'open',next:'old'}
async function setup(layout='tree',scope=c){
  const x=await fixture(layout),api=mock(x.io),calls=[]
  let offline=false
  for(const [k,fn] of Object.entries(api))api[k]=async request=>{
    calls.push(k)
    if(offline)throw Error('OFFLINE')
    return fn(request)
  }
  const peer=reader.handoff(reader(api,x.folder),scope)
  const ticket=await peer.send(),view=await peer.receive(ticket)
  calls.length=0
  return {...x,view,calls,ticket,peer,disconnect(){offline=true}}
}
test('bad model answer is local and reports no freshness',async()=>{
  const {view,calls}=await setup()
  for(const input of [null,'bad',{...answer,authority:true},{...answer,next:'new'},[]])
    assert.deepEqual(await view.verifyReading(input),{match:false,current:null,authority:false})
  assert.equal(calls.length,0)
})
for(const layout of ['flat','partitioned','tree'])
 test('recheck rejects changed evidence with identical next action: '+layout,async()=>{
  const {view,calls,ticket,write,q,peer}=await setup(layout)
  ticket.versions.task='0'.repeat(64)
  view.modelInput.scope.task='other'
  assert.deepEqual(await view.verifyReading(JSON.stringify(answer)),{match:true,current:true,authority:false})
  assert.ok(calls.some(k=>k.endsWith('list_folder_page')))
  assert.ok(!calls.some(k=>/upload|update_file|create_folder/.test(k)))
  await write({...q,data:{next:'old',evidence:['changed']}})
  assert.equal(view.checkReading(answer).match,true)
  await assert.rejects(view.verifyReading(answer),/HANDOFF_CHANGED/)
  const fresh=await peer.receive(await peer.send())
  assert.equal((await fresh.verifyReading(answer)).current,true)
 })
test('a conversation edit alone invalidates an otherwise correct answer',async()=>{
  const {view,write,pin}=await setup()
  await write({op:'pin',...c,task,guard:pin.guard,data:{note:'edited'}})
  await assert.rejects(view.verifyReading(answer),/HANDOFF_CHANGED/)
})
test('task-only handoff still rechecks task revisions',async()=>{
  const {view,write,q}=await setup('tree',s)
  assert.equal((await view.verifyReading(answer)).current,true)
  await write(q)
  await assert.rejects(view.verifyReading(answer),/HANDOFF_CHANGED/)
})
test('a cached answer cannot certify a newly shared location or a failed read',async()=>{
  const x=await setup()
  x.io.files.get(x.folder).shared=true
  await assert.rejects(x.view.verifyReading(answer),/PRIVATE/)
  const y=await setup()
  y.disconnect()
  await assert.rejects(y.view.verifyReading(answer))
  assert.ok(y.calls.length)
})
test('both formats keep pending text distinct from an explicit null action',async()=>{
  for(const {i,modelInput,state,verify} of await samples()){
    const open=state==='open'
    if(open)assert.equal(Object.hasOwn(modelInput,'availability'),false)
    else{
      assert.deepEqual({...modelInput.availability},{state,next:null})
      assert.ok(JSON.stringify(modelInput).includes('Check citation '+i))
      const wrong=await verify({task:'item'+i,state,next:'Check citation '+i})
      assert.equal(wrong.current,null)
    }
    const result=await verify({task:'item'+i,state,next:open?'STEP-'+(123+7*i):null})
    assert.deepEqual({...result},{match:true,current:true,authority:false})
  }
})
