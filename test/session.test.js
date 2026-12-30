const test=require('node:test')
const assert=require('node:assert/strict')
const {lab}=require('./work-cases')
const connect=require('../cloud-agent')
const project='sample',task='item0',thread='day1'
const seed={goal:'검증',status:'active',next:'표 1',pending:'분모'}
async function fixture(layout='partitioned'){
  const x=await lab([seed,{...seed,next:'표 2'}],project,layout)
  const state=await x.run({op:'boot',project,task})
  const p=await x.write({op:'pin',project,task,thread,guard:state.guard,data:{quote:'보류는 유지',origin:'ref1'}})
  return {...x,pin:p,state}
}
for(const layout of ['flat','partitioned'])test(layout+' conversation isolation, rebind and history',async()=>{
  const {run,write,pin}=await fixture(layout)
  const other=await run({op:'boot',project,task:'item1'})
  await write({op:'pin',project,thread:'day2',task:'item1',guard:other.guard})
  const a=await run({op:'resume',project,thread,format:'json'})
  assert.equal(a.state,'open')
  assert.equal(a.task,task)
  assert.equal(a.modelInput.memory.conversation.quote,'보류는 유지')
  assert.equal((await run({op:'resume',project,thread:'day2'})).task,'item1')
  assert.equal((await run({op:'boot',project,scan:true})).tasks.total,2)
  assert.deepEqual((await run({op:'audit'})).problems,[])
  await assert.rejects(write({op:'pin',project,thread,task:'item1',guard:other.guard}),/ALREADY_EXISTS/)
  await write({op:'pin',project,thread,task:'item1',guard:{...other.guard,conversation:pin.guard.conversation}})
  const b=await run({op:'resume',project,thread,format:'json'})
  assert.equal(b.modelInput.memory.conversation.quote,undefined)
  assert.equal((await run({op:'inspect',project,thread,revision:1})).historical.quote,'보류는 유지')
  await assert.rejects(run({op:'resume',project,thread,guard:a.guard}),/STALE/)
})
test('current guard, bookmark stale checks and blocked task are distinct',async()=>{
  const x=await fixture()
  const b=await x.write({op:'save',project,task,guard:x.state.guard,data:{status:'blocked'}})
  await assert.rejects(x.run({op:'resume',project,thread,format:'json'}),/STALE/)
  await x.write({op:'pin',project,task,thread,guard:{...b.guard,conversation:x.pin.guard.conversation}})
  assert.equal((await x.run({op:'resume',project,thread,format:'json'})).state,'blocked')
  await x.write({op:'save',project,guard:x.p.guard,data:{constraints:['새 조건']}})
  await assert.rejects(x.run({op:'resume',project,thread,format:'json'}),/STALE/)
})
test('standalone focus resumes on plain text without executing a stored next step',async()=>{
  const x=await fixture()
  const tools=x.io.connector(),focus={project,thread}
  const read=connect(tools,x.folder,{focus,write:true})
  const before=x.io.stats.uploads
  focus.thread='unrelated'
  const r=await read('다음 진행해')
  assert.equal(r.state,'open')
  assert.equal(r.authority,false)
  assert.match(r.modelInput.handoff,/표 1/)
  assert.equal(r.modelInput.memory,undefined)
  assert.equal(r.modelInput.request,'다음 진행해')
  assert.equal(x.io.stats.uploads,before)
  assert.equal((await connect(tools,x.folder)('다음 진행해')).state,'select')
  assert.throws(()=>connect(tools,x.folder,{focus:{project,thread,op:'save'}}),/BAD_FOCUS/)
  assert.throws(()=>connect(tools,x.folder,{checks:{}}),/EXTENSION_REQUIRED/)
  await assert.rejects(x.run({op:'pin',project,task,thread,guard:x.pin.guard}),/WRITE_NOT_ENABLED/)
})

test('default AILO frames preserve quotes, decisions, unknowns and verified revisions once',async()=>{
  const x=await fixture()
  const quote='표 1 "보류"\\n} !'
  await x.write({op:'pin',thread,project,task,guard:x.pin.guard,data:{quote,note:'초안',open:'확인 필요'}})
  const r=await x.run({op:'resume',thread,project})
  const {handoff}=r.modelInput
  const frames=handoff.split('\n')
  assert.equal(frames.length,5)
  for(const k of ['profile','project','task','conversation']){
    const row=frames.find(s=>s.startsWith('Memory.'+k+'{content:'))
    const value=JSON.parse(row.slice(row.indexOf(':')+1,-2))
    assert.equal(value.hash,r.guard[k])
    assert.equal(value.revision,k==='conversation'?2:1)
    if(k==='conversation'){assert.equal(value.quote,quote);assert.equal(value.open,'확인 필요')}
  }
  assert.match(frames.at(-1),/\}\?$/)
  assert.equal(handoff.includes(x.folder),false)
  await assert.rejects(x.run({op:'resume',project,task,format:'code'}),/BAD_FORMAT/)
})
test('read-only Web Crypto host can resume with no shell and no upload tools',async t=>{
  const x=await fixture(),tools=x.io.connector()
  delete tools.exec_command
  if(!globalThis.crypto?.subtle) {t.skip('No Web Crypto on this host');return}
  const state=connect.capabilities(tools)
  assert.equal(state.read,true)
  assert.equal(state.write,false)
  assert.throws(()=>connect(tools,x.folder,{write:true}),/WRITE_TOOLS_MISSING/)
  const r=await connect(tools,x.folder,{focus:{project,thread}})('Continue')
  assert.equal(r.state,'open')
  assert.equal(r.guard.task,x.state.guard.task)
})

test('resume withholds next for closed or blocked work without mutating history',async()=>{
  for(const status of ['done','blocked','cancelled']){
    const x=await lab([{...seed,status,next:'NOT-A-CANDIDATE'}])
    const raw=await x.run({op:'boot',project,task})
    assert.equal(raw.task.next,'NOT-A-CANDIDATE')
    for(const format of ['json','ailo']){
      const r=await x.run({op:'resume',project,task,format})
      assert.equal(r.state,status==='blocked'?'blocked':'closed')
      assert.equal(Object.hasOwn(r,'candidate'),false)
      assert.ok(!JSON.stringify(r.modelInput).includes('NOT-A-CANDIDATE'))
    }
  }
})
test('the core and optional bundle share a folder but never infer an unrelated job',async()=>{
  const x=await fixture(),tools=x.io.connector(),focus={project,thread}
  const extension=require('../cloud-agent-extended')
  assert.throws(()=>extension(tools,x.folder,{focus,workProject:'other'}),/MIXED_MODES/)
  const a=await connect(tools,x.folder,{focus})('다음 진행해')
  const b=await extension(tools,x.folder,{focus})('다음 진행해')
  assert.deepEqual(a,b)
  assert.equal(a.candidate,'표 1')
  assert.equal(a.authority,false)
})
