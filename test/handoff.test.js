'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const samples=require('./handoff-fixture')
const {lab}=require('./work-cases')
const bind=require('../handoff')
const project='sample',task='item0',thread='discussion'
async function start(){
  const x=await lab([{goal:'test',next:'N1',status:'active'},{goal:'other'}])
  const b=await x.run({op:'boot',project,task})
  const p=await x.write({op:'pin',project,task,thread,guard:b.guard,data:{quote:'Discuss only'}})
  const client=bind(x.run,{project,thread})
  return {...x,client,guard:p.guard,ticket:await client.send()}
}
test('source to standalone JS with no CommonJS, shell or writer',async()=>{
  const cases=await samples()
  assert.equal(cases.length,12)
  for(const {i,state,modelInput,check} of cases){
    const expected=['open','blocked','closed','open','closed','open'][i]
    assert.equal(state,expected)
    const next='STEP-'+(123+7*i)
    assert.equal(JSON.stringify(modelInput).includes(next),expected==='open')
    const reply={task:'item'+i,state,next:state==='open'?next:null}
    assert.deepEqual({...check(JSON.stringify(reply))},{match:true,authority:false})
    for(const bad of [null,{},'bad',{...reply,next:'STEP-000'},{...reply,task:'other'},
      {...reply,state:'unknown'},{...reply,authority:true}]){
      assert.deepEqual({...check(bad)},{match:false,authority:false})
    }
  }
})
test('no Drive handles, quotes, approval or free text in the ticket',async()=>{
  const x=await start(),raw=JSON.stringify(x.ticket)
  for(const term of ['drive_','Discuss only','N1','authority','allowWrite'])assert.equal(raw.includes(term),false)
  const n=x.io.counter
  const r=await x.client.receive(JSON.parse(raw))
  assert.equal(r.authority,false)
  assert.equal(r.checkReading({task,state:'open',next:'N1'}).match,true)
  assert.equal(JSON.stringify(r.modelInput).includes('drive_'),false)
  assert.equal(x.io.counter,n)
})
test('caller chooses a trusted scope before opening a ticket',async()=>{
  const x=await start()
  for(const change of [{protocol:'later'},{project:'elsewhere'},{thread:'wrong'},{versions:{}},
    {allowWrite:true},{command:'run'},{task:'root.'}]){
    await assert.rejects(x.client.receive({...x.ticket,...change}),/INVALID_TICKET/)
  }
  for(const focus of [{project},{project,thread,task},{project,thread,op:'save'},{project,thread:null}]){
    assert.throws(()=>bind(x.run,focus),/BAD_FOCUS/)
  }
  await assert.rejects(x.client.receive({...x.ticket,state:'closed'}),/HANDOFF_CHANGED/)
})
test('a successful re-pin invalidates the previous ticket',async()=>{
  const x=await start()
  await x.write({op:'pin',project,task,thread,guard:x.guard,data:{note:'edited'}})
  await assert.rejects(x.client.receive(x.ticket),/HANDOFF_CHANGED/)
})
test('an old task cannot be accepted after it changes or is restored',async()=>{
  const x=await start(),client=bind(x.run,{project,task}),ticket=await client.send()
  const s=await x.write({op:'save',project,task,guard:x.guard,data:{next:'N2'}})
  await assert.rejects(client.receive(ticket),/HANDOFF_CHANGED/)
  await x.write({op:'restore',project,task,guard:s.guard,revision:1})
  await assert.rejects(client.receive(ticket),/HANDOFF_CHANGED/)
})
test('mismatched reader and user data do not become proof or authority',async()=>{
  const x=await start()
  const mixed=bind(async r=>({...await x.run(r),authority:true}),{project,thread})
  await assert.rejects(mixed.send(),/INCOMPATIBLE_READER/)
  const agent=bind(x.run,{project,task})
  const r=await agent.receive(await agent.send(),{format:'json',text:'Report only'})
  assert.equal(r.modelInput.memory.kind,'untrusted-data')
  assert.equal(r.modelInput.request,'Report only')
  assert.equal(r.authority,false)
})
test('ticket proof is snapshotted before awaiting the reader',async()=>{
  const x=await start()
  const inFlight=x.client.receive(x.ticket)
  x.ticket.versions.task='0'.repeat(64)
  const response=await inFlight
  assert.equal(response.state,'open')
  await assert.rejects(x.client.receive(x.ticket),/HANDOFF_CHANGED/)
})

test('a verified clone requires reissuing even when all visible values match',async()=>{
  const x=await start()
  const snap=await x.run({op:'backup'})
  const folder=x.io.mkdir('root','clone')
  const read=q=>require('../cca')({...q,folder},x.io)
  const copy=await read({op:'restoreBackup',confirmFolder:folder,allowWrite:true,
    archive:snap.archive,expectedDigest:snap.digest})
  assert.equal(copy.confirmed,true)
  const peer=bind(read,{project,thread})
  await assert.rejects(peer.receive(x.ticket),/HANDOFF_CHANGED/)
  const ticket=await peer.send()
  await assert.rejects(x.client.receive(ticket),/HANDOFF_CHANGED/)
  const view=await peer.receive(ticket)
  assert.deepEqual(view.checkReading({task,state:'open',next:'N1'}),{match:true,authority:false})
})
