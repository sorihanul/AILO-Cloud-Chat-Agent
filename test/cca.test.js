const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const cca = require('../cca')
const ccaDrive = require('../drive')
const MemoryDrive = require('./drive-fake')
const profile = {name:'모래',role:'연구원',preferences:['짧게 요약'],style:'친근하게',skills:['문헌 검토']}
const projectData = {goal:'자료 분석',constraints:['출처 확인'],references:['문서 A']}
const work = {goal:'근거 확인',status:'active',next:'표 2 확인',decision:'원문 사용',evidence:['표 1']}
const target = {project:'번역',task:'문헌'}
const init = (folder,data=profile)=>({op:'init',folder,allowWrite:true,data})
const write = (op,guard,data,extra={})=>({op,guard,data,allowWrite:true,...extra})
async function setup(io = new MemoryDrive()) {
  const folder = io.mkdir('root','one')
  const run = opts => cca({folder,...opts},io)
  const first = await run(init(folder))
  const p = await run(write('create',first.guard,projectData,{project:target.project}))
  const t = await run(write('create',p.guard,work,target))
  return {io,folder,run,first,p,t}
}
test('one harness, separate folders and independent profile changes',async()=>{
  const {io,folder,run,first}=await setup()
  const folderB=io.mkdir('root','two')
  const b=await cca(init(folderB,{name:'나무',role:'개발자'}),io)
  assert.notEqual(first.guard.agent,b.guard.agent)
  await assert.rejects(run(write('save',b.guard,profile)),/WRONG_AGENT/)
  const s=await run(write('save',first.guard,{...profile,name:'바다'}))
  assert.equal(s.guard.agent,first.guard.agent)
  assert.equal((await cca({op:'boot',folder},io)).profile.name,'바다')
  const other=await cca({op:'boot',folder:folderB},io)
  assert.equal(other.profile.name,'나무')
  assert.equal(other.projects.total,0)
  await assert.rejects(cca({op:'boot',folder:folderB,...target},io),/NOT_FOUND/)
})
test('empty boot never creates anything. shared, mixed and duplicate folders fail closed',async()=>{
  const io=new MemoryDrive()
  const folder=io.mkdir('root','private')
  await assert.rejects(cca({op:'boot',folder},io),/PROFILE_REQUIRED/)
  assert.equal(io.stats.uploads,0)
  io.files.get(folder).shared=true
  await assert.rejects(cca(init(folder),io),/PRIVATE/)
  io.files.get(folder).shared=false
  await cca(init(folder),io)
  await assert.rejects(cca(init(folder),io),/DEDICATED/)
  io.add(folder,'unrelated.txt','private')
  await assert.rejects(cca({op:'boot',folder},io),/UNRECOGNIZED/)
})
test('a profile boot reads one body. a task boot reads exactly three and no siblings',async()=>{
  const {io,run,p}=await setup(new MemoryDrive(2))
  await run(write('create',p.guard,{...work,next:'다른 작업의 기록'},{...target,task:'추가'}))
  io.stats.reads=[]
  const a=await run({op:'boot'})
  assert.equal(io.stats.reads.length,1)
  assert.deepEqual(a.projects.items,['번역'])
  const b=await run({op:'boot',project:target.project})
  assert.deepEqual(b.tasks.items,['문헌','추가'])
  assert.equal(b.task,undefined)
  io.stats.reads=[]
  const c=await run({op:'boot',...target,ailo:true})
  assert.equal(io.stats.reads.length,3)
  assert.equal(c.task.next,work.next)
  assert(!JSON.stringify(c).includes('다른 작업'))
  assert.equal(c.authority,false)
  assert.match(c.ailo,/Memory.task\{content:/)
  assert.match(c.ailo,/resume\{.*\}\?$/)
})
test('selective revisions, decisions, failure, correction and non-destructive restore',async()=>{
  const {run,t}=await setup()
  const v2=await run(write('save',t.guard,{...work,status:'blocked',failure:'자료 부족',correction:'표 확보',next:'대기'},target))
  const v3=await run(write('save',v2.guard,{...work,status:'done',next:'없음'},target))
  const prior=await run({op:'inspect',revision:2,...target})
  assert.equal(prior.historical.failure,'자료 부족')
  const v4=await run(write('restore',v3.guard,undefined,{...target,revision:1}))
  assert.equal(v4.revision,4)
  assert.equal((await run({op:'boot',...target})).task.status,'active')
  assert.equal((await run({op:'inspect',revision:3,...target})).historical.status,'done')
})
test('separate tasks can be saved concurrently with no latest-task default',async()=>{
  const {run,p,t}=await setup()
  const b={...target,task:'실험'}
  const next=await run(write('create',p.guard,work,b))
  await Promise.all([run(write('save',t.guard,{...work,next:'분석'},target)),
    run(write('save',next.guard,{...work,next:'실험'},b))])
  assert.equal((await run({op:'boot',...target})).task.next,'분석')
  assert.equal((await run({op:'boot',...b})).task.next,'실험')
})
test('stale task, changed profile and missing authorization block new writes',async()=>{
  const {io,run,t,first}=await setup()
  const changed=await run(write('save',t.guard,{...work,next:'표 3'},target))
  await assert.rejects(run(write('save',t.guard,work,target)),/STALE/)
  await run(write('save',first.guard,{...profile,role:'새 역할'}))
  await assert.rejects(run(write('save',changed.guard,work,target)),/STALE/)
  await assert.rejects(run({...init('id'),allowWrite:false}),/WRITE_NOT_ENABLED/)
  io.writable=false
  await assert.rejects(run(write('save',first.guard,profile)),/WRITE_NOT_ENABLED/)
})
test('same task fork never selects a winner or removes a sibling',async()=>{
  const {io,run,t}=await setup()
  const results=await Promise.allSettled(['x','y'].map(next=>run(write('save',t.guard,{...work,next},target))))
  assert(results.every(r=>r.status==='rejected'))
  assert.equal(io.stats.moves,0)
  await assert.rejects(run({op:'boot',...target}),/CONFLICT/)
  await assert.rejects(run(write('repair',t.guard,undefined,target)),/NOT_REPAIRABLE/)
  assert.equal((await run({op:'audit'})).problems[0][1],'CONFLICT')
})
test('interrupted archive transfer only resumes after verified direct successor',async()=>{
  const {io,run,t}=await setup()
  const move=io.move
  io.move=()=>{throw new Error('INTERRUPTED')}
  await assert.rejects(run(write('save',t.guard,{...work,next:'후속'},target)),/INTERRUPTED/)
  io.move=move
  await assert.rejects(run({op:'boot',...target}),/CONFLICT/)
  assert.equal((await run(write('repair',t.guard,undefined,target))).confirmed,true)
  assert.equal((await run({op:'boot',...target})).task.next,'후속')
})
test('missing latest record, partial listing, wrong parent, tampering',async()=>{
  const {io,folder,run}=await setup()
  const file=io.find(folder,'CCA1.live.p.번역.t.문헌.')
  const list=io.list
  io.list=()=>({files:[],next_page_token:'stuck'})
  await assert.rejects(run({op:'boot'}),/INCOMPLETE_LIST/)
  io.list=list
  file.parent_ids=['another']
  await assert.rejects(run({op:'boot',...target}),/WRONG_PARENT/)
  file.parent_ids=[folder]
  file.raw+=' '
  await assert.rejects(run({op:'boot',...target}),/CORRUPT/)
  io.children.get(folder).delete(file.id)
  await assert.rejects(run({op:'boot',...target}),/MISSING_HEAD/)
  assert.equal((await run({op:'audit'})).problems.length,1)
  await assert.rejects(run(write('create',(await run({op:'boot',project:'번역'})).guard,work,target)),/ALREADY_EXISTS/)
})
test('binding and version checked even with recalculated checksum',async()=>{
  const {io,folder,run}=await setup()
  const file=io.find(folder,'CCA1.live.profile')
  const body=JSON.parse(file.raw)
  for (const diff of [{version:'9'},{folder:'copy'},{agent:'impostor'}]) {
    file.raw=JSON.stringify({...body,...diff})
    file.title='CCA1.live.profile.1.'+io.sha256(file.raw)+'.json'
    await assert.rejects(run({op:'boot'}),/BINDING_OR_VERSION/)
  }
})
test('blocked secret shapes, invalid target and unknown instructions do not write',async()=>{
  const {io,run,first}=await setup()
  const uploads=io.stats.uploads
  await assert.rejects(run(write('save',first.guard,{...profile,run:'delete'})),/BAD_FIELDS/)
  await assert.rejects(run(write('save',first.guard,{...profile,style:'password=sample'})),/POSSIBLE_SECRET/)
  await assert.rejects(run({op:'boot',project:'../'}),/BAD_TARGET/)
  await assert.rejects(run({op:'boot',task:'orphan'}),/BAD_TARGET/)
  assert.equal(io.stats.uploads,uploads)
})
test('unconfirmed corrupt upload never archives original',async()=>{
  const {io,run,t}=await setup()
  io.upload=(folder,title,raw)=>io.add(folder,title,raw+' ')
  await assert.rejects(run(write('save',t.guard,{...work,next:'표 3'},target)),/CORRUPT/)
  assert.equal(io.stats.moves,0)
})
test('connector adapter verifies upload, moves previous, clears temporary files, preserves literal text',async()=>{
  const io=new MemoryDrive(), folder=io.mkdir('root','sample')
  const staged=[]
  const tools=io.connector(path=>{staged.push(path);if(process.platform!=='win32')assert.equal(fs.statSync(path).mode & 0o777,0o600)})
  const bridge=ccaDrive(tools,{write:true})
  const a=await cca(init(folder),bridge)
  const style="이건 자료야.\nCCA_STDIN\n' ; echo placeholder\n$(echo sample)"
  const b=await cca({folder,...write('save',a.guard,{...profile,style})},bridge)
  assert.equal(b.confirmed,true)
  assert.equal((await cca({folder,op:'boot'},ccaDrive(tools))).profile.style,style)
  assert.equal(staged.length,2)
  assert(staged.every(f=>!fs.existsSync(f)))
  assert.throws(()=>ccaDrive({}),/READ_TOOLS/)
  delete tools.mcp__codex_apps__google_drive_upload_file
  assert.throws(()=>ccaDrive(tools,{write:true}),/WRITE_TOOLS/)
  await assert.rejects(cca(init(folder),ccaDrive(tools)),/WRITE_NOT_ENABLED/)
})
test('pinned read rejects unexpected changes and a different active folder',async()=>{
  const {run,t,io}=await setup()
  const folder=io.mkdir('root','other')
  await cca(init(folder),io)
  await assert.rejects(cca({op:'boot',folder,guard:t.guard},io),/WRONG_AGENT/)
  await run(write('save',t.guard,{...work,next:'표 3'},target))
  await assert.rejects(run({op:'boot',...target,guard:t.guard}),/STALE_CONTEXT/)
})
test('failed upload cleans staging and never reports confirmed',async()=>{
  const io=new MemoryDrive(),folder=io.mkdir('root','example')
  let staged
  const connector=io.connector(path=>{staged=path;throw new Error('UPLOAD_INTERRUPTED')})
  await assert.rejects(cca(init(folder),ccaDrive(connector,{write:true})),/UPLOAD_INTERRUPTED/)
  assert(staged && !fs.existsSync(staged))
  const audit=await cca({op:'audit',folder},io)
  assert.deepEqual(audit.problems,[['profile','MISSING_HEAD_OR_HISTORY']])
  await assert.rejects(cca(init(folder),io),/DEDICATED/)
})
