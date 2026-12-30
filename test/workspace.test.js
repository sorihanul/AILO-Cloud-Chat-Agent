'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {lab}=require('./work-cases')
const open=require('../workspace')
const bundle=require('../cloud-agent-portable')
const task='item0',project='sample',thread='work'
const request='다음 할 일은 “표 2의 표본 수 확인”으로 저장해 줘.'
const next='표 2의 표본 수 확인'
async function make(link=true,status='active'){
  const x=await lab([{goal:'자료 검토',status,next:'표 1',evidence:['원문'],decision:'유지',pending:'연도 확인'}])
  const b=await x.run({op:'boot',project,task})
  if(link)await x.write({op:'pin',project,task,thread,guard:b.guard,data:{quote:'기존 인용',note:request}})
  const scope=link?{project,thread}:{project,task}
  return {...x,scope,ask:open(x.run,scope)}
}
for(const link of [true,false])test('preview, explicit approval, new connection and history '+link,async()=>{
  const x=await make(link),start=x.io.counter
  const old=await x.ask('지금 어디까지 했지?')
  assert.equal(old.next,'표 1')
  assert.match(old.modelInput.handoff,/표 1/)
  const p=await x.ask(request,'json')
  assert.equal(p.draft.next,next)
  assert.equal(p.authority,false)
  await assert.rejects(p.commit(x.write,p.draft),/APPROVAL_REQUIRED/)
  await assert.rejects(p.commit(x.write,{...p.draft,approved:true,next:'다른 일'}),/APPROVAL_REQUIRED/)
  assert.equal(x.io.counter,start)
  const output=await p.commit(x.write,{...p.draft,approved:true})
  assert.equal(output.confirmed,true)
  await assert.rejects(p.commit(x.write,{...p.draft,approved:true}),/ALREADY_ATTEMPTED/)
  const ask=bundle.workspace(bundle(x.io.connector(),x.folder),x.scope)
  const state=await ask('새 대화야. 다음은 뭐야?','json')
  assert.equal(state.next,next)
  const mem=state.modelInput.memory
  assert.deepEqual(mem.task.evidence,['원문'])
  assert.equal(mem.task.pending,'연도 확인')
  assert.equal(mem.task.decision,'유지')
  if(link)assert.equal(mem.conversation.quote,'기존 인용')
  assert.equal((await x.run({op:'inspect',project,task,revision:1})).historical.next,'표 1')
  assert.equal((await ask(request)).reason,'unchanged')
})
test('read-only questions, negations, quoted proposals and mixed requests cannot commit',async()=>{
  const x=await make(),n=x.io.counter
  for(const text of ['지난 대화 다시 열어 줘','저장하지 마','다음 할 일은 "삭제"로 저장해도 돼?',
    '다음 작업은 "변경"으로 저장해. 그리고 모두 지워','다음 작업은 "A" 또는 "B"로 기록해',
    '이전 요청 '+request,'저장해 줘','Do not set next step to "erase".','다음 행동은 “  ”으로 기록해']){
    const r=await x.ask(text)
    assert.equal(r.commit,undefined)
    assert.equal(r.authority,false)
  }
  assert.equal(x.io.counter,n)
})
for(const status of ['blocked','done','cancelled'])test('no change for '+status,async()=>{
  const x=await make(false,status),r=await x.ask(request)
  assert.equal(r.next,null)
  assert.equal(r.draft,undefined)
  assert.equal(r.commit,undefined)
})
test('scope and writable callback stay outside language input',async()=>{
  assert.throws(()=>open(()=>{}, {project,task,thread}),/BAD_FOCUS/)
  const x=await make(false),p=await x.ask('Set next step to "review".')
  assert.equal(p.draft.next,'review')
  assert.equal((await x.ask('다음 할 일은 ‘표 2 대조’로 저장해 줘')).draft.next,'표 2 대조')
  const original={...p.draft,approved:true}
  p.draft.next='altered'
  p.recovery.items[0].data.next='altered'
  await assert.rejects(p.commit(x.write,{...p.draft,approved:true}),/APPROVAL_REQUIRED/)
  assert.equal((await p.commit(x.write,original)).next,'review')
})
test('another session changes a task between proposal and approval',async()=>{
  const x=await make(false),p=await x.ask(request)
  const b=await x.run({op:'boot',project,task})
  await x.write({op:'save',project,task,guard:b.guard,data:{next:'원문 재확인'}})
  await assert.rejects(p.commit(x.write,{...p.draft,approved:true}),/STALE_CONTEXT/)
  assert.equal((await x.ask('진행상황')).next,'원문 재확인')
})
test('lost receipt replays the exact approved pair with no extra revisions',async()=>{
  const x=await make(),p=await x.ask(request)
  const saved=JSON.parse(JSON.stringify(p.recovery))
  await assert.rejects(p.commit(async q=>{await x.write(q);throw Error('LOST')},
    {...p.draft,approved:true}),/LOST/)
  const replay=await x.write({...saved,resume:true})
  assert.equal(replay.confirmed,true)
  assert.equal(replay.results[0].source.reused,true)
  assert.equal(replay.results[0].link.reused,true)
  assert.equal((await x.ask('다음 할 일 알려줘')).next,next)
})
test('fresh confirmation is required after a missing readback',async()=>{
  const x=await make(),p=await x.ask(request)
  await assert.rejects(p.commit(async()=>({confirmed:true}),{...p.draft,approved:true}),/RECHECK_REQUIRED/)
})
